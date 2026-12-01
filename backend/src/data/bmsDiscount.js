// BMS-korting per trim, excl. BTW, from Geely's "BMS Action overview" (Belux, terms in
// bulletin BL_2026_022), row "BMS-Discount without VAT". Stored per trim in
// vehicles.bmsDiscount and editable in Beheer → Voertuigen, since these actions change;
// these figures only fill in trims that have none yet. The rep can apply it to an offer
// with one click (frontend DiscountInputs), or type their own discount instead.
// Each figure is a round amount incl. BTW (e.g. 2.066,12 × 1,21 = 2.500,00).
const BMS_DISCOUNT_EXCL_VAT = {
  'Geely E2': { PRO: 2066.12, MAX: 2479.34, ULTRA: 2479.34 },
  'Geely E5': { PRO: 5371.90, 'PRO+': 5214.88, 'MAX+': 5388.43 },
  'Starray EM-i': { PRO: 4049.59, 'PRO+': 4223.14, 'MAX+': 4396.69, ULTRA: 4570.25 },
  'Monjaro EM-i': { PRO: 3966.94, MAX: 4140.49, 'PRO+': 4314.05, ULTRA: 4487.60 },
};

export function defaultBmsDiscount(name, model) {
  return BMS_DISCOUNT_EXCL_VAT[name]?.[String(model).trim().toUpperCase()] ?? null;
}
