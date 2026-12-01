import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { getTechnicalSpecs } from './technicalSpecs.js';

const driveRow = (specs) => Object.values(specs).flat().find((row) => row.label === 'Aandrijving' || row.label === 'Type de traction').value;

describe('getTechnicalSpecs drive', () => {
  test('keeps the price list wording when the trim drive agrees with it', () => {
    assert.equal(driveRow(getTechnicalSpecs('Monjaro EM-i', 'ULTRA', 'nl', 'AWD')), 'e-AWD');
    assert.equal(driveRow(getTechnicalSpecs('Monjaro EM-i', 'PRO', 'nl', 'FWD')), 'Voorwielaandrijving');
    assert.equal(driveRow(getTechnicalSpecs('Geely E2', 'PRO', 'nl', 'RWD')), 'Achterwielaandrijving');
  });

  test('follows the trim drive when it differs, e.g. a later Starray AWD trim', () => {
    assert.equal(driveRow(getTechnicalSpecs('Starray EM-i', 'MAX+', 'nl', 'AWD')), 'Vierwielaandrijving (AWD)');
    assert.equal(driveRow(getTechnicalSpecs('Starray EM-i', 'MAX+', 'fr', 'AWD')), 'Transmission intégrale (AWD)');
    assert.equal(driveRow(getTechnicalSpecs('Starray EM-i', 'MAX+', 'nl', null)), 'Voorwielaandrijving');
  });
});
