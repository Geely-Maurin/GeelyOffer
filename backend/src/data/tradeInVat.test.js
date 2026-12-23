import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { tradeInValuesFromEntry, tradeInAmounts, resolveTradeInVat, validateTradeInVat } from './tradeInVat.js';

describe('inruilwagen BTW-regime', () => {
  test('a BTW-wagen entered incl. BTW gets its excl. amount at 21%, and the 50% tolerance figure', () => {
    assert.deepEqual(tradeInValuesFromEntry('btw', 'incl', 5000), { tradeInValue: 5000, tradeInValueExclVat: 4132.23 });
    const amounts = tradeInAmounts({ tradeInEnabled: 1, tradeInValue: 5000, tradeInValueExclVat: 4132.23, tradeInVatType: 'btw', tradeInPriceBasis: 'incl' });
    assert.equal(amounts.excl, 4132.23);
    assert.equal(amounts.vat, 867.77);
    assert.equal(amounts.inclHalfVat, 4566.12);
  });

  test('a BTW-wagen entered excl. BTW gets its incl. amount at 21%, and the 50% figure from that excl. amount', () => {
    assert.deepEqual(tradeInValuesFromEntry('btw', 'excl', 4000), { tradeInValue: 4840, tradeInValueExclVat: 4000 });
    assert.equal(tradeInAmounts({ tradeInEnabled: 1, tradeInValue: 4840, tradeInValueExclVat: 4000, tradeInVatType: 'btw', tradeInPriceBasis: 'excl' }).inclHalfVat, 4420);
  });

  test('a margewagen is always incl. BTW, with no excl. amount', () => {
    assert.deepEqual(tradeInValuesFromEntry('marge', 'excl', 5000), { tradeInValue: 5000, tradeInValueExclVat: null });
    assert.deepEqual(tradeInAmounts({ tradeInEnabled: 1, tradeInValue: 5000, tradeInVatType: 'marge' }), { vatType: 'marge', incl: 5000, excl: null, vat: null, inclHalfVat: null });
  });

  test('no trade-in amount, no figures; an older quote without a regime shows incl. only', () => {
    assert.equal(tradeInAmounts({ tradeInEnabled: 0, tradeInValue: 5000 }), null);
    assert.equal(tradeInAmounts({ tradeInEnabled: 1, tradeInValue: 0 }), null);
    assert.equal(tradeInAmounts({ tradeInEnabled: 1, tradeInValue: 5000, tradeInVatType: null }).vatType, null);
  });

  test('the server recalculates the other amount whatever the client sends, and keeps the saved regime', () => {
    assert.deepEqual(
      resolveTradeInVat({ tradeInVatType: 'btw', tradeInPriceBasis: 'excl', tradeInValueExclVat: 4000, tradeInValue: 1 }),
      { tradeInVatType: 'btw', tradeInPriceBasis: 'excl', tradeInValue: 4840, tradeInValueExclVat: 4000 }
    );
    assert.deepEqual(
      resolveTradeInVat({ tradeInValue: 6050 }, { tradeInVatType: 'btw', tradeInPriceBasis: 'incl' }),
      { tradeInVatType: 'btw', tradeInPriceBasis: 'incl', tradeInValue: 6050, tradeInValueExclVat: 5000 }
    );
    assert.equal(validateTradeInVat({ tradeInVatType: 'other' }), 'tradeInVatType must be "marge" or "btw"');
    assert.equal(validateTradeInVat({ tradeInVatType: 'btw', tradeInPriceBasis: 'excl', tradeInValueExclVat: 10 }), null);
  });
});
