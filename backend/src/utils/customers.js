import { v4 as uuidv4 } from 'uuid';
import { allAsync, getAsync, runAsync } from '../database/init.js';

// The klantenlijst: one row per client, with a human-readable klantnummer ("KL-0007").
// A quote keeps its own snapshot of the customer's details (so a sent PDF never changes
// after the fact) and points at its client through quotes.customerId.

const PAD_WIDTH = 4;

// The single place the "KL-0007" format is defined (frontend utils/customerInfo.js mirrors it).
export function formatCustomerNumber(customer) {
  if (!customer || !Number.isInteger(customer.customerNumber)) return '';
  return `KL-${String(customer.customerNumber).padStart(PAD_WIDTH, '0')}`;
}

// Reads a search term as a klantnummer: "KL-0007", "kl 7", "0007" or "7" all give 7.
export function customerNumberSearch(search) {
  const match = String(search).trim().toLowerCase().match(/^(?:kl[\s-]*)?(\d{1,9})$/);
  return match ? parseInt(match[1], 10) : null;
}

// Normalizes a Belgian VAT number to a single canonical "BE" + 10-digit form regardless
// of how the rep typed it (with dots, spaces, a "BE" prefix or not) — so the same company
// always renders identically on every quote/PDF/Excel export instead of drifting per rep.
// Anything that isn't a recognizable Belgian VAT number is stored trimmed, as-is, rather
// than rejected outright (a rep may legitimately be quoting a foreign business).
export function normalizeVatNumber(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/^BE/i, '').replace(/[^0-9]/g, '');
  if (/^[01]\d{9}$/.test(digits)) return `BE${digits}`;
  return String(raw).trim() || null;
}

// Phone numbers compared with separators stripped and the country code collapsed to the
// leading "0" Belgians actually dial, since "+32 470 12 34 56", "0032470123456", and
// "0470123456" are all the same number typed differently.
export function normalizePhone(value) {
  let digits = String(value || '').replace(/[\s.\-/]/g, '');
  if (digits.startsWith('+32')) digits = `0${digits.slice(3)}`;
  else if (digits.startsWith('0032')) digits = `0${digits.slice(4)}`;
  return digits;
}

// The same normalization in SQL, for a stored phone column.
export function phoneMatchSql(column) {
  return `
    REPLACE(
      REPLACE(
        REPLACE(REPLACE(REPLACE(REPLACE(${column}, ' ', ''), '.', ''), '-', ''), '/', ''),
      '0032', '0'),
    '+32', '0') = ?
  `;
}

// A duplicated quote starts as "<name> (kopie)" with no contact details: a placeholder,
// not a client, until the rep fills in who the new offer is for.
export function isPlaceholderCustomerName(name) {
  return /\(kopie\)\s*$/i.test(String(name || ''));
}

const CUSTOMER_TYPES = ['particulier', 'bedrijf'];
const LANGUAGES = ['nl', 'fr'];

function trimOrNull(value) {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  return text || null;
}

// Turns submitted client fields into the stored shape, or { error } when invalid.
// Accepts the quote's field names (customerName, customerEmail, ...) so a quote's
// customer details and a klantenlijst form read the same.
export function customerFieldsFromInput(input) {
  const customerType = input.customerType || 'particulier';
  if (!CUSTOMER_TYPES.includes(customerType)) {
    return { error: 'customerType must be "particulier" or "bedrijf"' };
  }
  const language = input.language || 'nl';
  if (!LANGUAGES.includes(language)) {
    return { error: `language must be one of: ${LANGUAGES.join(', ')}` };
  }
  const name = trimOrNull(input.customerName);
  if (!name) {
    return { error: 'Naam is verplicht' };
  }
  const isBedrijf = customerType === 'bedrijf';
  return {
    fields: {
      customerType,
      name,
      company: isBedrijf ? trimOrNull(input.customerCompany) : null,
      vatNumber: isBedrijf ? normalizeVatNumber(input.customerVatNumber) : null,
      email: trimOrNull(input.customerEmail),
      phone: trimOrNull(input.customerPhone),
      street: trimOrNull(input.customerStreet),
      postalCode: trimOrNull(input.customerPostalCode),
      city: trimOrNull(input.customerCity),
      language,
    },
  };
}

// The client fields as stored on a quote row.
export function customerFieldsFromQuote(quote) {
  return customerFieldsFromInput({
    customerType: quote.customerType,
    customerName: quote.customerName,
    customerCompany: quote.customerCompany,
    customerVatNumber: quote.customerVatNumber,
    customerEmail: quote.customerEmail,
    customerPhone: quote.customerPhone,
    customerStreet: quote.customerStreet,
    customerPostalCode: quote.customerPostalCode,
    customerCity: quote.customerCity,
    language: quote.language,
  });
}

// Next klantnummer, from the current max — same reasoning as the offer number's
// nextSequenceNumber in routes/quotes.js. Starts at 1.
async function nextCustomerNumber() {
  const row = await getAsync('SELECT COALESCE(MAX(customerNumber), 0) + 1 AS next FROM customers');
  return row.next;
}

export async function createCustomer(fields, user, notes = null) {
  const id = uuidv4();
  const customerNumber = await nextCustomerNumber();
  await runAsync(
    `INSERT INTO customers (id, customerNumber, customerType, name, company, vatNumber, email, phone, street, postalCode, city, language, notes, createdBy, createdByName)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id, customerNumber, fields.customerType, fields.name, fields.company, fields.vatNumber,
      fields.email, fields.phone, fields.street, fields.postalCode, fields.city, fields.language,
      notes, user?.id || null, user?.name || null,
    ]
  );
  return getAsync('SELECT * FROM customers WHERE id = ?', [id]);
}

// Overwrites the client's details with these fields (not its notes or number).
export async function updateCustomerFields(id, fields) {
  await runAsync(
    `UPDATE customers SET customerType = ?, name = ?, company = ?, vatNumber = ?, email = ?, phone = ?,
       street = ?, postalCode = ?, city = ?, language = ?, updatedAt = CURRENT_TIMESTAMP
     WHERE id = ?`,
    [
      fields.customerType, fields.name, fields.company, fields.vatNumber, fields.email, fields.phone,
      fields.street, fields.postalCode, fields.city, fields.language, id,
    ]
  );
}

// Links a quote to its client after the quote was saved, keeping the klantenlijst up to
// date with the details on the latest offer:
// - requestedCustomerId (a string): the client the rep picked; its details take over the
//   quote's (the rep may have corrected an address while making the offer);
// - no client: a new client is made from the quote's details.
// A showroom sheet, a GDPR-anonymized quote or an unfilled "(kopie)" placeholder never
// becomes a client. Returns the client id, or null.
export async function linkQuoteToCustomer(quoteId, requestedCustomerId, user) {
  const quote = await getAsync('SELECT * FROM quotes WHERE id = ?', [quoteId]);
  if (!quote || quote.isShowroom || isPlaceholderCustomerName(quote.customerName)) return null;
  const { fields, error } = customerFieldsFromQuote(quote);
  if (error) return null;

  let customer = requestedCustomerId
    ? await getAsync('SELECT * FROM customers WHERE id = ?', [requestedCustomerId])
    : null;
  if (customer) {
    await updateCustomerFields(customer.id, fields);
  } else {
    customer = await createCustomer(fields, user);
  }
  await runAsync('UPDATE quotes SET customerId = ? WHERE id = ?', [customer.id, quoteId]);
  return customer.id;
}

// The keys that identify the same client across quotes, strongest first.
function identityKeys(fields) {
  const keys = [];
  if (fields.vatNumber) keys.push(`vat:${fields.vatNumber}`);
  if (fields.email) keys.push(`email:${fields.email.toLowerCase()}`);
  const phone = normalizePhone(fields.phone);
  if (phone) keys.push(`phone:${phone}`);
  if (keys.length === 0) {
    // No contact details at all: only the same name at the same address counts as the same client.
    keys.push(`name:${fields.name.toLowerCase()}|${(fields.street || '').toLowerCase()}|${fields.postalCode || ''}`);
  }
  return keys;
}

// Builds the klantenlijst from the quotes made before it existed. Oldest first, so
// klantnummers follow the order clients first came in and the latest offer's details win.
// Quotes sharing a VAT number, e-mail or phone number become one client. Runs on every
// boot but only ever touches quotes without a client, so after the first run there is
// nothing left to do (new quotes are linked when they are saved).
export async function backfillCustomersFromQuotes() {
  const quotes = await allAsync(
    `SELECT * FROM quotes WHERE customerId IS NULL AND isShowroom = 0 AND customerName != ?
     ORDER BY createdAt ASC`,
    [ANONYMIZED_CUSTOMER_NAME]
  );
  if (quotes.length === 0) return 0;

  const byKey = new Map();
  const merged = new Map(); // customerId -> its details so far
  let linked = 0;
  for (const quote of quotes) {
    if (isPlaceholderCustomerName(quote.customerName)) continue;
    const { fields, error } = customerFieldsFromQuote(quote);
    if (error) continue;
    const keys = identityKeys(fields);
    let customerId = keys.map((key) => byKey.get(key)).find(Boolean);
    if (customerId) {
      // A later offer's details win, but a detail it left blank keeps the earlier value.
      const previous = merged.get(customerId);
      const companyOnly = ['company', 'vatNumber'];
      for (const key of Object.keys(fields)) {
        if (fields[key] !== null) continue;
        if (companyOnly.includes(key) && fields.customerType !== 'bedrijf') continue;
        fields[key] = previous[key];
      }
      await updateCustomerFields(customerId, fields);
      identityKeys(fields).forEach((key) => byKey.set(key, customerId));
    } else {
      customerId = (await createCustomer(fields, { id: quote.createdBy, name: quote.createdByName })).id;
    }
    keys.forEach((key) => byKey.set(key, customerId));
    merged.set(customerId, fields);
    await runAsync('UPDATE quotes SET customerId = ? WHERE id = ?', [customerId, quote.id]);
    linked += 1;
  }
  return linked;
}

// What routes/gdpr.js writes over an erased quote's customer name.
export const ANONYMIZED_CUSTOMER_NAME = 'Verwijderd op verzoek (GDPR)';
