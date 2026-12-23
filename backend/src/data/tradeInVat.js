// BTW-regime of an inruilwagen (overname), shared by the offer PDF (routes/pdf.js), the
// bestelbon (routes/orderForm.js) and the quote routes. Mirrored in
// frontend/src/utils/tradeInVat.js.
//
// - 'marge' (margewagen): the price is always incl. BTW, under the margeregeling; no BTW is
//   stated separately, so there is no excl.-BTW amount.
// - 'btw' (BTW-wagen): 21% BTW on the full maatstaf van heffing. The rep enters the price
//   incl. or excl. BTW (tradeInPriceBasis) and the other one is calculated.
// - null: a quote from before the regime could be picked; shown like before, incl. BTW only.
//
// quotes.tradeInValue is always the amount incl. BTW: it is what comes off the total to give
// the Saldo. quotes.tradeInValueExclVat is only set for a BTW-wagen.

export const TRADE_IN_VAT_RATE = 0.21;
export const TRADE_IN_VAT_TYPES = ['marge', 'btw'];
export const TRADE_IN_PRICE_BASES = ['incl', 'excl'];

const round2 = (n) => Math.round(n * 100) / 100;

// The incl./excl. pair for what the rep entered. Returns { tradeInValue, tradeInValueExclVat }.
export function tradeInValuesFromEntry(vatType, priceBasis, amount) {
  const entered = Number(amount) || 0;
  if (vatType !== 'btw') return { tradeInValue: entered, tradeInValueExclVat: null };
  if (priceBasis === 'excl') return { tradeInValue: round2(entered * (1 + TRADE_IN_VAT_RATE)), tradeInValueExclVat: entered };
  return { tradeInValue: entered, tradeInValueExclVat: round2(entered / (1 + TRADE_IN_VAT_RATE)) };
}

// The figures shown on the offer and the bestelbon, or null without a trade-in amount.
// inclHalfVat: the overnamebedrag with 21% BTW on 50% of the maatstaf van heffing (the BTW
// tolerance for a professional who could recover at most half the BTW), e.g. 5.000,00 incl.
// → 4.132,23 excl. → 4.566,12.
export function tradeInAmounts(quote) {
  if (!quote?.tradeInEnabled || !(quote.tradeInValue > 0)) return null;
  const vatType = TRADE_IN_VAT_TYPES.includes(quote.tradeInVatType) ? quote.tradeInVatType : null;
  const incl = quote.tradeInValue;
  if (vatType !== 'btw') return { vatType, incl, excl: null, vat: null, inclHalfVat: null };
  const excl = quote.tradeInValueExclVat > 0 ? quote.tradeInValueExclVat : round2(incl / (1 + TRADE_IN_VAT_RATE));
  // From the unrounded maatstaf when the price was entered incl. BTW, so 5.000,00 gives
  // 4.566,12 (not 4.566,11 from the rounded 4.132,23).
  const base = quote.tradeInPriceBasis === 'excl' && quote.tradeInValueExclVat > 0 ? quote.tradeInValueExclVat : incl / (1 + TRADE_IN_VAT_RATE);
  return { vatType, incl, excl, vat: round2(incl - excl), inclHalfVat: round2(base * (1 + TRADE_IN_VAT_RATE / 2)) };
}

// Checks what a create/update request sends for the regime. Returns an error message or null.
export function validateTradeInVat({ tradeInVatType, tradeInPriceBasis, tradeInValueExclVat }) {
  if (tradeInVatType != null && tradeInVatType !== '' && !TRADE_IN_VAT_TYPES.includes(tradeInVatType)) {
    return 'tradeInVatType must be "marge" or "btw"';
  }
  if (tradeInPriceBasis != null && tradeInPriceBasis !== '' && !TRADE_IN_PRICE_BASES.includes(tradeInPriceBasis)) {
    return 'tradeInPriceBasis must be "incl" or "excl"';
  }
  if (tradeInValueExclVat != null && tradeInValueExclVat !== '' && (!Number.isFinite(Number(tradeInValueExclVat)) || Number(tradeInValueExclVat) < 0)) {
    return 'tradeInValueExclVat must be a non-negative number';
  }
  return null;
}

// The columns to store for a trade-in, from the request (falling back to the saved quote on
// an update). The amount entered is the excl. one when a BTW-wagen was entered excl. BTW,
// otherwise tradeInValue; the other amount is always recalculated here, so the two can't
// disagree whatever the client sends.
export function resolveTradeInVat(body, saved = {}) {
  const pick = (key) => (body[key] !== undefined ? body[key] : saved[key]);
  const vatType = TRADE_IN_VAT_TYPES.includes(pick('tradeInVatType')) ? pick('tradeInVatType') : null;
  const priceBasis = vatType === 'btw' ? (pick('tradeInPriceBasis') === 'excl' ? 'excl' : 'incl') : null;
  const entered = priceBasis === 'excl' ? pick('tradeInValueExclVat') : pick('tradeInValue');
  const { tradeInValue, tradeInValueExclVat } = tradeInValuesFromEntry(vatType, priceBasis, entered);
  return { tradeInVatType: vatType, tradeInPriceBasis: priceBasis, tradeInValue, tradeInValueExclVat };
}

// The legal wording, as supplied by the business for the bestelbon. (1) and (2) refer to the footnotes; the
// margeregeling has no excl.-BTW amount, so a margewagen gets only the heading and the
// ownership line, without the markers, the 50% paragraph or the footnotes.
export const TRADE_IN_LEGAL = {
  nl: {
    heading: 'Inruilprijs incl. 21% BTW op volledige maatstaf van heffing of onder margeregeling',
    ownership: 'Overname door de Verkoper van het in bijlage beschreven voertuig, waarvan de Koper verklaart eigenaar te zijn zonder enig eigendomsvoorbehoud.',
    halfVat: 'In zoverre de Koper (als professioneel) zelf maar max. 50% van de BTW heeft kunnen recupereren (op de initiële aankoop van zijn overnamevoertuig), dan is het overnamebedrag incl. 21% BTW op 50% van de maatstaf van heffing (en wordt dan een BTW tolerantie toegepast).',
    saldo: 'SALDO',
    note1: '(1) Belangrijke nota voor niet-consumenten i.v.m. BTW regeling bij overname',
    note1Excl: 'Overnamebedrag excl. BTW',
    note1HalfVat: 'Overnamebedrag incl. 21% BTW op 50% van de maatstaf van heffing (BTW tolerantie toegepast)',
    note2: '(2) Het saldo kan wijzigen indien voor de overname geen 21% BTW wordt toegepast op de volledige maatstaf van heffing',
    marginScheme: 'Margeregeling',
    margeCar: 'Margewagen',
    btwCar: 'BTW-wagen',
  },
  fr: {
    heading: 'Prix de reprise TVA 21 % comprise sur la base d’imposition complète ou sous le régime de la marge',
    ownership: 'Reprise par le Vendeur du véhicule décrit en annexe, dont l’Acheteur déclare être propriétaire sans aucune réserve de propriété.',
    halfVat: 'Dans la mesure où l’Acheteur (en tant que professionnel) n’a pu récupérer lui-même que max. 50 % de la TVA (sur l’achat initial de son véhicule de reprise), le montant de reprise est TVA 21 % comprise sur 50 % de la base d’imposition (une tolérance TVA est alors appliquée).',
    saldo: 'SOLDE',
    note1: '(1) Note importante pour les non-consommateurs concernant le régime TVA de la reprise',
    note1Excl: 'Montant de reprise hors TVA',
    note1HalfVat: 'Montant de reprise TVA 21 % comprise sur 50 % de la base d’imposition (tolérance TVA appliquée)',
    note2: '(2) Le solde peut changer si, pour la reprise, la TVA de 21 % n’est pas appliquée sur la base d’imposition complète',
    marginScheme: 'Régime de la marge',
    margeCar: 'Véhicule sous régime de la marge',
    btwCar: 'Véhicule avec TVA',
  },
};

export function tradeInLegal(lang) {
  return TRADE_IN_LEGAL[lang === 'fr' ? 'fr' : 'nl'];
}
