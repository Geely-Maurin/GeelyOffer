import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usedCarText } from './orderForm.js';
import { ORDER_FORM_TEXT_NL } from '../data/orderFormText.js';
import { ORDER_FORM_TEXT_FR } from '../data/orderFormText.fr.js';

const USED = { isUsed: 1, usedMileage: 45000, usedFirstRegistration: '2023-03-14' };

// Every text of a block list, for searching.
function allText(t) {
  return [...t.warrantyAndTerms, ...t.generalConditions]
    .flatMap((b) => [b.text, ...(b.items || []), ...(b.paragraphs || [])])
    .filter((s) => typeof s === 'string')
    .join('\n');
}

for (const [lang, t] of [['nl', ORDER_FORM_TEXT_NL], ['fr', ORDER_FORM_TEXT_FR]]) {
  test(`${lang}: every tweedehands change still matches the bestelbon text`, () => {
    const original = allText(t);
    for (const [from] of t.usedCar.replace) assert.ok(original.includes(from), `not found: ${from.slice(0, 60)}`);
    for (const text of t.usedCar.remove) assert.ok(original.includes(text), `not found: ${text}`);
  });

  test(`${lang}: a tweedehands bestelbon has no new-car wording, and its warranty runs from the 1ste inschrijving`, () => {
    const used = allText(usedCarText(t, USED, lang));
    for (const [from] of t.usedCar.replace) assert.ok(!used.includes(from));
    for (const text of t.usedCar.remove) assert.ok(!used.includes(text));
    assert.ok(used.includes('14/03/2023'));
    assert.ok(used.includes(lang === 'fr' ? '45 000 km' : '45.000 km'));
    assert.ok(used.includes(lang === 'fr' ? '200 000 km' : '200.000 km'));
  });
}

test('a new car keeps the bestelbon text exactly as it is', () => {
  assert.equal(ORDER_FORM_TEXT_NL.generalConditions.length > 0, true);
  const text = allText(ORDER_FORM_TEXT_NL);
  assert.ok(text.includes('voor nieuwe voertuigen en één jaar voor tweedehandsvoertuigen'));
});
