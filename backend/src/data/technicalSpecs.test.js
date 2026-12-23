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

describe('getTechnicalSpecs Starray EM-i ULTRA', () => {
  const rows = (specs) => Object.values(specs).flat();
  const value = (specs, label) => rows(specs).find((row) => row.label === label)?.value;

  test('shows its own power, consumption and CO2, and AWD', () => {
    const specs = getTechnicalSpecs('Starray EM-i', 'ULTRA', 'nl', 'AWD');
    assert.equal(value(specs, 'Systeemvermogen'), '306 pk · 220 kW');
    assert.equal(value(specs, 'Brandstofverbruik'), '1,7 L/100 km');
    assert.equal(value(specs, 'CO₂-uitstoot'), '38 g/km');
    assert.equal(driveRow(specs), 'Vierwielaandrijving (AWD)');
  });

  test('leaves out the figures the price list does not give, in both languages', () => {
    for (const lang of ['nl', 'fr']) {
      const specs = getTechnicalSpecs('Starray EM-i', 'ULTRA', lang, 'AWD');
      assert.ok(rows(specs).every((row) => row.value != null && row.value !== ''), lang);
    }
    assert.equal(value(getTechnicalSpecs('Starray EM-i', 'ULTRA'), 'Leeggewicht'), undefined);
    assert.equal(value(getTechnicalSpecs('Starray EM-i', 'MAX+'), 'Leeggewicht'), '1.790 kg');
  });
});
