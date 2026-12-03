import { test } from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { buildQuotesWorkbook, totalsBy, quoteRecord } from './quotesWorkbook.js';

const quote = (overrides) => ({
  id: 'abcdef12-0000', sequenceNumber: 1, isShowroom: 0, status: 'sent', createdAt: '2026-11-05 10:00:00',
  createdByName: 'An', branchName: 'Gent', configuration: JSON.stringify({ vehicleName: 'Geely E5', vehicleModel: 'PRO' }),
  customerName: 'Klant', subtotal: 1000, vatAmount: 210, totalPrice: 1210, discountAmount: 0, dealType: 'bms',
  ...overrides,
});

const QUOTES = [
  quote({ sequenceNumber: 1, status: 'accepted' }),
  quote({ sequenceNumber: 2, createdByName: 'Bert', branchName: 'Brugge', configuration: JSON.stringify({ vehicleName: 'Geely E2', vehicleModel: 'ULTRA' }) }),
  quote({ sequenceNumber: 3, status: 'accepted', createdAt: '2026-12-01 09:00:00', subtotal: 3000 }),
];

test('totals per verkoper count offers, accepted ones and their value', () => {
  const perSeller = totalsBy(QUOTES.map(quoteRecord), 'salesperson');
  const an = perSeller.find((g) => g.key === 'An');
  assert.deepEqual({ ...an }, { key: 'An', count: 2, accepted: 2, value: 4000, acceptedValue: 4000 });
  assert.equal(perSeller.find((g) => g.key === 'Bert').accepted, 0);
});

test('the workbook has a filterable offers table and a totals tab', async () => {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await buildQuotesWorkbook(QUOTES, new Date('2026-12-03T12:00:00Z')));
  assert.deepEqual(workbook.worksheets.map((ws) => ws.name), ['Offertes', 'Totalen']);

  const offers = workbook.getWorksheet('Offertes');
  const headers = offers.getRow(1).values.slice(1);
  ['Offertenummer', 'Verkoper', 'Vestiging', 'Model'].forEach((h) => assert.ok(headers.includes(h), h));
  assert.equal(offers.getCell('A2').value, 'OFF-0001');
  assert.ok(offers.getCell('B2').value instanceof Date);
  assert.equal(offers.getCell(`A${QUOTES.length + 2}`).value, 'Totaal');

  const totals = workbook.getWorksheet('Totalen');
  const labels = [];
  totals.eachRow((row) => labels.push(row.getCell(1).value));
  ['Per verkoper', 'Per vestiging', 'Per model', 'Per status', 'Per maand', 'december 2026', 'november 2026', 'Brugge', 'Geely E2']
    .forEach((l) => assert.ok(labels.includes(l), l));
  // Newest month first
  assert.ok(labels.indexOf('december 2026') < labels.indexOf('november 2026'));
});
