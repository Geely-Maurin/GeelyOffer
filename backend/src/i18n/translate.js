// Bilingual (NL/FR) support for customer-facing output only — the quote PDF and the
// e-mail that delivers it. The internal app UI (admin panel, quote builder, etc.) stays
// Dutch-only for staff; only what a customer actually reads switches with quote.language.
//
// AI-drafted French — flagged for a native-speaker review pass before relying on it for
// real customer-facing quotes, especially the automotive terminology in
// standardEquipment.js and technicalSpecs.js.

export const LOCALE = { nl: 'nl-BE', fr: 'fr-BE' };

// Every quote.language value should already be 'nl' or 'fr' (the column defaults to
// 'nl' and the API validates it), but this is the single point every consumer routes
// through so a stray/legacy value can never crash rendering — it just falls back to nl.
export function resolveLang(lang) {
  return lang === 'fr' ? 'fr' : 'nl';
}

const FUEL_LABELS = {
  fr: { 'Elektrisch': 'Électrique', 'Plug-in Hybrid': 'Hybride rechargeable' },
};

// Vehicle.fuel is free-text from the DB (Dutch, set by an admin) — only the known seeded
// values are translated; anything else passes through unchanged rather than guessing.
export function translateFuel(fuel, lang) {
  return FUEL_LABELS[resolveLang(lang)]?.[fuel] || fuel;
}

const TRANSMISSION_LABELS = {
  fr: { 'Automatisch': 'Automatique', 'Manueel': 'Manuelle' },
};

export function translateTransmission(transmission, lang) {
  return TRANSMISSION_LABELS[resolveLang(lang)]?.[transmission] || transmission;
}

export function powerUnit(lang) {
  return resolveLang(lang) === 'fr' ? 'ch' : 'pk';
}

const FUEL_KICKER = {
  nl: { 'Elektrisch': '100% ELEKTRISCH', 'Plug-in Hybrid': 'PLUG-IN HYBRIDE' },
  fr: { 'Elektrisch': '100% ÉLECTRIQUE', 'Plug-in Hybrid': 'HYBRIDE RECHARGEABLE' },
};

export function fuelKicker(fuel, lang) {
  const l = resolveLang(lang);
  return FUEL_KICKER[l]?.[fuel] || (fuel || '').toUpperCase();
}

// Accessory/option names are free text copied from the (admin-managed, Dutch) accessories
// catalog into each quote at creation time — not structured data. Only the small set of
// known catalog-prefix conventions gets swapped for a French quote; the product name
// itself (a color, a pack) is a proper noun and stays as-is.
const ACCESSORY_PREFIXES_FR = [
  ['Bekleding:', 'Sellerie :'],
  ['Metallic:', 'Métallisé :'],
  ['Standaardlak:', 'Peinture unie :'],
  ['Standaardkleur:', 'Couleur standard :'],
];

// Accessory names with no recognizable prefix pattern to swap — translated by exact match.
const ACCESSORY_NAME_EXACT_FR = {
  'Delivery Pack': 'Pack de livraison',
  'Standaardkleur: Wit': 'Couleur standard : Blanc',
  'Trekhaak': 'Attache-remorque',
  'Laadkabel 3 fasig (6m)': 'Câble de recharge triphasé (6m)',
  'Laadkabel 3 fasig (8m)': 'Câble de recharge triphasé (8m)',
};

// "Club Serenity: 3 onderhoudsbeurten (1 jaar / 20.000 km)" → the French wording of the
// Club Serenity price list ("Club Sérénité : 3 entretiens (1 an / 20.000 km)").
const CLUB_SERENITY_PATTERN = /^Club Serenity: (\d+) onderhoudsbeurten \(1 jaar \/ ([\d.]+) km\)$/;

export function translateAccessoryName(name, lang) {
  if (resolveLang(lang) !== 'fr' || !name) return name;
  if (ACCESSORY_NAME_EXACT_FR[name]) return ACCESSORY_NAME_EXACT_FR[name];
  const plan = name.match(CLUB_SERENITY_PATTERN);
  if (plan) return `Club Sérénité : ${plan[1]} entretiens (1 an / ${plan[2]} km)`;
  for (const [nl, fr] of ACCESSORY_PREFIXES_FR) {
    if (name.startsWith(nl)) return fr + name.slice(nl.length);
  }
  return name;
}

// What the Delivery Pack includes — printed in small letters under its line on both the
// offer PDF (routes/pdf.js) and the bestelbon (routes/orderForm.js), so the two can never
// disagree. Matched on the catalog name 'Delivery Pack'. The full tank is only listed for
// a plug-in hybrid (vehicle.fuel 'Plug-in Hybrid'); the 1-fasige laadkabel and the 100% battery
// are listed for every model.
export const DELIVERY_PACK_NAME = 'Delivery Pack';
const PHEV_FUEL = 'Plug-in Hybrid';
export const DELIVERY_PACK_CONTENTS = {
  nl: {
    prefix: 'Inbegrepen:',
    legalKit: 'Wettelijke kit',
    chargingCable: '1-fasige laadkabel',
    battery: '100% batterij',
    fullTank: 'Volle tank',
    mats: 'Rubber matten voor en achter',
    trunkMat: 'Rubber koffermat',
  },
  fr: {
    prefix: 'Inclus :',
    legalKit: 'Kit légal',
    chargingCable: 'Câble de recharge monophasé',
    battery: 'Batterie chargée à 100 %',
    fullTank: 'Plein de carburant',
    mats: 'Tapis en caoutchouc avant et arrière',
    trunkMat: 'Tapis de coffre en caoutchouc',
  },
};

// Spaces inside an item are non-breaking, so a wrapped line only ever breaks between items.
export function deliveryPackContents(vehicle, lang) {
  const t = DELIVERY_PACK_CONTENTS[resolveLang(lang)];
  const items = [t.legalKit, t.chargingCable, t.battery, ...(vehicle?.fuel === PHEV_FUEL ? [t.fullTank] : []), t.mats, t.trunkMat];
  return `${t.prefix} ${items.map((item) => item.replace(/ /g, ' ')).join(' · ')}`;
}

export const PDF = {
  nl: {
    kickerPrefix: 'OFFERTE',
    personalQuoteFor: 'Persoonlijke offerte voor',
    rangeLabel: 'Actieradius',
    usedBadge: 'Tweedehands',
    firstRegistrationLabel: '1ste inschrijving',
    priceExclVat: 'PRIJS EXCL. BTW',
    vat21: 'BTW (21%)',
    totalInclVatBar: 'TOTAALPRIJS INCL. BTW',
    quoteTitle: 'Offerte',
    // A showroomaanbieding is a floor price/spec sheet with no customer — see routes/quotes.js.
    showroomTitle: 'Showroomaanbieding',
    showroomKickerPrefix: 'SHOWROOMAANBIEDING',
    showroomSubtitle: 'Prijsindicatie voor de showroom',
    showroomFooterValidity: 'Prijsindicatie voor de showroom — dit is geen persoonlijke offerte.',
    quoteInfoHeader: 'OFFERTEGEGEVENS',
    customerInfoHeader: 'KLANTGEGEVENS',
    quoteNumberLabel: 'Offertenummer',
    dateLabel: 'Datum',
    validUntilLabel: 'Geldig tot',
    deliveryTimeLabel: 'Levertijd',
    branchLabel: 'Vestiging',
    salespersonLabel: 'Verkoper',
    // Appended to a non-discountable line's name in the pricing table (e.g. "Trekhaak
    // (accessoire)") so a customer can see at a glance why a percentage discount didn't
    // reduce that particular line.
    nonDiscountableTag: 'accessoire',
    vatNumberLabel: 'BTW',
    priceDisclaimer: 'Alle vermelde prijzen zijn Geely-adviesprijzen, inclusief 21% BTW.',
    colDescription: 'Omschrijving',
    colUnitPrice: 'Eenheidsprijs',
    colQuantity: 'Aantal',
    colTotal: 'Totaal',
    subtotalInclVat: 'Subtotaal (incl. BTW):',
    discountLabel: (pct) => `Korting (${pct}%):`,
    discountLabelFixed: 'Korting:',
    tradeInPrefix: 'Inruilwagen',
    tradeInFallback: 'Inruilwagen',
    tradeInYearWord: 'bouwjaar',
    totalExclVat: 'Totaalprijs excl. BTW',
    totalInclVatLine: 'Totaalprijs incl. BTW',
    tradeInValueLabel: 'Inruilwaarde (geschat)',
    tradeInPriceInclVat: 'Inruilprijs incl. BTW',
    payableAfterTradeIn: 'Saldo',
    tradeInDisclaimer: 'Schatting door de verkoper, geen bindende taxatie.',
    notesLabel: 'Opmerkingen:',
    footerTagline: 'Geely Belgium | Professionele Voertuigoplossingen',
    footerValidity: 'Deze offerte is 7 dagen geldig vanaf bovenstaande datum.',
    equipmentTitle: 'Standaarduitrusting',
    interiorTitle: 'Interieur',
    specsTitle: 'Technische gegevens',
    warrantyTitle: 'Garantie & service',
    pageOf: (page, total) => `Pagina ${page} van ${total}`,
    filenamePrefix: 'Offerte_Geely_',
    specSections: {
      drivetrain: 'Aandrijflijn',
      chassis: 'Chassis',
      performance: 'Prestaties',
      weight: 'Gewicht & trekken',
      charging: 'Actieradius & laden',
      dimensions: 'Afmetingen',
    },
  },
  fr: {
    kickerPrefix: 'DEVIS',
    personalQuoteFor: 'Devis personnalisé pour',
    rangeLabel: 'Autonomie',
    usedBadge: 'Occasion',
    firstRegistrationLabel: '1re immatriculation',
    priceExclVat: 'PRIX HORS TVA',
    vat21: 'TVA (21 %)',
    totalInclVatBar: 'PRIX TOTAL TVA INCL.',
    quoteTitle: 'Devis',
    showroomTitle: 'Offre showroom',
    showroomKickerPrefix: 'OFFRE SHOWROOM',
    showroomSubtitle: 'Indication de prix pour le showroom',
    showroomFooterValidity: 'Indication de prix pour le showroom — ceci n\'est pas un devis personnalisé.',
    quoteInfoHeader: 'DÉTAILS DU DEVIS',
    customerInfoHeader: 'COORDONNÉES CLIENT',
    quoteNumberLabel: 'Numéro de devis',
    dateLabel: 'Date',
    validUntilLabel: 'Valable jusqu\'au',
    deliveryTimeLabel: 'Délai de livraison',
    branchLabel: 'Agence',
    salespersonLabel: 'Vendeur',
    nonDiscountableTag: 'accessoire',
    vatNumberLabel: 'TVA',
    priceDisclaimer: 'Tous les prix indiqués sont des prix conseillés Geely, TVA de 21 % incluse.',
    colDescription: 'Description',
    colUnitPrice: 'Prix unitaire',
    colQuantity: 'Quantité',
    colTotal: 'Total',
    subtotalInclVat: 'Sous-total (TVA incl.) :',
    discountLabel: (pct) => `Remise (${pct}%) :`,
    discountLabelFixed: 'Remise :',
    tradeInPrefix: 'Reprise',
    tradeInFallback: 'Véhicule de reprise',
    tradeInYearWord: 'année',
    totalExclVat: 'Prix total hors TVA',
    totalInclVatLine: 'Prix total TVA incl.',
    tradeInValueLabel: 'Valeur de reprise (estimée)',
    tradeInPriceInclVat: 'Prix de reprise TVA incl.',
    payableAfterTradeIn: 'Solde',
    tradeInDisclaimer: 'Estimation du vendeur, non contractuelle.',
    notesLabel: 'Remarques :',
    footerTagline: 'Geely Belgium | Solutions Automobiles Professionnelles',
    footerValidity: 'Ce devis est valable 7 jours à compter de la date ci-dessus.',
    equipmentTitle: 'Équipement de série',
    interiorTitle: 'Intérieur',
    specsTitle: 'Données techniques',
    warrantyTitle: 'Garantie & service',
    pageOf: (page, total) => `Page ${page} sur ${total}`,
    filenamePrefix: 'Devis_Geely_',
    specSections: {
      drivetrain: 'Groupe motopropulseur',
      chassis: 'Châssis',
      performance: 'Performances',
      weight: 'Poids & remorquage',
      charging: 'Autonomie & recharge',
      dimensions: 'Dimensions',
    },
  },
};

export const EMAIL = {
  nl: {
    quoteSubject: (vehicleLabel) => `Uw Geely offerte — ${vehicleLabel}`,
    greeting: (name) => `Beste ${name},`,
    attachedIntro: (vehicleLabel) => `Bijgevoegd vindt u uw persoonlijke offerte voor de ${vehicleLabel}.`,
    acceptIntro: 'Akkoord met deze offerte? Bevestig online, zonder te moeten afdrukken of ondertekenen:',
    signOff: 'Met vriendelijke groeten,',
  },
  fr: {
    quoteSubject: (vehicleLabel) => `Votre devis Geely — ${vehicleLabel}`,
    greeting: (name) => `Bonjour ${name},`,
    attachedIntro: (vehicleLabel) => `Vous trouverez ci-joint votre devis personnalisé pour la ${vehicleLabel}.`,
    acceptIntro: 'Vous marquez votre accord sur ce devis ? Confirmez-le en ligne, sans devoir l\'imprimer ni le signer :',
    signOff: 'Cordialement,',
  },
};

// Tweedehands wagen: "Tweedehands", "1ste inschrijving 14/03/2019", "45.000 km" in the
// quote's language, for the offer cover and the bestelbon. Empty for a new car.
export function usedCarLines(quote, lang) {
  if (!quote.isUsed) return [];
  const T = PDF[lang] || PDF.nl;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(quote.usedFirstRegistration || ''));
  return [
    T.usedBadge,
    match ? `${T.firstRegistrationLabel} ${match[3]}/${match[2]}/${match[1]}` : null,
    // fr-BE groups with a narrow no-break space; a plain space prints the same in every font.
    quote.usedMileage != null ? `${Number(quote.usedMileage).toLocaleString(LOCALE[lang] || 'nl-BE').replace(/\s/g, ' ')} km` : null,
  ].filter(Boolean);
}
