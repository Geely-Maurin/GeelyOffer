import ExcelJS from 'exceljs';
import { formatCustomerNumber } from './customers.js';

// The beheerders' Excel export of the klantenlijst: one Excel table (filter buttons on
// every column) with every client, their details and how many offers they have.

const LANGUAGE_LABELS = { nl: 'Nederlands', fr: 'Frans' };

// SQLite's CURRENT_TIMESTAMP is UTC without a "Z"; read it as UTC either way.
function toDate(value) {
  if (!value) return null;
  const text = String(value);
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

const COLUMNS = [
  { name: 'Klantnummer', width: 13, value: (c) => formatCustomerNumber(c) },
  { name: 'Type klant', width: 12, value: (c) => (c.customerType === 'bedrijf' ? 'Bedrijf' : 'Particulier') },
  { name: 'Naam', width: 24, value: (c) => c.name },
  { name: 'Bedrijf', width: 24, value: (c) => c.company },
  { name: 'BTW-nummer', width: 15, value: (c) => c.vatNumber },
  { name: 'E-mail', width: 28, value: (c) => c.email },
  { name: 'Telefoon', width: 16, value: (c) => c.phone },
  { name: 'Straat + nr', width: 26, value: (c) => c.street },
  { name: 'Postcode', width: 10, value: (c) => c.postalCode },
  { name: 'Gemeente', width: 18, value: (c) => c.city },
  { name: 'Taal', width: 12, value: (c) => LANGUAGE_LABELS[c.language] || c.language },
  { name: 'Aantal offertes', width: 13, value: (c) => Number(c.quoteCount) || 0, sum: true },
  { name: 'Aanvaard', width: 11, value: (c) => Number(c.acceptedCount) || 0, sum: true },
  { name: 'Laatste offerte', width: 14, value: (c) => toDate(c.lastQuoteAt), numFmt: 'dd/mm/yyyy' },
  { name: 'Toegevoegd op', width: 14, value: (c) => toDate(c.createdAt), numFmt: 'dd/mm/yyyy' },
  { name: 'Toegevoegd door', width: 20, value: (c) => c.createdByName },
  { name: 'Notities', width: 40, value: (c) => c.notes },
];

export async function buildCustomersWorkbook(customers) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Geely Sales & Quote Hub';
  workbook.created = new Date();

  const ws = workbook.addWorksheet('Klanten', { views: [{ state: 'frozen', ySplit: 1, xSplit: 1 }] });
  COLUMNS.forEach((c, i) => { ws.getColumn(i + 1).width = c.width; });
  ws.addTable({
    name: 'Klanten',
    ref: 'A1',
    headerRow: true,
    totalsRow: true,
    style: { theme: 'TableStyleMedium2', showRowStripes: true },
    columns: COLUMNS.map((c, i) => ({
      name: c.name,
      filterButton: true,
      ...(i === 0 ? { totalsRowLabel: 'Totaal' } : {}),
      ...(c.sum ? { totalsRowFunction: 'sum' } : i === 2 ? { totalsRowFunction: 'count' } : {}),
    })),
    rows: customers.length
      ? customers.map((customer) => COLUMNS.map((c) => c.value(customer) ?? ''))
      : [COLUMNS.map(() => '')],
  });
  COLUMNS.forEach((c, i) => {
    if (c.numFmt) ws.getColumn(i + 1).numFmt = c.numFmt;
  });
  ws.getColumn(COLUMNS.length).alignment = { wrapText: true, vertical: 'top' };
  ws.getRow(1).height = 30;
  ws.getRow(1).alignment = { vertical: 'middle', wrapText: true };

  return workbook.xlsx.writeBuffer();
}
