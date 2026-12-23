import { DRIVETRAIN_LABELS } from './drivetrain.js';

// Transcribed from the official Geely price lists (juli 2026): "BE - Prijslijst Geely E5 -
// NL.pdf" and "BE - Prijslijst Starray EM-i - NL.pdf". Values that differ by trim (PRO /
// PRO+ / MAX+) are looked up per model; everything else is shared across the range.
// The Starray EM-i ULTRA (prijslijst november 2026) is a MAX+ with e-AWD and 220 kW / 306 pk;
// that price list only gives its power, consumption and CO₂ (and 4 cyl. / 1.499 cc).
// Only what that list states, or what the body and equipment share with the MAX+ (tyres,
// dimensions, suspension), is shown for ULTRA; every powertrain, battery, charging, weight,
// range and performance figure it doesn't give is null and left off the offer — never
// copied from the MAX+.

// The Monjaro EM-i spec table has two columns: PRO / MAX (front-wheel drive, 18,4 kWh) and
// PRO+ / ULTRA (e-AWD, 29,8 kWh). Picks the value for this trim's column.
const monjaroSpec = (model, proMax, proPlusUltra) => (model === 'PRO+' || model === 'ULTRA' ? proPlusUltra : proMax);

export const TECHNICAL_SPECS = {
  'Geely E5': {
    drivetrain: (model) => [
      { label: 'Motorvermogen', value: '160 kW · 218 pk' },
      { label: 'Koppel', value: '320 Nm' },
      { label: 'Aandrijving', value: 'Voorwielaandrijving' },
      { label: 'Batterijtype', value: 'LFP' },
      { label: 'Capaciteit', value: { PRO: '60 kWh', 'PRO+': '68 kWh', 'MAX+': '68 kWh' }[model] },
      { label: 'Rijmodi', value: 'ECO · NORMAL · SPORT' },
    ],
    chassis: (model) => [
      { label: 'Carrosserie', value: 'SUV · 5 zitplaatsen' },
      { label: 'Vering voor', value: 'McPherson' },
      { label: 'Vering achter', value: 'Multilink' },
      { label: 'Remmen', value: 'Voor geventileerd / achter massief' },
      { label: 'Draaicirkel', value: '10,8 m' },
      { label: 'Banden', value: { PRO: '225/55 R18', 'PRO+': '225/55 R18', 'MAX+': '235/50 R19' }[model] },
    ],
    performance: (model) => [
      { label: 'Topsnelheid', value: '180 km/u' },
      { label: '0–100 km/u', value: { PRO: '6,9 s', 'PRO+': '7,4 s', 'MAX+': '7,6 s' }[model] },
      { label: 'Verbruik', value: { PRO: '15,8 kWh/100 km', 'PRO+': '16,0 kWh/100 km', 'MAX+': '16,9 kWh/100 km' }[model] },
      { label: 'CO₂-uitstoot', value: '0 g/km (WLTP)' },
    ],
    weight: (model) => [
      { label: 'Leeggewicht', value: { PRO: '1.690 kg', 'PRO+': '1.741 kg', 'MAX+': '1.790 kg' }[model] },
      { label: 'Rijklaar gewicht', value: { PRO: '1.790 kg', 'PRO+': '1.841 kg', 'MAX+': '1.890 kg' }[model] },
      { label: 'Aanhanger (ge-/ongeremd)', value: { PRO: 'Niet mogelijk', 'PRO+': '750 kg', 'MAX+': '750 kg' }[model] },
      { label: 'Max. kogeldruk', value: { PRO: 'Niet mogelijk', 'PRO+': '75 kg', 'MAX+': '75 kg' }[model] },
    ],
    charging: (model) => [
      { label: 'WLTP-actieradius', value: { PRO: '430 km', 'PRO+': '475 km', 'MAX+': '450 km' }[model] },
      { label: 'AC-laden 10–100%', value: { PRO: '6,1 u', 'PRO+': '7 u', 'MAX+': '7 u' }[model] },
      { label: 'Max. AC-vermogen', value: '11 kW' },
      { label: 'DC-snelladen 30–80%', value: '20 min · max. 100 kW' },
    ],
    dimensions: () => [
      { label: 'Lengte × breedte × hoogte', value: '4.615 × 1.901 × 1.670 mm' },
      { label: 'Wielbasis', value: '2.750 mm' },
      { label: 'Overhang voor / achter', value: '928 / 937 mm' },
      { label: 'Kofferbak (min / max)', value: '461 / 1.877 liter' },
    ],
  },

  'Starray EM-i': {
    drivetrain: (model) => [
      { label: 'Systeemvermogen', value: model === 'ULTRA' ? '306 pk · 220 kW' : '262 pk · 193 kW' },
      { label: 'Systeem', value: 'GEELY EM-i Hybrid System' },
      { label: 'Verbrandingsmotor', value: model === 'ULTRA' ? '1.5L 4 cilinders' : '1.5L 4 cilinders · 73 kW / 125 Nm' },
      { label: 'Elektromotor', value: model === 'ULTRA' ? null : '160 kW / 262 Nm' },
      { label: 'Transmissie', value: model === 'ULTRA' ? null : '1DHT Automatic' },
      { label: 'Batterijtype', value: model === 'ULTRA' ? null : 'LFP' },
      { label: 'Batterijcapaciteit', value: { PRO: '18,4 kWh', 'PRO+': '29,8 kWh', 'MAX+': '29,8 kWh', ULTRA: null }[model] },
      { label: 'Brandstoftank', value: model === 'ULTRA' ? null : '51 L' },
      { label: 'Brandstofsoort', value: model === 'ULTRA' ? null : '#95 E10' },
      { label: 'Emissienorm', value: model === 'ULTRA' ? null : 'Euro 6e-bis' },
    ],
    chassis: (model) => [
      { label: 'Carrosserie', value: 'SUV · 5 zitplaatsen' },
      { label: 'Aandrijving', value: 'Voorwielaandrijving' },
      { label: 'Vering voor', value: 'McPherson' },
      { label: 'Vering achter', value: 'Multilink' },
      { label: 'Remmen', value: 'Voor geventileerd / achter massief' },
      { label: 'Draaicirkel', value: '10,4 m' },
      { label: 'Banden', value: { PRO: '225/55 R18', 'PRO+': '235/50 R19', 'MAX+': '235/50 R19', ULTRA: '235/50 R19' }[model] },
      { label: 'Rijmodi', value: model === 'ULTRA' ? null : 'Pure · Hybrid · Power' },
    ],
    performance: (model) => [
      { label: 'Topsnelheid', value: model === 'ULTRA' ? null : '170 km/u' },
      { label: '0–100 km/u', value: { PRO: '8 s', 'PRO+': '8,2 s', 'MAX+': '8,2 s', ULTRA: null }[model] },
      { label: 'Brandstofverbruik', value: { PRO: '2,4 L/100 km', 'PRO+': '1,5 L/100 km', 'MAX+': '1,5 L/100 km', ULTRA: '1,7 L/100 km' }[model] },
      { label: 'CO₂-uitstoot', value: { PRO: '54 g/km', 'PRO+': '33 g/km', 'MAX+': '33 g/km', ULTRA: '38 g/km' }[model] },
    ],
    weight: (model) => [
      { label: 'Leeggewicht', value: { PRO: '1.702 kg', 'PRO+': '1.790 kg', 'MAX+': '1.790 kg', ULTRA: null }[model] },
      { label: 'Rijklaar gewicht', value: { PRO: '1.802 kg', 'PRO+': '1.890 kg', 'MAX+': '1.890 kg', ULTRA: null }[model] },
      { label: 'Aanhanger (ge-/ongeremd)', value: { PRO: 'Niet mogelijk', 'PRO+': '750 kg', 'MAX+': '750 kg', ULTRA: null }[model] },
      { label: 'Max. kogeldruk', value: { PRO: 'Niet mogelijk', 'PRO+': '75 kg', 'MAX+': '75 kg', ULTRA: null }[model] },
    ],
    charging: (model) => [
      { label: 'Elektrisch bereik (gecombineerd)', value: { PRO: '83 km', 'PRO+': '136 km', 'MAX+': '136 km', ULTRA: null }[model] },
      { label: 'Elektrisch bereik (stad)', value: { PRO: '112 km', 'PRO+': '185 km', 'MAX+': '185 km', ULTRA: null }[model] },
      { label: 'Totale actieradius', value: { PRO: '1.002 km', 'PRO+': '1.055 km', 'MAX+': '1.055 km', ULTRA: null }[model] },
      { label: 'AC-laden 25–100%', value: { PRO: '3 u', 'PRO+': '4,6 u', 'MAX+': '4,6 u', ULTRA: null }[model] },
      { label: 'Max. AC-vermogen', value: model === 'ULTRA' ? null : '6,6 kW' },
      { label: 'DC-snelladen 30–80%', value: { PRO: '20 min · max. 30 kW', 'PRO+': '16 min · max. 60 kW', 'MAX+': '16 min · max. 60 kW', ULTRA: null }[model] },
    ],
    dimensions: (model) => [
      { label: 'Lengte × breedte × hoogte', value: '4.740 × 1.905 × 1.685 mm' },
      { label: 'Wielbasis', value: '2.755 mm' },
      { label: 'Overhang voor / achter', value: '968 / 1.017 mm' },
      { label: 'Kofferbak (rechtop / plat)', value: model === 'ULTRA' ? null : '528 / 2.065 liter' },
    ],
  },

  // From "Geely E2 Prijslijst 2026 | België" (pages 13–14 "Technische specificaties", plus
  // the dimension drawing on page 14 for the overhangs). Trims are PRO / MAX / ULTRA; MAX
  // and ULTRA share every technical figure. Braked/unbraked trailer weight and nose weight
  // are listed as 0 kg — shown as "Niet mogelijk", same as the E5 PRO.
  'Geely E2': {
    drivetrain: (model) => [
      { label: 'Motorvermogen', value: { PRO: '60 kW · 81 pk', MAX: '85 kW · 115 pk', ULTRA: '85 kW · 115 pk' }[model] },
      { label: 'Koppel', value: '150 Nm' },
      { label: 'Aandrijving', value: 'Achterwielaandrijving' },
      { label: 'Batterijtype', value: 'LFP' },
      { label: 'Capaciteit', value: { PRO: '35,35 kWh', MAX: '47,14 kWh', ULTRA: '47,14 kWh' }[model] },
      { label: 'Rijmodi', value: 'ECO · COMFORT · SPORT · SNOW' },
    ],
    chassis: () => [
      { label: 'Carrosserie', value: 'Hatchback · 5 zitplaatsen' },
      { label: 'Vering voor', value: 'McPherson' },
      { label: 'Vering achter', value: 'Multilink' },
      { label: 'Remmen', value: 'Voor geventileerd / achter massief' },
      { label: 'Draaicirkel', value: '9,9 m' },
      { label: 'Banden', value: '205/60 R16' },
    ],
    performance: (model) => [
      { label: 'Topsnelheid', value: '140 km/u' },
      { label: '0–100 km/u', value: { PRO: '14,2 s', MAX: '11,5 s', ULTRA: '11,5 s' }[model] },
      { label: 'Verbruik', value: { PRO: '15,9 kWh/100 km', MAX: '15,5 kWh/100 km', ULTRA: '15,5 kWh/100 km' }[model] },
      { label: 'CO₂-uitstoot', value: '0 g/km (WLTP)' },
    ],
    weight: (model) => [
      { label: 'Leeggewicht', value: { PRO: '1.290 kg', MAX: '1.365 kg', ULTRA: '1.365 kg' }[model] },
      { label: 'Rijklaar gewicht', value: { PRO: '1.390 kg', MAX: '1.465 kg', ULTRA: '1.465 kg' }[model] },
      { label: 'Aanhanger (ge-/ongeremd)', value: 'Niet mogelijk' },
      { label: 'Max. kogeldruk', value: 'Niet mogelijk' },
    ],
    charging: (model) => [
      { label: 'WLTP-actieradius', value: { PRO: '252 km', MAX: '345 km', ULTRA: '345 km' }[model] },
      { label: 'AC-laden 10–100%', value: { PRO: '5 u 20 min', MAX: '7 u 10 min', ULTRA: '7 u 10 min' }[model] },
      { label: 'Max. AC-vermogen', value: '6,6 kW' },
      { label: 'DC-snelladen 30–80%', value: { PRO: '19 min · max. 60 kW', MAX: '19 min · max. 80 kW', ULTRA: '19 min · max. 80 kW' }[model] },
    ],
    dimensions: () => [
      { label: 'Lengte × breedte × hoogte', value: '4.135 × 1.805 × 1.580 mm' },
      { label: 'Wielbasis', value: '2.645 mm' },
      { label: 'Overhang voor / achter', value: '740 / 750 mm' },
      { label: 'Kofferbak (min / max)', value: '375 / 1.320 liter' },
      { label: 'Frunk (voorin)', value: '70 liter' },
    ],
  },

  // From "Monjaro EM-i Prijslijst 2026 | België" (pages 13–14 "Technische specificaties").
  // Only the CDC suspension (ULTRA only) differs within a column — see monjaroSpec above.
  'Monjaro EM-i': {
    drivetrain: (model) => [
      { label: 'Systeemvermogen', value: monjaroSpec(model, '273 pk · 201 kW / 544 Nm', '334 pk · 246 kW / 667 Nm') },
      { label: 'Systeem', value: 'GEELY EM-i Super Hybrid' },
      { label: 'Verbrandingsmotor', value: '1.5T 4 cilinders · 102 kW / 230 Nm' },
      { label: 'Elektromotor', value: monjaroSpec(model, '120 kW / 343 Nm', '200 kW / 493 Nm') },
      { label: 'Transmissie', value: 'DHT Automatic' },
      { label: 'Batterijtype', value: 'LFP' },
      { label: 'Batterijcapaciteit', value: monjaroSpec(model, '18,4 kWh', '29,8 kWh') },
      { label: 'Brandstoftank', value: '60 L' },
      { label: 'Brandstofsoort', value: 'Euro 95 (E10)' },
      { label: 'Emissienorm', value: 'Euro 6e-bis' },
    ],
    chassis: (model) => [
      { label: 'Carrosserie', value: 'SUV · 5 zitplaatsen' },
      { label: 'Aandrijving', value: monjaroSpec(model, 'Voorwielaandrijving', 'e-AWD') },
      { label: 'Vering voor', value: 'McPherson' },
      { label: 'Vering achter', value: model === 'ULTRA' ? 'Multilink · CDC' : 'Multilink' },
      { label: 'Remmen', value: monjaroSpec(model, 'Voor geventileerd / achter massief', 'Voor en achter geventileerd') },
      { label: 'Draaicirkel', value: '11,8 m' },
      { label: 'Banden', value: monjaroSpec(model, '235/50 R19', '245/45 R20') },
      { label: 'Rijmodi', value: monjaroSpec(model, 'Pure · Hybrid · Power · Snow', 'Pure · Hybrid · Power · Snow · Off-road · Sand') },
    ],
    performance: (model) => [
      { label: 'Topsnelheid', value: monjaroSpec(model, '200 km/u', '190 km/u') },
      { label: '0–100 km/u', value: monjaroSpec(model, '7,7 s', '5,8 s') },
      { label: 'Brandstofverbruik', value: monjaroSpec(model, '2,6 L/100 km', '2,4 L/100 km') },
      { label: 'CO₂-uitstoot', value: monjaroSpec(model, '59 g/km', '54 g/km') },
    ],
    weight: (model) => [
      { label: 'Leeggewicht', value: monjaroSpec(model, '1.875 kg', '2.055 kg') },
      { label: 'Rijklaar gewicht', value: monjaroSpec(model, '1.975 kg', '2.155 kg') },
      { label: 'Aanhanger (ge-/ongeremd)', value: '1.500 / 750 kg' },
      { label: 'Max. kogeldruk', value: monjaroSpec(model, '75 kg', '150 kg') },
    ],
    charging: (model) => [
      { label: 'Elektrisch bereik (gecombineerd)', value: monjaroSpec(model, '82 km', '116 km') },
      { label: 'Totale actieradius', value: monjaroSpec(model, '922 km', '906 km') },
      { label: 'AC-laden 20–100%', value: monjaroSpec(model, '3 u', '4,2 u') },
      { label: 'Max. AC-vermogen', value: '6,6 kW' },
      { label: 'DC-snelladen 30–80%', value: monjaroSpec(model, '20 min · max. 38 kW', '15 min · max. 78 kW') },
    ],
    dimensions: (model) => [
      { label: 'Lengte × breedte × hoogte', value: '4.800 × 1.895 × 1.700 mm' },
      { label: 'Wielbasis', value: '2.845 mm' },
      { label: 'Overhang voor / achter', value: '900 / 1.055 mm' },
      { label: 'Kofferbak (rechtop / plat)', value: '633 / 2.183 liter' },
      { label: 'Bodemvrijheid', value: monjaroSpec(model, '184 mm', '189 mm') },
    ],
  },
};

// Returns { drivetrain, chassis, performance, weight, charging, dimensions }, each an array
// of {label, value}, or null if this vehicle/model isn't in the price list data above.
// drivetrain (FWD / RWD / AWD, the trim's vehicles.drivetrain) replaces the price list's
// "Aandrijving" row when the two disagree, e.g. a later AWD trim added in Beheer.
// lang='fr' translates each row's label
// and value for a French quote — see translateSpecLabel/translateSpecValue below.
export function getTechnicalSpecs(vehicleName, model, lang = 'nl', drivetrain = null) {
  const data = TECHNICAL_SPECS[vehicleName];
  if (!data) return null;
  const sections = Object.fromEntries(
    ['drivetrain', 'chassis', 'performance', 'weight', 'charging', 'dimensions']
      // A null value is a figure the price list doesn't give for this trim (e.g. the
      // Starray EM-i ULTRA's weight and range): the row is left out, never guessed.
      .map((key) => [key, withDrivetrain(data[key](model).filter((row) => row.value != null), drivetrain)])
  );
  if (lang !== 'fr') return sections;
  return Object.fromEntries(
    Object.entries(sections).map(([key, rows]) => [
      key,
      rows.map((row) => ({ label: translateSpecLabel(row.label), value: translateSpecValue(row.value) })),
    ])
  );
}

function drivetrainOf(value) {
  if (/AWD|vierwiel/i.test(value)) return 'AWD';
  if (/^Achterwiel/i.test(value)) return 'RWD';
  if (/^Voorwiel/i.test(value)) return 'FWD';
  return null;
}

function withDrivetrain(rows, drivetrain) {
  if (!DRIVETRAIN_LABELS.nl[drivetrain]) return rows;
  return rows.map((row) => (row.label === 'Aandrijving' && drivetrainOf(row.value) !== drivetrain
    ? { ...row, value: DRIVETRAIN_LABELS.nl[drivetrain] }
    : row));
}

// Labels are a small closed set shared across both vehicles' spec tables — translated by
// exact lookup. Falls back to the Dutch original for anything not in the map, rather than
// dropping the row, so an unrecognized label still renders instead of disappearing.
// AI-drafted — flag for a native French speaker to review before this reaches a real
// customer quote.
const SPEC_LABEL_FR = {
  'Motorvermogen': 'Puissance moteur',
  'Koppel': 'Couple',
  'Aandrijving': 'Type de traction',
  'Batterijtype': 'Type de batterie',
  'Capaciteit': 'Capacité',
  'Rijmodi': 'Modes de conduite',
  'Carrosserie': 'Carrosserie',
  'Vering voor': 'Suspension avant',
  'Vering achter': 'Suspension arrière',
  'Remmen': 'Freins',
  'Draaicirkel': 'Rayon de braquage',
  'Banden': 'Pneus',
  'Topsnelheid': 'Vitesse maximale',
  '0–100 km/u': '0–100 km/h',
  'Verbruik': 'Consommation',
  'CO₂-uitstoot': 'Émissions de CO₂',
  'Leeggewicht': 'Poids à vide',
  'Rijklaar gewicht': 'Poids en ordre de marche',
  'Aanhanger (ge-/ongeremd)': 'Remorque (freinée/non freinée)',
  'Max. kogeldruk': 'Charge max. sur attelage',
  'WLTP-actieradius': 'Autonomie WLTP',
  'AC-laden 10–100%': 'Charge AC 10–100 %',
  'Max. AC-vermogen': 'Puissance AC max.',
  'DC-snelladen 30–80%': 'Charge rapide DC 30–80 %',
  'Lengte × breedte × hoogte': 'Longueur × largeur × hauteur',
  'Wielbasis': 'Empattement',
  'Overhang voor / achter': 'Porte-à-faux avant / arrière',
  'Kofferbak (min / max)': 'Coffre (min / max)',
  'Systeemvermogen': 'Puissance système',
  'Systeem': 'Système',
  'Verbrandingsmotor': 'Moteur thermique',
  'Elektromotor': 'Moteur électrique',
  'Transmissie': 'Transmission',
  'Batterijcapaciteit': 'Capacité de la batterie',
  'Brandstoftank': 'Réservoir de carburant',
  'Brandstofsoort': 'Type de carburant',
  'Emissienorm': "Norme d'émissions",
  'Elektrisch bereik (gecombineerd)': 'Autonomie électrique (mixte)',
  'Elektrisch bereik (stad)': 'Autonomie électrique (ville)',
  'Totale actieradius': 'Autonomie totale',
  'AC-laden 25–100%': 'Charge AC 25–100 %',
  'Kofferbak (rechtop / plat)': 'Coffre (relevé / rabattu)',
  'Brandstofverbruik': 'Consommation de carburant',
  'Frunk (voorin)': 'Coffre avant (frunk)',
  'AC-laden 20–100%': 'Charge AC 20–100 %',
  'Bodemvrijheid': 'Garde au sol',
};

function translateSpecLabel(label) {
  return SPEC_LABEL_FR[label] || label;
}

// Values are mostly numbers + units shared unchanged between nl-BE and fr-BE (kg, km, Nm,
// kW, mm, s, g/km, L/100km, decimal commas). Only the handful of Dutch words/unit
// abbreviations mixed into them need translating — exact phrases first (safest), then a
// few word-boundary unit swaps ('pk'->'ch', 'km/u'->'km/h', a trailing hour 'u'->'h',
// 'liter'->'litres', 'cilinders'->'cylindres') for whatever numeric value they're attached to.
const SPEC_VALUE_EXACT_FR = {
  'Niet mogelijk': 'Non disponible',
  'Voorwielaandrijving': 'Traction avant',
  'Voor geventileerd / achter massief': "Ventilés à l'avant / pleins à l'arrière",
  'SUV · 5 zitplaatsen': 'SUV · 5 places',
  'Achterwielaandrijving': 'Propulsion',
  [DRIVETRAIN_LABELS.nl.AWD]: DRIVETRAIN_LABELS.fr.AWD,
  'Hatchback · 5 zitplaatsen': 'Hatchback · 5 places',
  'Voor en achter geventileerd': "Ventilés à l'avant et à l'arrière",
};

function translateSpecValue(value) {
  if (typeof value !== 'string') return value;
  if (SPEC_VALUE_EXACT_FR[value]) return SPEC_VALUE_EXACT_FR[value];
  return value
    .replace(/\bpk\b/g, 'ch')
    .replace(/\bkm\/u\b/g, 'km/h')
    .replace(/(\d)\s+u\b/g, '$1 h')
    .replace(/\bliter\b/g, 'litres')
    .replace(/\bcilinders\b/g, 'cylindres');
}

// Identical across the range per both price lists (page 8 of each).
const WARRANTY_INFO_NL = [
  {
    title: '8 jaar',
    subtitle: 'Fabrieksgarantie',
    text: 'Standaard 8 jaar fabrieksgarantie (of 200.000 km). Daarnaast 12 jaar garantie op de carrosserie.',
  },
  {
    title: '8 jaar',
    subtitle: 'Batterijgarantie',
    text: '8 jaar of 200.000 km garantie op de batterij, op een minimale 70% state-of-health.',
  },
  {
    title: '24/7',
    subtitle: 'Pechhulp in Europa',
    text: 'Onze pechhulp staat in heel Europa elke dag, dag en nacht, voor u klaar. Gratis: 0800-76181.',
  },
];

const WARRANTY_INFO_FR = [
  {
    title: '8 ans',
    subtitle: 'Garantie constructeur',
    text: 'Garantie constructeur standard de 8 ans (ou 200 000 km). Garantie carrosserie de 12 ans en complément.',
  },
  {
    title: '8 ans',
    subtitle: 'Garantie batterie',
    text: "Garantie batterie de 8 ans ou 200 000 km, avec un état de santé minimal garanti de 70 %.",
  },
  {
    title: '24/7',
    subtitle: 'Assistance dépannage en Europe',
    text: "Notre assistance dépannage est à votre disposition partout en Europe, jour et nuit. Gratuit : 0800-76181.",
  },
];

export function getWarrantyInfo(lang = 'nl') {
  return lang === 'fr' ? WARRANTY_INFO_FR : WARRANTY_INFO_NL;
}
