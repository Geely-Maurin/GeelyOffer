// Mirrors backend/src/data/tradeInVat.js — keep the two in step. tradeInValue is always
// the amount incl. BTW (what comes off for the Saldo); tradeInValueExclVat is only set for
// a BTW-wagen. A margewagen's price is always incl. BTW (margeregeling).
export const TRADE_IN_VAT_RATE = 0.21

const round2 = (n) => Math.round(n * 100) / 100

// The incl./excl. pair for what the rep entered.
export function tradeInValuesFromEntry(vatType, priceBasis, amount) {
  const entered = Number(amount) || 0
  if (vatType !== 'btw') return { tradeInValue: entered, tradeInValueExclVat: null }
  if (priceBasis === 'excl') return { tradeInValue: round2(entered * (1 + TRADE_IN_VAT_RATE)), tradeInValueExclVat: entered }
  return { tradeInValue: entered, tradeInValueExclVat: round2(entered / (1 + TRADE_IN_VAT_RATE)) }
}

// The amount the rep typed, as shown in the price field.
export function enteredTradeInAmount(tradeIn) {
  return tradeIn.tradeInVatType === 'btw' && tradeIn.tradeInPriceBasis === 'excl'
    ? tradeIn.tradeInValueExclVat
    : tradeIn.tradeInValue
}

// True when a trade-in amount is filled in but Margewagen / BTW-wagen isn't picked yet.
export function tradeInVatTypeMissing(tradeIn) {
  return !!tradeIn.tradeInEnabled && tradeIn.tradeInValue > 0 && !tradeIn.tradeInVatType
}

export const TRADE_IN_DEFAULTS = {
  tradeInVatType: '',
  tradeInPriceBasis: 'incl',
  tradeInValueExclVat: null,
}
