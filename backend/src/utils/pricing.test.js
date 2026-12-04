import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculatePricing, validatePricingInputs, getDiscountTier, roundCents, exceptionListLowersPrice } from './pricing.js';

describe('calculatePricing', () => {
  test('no accessories, no discount: excl/incl VAT are correctly derived from the VAT-inclusive base price', () => {
    // Regression test for the VAT double-counting bug: basePrice is already VAT-inclusive
    // (it's Geely's published adviesprijs), so it must come back unchanged as `total`.
    const result = calculatePricing(36490, 0, 'percentage', 0);
    assert.equal(result.total, 36490);
    assert.equal(result.subtotal, 30157.02); // matches the official Geely price list's netto figure
    assert.equal(result.vat, 6332.98);
    assert.equal(Math.round((result.subtotal + result.vat) * 100) / 100, result.total);
  });

  test('accessories are added to the VAT-inclusive base before splitting out VAT', () => {
    const result = calculatePricing(37490, 650, 'percentage', 0);
    assert.equal(result.subtotalBeforeDiscount, 38140);
    assert.equal(result.total, 38140);
  });

  test('discount is applied to the VAT-inclusive subtotal, then VAT is re-derived from the discounted total', () => {
    const result = calculatePricing(37490, 650, 'percentage', 10);
    assert.equal(result.discountAmount, 3814); // 10% of 38140
    assert.equal(result.total, 34326); // 38140 - 3814
    assert.equal(result.subtotal, 28368.6); // 34326 / 1.21
    assert.equal(result.vat, 5957.4);
  });

  test('0% discount leaves totals unchanged', () => {
    const result = calculatePricing(10000, 0, 'percentage', 0);
    assert.equal(result.discountAmount, 0);
    assert.equal(result.total, 10000);
  });

  test('100% discount zeroes out the total', () => {
    const result = calculatePricing(10000, 0, 'percentage', 100);
    assert.equal(result.total, 0);
    assert.equal(result.subtotal, 0);
    assert.equal(result.vat, 0);
  });

  test('rounds every monetary field to 2 decimals', () => {
    const result = calculatePricing(33490, 500, 'percentage', 8);
    for (const key of ['basePrice', 'accessoriesPrice', 'subtotalBeforeDiscount', 'discountAmount', 'subtotal', 'vat', 'total']) {
      const value = result[key];
      assert.equal(Math.round(value * 100) / 100, value, `${key} should already be rounded to 2 decimals`);
    }
  });

  test('a fixed euro discount is capped at the discountable amount, not the full subtotal, when a mandatory fee is present', () => {
    const result = calculatePricing(1000, 0, 'fixed', 5000, 949);
    // Discountable amount is only 1000 - 949 = 51, so the discount can't exceed that,
    // even though the full subtotal (1000) would otherwise "afford" more.
    assert.equal(result.discountAmount, 51);
    assert.equal(result.total, 949);
  });

  describe('non-discountable accessories (mandatory fees, or standalone add-ons like a towing hook) are excluded from the discount base', () => {
    test('regression test for the real E5 PRO+ discrepancy this was reported against', () => {
      // Geely E5 PRO+ (38490) + one paint option (650) + mandatory delivery pack (949),
      // 13% discount — matches the dealership's other quoting tool: (38490 + 650) * 0.87 + 949.
      const result = calculatePricing(38490, 1599, 'percentage', 13, 949);
      assert.equal(result.discountAmount, 5088.2); // 13% of (38490 + 650), not of (38490 + 1599)
      assert.equal(result.total, 35000.8);
    });

    test('an optional (non-mandatory) but non-discountable accessory, like a towing hook, is excluded the same way', () => {
      // Geely E5 PRO+ (38490) + a towing hook (954.68, optional but never discounted) +
      // a paint option (650, discountable), 13% discount.
      const result = calculatePricing(38490, 1604.68, 'percentage', 13, 954.68);
      assert.equal(result.discountAmount, 5088.2); // 13% of (38490 + 650), the towing hook is untouched
      assert.equal(result.total, 35006.48);
    });

    test('with no non-discountable portion, behaves exactly as before (discount applies to everything)', () => {
      const result = calculatePricing(37490, 650, 'percentage', 10, 0);
      assert.equal(result.discountAmount, 3814);
      assert.equal(result.total, 34326);
    });
  });
});

describe('validatePricingInputs', () => {
  test('accepts valid inputs', () => {
    assert.equal(validatePricingInputs(30000, 500, 'percentage', 10), null);
  });

  test('rejects a negative basePrice', () => {
    assert.match(validatePricingInputs(-1, 0, 'percentage', 0), /basePrice/);
  });

  test('rejects a negative accessoriesPrice', () => {
    assert.match(validatePricingInputs(30000, -1, 'percentage', 0), /accessoriesPrice/);
  });

  test('rejects a discount above 100', () => {
    assert.match(validatePricingInputs(30000, 0, 'percentage', 150), /discountValue/);
  });

  test('rejects a negative discount', () => {
    assert.match(validatePricingInputs(30000, 0, 'percentage', -10), /discountValue/);
  });

  test('rejects non-finite numbers', () => {
    assert.match(validatePricingInputs(NaN, 0, 'percentage', 0), /basePrice/);
    assert.match(validatePricingInputs(30000, Infinity, 'percentage', 0), /accessoriesPrice/);
  });
});

describe('getDiscountTier', () => {
  test('below 3 units: no discount', () => {
    assert.equal(getDiscountTier(0), 0);
    assert.equal(getDiscountTier(2), 0);
  });

  test('3-4 units: 5%', () => {
    assert.equal(getDiscountTier(3), 5);
    assert.equal(getDiscountTier(4), 5);
  });

  test('5-9 units: 10%', () => {
    assert.equal(getDiscountTier(5), 10);
    assert.equal(getDiscountTier(9), 10);
  });

  test('10+ units: 15%', () => {
    assert.equal(getDiscountTier(10), 15);
    assert.equal(getDiscountTier(100), 15);
  });
});

describe('cent-exact totals and excl./incl. BTW discount entry', () => {
  test('the printed ladder always adds up to the cent', () => {
    for (let i = 0; i < 5000; i++) {
      const base = Math.round(Math.random() * 6000000) / 100;
      const acc = Math.round(Math.random() * 500000) / 100;
      const nonDisc = Math.round(Math.random() * acc * 100) / 100;
      const pct = Math.round(Math.random() * 200) / 10;
      const fixed = Math.round(Math.random() * 1000000) / 100;
      for (const [type, value] of [['percentage', pct], ['fixed', fixed]]) {
        const p = calculatePricing(base, acc, type, value, nonDisc);
        assert.equal(roundCents(p.subtotalBeforeDiscount - p.discountAmount), p.total);
        assert.equal(roundCents(p.subtotal + p.vat), p.total);
      }
    }
  });

  test('a discount typed excl. BTW round-trips back to the same excl. figure', () => {
    // Mirrors frontend DiscountInputs: incl = round(excl * 1.21), shown excl = round(incl / 1.21)
    for (let cents = 0; cents <= 2000000; cents += 7) {
      const excl = cents / 100;
      const incl = roundCents(excl * 1.21);
      assert.equal(roundCents(incl / 1.21), excl, `excl ${excl}`);
    }
  });

  test('roundCents handles float artefacts', () => {
    assert.equal(roundCents(1.005), 1.01);
    assert.equal(roundCents(1210.0121), 1210.01);
    assert.equal(roundCents(-0.001), 0);
  });
});

describe('nettoprijs (discountType "net")', () => {
  test('the end price is exactly what the rep typed, and the discount follows from it', () => {
    // Monjaro EM-i ULTRA €46.490 + €1.000 options (of which €500 not discountable).
    const p = calculatePricing(46490, 1000, 'net', 44000, 500);
    assert.equal(p.total, 44000);
    assert.equal(p.discountAmount, 3490);
    assert.equal(roundCents(p.subtotal + p.vat), 44000);
  });

  test('a net price typed excl. BTW comes back as the same excl. figure', () => {
    const p = calculatePricing(46490, 0, 'net', roundCents(36000 * 1.21));
    assert.equal(p.subtotal, 36000);
  });

  test('an unreachable net price lands on the nearest possible total', () => {
    // Can't go below the non-discountable €500.
    assert.equal(calculatePricing(46490, 500, 'net', 100, 500).total, 500);
    // Above the list price there is no discount (never a surcharge).
    assert.equal(calculatePricing(46490, 0, 'net', 50000).total, 46490);
    // No net price entered yet: no discount.
    assert.equal(calculatePricing(46490, 0, 'net', 0).total, 46490);
  });

  test('"net" is an accepted discount type', () => {
    assert.equal(validatePricingInputs(46490, 0, 'net', 44000), null);
    assert.notEqual(validatePricingInputs(46490, 0, 'net', -1), null);
  });
});

describe('auto op uitzonderingslijst (exceptionList)', () => {
  test('adds €500 incl. BTW on top of a fixed or percentage discount', () => {
    const fixed = calculatePricing(46490, 0, 'fixed', 1000, 0, true);
    assert.equal(fixed.discountAmount, 1500);
    assert.equal(fixed.exceptionListDiscount, 500);
    assert.equal(fixed.total, 44990);
    const pct = calculatePricing(40000, 0, 'percentage', 10, 0, true);
    assert.equal(pct.discountAmount, 4500);
    assert.equal(pct.total, 35500);
  });

  test('applies with no other discount, and lowers a net price by €500', () => {
    assert.equal(calculatePricing(46490, 0, 'fixed', 0, 0, true).total, 45990);
    assert.equal(calculatePricing(46490, 0, 'net', 44000, 0, true).total, 43500);
  });

  test('off by default, and capped at the discountable amount', () => {
    const p = calculatePricing(46490, 0, 'fixed', 1000);
    assert.equal(p.exceptionListDiscount, 0);
    assert.equal(p.discountAmount, 1000);
    const capped = calculatePricing(1000, 500, 'fixed', 800, 500, true);
    assert.equal(capped.exceptionListDiscount, 200);
    assert.equal(capped.total, 500);
  });

  test('with "Geen actie" it never comes off the nettoprijs, only with a type verkoop', () => {
    assert.equal(exceptionListLowersPrice('none', true), false);
    assert.equal(exceptionListLowersPrice(undefined, true), false);
    assert.equal(exceptionListLowersPrice('bms', true), true);
    assert.equal(exceptionListLowersPrice('bms', false), false);
  });
});
