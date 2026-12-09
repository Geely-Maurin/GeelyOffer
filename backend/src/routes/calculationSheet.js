import express from 'express';
import ExcelJS from 'exceljs';
import { allAsync } from '../database/init.js';
import { requireAuth, blockPendingPasswordChange } from '../middleware/auth.js';
import { roundCents, EXCEPTION_LIST_DISCOUNT } from '../utils/pricing.js';
import { formatQuoteNumber } from '../utils/quoteNumber.js';
import { loadQuoteForPdf } from './pdf.js';
import { classifyItems } from './orderForm.js';
import { STANDARD_UPHOLSTERY } from '../data/orderFormText.js';
import { DEAL_TYPE_LABELS, TRANSPORT_COST_EXCL_VAT, LEGAL_KIT_EXCL_VAT, EXTRA_COSTS_EXCL_VAT, dealSplit } from '../data/dealTypes.js';

// The berekeningsblad: an internal Excel sheet per sale showing what the dealership earns
// on it and what can be claimed from Geely. Same layout and sums as the sheet the sales
// team filled in by hand ("E5 - BEREKENING.xlsx"), filled in from the offer:
//
//   Totaal catalogus = basisprijs + opties (the discountable lines: colour, interior, ...)
//   Netto AKP        = catalogus - marge - support Geely - support paars + transport
//   VKP zonder acc.  = VKP klant (offer total excl. BTW) - accessoires
//   Winst / verlies  = VKP zonder acc. - Netto AKP
//
// Accessoires are the non-discountable lines (wettelijke kit = Delivery Pack, towing hook,
// Club Serenity, ...). What Geely pays follows from the offer's deal type (data/dealTypes.js).
// The 2% bonus margin is deliberately left out until the business asks for it.
//
// Every figure is written as a live formula (with its value cached, so previews show it
// too), so a colleague can still correct a number in Excel and the rest follows.
//
// A tweedehands wagen (quote.isUsed) gets a short sheet instead: Geely pays nothing on it.
// The rep only fills in the net aankoopprijs; VKP klant comes from the offer and the
// winstmarge is the difference. Everything but the two yellow cells is locked.

const VAT_FACTOR = 1.21;
const EXCEPTION_LIST_EXCL_VAT = roundCents(EXCEPTION_LIST_DISCOUNT / VAT_FACTOR);

const EURO = '"€" #,##0.00;[Red]-"€" #,##0.00';
const PERCENT = '0.0%';
const NAVY = 'FF1F4E78';
const LIGHT = 'FFF2F4F7';
const YELLOW = 'FFFFF2CC';
const GREEN = 'FFE2EFDA';

const router = express.Router();

const excl = (incl) => roundCents(incl / VAT_FACTOR);

// 2019-03-14 → 14/03/2019
function formatDate(isoDate) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || ''));
  return match ? `${match[3]}/${match[2]}/${match[1]}` : '';
}

function stripPrefix(name) {
  return String(name || '').replace(/^[^:]+:\s*/, '');
}

function customerLabel(quote) {
  return [quote.customerCompany, quote.customerName].filter(Boolean).join(' - ');
}

function customerAddress(quote) {
  const city = [quote.customerPostalCode, quote.customerCity].filter(Boolean).join(' ');
  return [quote.customerStreet, city].filter(Boolean).join(', ');
}

function motorLabel(vehicle) {
  let specs = {};
  try {
    specs = JSON.parse(vehicle.specifications || '{}') || {};
  } catch {
    specs = {};
  }
  return [vehicle.power, specs.battery, vehicle.drivetrain].filter(Boolean).join(' · ');
}

function itemLine(item) {
  const name = item.quantity > 1 ? `${item.quantity} × ${item.itemName}` : item.itemName;
  return { label: name, amount: excl(item.unitPrice * item.quantity) };
}

// The sheet's lines from the offer: options count towards the catalogue price (and the
// margin), accessories don't. The wettelijke kit is always on it, at the offer's Delivery
// Pack price, or the standard price if the offer has none.
export function sheetLines({ quote, vehicle, items, catalog }) {
  const categoryByName = new Map(catalog.map((row) => [row.name, row.category]));
  const { color, upholstery, deliveryPack } = classifyItems(items, categoryByName);

  const options = items.filter((item) => item.discountable && item !== deliveryPack).map(itemLine);
  const accessories = [
    deliveryPack
      ? { label: 'Wettelijke kit (Delivery Pack)', amount: excl(deliveryPack.unitPrice * deliveryPack.quantity) }
      : { label: 'Wettelijke kit (Delivery Pack)', amount: LEGAL_KIT_EXCL_VAT },
    ...items.filter((item) => !item.discountable && item !== deliveryPack).map(itemLine),
  ];

  return {
    basePrice: excl(quote.basePrice),
    options,
    accessories,
    color: color ? stripPrefix(color.itemName) : '',
    interior: stripPrefix(upholstery ? upholstery.itemName : STANDARD_UPHOLSTERY[vehicle.name] || ''),
  };
}

// Builds the workbook. Figures are excl. BTW in column C, incl. BTW in column D.
export async function buildCalculationSheet({ quote, vehicle, items, catalog }) {
  const lines = sheetLines({ quote, vehicle, items, catalog });
  const isUsed = !!quote.isUsed;
  const dealType = isUsed ? 'none' : (quote.dealType || 'none');
  const dealLabel = isUsed ? 'Tweedehands wagen' : (DEAL_TYPE_LABELS[dealType] || DEAL_TYPE_LABELS.none);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Geely offertetool';
  workbook.calcProperties.fullCalcOnLoad = true;
  const ws = workbook.addWorksheet('Berekeningsblad', {
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 1, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
    views: [{ showGridLines: false }],
  });
  ws.columns = [{ width: 52 }, { width: 10 }, { width: 18 }, { width: 18 }];

  let row = 1;
  const values = {}; // cached results by cell address, so later formulas can cache theirs

  const title = ws.getCell('A1');
  title.value = `BEREKENINGSBLAD ${isUsed ? 'TWEEDEHANDS ' : ''}${vehicle.name} ${vehicle.model}`.toUpperCase();
  title.font = { bold: true, size: 15, color: { argb: NAVY } };
  ws.mergeCells('A1:D1');
  row = 3;

  // A cell the rep fills in: yellow, framed, and left unlocked on a protected sheet.
  const markInput = (cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: YELLOW } };
    cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
    cell.protection = { locked: false };
  };

  const info = (label, value, { highlight = false } = {}) => {
    ws.getCell(`A${row}`).value = label;
    ws.getCell(`A${row}`).font = { bold: true, size: 10 };
    ws.mergeCells(`B${row}:D${row}`);
    const cell = ws.getCell(`B${row}`);
    cell.value = value || '';
    if (highlight) markInput(cell);
    row += 1;
  };

  info('NAAM KLANT', customerLabel(quote));
  info('ADRES', customerAddress(quote));
  info('EMAILADRES', quote.customerEmail);
  // Always shown here: a client without a BTW-nummer is a particulier.
  info('BTW-NUMMER', (quote.customerType === 'bedrijf' && quote.customerVatNumber) || 'Particulier');
  info('OFFERTENUMMER', formatQuoteNumber(quote));
  info('VERKOPER', [quote.createdByName, quote.branchName].filter(Boolean).join(' - '));
  info('MODEL', vehicle.name);
  info('UITRUSTING NIVEAU', vehicle.model);
  info('MOTOR', motorLabel(vehicle));
  info('KLEUR', lines.color);
  info('INTERIEUR', lines.interior);
  if (isUsed) {
    info('KM-STAND', quote.usedMileage != null ? `${Number(quote.usedMileage).toLocaleString('nl-BE')} km` : '');
    info('1STE INSCHRIJVING', formatDate(quote.usedFirstRegistration));
  }
  info('TYPE VERKOOP', dealLabel);
  // Filled in when the offer was made for a car picked from the stock list; still editable.
  info('BESTELBONNUMMER / CHASSISNR', quote.stockVin || '', { highlight: true });
  row += 1;

  // Column headers
  ['', '', 'EX BTW', 'INCL BTW'].forEach((text, i) => {
    const cell = ws.getRow(row).getCell(i + 1);
    cell.value = text;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
    cell.alignment = { horizontal: i >= 2 ? 'right' : 'left' };
  });
  row += 1;

  // Writes one line: label, optional percentage in B, amount (value or formula) in C and
  // the incl. BTW figure in D. Returns the C address.
  const line = (label, amount, { pct, bold = false, fill, indent = 0, inclColumn = true } = {}) => {
    const r = ws.getRow(row);
    r.getCell(1).value = label;
    r.getCell(1).alignment = { indent };
    if (pct !== undefined) {
      r.getCell(2).value = pct;
      r.getCell(2).numFmt = PERCENT;
    }
    const address = `C${row}`;
    if (amount && typeof amount === 'object') {
      values[address] = roundCents(amount.result);
      r.getCell(3).value = { formula: amount.formula, result: values[address] };
    } else {
      values[address] = roundCents(amount);
      r.getCell(3).value = values[address];
    }
    r.getCell(3).numFmt = EURO;
    if (inclColumn) {
      r.getCell(4).value = { formula: `${address}*${VAT_FACTOR}`, result: roundCents(values[address] * VAT_FACTOR) };
      r.getCell(4).numFmt = EURO;
    }
    if (bold) r.font = { bold: true };
    if (fill) [1, 2, 3, 4].forEach((c) => { r.getCell(c).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } }; });
    row += 1;
    return address;
  };

  const section = (label) => {
    const cell = ws.getCell(`A${row}`);
    cell.value = label;
    cell.font = { bold: true, color: { argb: NAVY } };
    row += 1;
  };

  const sumOf = (addresses) => addresses.reduce((sum, a) => sum + values[a], 0);
  const rangeSum = (addresses) => `SUM(${addresses[0]}:${addresses[addresses.length - 1]})`;

  if (isUsed) {
    // The stock list's net purchase price when the car was picked from it, else typed in.
    const knownPurchase = Number(quote.stockPurchasePrice) > 0 ? roundCents(Number(quote.stockPurchasePrice)) : null;
    const purchase = line(knownPurchase ? 'NETTO AANKOOPPRIJS (stocklijst)' : 'NETTO AANKOOPPRIJS (in te vullen)', knownPurchase || 0, { bold: true });
    if (!knownPurchase) ws.getCell(purchase).value = null;
    markInput(ws.getCell(purchase));
    const vkp = line('VKP KLANT (offerte)', roundCents(quote.subtotal));
    const marginRow = row;
    const marginResult = values[vkp] - (knownPurchase || 0);
    line('WINSTMARGE', {
      formula: `${vkp}-N(${purchase})`,
      result: marginResult,
    }, { bold: true, fill: GREEN });
    ws.getCell(`B${marginRow}`).value = { formula: `IF(${vkp}=0,0,C${marginRow}/${vkp})`, result: values[vkp] ? marginResult / values[vkp] : 0 };
    ws.getCell(`B${marginRow}`).numFmt = PERCENT;
    // Locked so only the aankoopprijs and chassis number can be typed; no password, so a
    // manager can still unprotect it in Excel (Controleren → Beveiliging blad opheffen).
    await ws.protect('', { selectLockedCells: true, selectUnlockedCells: true, formatColumns: true });
    return workbook.xlsx.writeBuffer();
  }

  const basePrice = line('BASISPRIJS', lines.basePrice);
  row += 1;

  section('OPTIES');
  const optionCells = (lines.options.length ? lines.options : [{ label: 'Geen opties', amount: 0 }])
    .map((o) => line(o.label, o.amount, { indent: 1 }));
  row += 1;

  section('ACCESSOIRES');
  const accessoryCells = lines.accessories.map((a) => line(a.label, a.amount, { indent: 1 }));
  row += 1;

  const catalogue = line('TOTAAL CATALOGUS (basisprijs + opties)', {
    formula: `${basePrice}+${rangeSum(optionCells)}`,
    result: values[basePrice] + sumOf(optionCells),
  }, { bold: true, fill: LIGHT });
  const accessoriesTotal = { formula: rangeSum(accessoryCells), result: sumOf(accessoryCells) };
  row += 1;

  const split = dealSplit(dealType, vehicle, values[catalogue]);
  const pctRow = (r) => `B${r}`;

  const marginRow = row;
  const margin = line(`MARGE (${split.marginPct}%)`, {
    formula: `${catalogue}*${pctRow(marginRow)}`,
    result: (values[catalogue] * split.marginPct) / 100,
  }, { pct: split.marginPct / 100 });

  // geely: what Geely pays; shipIn: the dealer's share; totalDiscount: the discount the
  // BMS overview gives for this deal type (null when there's no action).
  let geely;
  let shipIn = null;
  let totalDiscount = null;
  if (dealType === 'bms') {
    const bms = line('BMS-KORTING (BMS-overzicht)', split.bmsAmount, { indent: 1 });
    totalDiscount = { formula: bms, result: values[bms] };
    const shipInRow = row;
    shipIn = line(`SHIP-IN DEALER (${split.shipInPct}%)`, {
      formula: `${catalogue}*${pctRow(shipInRow)}`,
      result: (values[catalogue] * split.shipInPct) / 100,
    }, { pct: split.shipInPct / 100, indent: 1 });
    geely = line(`SUPPORT GEELY (${dealLabel})`, {
      formula: `MAX(0,${bms}-${shipIn})`,
      result: Math.max(0, values[bms] - values[shipIn]),
    }, { bold: true });
  } else if (dealType !== 'none') {
    const shipInRow = row;
    shipIn = line(`SHIP-IN DEALER (${split.shipInPct}% van ${split.discountPct}%)`, {
      formula: `${catalogue}*${pctRow(shipInRow)}`,
      result: (values[catalogue] * split.shipInPct) / 100,
    }, { pct: split.shipInPct / 100, indent: 1 });
    const geelyRow = row;
    geely = line(`SUPPORT GEELY (${dealLabel})`, {
      formula: `${catalogue}*${pctRow(geelyRow)}`,
      result: (values[catalogue] * split.geelyPct) / 100,
    }, { pct: split.geelyPct / 100, bold: true });
    totalDiscount = { formula: `${shipIn}+${geely}`, result: values[shipIn] + values[geely] };
  } else {
    geely = line('SUPPORT GEELY (geen actie)', 0, { bold: true });
  }
  const paars = line('SUPPORT GEELY UITZONDERINGSLIJST (PAARS)', quote.exceptionList ? EXCEPTION_LIST_EXCL_VAT : 0, { bold: true });
  const akp = line('NETTO AKP', {
    formula: `${catalogue}-${margin}-${geely}-${paars}`,
    result: values[catalogue] - values[margin] - values[geely] - values[paars],
  }, { bold: true, fill: LIGHT });
  row += 1;

  // The wettelijke kit is sold to the customer; the transport and extra costs are set
  // against it, and what's left counts towards the profit.
  section('WETTELIJKE KIT');
  const kitSale = line('VERKOOP WETTELIJKE KIT', { formula: accessoryCells[0], result: values[accessoryCells[0]] }, { indent: 1 });
  const transport = line('TRANSPORTKOST', TRANSPORT_COST_EXCL_VAT, { indent: 1 });
  const extraCosts = line('BIJKOMENDE KOSTEN (brandstof, nummerplaat, ...)', EXTRA_COSTS_EXCL_VAT, { indent: 1 });
  const kitResult = line('RESULTAAT WETTELIJKE KIT', {
    formula: `${kitSale}-${transport}-${extraCosts}`,
    result: values[kitSale] - values[transport] - values[extraCosts],
  }, { bold: true });
  row += 1;

  const vkp = line('VKP KLANT (offerte, incl. accessoires)', roundCents(quote.subtotal));
  const vkpWithoutAccessories = line('VKP KLANT ZONDER ACCESSOIRES', {
    formula: `${vkp}-${accessoriesTotal.formula}`,
    result: values[vkp] - accessoriesTotal.result,
  });
  line('WINST / VERLIES', {
    formula: `${vkpWithoutAccessories}-${akp}+${kitResult}`,
    result: values[vkpWithoutAccessories] - values[akp] + values[kitResult],
  }, { bold: true, fill: GREEN });
  row += 1;

  // Summary: who pays the customer's discount.
  section('OVERZICHT KORTING');
  line('CATALOGUSPRIJS', { formula: catalogue, result: values[catalogue] });
  // The discount as the BMS overview gives it and the dealer's share (ship-in), copied from
  // the lines above; an extra discount beyond the action only shows in WINST / VERLIES.
  line('KORTING KLANT (totaal)', totalDiscount || 0);
  line('SUPPORT DEALER', shipIn ? { formula: shipIn, result: values[shipIn] } : 0);
  line(`SUPPORT GEELY (${dealLabel})`, { formula: geely, result: values[geely] });
  line('SUPPORT GEELY UITZONDERINGSLIJST (PAARS)', { formula: paars, result: values[paars] });
  line('TE CLAIMEN BIJ GEELY', {
    formula: `${geely}+${paars}`,
    result: values[geely] + values[paars],
  }, { bold: true, fill: YELLOW });

  return workbook.xlsx.writeBuffer();
}

// ASCII-only, so the Content-Disposition header can't be rejected over an accented name.
function sheetFilename(quote) {
  const safe = (text) => String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9.-]+/g, '_').replace(/^_+|_+$/g, '');
  return `Berekeningsblad_${safe(formatQuoteNumber(quote))}_${safe(quote.customerName)}.xlsx`;
}

router.get('/:quoteId', requireAuth, blockPendingPasswordChange, async (req, res) => {
  try {
    const { quote, vehicle, items } = await loadQuoteForPdf(req.params.quoteId);
    if (quote.isShowroom) {
      return res.status(400).json({ error: 'Een showroomaanbieding heeft geen klant: maak een offerte op naam van de klant voor een berekeningsblad' });
    }
    const catalog = await allAsync('SELECT name, category FROM accessories');
    const buffer = await buildCalculationSheet({ quote, vehicle, items, catalog });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${sheetFilename(quote)}"`);
    res.send(Buffer.from(buffer));
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

export default router;
