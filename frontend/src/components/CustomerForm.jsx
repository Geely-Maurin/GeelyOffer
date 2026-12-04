import React, { useEffect, useRef, useState } from 'react'
import { api, formatPrice, formatDate } from '../utils/api'
import { STATUS_LABELS, QUOTE_LANGUAGES, QUOTE_LANGUAGE_LABELS } from '../utils/constants'
import { customerToInfo, customerLabel, EMPTY_CUSTOMER_FIELDS } from '../utils/customerInfo'
import CustomerPicker from './CustomerPicker'

// The customer's details. variant "quote" (an offer): pick the client from the
// klantenlijst, or type a new one in (it is added to the klantenlijst when the offer is
// saved). variant "client": a client's own record in the klantenlijst; excludeCustomerId
// is that client, so it never warns about itself.
function CustomerForm({ customerInfo, onChange, excludeId, variant = 'quote', excludeCustomerId }) {
  const isQuote = variant === 'quote'
  const [vatLookupLoading, setVatLookupLoading] = useState(false)
  const [vatLookupError, setVatLookupError] = useState('')
  const [history, setHistory] = useState([])
  // Clients in the klantenlijst with the e-mail, phone or VAT number typed in
  const [matches, setMatches] = useState([])
  // The client this offer is linked to, for its klantnummer
  const [linkedCustomer, setLinkedCustomer] = useState(null)
  const linkedId = isQuote ? customerInfo.customerId || null : null

  useEffect(() => {
    if (!linkedId) { setLinkedCustomer(null); return undefined }
    if (linkedCustomer?.id === linkedId) return undefined
    let cancelled = false
    api.getCustomer(linkedId)
      .then((customer) => { if (!cancelled) setLinkedCustomer(customer) })
      // Removed from the klantenlijst since: the offer is saved as a new client.
      .catch(() => { if (!cancelled) setLinkedCustomer(null) })
    return () => { cancelled = true }
  }, [linkedId]) // eslint-disable-line react-hooks/exhaustive-deps

  const selectCustomer = (customer) => {
    setLinkedCustomer(customer)
    setMatches([])
    setHistory([])
    setVatLookupError('')
    onChange({ ...customerInfo, ...customerToInfo(customer) })
  }

  const unlinkCustomer = () => {
    setLinkedCustomer(null)
    setMatches([])
    setHistory([])
    onChange({ ...customerInfo, ...EMPTY_CUSTOMER_FIELDS })
  }
  // Email, phone, and VAT number each fire checkHistory independently on blur — tabbing
  // through the form quickly can have two lookups in flight at once, and without this a
  // slower-but-earlier one resolving last would overwrite a newer, more complete result
  // with a stale one (e.g. an outdated "no history" after a real match was already shown).
  const historyRequestIdRef = useRef(0)

  // Checks whether this customer (by e-mail, phone, or VAT number) already has quotes
  // elsewhere in the system, so a rep can recognize a repeat customer instead of treating
  // every quote as a first contact. Fired on blur rather than on every keystroke.
  const checkHistory = async (info) => {
    const requestId = ++historyRequestIdRef.current
    if (!info.customerEmail && !info.customerPhone && !info.customerVatNumber) {
      setHistory([])
      setMatches([])
      return
    }
    const identifiers = {
      email: info.customerEmail,
      phone: info.customerPhone,
      vatNumber: info.customerType === 'bedrijf' ? info.customerVatNumber : '',
    }
    // A failed lookup shouldn't block filling in the rest of the form — just skip the notice.
    const [pastQuotes, knownClients] = await Promise.all([
      isQuote ? api.getCustomerHistory({ ...identifiers, excludeId }).catch(() => []) : [],
      api.matchCustomers({ ...identifiers, excludeId: excludeCustomerId || '' }).catch(() => []),
    ])
    if (requestId !== historyRequestIdRef.current) return
    setHistory(pastQuotes)
    setMatches(knownClients.filter((c) => c.id !== info.customerId))
  }

  const handleChange = (field, value) => {
    onChange({
      ...customerInfo,
      [field]: value
    })
  }

  const isBedrijf = customerInfo.customerType === 'bedrijf'

  const handleTypeChange = (type) => {
    setVatLookupError('')
    handleChange('customerType', type)
  }

  // Looks the VAT number up via VIES (backend/src/routes/vatLookup.js) and fills in the
  // company name + address it returns in one update, so a partial customerInfo spread
  // from a stale closure never overwrites one of the fields being filled.
  const handleVatLookup = async () => {
    const vatNumber = (customerInfo.customerVatNumber || '').trim()
    if (!vatNumber) return
    setVatLookupError('')
    setVatLookupLoading(true)
    try {
      const result = await api.lookupVat(vatNumber)
      onChange({
        ...customerInfo,
        customerCompany: result.companyName,
        customerStreet: result.street,
        customerPostalCode: result.postalCode,
        customerCity: result.city,
      })
    } catch (err) {
      setVatLookupError(err.message)
    } finally {
      setVatLookupLoading(false)
    }
  }

  return (
    <div>
      {isQuote && (
        <div className="customer-link">
          {linkedId ? (
            <div className="customer-linked">
              <span>
                Klant uit de klantenlijst:{' '}
                {linkedCustomer ? (
                  <><span className="customer-number">{linkedCustomer.number}</span> <strong>{customerLabel(linkedCustomer)}</strong></>
                ) : '...'}
                <span className="customer-linked-hint">Wijzigingen hieronder worden ook in de klantenlijst bewaard.</span>
              </span>
              <button type="button" className="btn btn-outline" onClick={unlinkCustomer}>Andere klant</button>
            </div>
          ) : (
            <>
              <label>Klant zoeken in de klantenlijst</label>
              <CustomerPicker onSelect={selectCustomer} />
              <div className="customer-link-hint">
                Nieuwe klant? Vul de gegevens hieronder in — bij het opslaan krijgt de klant een klantnummer.
              </div>
            </>
          )}
        </div>
      )}

      {matches.length > 0 && (
        <div className="customer-history-notice">
          <strong>{isQuote ? 'Deze klant staat al in de klantenlijst' : 'Let op: deze gegevens staan al bij een andere klant'}</strong>
          <ul>
            {matches.map((c) => (
              <li key={c.id}>
                <span className="customer-number">{c.number}</span> {customerLabel(c)}
                {[c.email, c.phone, c.city].filter(Boolean).length > 0 && ` · ${[c.email, c.phone, c.city].filter(Boolean).join(' · ')}`}
                {isQuote && (
                  <button type="button" className="link-button" onClick={() => selectCustomer(c)}>Gebruik deze klant</button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {isQuote && history.length > 0 && (
        <div className="customer-history-notice">
          <strong>Bekende klant</strong> — {history.length === 1 ? 'eerder gevonden offerte' : `${history.length} eerder gevonden offertes`}:
          <ul>
            {history.map((h) => (
              <li key={h.id}>
                {h.vehicleLabel || 'Offerte'} · {formatPrice(h.totalPrice)} · {STATUS_LABELS[h.status] || h.status} · {formatDate(h.createdAt)}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="customerType">Type klant</label>
          <select
            id="customerType"
            value={customerInfo.customerType || 'particulier'}
            onChange={(e) => handleTypeChange(e.target.value)}
          >
            <option value="particulier">Particulier</option>
            <option value="bedrijf">Bedrijf</option>
          </select>
        </div>
        <div className="form-group">
          <label htmlFor="language">{isQuote ? 'Taal offerte (PDF & e-mail)' : 'Voorkeurstaal (offerte & e-mail)'}</label>
          <select
            id="language"
            value={customerInfo.language || 'nl'}
            onChange={(e) => handleChange('language', e.target.value)}
          >
            {QUOTE_LANGUAGES.map((lang) => (
              <option key={lang} value={lang}>{QUOTE_LANGUAGE_LABELS[lang]}</option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="name">Volledige naam *</label>
          <input
            id="name"
            type="text"
            value={customerInfo.customerName}
            onChange={(e) => handleChange('customerName', e.target.value)}
            placeholder="Jan Janssens"
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="email">E-mail *</label>
          <input
            id="email"
            type="email"
            value={customerInfo.customerEmail}
            onChange={(e) => handleChange('customerEmail', e.target.value)}
            onBlur={(e) => checkHistory({ ...customerInfo, customerEmail: e.target.value })}
            placeholder="jan@voorbeeld.com"
            required
          />
        </div>
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="phone">Telefoon *</label>
          <input
            id="phone"
            type="tel"
            value={customerInfo.customerPhone}
            onChange={(e) => handleChange('customerPhone', e.target.value)}
            onBlur={(e) => checkHistory({ ...customerInfo, customerPhone: e.target.value })}
            placeholder="+32 2 123 45 67"
            required
          />
        </div>
        {isBedrijf && (
          <div className="form-group">
            <label htmlFor="vat">BTW-nummer *</label>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                id="vat"
                type="text"
                value={customerInfo.customerVatNumber || ''}
                onChange={(e) => handleChange('customerVatNumber', e.target.value)}
                onBlur={(e) => checkHistory({ ...customerInfo, customerVatNumber: e.target.value })}
                placeholder="BE 0123.456.789"
                style={{ flex: 1 }}
                required
              />
              <button
                type="button"
                className="btn btn-outline"
                onClick={handleVatLookup}
                disabled={vatLookupLoading || !(customerInfo.customerVatNumber || '').trim()}
                style={{ whiteSpace: 'nowrap' }}
              >
                {vatLookupLoading ? 'Bezig...' : 'Opzoeken'}
              </button>
            </div>
            {vatLookupError && <div className="error" style={{ marginTop: '6px' }}>{vatLookupError}</div>}
          </div>
        )}
      </div>

      {isBedrijf && (
        <div className="form-group">
          <label htmlFor="company">Bedrijfsnaam *</label>
          <input
            id="company"
            type="text"
            value={customerInfo.customerCompany || ''}
            onChange={(e) => handleChange('customerCompany', e.target.value)}
            placeholder="Naam van het bedrijf"
            required
          />
        </div>
      )}

      <div className="form-group">
        <label htmlFor="street">Straat + nr *</label>
        <input
          id="street"
          type="text"
          value={customerInfo.customerStreet || ''}
          onChange={(e) => handleChange('customerStreet', e.target.value)}
          placeholder="Ovenstraat 15"
          required
        />
      </div>

      <div className="form-row">
        <div className="form-group">
          <label htmlFor="postalCode">Postcode *</label>
          <input
            id="postalCode"
            type="text"
            value={customerInfo.customerPostalCode || ''}
            onChange={(e) => handleChange('customerPostalCode', e.target.value)}
            placeholder="8800"
            required
          />
        </div>
        <div className="form-group">
          <label htmlFor="city">Gemeente *</label>
          <input
            id="city"
            type="text"
            value={customerInfo.customerCity || ''}
            onChange={(e) => handleChange('customerCity', e.target.value)}
            placeholder="Roeselare"
            required
          />
        </div>
      </div>

      <div className="form-group">
        <label htmlFor="notes">{isQuote ? 'Opmerkingen' : 'Notities over de klant'}</label>
        <textarea
          id="notes"
          value={customerInfo.notes || ''}
          onChange={(e) => handleChange('notes', e.target.value)}
          placeholder={isQuote ? 'Eventuele speciale verzoeken of opmerkingen...' : 'Bv. voorkeuren, beste moment om te bellen... (alleen intern zichtbaar)'}
          rows="4"
          style={{ width: '100%' }}
        ></textarea>
      </div>
    </div>
  )
}

export default CustomerForm
