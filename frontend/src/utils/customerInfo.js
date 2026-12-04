// Naam, e-mail, telefoon en volledig adres are always required; a "bedrijf" customer
// additionally needs a company name and VAT number — so the offer always carries
// everything needed to actually contact and (for a company) invoice the customer.
// Listed in the order CustomerForm shows them; `label` matches the form's own label and
// `inputId` is that input's id, so the pop-up can name the field and jump to it.
const REQUIRED_FIELDS = [
  { key: 'customerName', label: 'Volledige naam', inputId: 'name' },
  { key: 'customerEmail', label: 'E-mail', inputId: 'email' },
  { key: 'customerPhone', label: 'Telefoon', inputId: 'phone' },
  { key: 'customerVatNumber', label: 'BTW-nummer', inputId: 'vat', companyOnly: true },
  { key: 'customerCompany', label: 'Bedrijfsnaam', inputId: 'company', companyOnly: true },
  { key: 'customerStreet', label: 'Straat + nr', inputId: 'street' },
  { key: 'customerPostalCode', label: 'Postcode', inputId: 'postalCode' },
  { key: 'customerCity', label: 'Gemeente', inputId: 'city' },
]

// The required customer fields that are still empty (or only spaces), in form order.
export function missingCustomerFields(info) {
  const isBedrijf = info.customerType === 'bedrijf'
  return REQUIRED_FIELDS.filter((field) =>
    (!field.companyOnly || isBedrijf) && !String(info[field.key] ?? '').trim()
  )
}

// A client from the klantenlijst as the customer fields of an offer: what picking a client
// fills in. The offer's own remarks (notes) are not the client's notes and stay as they are.
export function customerToInfo(customer) {
  return {
    customerId: customer.id,
    customerType: customer.customerType || 'particulier',
    customerName: customer.name || '',
    customerCompany: customer.company || '',
    customerVatNumber: customer.vatNumber || '',
    customerEmail: customer.email || '',
    customerPhone: customer.phone || '',
    customerStreet: customer.street || '',
    customerPostalCode: customer.postalCode || '',
    customerCity: customer.city || '',
    language: customer.language || 'nl',
  }
}

// The fields picking a client fills in, emptied again (for "Andere klant").
export const EMPTY_CUSTOMER_FIELDS = {
  customerId: null,
  customerType: 'particulier',
  customerName: '',
  customerCompany: '',
  customerVatNumber: '',
  customerEmail: '',
  customerPhone: '',
  customerStreet: '',
  customerPostalCode: '',
  customerCity: '',
}

// How a client reads in a list: the company first for a bedrijf, else the name.
export function customerLabel(customer) {
  if (customer.customerType === 'bedrijf' && customer.company) return `${customer.company} (${customer.name})`
  return customer.name
}
