import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildCalculationSheet } from './calculationSheet.js';
import { dealSplit, isDealTypeAllowed } from '../data/dealTypes.js';

const E5_PRO = { name: 'Geely E5', model: 'PRO', power: '160 kW', bmsDiscount: 5371.90, specifications: '{}' };
const MONJARO = { name: 'Monjaro EM-i', model: 'PRO', bmsDiscount: 3966.94, specifications: '{}' };

// A €30.000 excl. BTW E5 PRO with the Delivery Pack, like the team's own example sheet.
function e5Quote(dealType, discountExclVat, exceptionList = false) {
  const items = [
    { itemName: 'Metallic: Carbon Black', unitPrice: 0, quantity: 1, discountable: 1 },
    { itemName: 'Delivery Pack', unitPrice: 949, quantity: 1, discountable: 0 },
  ];
  const subtotal = Math.round((30000 + 784.30 - discountExclVat - (exceptionList ? 413.22 : 0)) * 100) / 100;
  const quote = { customerName: 'Test', sequenceNumber: 1, basePrice: 36300, subtotal, dealType, exceptionList: exceptionList ? 1 : 0 };
  return { quote, vehicle: E5_PRO, items, catalog: [{ name: 'Metallic: Carbon Black', category: 'exterior' }] };
}

async function figures(data) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await buildCalculationSheet(data));
  const out = {};
  workbook.worksheets[0].eachRow((row) => {
    const value = row.getCell(3).value;
    out[row.getCell(1).value] = value && typeof value === 'object' ? value.result : value;
  });
  return out;
}

test('BMS sale on an E5 PRO matches the hand-made sheet', async () => {
  const f = await figures(e5Quote('bms', 5371.90));
  assert.equal(f['NETTO AKP'], 22828.10);
  assert.equal(f['RESULTAAT WETTELIJKE KIT'], 273.05);
  assert.equal(f['WINST / VERLIES'], 2073.05);
  assert.equal(f['SUPPORT DEALER'], 600);
  assert.equal(f['TE CLAIMEN BIJ GEELY'], 4771.90);
});

test('uitzonderingslijst (paars) is claimed from Geely on its own line', async () => {
  const f = await figures(e5Quote('bms', 5371.90, true));
  assert.equal(f['SUPPORT GEELY UITZONDERINGSLIJST (PAARS)'], 413.22);
  assert.equal(f['TE CLAIMEN BIJ GEELY'], 5185.12);
});

test('fleet 1-49: Geely pays 6% of 9%, the dealer 3%', async () => {
  const f = await figures(e5Quote('fleet_1_49', 2700));
  assert.equal(f['TE CLAIMEN BIJ GEELY'], 1800);
  assert.equal(f['SUPPORT DEALER'], 900);
  assert.equal(f['WINST / VERLIES'], 1773.05);
});

test('a bigger own discount comes out of the dealer profit, Geely stays the same', async () => {
  const f = await figures(e5Quote('bms', 6371.90));
  assert.equal(f['TE CLAIMEN BIJ GEELY'], 4771.90);
  assert.equal(f['WINST / VERLIES'], 1073.05);
});

test('BTW-nummer is always on the sheet, "Particulier" when there is none', async () => {
  const vatCell = async (quoteFields) => {
    const data = e5Quote('bms', 5371.90);
    data.quote = { ...data.quote, ...quoteFields };
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(await buildCalculationSheet(data));
    let value;
    workbook.worksheets[0].eachRow((row) => { if (row.getCell(1).value === 'BTW-NUMMER') value = row.getCell(2).value; });
    return value;
  };
  assert.equal(await vatCell({ customerType: 'bedrijf', customerVatNumber: 'BE0123456749' }), 'BE0123456749');
  assert.equal(await vatCell({ customerType: 'bedrijf', customerVatNumber: null }), 'Particulier');
  assert.equal(await vatCell({ customerType: 'particulier' }), 'Particulier');
});

test('deal types follow the BMS overview per model', () => {
  // Monjaro fleet grid (DB_BL_2026024): the same figures as the E5 / Starray.
  for (const dealType of ['fleet_1_49', 'fleet_50_99', 'fleet_100', 'leaseco', 'ayvens']) {
    assert.equal(isDealTypeAllowed(dealType, MONJARO), true, dealType);
    assert.deepEqual(dealSplit(dealType, MONJARO, 30000), dealSplit(dealType, E5_PRO, 30000), dealType);
  }
  assert.equal(dealSplit('fleet_1_49', MONJARO, 30000).geelyPct, 6);
  assert.equal(dealSplit('fleet_50_99', MONJARO, 30000).geelyPct, 7);
  assert.equal(dealSplit('fleet_100', MONJARO, 30000).geelyPct, 8);
  assert.equal(dealSplit('leaseco', MONJARO, 30000).geelyPct, 12);
  assert.equal(dealSplit('ayvens', MONJARO, 30000).geelyAmount, 0);
  assert.equal(isDealTypeAllowed('bms', MONJARO), true);
  assert.equal(isDealTypeAllowed('bms', { ...E5_PRO, bmsDiscount: null }), false);
  assert.equal(dealSplit('ayvens', E5_PRO, 30000).geelyAmount, 0);
  assert.equal(dealSplit('leaseco', { name: 'Geely E2', model: 'PRO' }, 20000).geelyAmount, 2600);
  assert.equal(dealSplit('none', E5_PRO, 30000).marginPct, 8);
  assert.equal(dealSplit('none', { name: 'Geely E2' }, 20000).marginPct, 6);
});

test('tweedehands wagen: only the aankoopprijs is filled in, winstmarge = VKP - aankoop', async () => {
  const data = e5Quote('none', 3000);
  data.quote = { ...data.quote, isUsed: 1, usedMileage: 45000, usedFirstRegistration: '2023-03-14', discountType: 'net' };
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await buildCalculationSheet(data));
  const ws = workbook.worksheets[0];
  const byLabel = {};
  ws.eachRow((row) => { byLabel[row.getCell(1).value] = row; });

  assert.equal(byLabel['KM-STAND'].getCell(2).value, '45.000 km');
  assert.equal(byLabel['1STE INSCHRIJVING'].getCell(2).value, '14/03/2023');
  assert.equal(byLabel['MARGE (8%)'], undefined, 'no Geely calculation on a used car');

  const purchase = byLabel['NETTO AANKOOPPRIJS (in te vullen)'].getCell(3);
  assert.equal(purchase.value, null);
  assert.equal(purchase.protection.locked, false);
  const vkp = byLabel['VKP KLANT (offerte)'].getCell(3);
  assert.equal(vkp.value, data.quote.subtotal);
  const margin = byLabel.WINSTMARGE.getCell(3).value;
  assert.equal(margin.formula, `${vkp.address}-N(${purchase.address})`);
  assert.equal(vkp.protection?.locked ?? true, true);
});

test('overzicht korting copies the BMS-korting and the ship-in, whatever the VKP', async () => {
  const E2 = { name: 'Geely E2', model: 'ULTRA', bmsDiscount: 2479.34, specifications: '{}' };
  const items = [{ itemName: 'Delivery Pack', unitPrice: 949, quantity: 1, discountable: 0 }];
  const quote = { customerName: 'T', sequenceNumber: 1, basePrice: 25000, subtotal: 21000, dealType: 'bms', exceptionList: 0 };
  const f = await figures({ quote, vehicle: E2, items, catalog: [] });
  assert.equal(f['KORTING KLANT (totaal)'], 2479.34);
  assert.equal(f['SUPPORT DEALER'] ?? 0, 0); // a cached 0 reads back empty
  assert.equal(f['TE CLAIMEN BIJ GEELY'], 2479.34);

  const bigger = await figures(e5Quote('bms', 6371.90));
  assert.equal(bigger['KORTING KLANT (totaal)'], 5371.90);
  assert.equal(bigger['SUPPORT DEALER'], 600);
});
