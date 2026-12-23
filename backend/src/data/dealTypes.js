// Deal types (type verkoop) from Geely's "BMS Action overview" (Belux, terms in bulletin
// BL_2026_022). The rep picks one per offer in step 3 (Korting). It fills in the customer
// discount, and it tells the berekeningsblad (routes/calculationSheet.js) how that discount
// is split: what the dealer ships in and what can be claimed from Geely.
//
// Every percentage is of the catalogue price excl. BTW (base price + discountable options).
// The rep may still type another discount or a nettoprijs; Geely's share stays what the
// deal type says, so any difference comes out of (or adds to) the dealer's profit.
//
// Mirrored for the UI in frontend/src/utils/constants.js (DEAL_TYPES, dealTypeDiscount).

export const DEAL_TYPES = ['none', 'bms', 'fleet_1_49', 'fleet_50_99', 'fleet_100', 'leaseco', 'ayvens'];

export const DEAL_TYPE_LABELS = {
  none: 'Geen actie',
  bms: 'BMS-actie',
  fleet_1_49: 'Fleet 1-49 wagens',
  fleet_50_99: 'Fleet 50-99 wagens',
  fleet_100: 'Fleet 100+ wagens',
  leaseco: 'Leasemaatschappij (eigen inschrijving / werknemers)',
  ayvens: 'Ayvens-campagne',
};

// Fixed transport cost and the wettelijke kit (the Delivery Pack), excl. BTW, the same on
// every model.
export const TRANSPORT_COST_EXCL_VAT = 400;
export const LEGAL_KIT_EXCL_VAT = 784.30;
// Extra costs set against the wettelijke kit (fuel, number plate, ...), next to the
// transport, excl. BTW.
export const EXTRA_COSTS_EXCL_VAT = 111.25;

// discount: customer discount in % ('bms' uses the trim's BMS amount instead).
// shipIn: the dealer's part of it in % ('all' = the dealer pays the whole discount).
// A deal type missing from a model is not offered for it (grey in the overview).
const E2 = {
  marginPct: 6,
  deals: {
    bms: { shipIn: 0 },
    fleet_1_49: { discount: 9, shipIn: 2 },
    fleet_50_99: { discount: 11, shipIn: 3 },
    fleet_100: { discount: 13, shipIn: 4 },
    leaseco: { discount: 17, shipIn: 4 },
    ayvens: { discount: 3, shipIn: 'all' },
  },
};

const E5_STARRAY = {
  marginPct: 8,
  deals: {
    bms: { shipIn: 2 },
    fleet_1_49: { discount: 9, shipIn: 3 },
    fleet_50_99: { discount: 11, shipIn: 4 },
    fleet_100: { discount: 13, shipIn: 5 },
    leaseco: { discount: 17, shipIn: 5 },
    ayvens: { discount: 5, shipIn: 'all' },
  },
};

// The Monjaro EM-i fleet grid (dealer bulletin DB_BL_2026024, valid 01/12/2026 to
// 28/02/2027, terms in BL_2026_024) has exactly the E5 / Starray figures on all four trims:
// 8% margin, fleet 9 / 11 / 13% with 3 / 4 / 5% ship-in, leaseco 17% with 5%, Ayvens 5%
// fully shipped in by the dealer.
const MODEL_RULES = {
  'Geely E2': E2,
  'Geely E5': E5_STARRAY,
  'Starray EM-i': E5_STARRAY,
  'Monjaro EM-i': E5_STARRAY,
};

// A model added later in Beheer gets the usual 8% margin and no Geely action until it is
// added above.
const DEFAULT_RULES = { marginPct: 8, deals: {} };

export function modelRules(vehicleName) {
  return MODEL_RULES[vehicleName] || DEFAULT_RULES;
}

// Whether the deal type can be chosen for this trim. BMS also needs a BMS amount on the trim.
export function isDealTypeAllowed(dealType, vehicle) {
  if (dealType === 'none') return true;
  const deal = modelRules(vehicle?.name).deals[dealType];
  if (!deal) return false;
  return dealType !== 'bms' || Number(vehicle?.bmsDiscount) > 0;
}

// How the deal type splits the customer discount, for the berekeningsblad.
// catalogueExcl: base price + discountable options, excl. BTW.
// Returns percentages and amounts excl. BTW (unrounded; the sheet rounds on display).
export function dealSplit(dealType, vehicle, catalogueExcl) {
  const rules = modelRules(vehicle?.name);
  const deal = dealType !== 'none' && isDealTypeAllowed(dealType, vehicle) ? rules.deals[dealType] : null;
  if (!deal) {
    return { marginPct: rules.marginPct, discountPct: 0, bmsAmount: 0, shipInPct: 0, geelyPct: 0, geelyAmount: 0 };
  }
  if (dealType === 'bms') {
    const bmsAmount = Number(vehicle.bmsDiscount) || 0;
    const shipInAmount = (catalogueExcl * deal.shipIn) / 100;
    return { marginPct: rules.marginPct, discountPct: 0, bmsAmount, shipInPct: deal.shipIn, geelyPct: 0, geelyAmount: Math.max(0, bmsAmount - shipInAmount) };
  }
  const shipInPct = deal.shipIn === 'all' ? deal.discount : deal.shipIn;
  const geelyPct = deal.discount - shipInPct;
  return { marginPct: rules.marginPct, discountPct: deal.discount, bmsAmount: 0, shipInPct, geelyPct, geelyAmount: (catalogueExcl * geelyPct) / 100 };
}
