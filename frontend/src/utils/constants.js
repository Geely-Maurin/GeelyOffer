export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'declined']

export const STATUS_LABELS = {
  draft: 'Concept',
  sent: 'Verzonden',
  accepted: 'Geaccepteerd',
  declined: 'Geweigerd',
}

// Inventory units use a different status vocabulary than quotes above — shared between
// AdminAuditLog.jsx and AdminPrivacy.jsx so the two can't drift apart (e.g. a status
// renamed in one place silently going stale in the other).
export const INVENTORY_STATUSES = ['in_stock', 'incoming', 'reserved', 'sold']

export const INVENTORY_STATUS_LABELS = {
  in_stock: 'Op voorraad',
  incoming: 'Onderweg',
  reserved: 'Gereserveerd',
  sold: 'Verkocht',
}

export const ROLES = ['admin', 'sales_manager', 'sales']

export const ROLE_LABELS = {
  admin: 'Beheerder',
  sales_manager: 'Sales Manager',
  sales: 'Verkoper',
}

// 'fixed' first: the discount type dropdown lists 'Vast bedrag' before 'Percentage'.
// 'net' (nettoprijs): the rep types the end price and the discount follows from it — see
// calculatePricing in backend/src/utils/pricing.js.
export const DISCOUNT_TYPES = ['fixed', 'percentage', 'net']

export const DISCOUNT_TYPE_LABELS = {
  percentage: 'Percentage (%)',
  fixed: 'Vast bedrag (€)',
  net: 'Nettoprijs (eindprijs)',
}

// Extra discount (incl. BTW) for an "auto op uitzonderingslijst (paars)", on top of the
// discount above. Mirrors EXCEPTION_LIST_DISCOUNT in backend/src/utils/pricing.js.
export const EXCEPTION_LIST_DISCOUNT = 500

// With "Geen actie" the rep only types a nettoprijs, and a ticked paars box doesn't change
// it: the €500 is then only Geely's support to the dealer (berekeningsblad). Mirrors
// exceptionListLowersPrice in backend/src/utils/pricing.js.
export function exceptionListLowersPrice(dealType, exceptionList) {
  return !!exceptionList && (dealType || 'none') !== 'none'
}

// Type verkoop, from Geely's BMS-overzicht: picking one fills in the customer discount, and
// the berekeningsblad uses it to split that discount between the dealer and Geely.
// Mirrors backend/src/data/dealTypes.js (which also holds the ship-in percentages).
export const DEAL_TYPES = ['none', 'bms', 'fleet_1_49', 'fleet_50_99', 'fleet_100', 'leaseco', 'ayvens']

export const DEAL_TYPE_LABELS = {
  none: 'Geen actie',
  bms: 'BMS-actie',
  fleet_1_49: 'Fleet 1-49 wagens',
  fleet_50_99: 'Fleet 50-99 wagens',
  fleet_100: 'Fleet 100+ wagens',
  leaseco: 'Leasemaatschappij: eigen inschrijving / werknemers',
  ayvens: 'Ayvens-campagne',
}

// Customer discount in % per deal type and model; 'bms' uses the trim's BMS amount.
// A deal type missing for a model is not offered. The Monjaro EM-i fleet grid
// (DB_BL_2026024) has the E5 / Starray figures.
const DEAL_DISCOUNT_PCT = {
  'Geely E2': { fleet_1_49: 9, fleet_50_99: 11, fleet_100: 13, leaseco: 17, ayvens: 3 },
  'Geely E5': { fleet_1_49: 9, fleet_50_99: 11, fleet_100: 13, leaseco: 17, ayvens: 5 },
  'Starray EM-i': { fleet_1_49: 9, fleet_50_99: 11, fleet_100: 13, leaseco: 17, ayvens: 5 },
  'Monjaro EM-i': { fleet_1_49: 9, fleet_50_99: 11, fleet_100: 13, leaseco: 17, ayvens: 5 },
}

const BMS_MODELS = ['Geely E2', 'Geely E5', 'Starray EM-i', 'Monjaro EM-i']

export function isDealTypeAllowed(dealType, vehicle) {
  if (dealType === 'none') return true
  if (dealType === 'bms') return BMS_MODELS.includes(vehicle?.name) && Number(vehicle?.bmsDiscount) > 0
  return DEAL_DISCOUNT_PCT[vehicle?.name]?.[dealType] !== undefined
}

export function dealTypeOptions(vehicle) {
  return DEAL_TYPES.filter((t) => isDealTypeAllowed(t, vehicle))
}

// The customer discount percentage of a non-BMS deal type for this trim, or null.
export function dealTypePercentage(dealType, vehicle) {
  return DEAL_DISCOUNT_PCT[vehicle?.name]?.[dealType] ?? null
}

// 'fixed' and 'net' hold a euro amount (quote.discountEuro), 'percentage' a percentage.
export const isEuroDiscount = (type) => type === 'fixed' || type === 'net'

// A car can only have one paint color, and only one interior/upholstery, at a time —
// categories listed here are rendered as mutually exclusive in AccessoriesSelector
// (picking one automatically clears any other selection in the same category), instead of
// independent checkboxes. 'interior' is included even though every model currently has
// only one interior option (so it's never actually been ambiguous yet) — once a model gets
// a second one, this is what keeps a customer from ending up with two interiors selected,
// which would make the quote ambiguous.
// 'onderhoud' holds the Club Serenity maintenance plans: one plan per car.
export const SINGLE_SELECT_CATEGORIES = ['exterior', 'interior', 'onderhoud']

// The free €0 standard paint colour ("Standaardkleur: Wit") seeded in
// backend/src/database/init.js (seedStandardPaintColorIfMissing) and applicable to every
// model. QuoteBuilder and QuoteEditor pre-select it whenever a quote has no exterior
// colour, so every quote carries a colour line; picking a paid metallic replaces it. The backend applies the same fallback on save
// (applyDefaultPaintColor in routes/quotes.js), so it stays authoritative there too.
export const STANDARD_PAINT_ACCESSORY_ID = 'paint-standard-white'

// Models whose free standard colour is one of their own paint rows instead of the shared
// "Standaardkleur: Wit" — the E5's is Snowy White (€0, prijslijst juli 2026), the Starray
// EM-i's Alpine White, the E2's Moon White, the Monjaro EM-i's Cloud White. While that
// row is in the catalog, the shared row is hidden for the model so the picker never shows
// two free whites, and the default-colour fallback picks the model's own row (see
// standardPaintFor in utils/accessoryScope.js). Mirrors MODEL_STANDARD_PAINT_IDS in
// backend/src/routes/quotes.js.
export const MODEL_STANDARD_PAINT_IDS = {
  'Geely E5': 'e5-paint-moss',
  'Starray EM-i': 'emi-paint-alpine',
  'Geely E2': 'e2-paint-moon-white',
  'Monjaro EM-i': 'monjaro-paint-cloud-white',
}

// Language the customer-facing PDF and e-mail are generated in — see
// backend/src/i18n/translate.js. The app UI itself stays Dutch regardless of this choice.
export const QUOTE_LANGUAGES = ['nl', 'fr']

export const QUOTE_LANGUAGE_LABELS = {
  nl: 'Nederlands',
  fr: 'Français',
}

// Order of the models on "Kies je model" and in Beheer → Voertuigen. A model not listed
// here (added later in Beheer) comes after these, alphabetically.
export const MODEL_ORDER = ['Geely E2', 'Geely E5', 'Starray EM-i', 'Monjaro EM-i']

export function compareModelNames(a, b) {
  const rank = (name) => {
    const i = MODEL_ORDER.indexOf(name)
    return i === -1 ? MODEL_ORDER.length : i
  }
  return rank(a) - rank(b) || a.localeCompare(b)
}

// Which wheels a trim drives, stored per trim (vehicles.drivetrain) and picked in Beheer →
// Voertuigen. Mirrors backend/src/data/drivetrain.js.
export const DRIVETRAINS = ['FWD', 'RWD', 'AWD']

export const DRIVETRAIN_LABELS = {
  FWD: 'FWD (voorwielaandrijving)',
  RWD: 'RWD (achterwielaandrijving)',
  AWD: 'AWD (vierwielaandrijving)',
}

// The drives a model comes with, e.g. "FWD" or "FWD / AWD", from its trims.
export function modelDrivetrains(trims) {
  return DRIVETRAINS.filter((d) => trims.some((t) => t.drivetrain === d)).join(' / ')
}
