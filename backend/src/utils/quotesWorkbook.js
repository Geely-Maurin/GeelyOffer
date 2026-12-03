import ExcelJS from 'exceljs';
import { formatQuoteNumber } from './quoteNumber.js';
import { DEAL_TYPE_LABELS } from '../data/dealTypes.js';

// The managers' Excel export of all offers: tab 1 lists every offer as an Excel table
// (with filter buttons on every column, so they can filter on verkoper, vestiging, model,
// ...), tab 2 holds the totals per verkoper, vestiging, model, status and month.

const NAVY = 'FF1F2A44';
const LIGHT = 'FFE8EDF5';
const EURO = '€ #,##0.00;[Red]-€ #,##0.00';
const PERCENT = '0%';

export const STATUS_LABELS = { draft: 'Concept', sent: 'Verzonden', accepted: 'Aanvaard', declined: 'Geweigerd' };
const MONTHS = ['januari', 'februari', 'maart', 'april', 'mei', 'juni', 'juli', 'augustus', 'september', 'oktober', 'november', 'december'];

// SQLite's CURRENT_TIMESTAMP is UTC without a "Z"; read it as UTC either way.
function toDate(value) {
  if (!value) return null;
  const text = String(value);
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseConfiguration(quote) {
  try {
    return JSON.parse(quote.configuration || '{}') || {};
  } catch {
    return {};
  }
}

function discountLabel(q) {
  if (q.isUsed) return q.discountEuro > 0 ? 'Nettoprijs' : '';
  const own = q.discountType === 'net'
    ? (q.discountEuro > 0 ? 'Nettoprijs' : '')
    : q.discountType === 'fixed'
      ? (q.discountEuro > 0 ? `€ ${q.discountEuro}` : '')
      : (q.discountPercentage > 0 ? `${q.discountPercentage}%` : '');
  return [own, q.exceptionList ? 'Uitzonderingslijst' : ''].filter(Boolean).join(' + ');
}

// One flat record per offer, shared by both tabs so their figures always agree.
export function quoteRecord(q) {
  const configuration = parseConfiguration(q);
  const created = toDate(q.createdAt);
  return {
    number: formatQuoteNumber(q),
    date: created,
    month: created ? `${created.getUTCFullYear()}-${String(created.getUTCMonth() + 1).padStart(2, '0')}` : '',
    status: STATUS_LABELS[q.status] || q.status || '',
    accepted: q.status === 'accepted',
    salesperson: q.createdByName || '(onbekend)',
    branch: q.branchName || '(geen vestiging)',
    model: configuration.vehicleName || '(onbekend)',
    version: configuration.vehicleModel || '',
    kind: q.isUsed ? 'Tweedehands' : 'Nieuw',
    dealType: q.isUsed ? '' : (DEAL_TYPE_LABELS[q.dealType] || ''),
    customer: q.customerName || '',
    company: q.customerCompany || '',
    customerType: q.customerType === 'bedrijf' ? 'Bedrijf' : 'Particulier',
    email: q.customerEmail || '',
    phone: q.customerPhone || '',
    city: [q.customerPostalCode, q.customerCity].filter(Boolean).join(' '),
    discount: discountLabel(q),
    discountAmount: Number(q.discountAmount) || 0,
    exclVat: Number(q.subtotal) || 0,
    vat: Number(q.vatAmount) || 0,
    inclVat: Number(q.totalPrice) || 0,
  };
}

function monthLabel(key) {
  const [year, month] = key.split('-');
  return `${MONTHS[Number(month) - 1]} ${year}`;
}

// Totals per value of `field`: offers, accepted, conversion, value offered / accepted.
export function totalsBy(records, field) {
  const groups = new Map();
  records.forEach((r) => {
    const key = r[field] || '(leeg)';
    const g = groups.get(key) || { key, count: 0, accepted: 0, value: 0, acceptedValue: 0 };
    g.count += 1;
    g.value += r.exclVat;
    if (r.accepted) {
      g.accepted += 1;
      g.acceptedValue += r.exclVat;
    }
    groups.set(key, g);
  });
  return [...groups.values()];
}

function styleHeader(row) {
  row.eachCell((cell) => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: NAVY } };
  });
}

const OFFER_COLUMNS = [
  { name: 'Offertenummer', key: 'number', width: 15 },
  { name: 'Datum', key: 'date', width: 12, numFmt: 'dd/mm/yyyy' },
  { name: 'Status', key: 'status', width: 12 },
  { name: 'Verkoper', key: 'salesperson', width: 22 },
  { name: 'Vestiging', key: 'branch', width: 20 },
  { name: 'Model', key: 'model', width: 16 },
  { name: 'Uitvoering', key: 'version', width: 14 },
  { name: 'Nieuw / tweedehands', key: 'kind', width: 14 },
  { name: 'Type verkoop', key: 'dealType', width: 22 },
  { name: 'Klant', key: 'customer', width: 24 },
  { name: 'Bedrijf', key: 'company', width: 22 },
  { name: 'Type klant', key: 'customerType', width: 12 },
  { name: 'E-mail', key: 'email', width: 28 },
  { name: 'Telefoon', key: 'phone', width: 15 },
  { name: 'Gemeente', key: 'city', width: 18 },
  { name: 'Korting', key: 'discount', width: 20 },
  { name: 'Korting incl. BTW', key: 'discountAmount', width: 15, numFmt: EURO, sum: true },
  { name: 'Totaal excl. BTW', key: 'exclVat', width: 15, numFmt: EURO, sum: true },
  { name: 'BTW', key: 'vat', width: 13, numFmt: EURO, sum: true },
  { name: 'Totaal incl. BTW', key: 'inclVat', width: 15, numFmt: EURO, sum: true },
];

function addOffersSheet(workbook, records) {
  const ws = workbook.addWorksheet('Offertes', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
  OFFER_COLUMNS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
  // An Excel table: every header gets a filter button, rows are banded, and the totals
  // row (SUBTOTAL) follows whatever is filtered.
  ws.addTable({
    name: 'Offertes',
    ref: 'A1',
    headerRow: true,
    totalsRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: OFFER_COLUMNS.map((c, i) => ({
      name: c.name,
      filterButton: true,
      ...(i === 0 ? { totalsRowLabel: 'Totaal' } : {}),
      ...(c.sum ? { totalsRowFunction: 'sum' } : c.key === 'customer' ? { totalsRowFunction: 'count' } : {}),
    })),
    rows: records.length
      ? records.map((r) => OFFER_COLUMNS.map((c) => r[c.key] ?? ''))
      : [OFFER_COLUMNS.map(() => '')],
  });
  OFFER_COLUMNS.forEach((c, i) => {
    if (c.numFmt) ws.getColumn(i + 1).numFmt = c.numFmt;
  });
  ws.getRow(1).height = 30;
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };
}

const TOTAL_COLUMNS = [
  { name: 'Aantal offertes', width: 15 },
  { name: 'Aanvaard', width: 11 },
  { name: 'Conversie', width: 11, numFmt: PERCENT },
  { name: 'Waarde offertes excl. BTW', width: 20, numFmt: EURO },
  { name: 'Waarde aanvaard excl. BTW', width: 20, numFmt: EURO },
];

function addTotalsSheet(workbook, records, generatedAt) {
  const ws = workbook.addWorksheet('Totalen', { views: [{ showGridLines: false }] });
  ws.getColumn(1).width = 28;
  TOTAL_COLUMNS.forEach((c, i) => { ws.getColumn(i + 2).width = c.width; });

  ws.getCell('A1').value = 'Totaalcijfers offertes';
  ws.getCell('A1').font = { bold: true, size: 16, color: { argb: NAVY } };
  ws.getCell('A2').value = `Aangemaakt op ${generatedAt.toLocaleDateString('nl-BE')} · alle offertes (zonder showroomaanbiedingen)`;
  ws.getCell('A2').font = { italic: true, color: { argb: 'FF697687' } };

  // Key figures
  const all = totalsBy(records.map((r) => ({ ...r, all: 'Alle offertes' })), 'all')[0]
    || { count: 0, accepted: 0, value: 0, acceptedValue: 0 };
  const kpis = [
    ['Aantal offertes', all.count, '0'],
    ['Aanvaard', all.accepted, '0'],
    ['Conversie', all.count ? all.accepted / all.count : 0, PERCENT],
    ['Waarde aanvaard excl. BTW', all.acceptedValue, EURO],
  ];
  kpis.forEach(([label, value, numFmt], i) => {
    const col = i * 2 + 1;
    const labelCell = ws.getRow(4).getCell(col);
    const valueCell = ws.getRow(5).getCell(col);
    labelCell.value = label;
    labelCell.font = { color: { argb: 'FF697687' } };
    valueCell.value = value;
    valueCell.numFmt = numFmt;
    valueCell.font = { bold: true, size: 14, color: { argb: NAVY } };
    [labelCell, valueCell].forEach((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: LIGHT } }; });
  });

  let row = 8;
  const addTable = (title, name, groups, keepOrder = false) => {
    ws.getCell(`A${row}`).value = title;
    ws.getCell(`A${row}`).font = { bold: true, size: 12, color: { argb: NAVY } };
    row += 1;
    const sorted = keepOrder ? groups : [...groups].sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
    const rows = sorted.length
      ? sorted.map((g) => [g.label ?? g.key, g.count, g.accepted, g.count ? g.accepted / g.count : 0, g.value, g.acceptedValue])
      : [['(geen offertes)', 0, 0, 0, 0, 0]];
    const start = row;
    ws.addTable({
      name,
      ref: `A${row}`,
      headerRow: true,
      totalsRow: true,
      style: { theme: 'TableStyleMedium2', showRowStripes: true },
      columns: [
        { name: title.replace(/^Per /, '').replace(/^./, (c) => c.toUpperCase()), totalsRowLabel: 'Totaal', filterButton: false },
        { name: TOTAL_COLUMNS[0].name, totalsRowFunction: 'sum', filterButton: false },
        { name: TOTAL_COLUMNS[1].name, totalsRowFunction: 'sum', filterButton: false },
        // Conversion over the whole table, not a sum of percentages.
        { name: TOTAL_COLUMNS[2].name, totalsRowFunction: 'custom', totalsRowFormula: `IF(SUBTOTAL(109,[${TOTAL_COLUMNS[0].name}])=0,0,SUBTOTAL(109,[${TOTAL_COLUMNS[1].name}])/SUBTOTAL(109,[${TOTAL_COLUMNS[0].name}]))`, totalsRowResult: all.count ? all.accepted / all.count : 0, filterButton: false },
        { name: TOTAL_COLUMNS[3].name, totalsRowFunction: 'sum', filterButton: false },
        { name: TOTAL_COLUMNS[4].name, totalsRowFunction: 'sum', filterButton: false },
      ],
      rows,
    });
    const end = start + rows.length + 1;
    for (let r = start; r <= end; r += 1) {
      TOTAL_COLUMNS.forEach((c, i) => { if (c.numFmt) ws.getRow(r).getCell(i + 2).numFmt = c.numFmt; });
    }
    row = end + 3;
  };

  addTable('Per verkoper', 'PerVerkoper', totalsBy(records, 'salesperson'));
  addTable('Per vestiging', 'PerVestiging', totalsBy(records, 'branch'));
  addTable('Per model', 'PerModel', totalsBy(records, 'model'));
  addTable('Per status', 'PerStatus', totalsBy(records, 'status'));
  addTable('Per type verkoop', 'PerTypeVerkoop', totalsBy(records.map((r) => ({ ...r, deal: r.kind === 'Tweedehands' ? 'Tweedehands' : (r.dealType || 'Geen actie') })), 'deal'));
  addTable('Per maand', 'PerMaand', totalsBy(records, 'month')
    .filter((g) => g.key !== '(leeg)')
    .map((g) => ({ ...g, sortKey: g.key, label: monthLabel(g.key) }))
    .sort((a, b) => b.sortKey.localeCompare(a.sortKey)), true);
}

export async function buildQuotesWorkbook(quotes, generatedAt = new Date()) {
  const records = quotes.map(quoteRecord);
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Geely offertes';
  workbook.created = generatedAt;
  workbook.calcProperties.fullCalcOnLoad = true;
  addOffersSheet(workbook, records);
  addTotalsSheet(workbook, records, generatedAt);
  return workbook.xlsx.writeBuffer();
}
