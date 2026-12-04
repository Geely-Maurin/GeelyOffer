// Pricing calculation utilities for Belgium (21% VAT)
const VAT_RATE = 0.21;
const DISCOUNT_TYPES = ['percentage', 'fixed', 'net'];

// Extra discount for a car on Geely's exception list ("auto's op uitzonderingslijst",
// marked purple), incl. BTW. It comes on top of whatever discount the rep entered.
export const EXCEPTION_LIST_DISCOUNT = 500;

// Whether the paars support comes off the customer's price. With "Geen actie" the rep only
// types a nettoprijs, and a ticked paars box must not change it: Geely's €500 then only
// shows on the berekeningsblad, as support to the dealer. Mirrored in
// frontend/src/utils/constants.js.
export function exceptionListLowersPrice(dealType, exceptionList) {
  return !!exceptionList && (dealType || 'none') !== 'none';
}

// 'fixed' and 'net' both hold a euro amount (stored in quotes.discountEuro), 'percentage'
// a percentage (quotes.discountPercentage).
export function isEuroDiscount(discountType) {
  return discountType === 'fixed' || discountType === 'net';
}

// The discountValue a stored quote row was priced with.
export function storedDiscountValue(quote) {
  const type = quote.discountType || 'percentage';
  return (isEuroDiscount(type) ? quote.discountEuro : quote.discountPercentage) || 0;
}

// Returns an error message if the inputs are unsafe to price, or null if they're valid.
export function validatePricingInputs(basePrice, accessoriesPrice, discountType, discountValue) {
  if (!Number.isFinite(basePrice) || basePrice < 0) {
    return 'basePrice must be a non-negative number';
  }
  if (!Number.isFinite(accessoriesPrice) || accessoriesPrice < 0) {
    return 'accessoriesPrice must be a non-negative number';
  }
  if (!DISCOUNT_TYPES.includes(discountType)) {
    return 'discountType must be "percentage", "fixed" or "net"';
  }
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    return 'discountValue must be a non-negative number';
  }
  if (discountType === 'percentage' && discountValue > 100) {
    return 'discountValue must be between 0 and 100 for a percentage discount';
  }
  return null;
}

// basePrice and accessoriesPrice are Belgian consumer prices (adviesprijzen) as published by
// Geely, which are already VAT-inclusive — so the excl-VAT amount is derived by dividing back
// out the VAT rate, not by adding VAT on top of it.
//
// discountType is either 'percentage' (discountValue is 0-100) or 'fixed' (discountValue is a
// flat euro amount, e.g. a campaign discount) — a fixed discount is capped at the pre-discount
// discountable amount so a quote can never go negative — or 'net' (nettoprijs: discountValue
// is the end price incl. BTW the rep agreed on; the discount is whatever gets the total
// there, 0 when no net price is entered). A net price below what can be reached (the
// non-discountable items are never discounted) or above the undiscounted price lands on
// the nearest reachable total instead.
//
// nonDiscountableAccessoriesPrice is the portion of accessoriesPrice that's excluded from
// the discount — a mandatory fee (e.g. the delivery pack) or a "true accessory" bolted on
// separately (e.g. a towing hook), as opposed to a negotiable configuration choice (paint,
// upholstery). It's still included in subtotalBeforeDiscount and the final total like
// everything else, just not in what the discount percentage/amount is calculated against —
// matching how the dealership's other quoting tool treats these: a discount reduces the
// vehicle price and its configuration options, never a flat fee or bolt-on accessory.
//
// exceptionList (auto op uitzonderingslijst, paars) adds EXCEPTION_LIST_DISCOUNT on top of
// the discount above — for a net price too, so the total ends that much below it. It
// shares the discountable-amount cap, so the combined discount never exceeds it.
// discountAmount is the combined figure; exceptionListDiscount the part of it that came
// from the exception list.
//
// Every figure is rounded to whole cents *before* it feeds the next step, so the printed
// ladder always adds up exactly: subtotalBeforeDiscount - discountAmount = total, and
// subtotal (excl. BTW) + vat = total. Rounding only at the end could leave a one-cent gap
// between the lines a customer sees on the offer.
export function calculatePricing(basePrice, accessoriesPrice = 0, discountType = 'percentage', discountValue = 0, nonDiscountableAccessoriesPrice = 0, exceptionList = false) {
  const subtotalBeforeDiscount = roundCents(basePrice + accessoriesPrice); // incl. BTW
  const discountableAmount = Math.max(0, roundCents(subtotalBeforeDiscount - nonDiscountableAccessoriesPrice));
  let discountAmount;
  if (discountType === 'fixed') discountAmount = Math.min(discountValue, discountableAmount);
  else if (discountType === 'net') discountAmount = discountValue > 0 ? Math.min(Math.max(0, subtotalBeforeDiscount - discountValue), discountableAmount) : 0;
  else discountAmount = (discountableAmount * discountValue) / 100;
  discountAmount = roundCents(discountAmount);
  const exceptionListDiscount = exceptionList
    ? roundCents(Math.max(0, Math.min(EXCEPTION_LIST_DISCOUNT, discountableAmount - discountAmount)))
    : 0;
  discountAmount = roundCents(discountAmount + exceptionListDiscount);
  const totalInclVat = roundCents(subtotalBeforeDiscount - discountAmount);
  const totalExclVat = roundCents(totalInclVat / (1 + VAT_RATE));
  const vat = roundCents(totalInclVat - totalExclVat);

  return {
    basePrice: roundCents(basePrice),
    accessoriesPrice: roundCents(accessoriesPrice),
    subtotalBeforeDiscount,
    discountType,
    discountValue,
    discountAmount,
    exceptionList: !!exceptionList,
    exceptionListDiscount,
    subtotal: totalExclVat, // total excl. BTW, after discount
    vat,
    vatRate: VAT_RATE,
    total: totalInclVat // total incl. BTW, after discount
  };
}

// Rounds a euro amount to whole cents, half away from zero. Goes through the decimal
// exponent notation rather than x * 100 so binary float artefacts (1.005 * 100 =
// 100.49999...) don't round the wrong way.
export function roundCents(amount) {
  if (!Number.isFinite(amount)) return amount;
  const sign = amount < 0 ? -1 : 1;
  const abs = String(Math.abs(amount));
  // Tiny/huge values already print in exponent form, where the string trick doesn't apply.
  if (abs.includes('e')) return sign * Math.round(Math.abs(amount) * 100) / 100 || 0;
  return sign * Number(Math.round(Number(`${abs}e2`)) + 'e-2') || 0;
}

export function getDiscountTier(quantity) {
  if (quantity >= 10) return 15;
  if (quantity >= 5) return 10;
  if (quantity >= 3) return 5;
  return 0;
}

export function formatPrice(price) {
  return new Intl.NumberFormat('nl-BE', {
    style: 'currency',
    currency: 'EUR'
  }).format(price);
}
