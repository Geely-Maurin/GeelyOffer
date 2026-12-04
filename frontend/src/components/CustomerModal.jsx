import React, { useEffect, useState } from 'react'
import { api, formatPrice, formatDate } from '../utils/api'
import { STATUS_LABELS } from '../utils/constants'
import { customerToInfo, customerLabel, EMPTY_CUSTOMER_FIELDS } from '../utils/customerInfo'
import { useAuth } from '../context/AuthContext'
import CustomerForm from './CustomerForm'

// One client of the klantenlijst: its details (editable by any rep), its offers, and a
// shortcut to make a new offer for it. customerId null = a new client.
function CustomerModal({ customerId, onClose, onSaved, onNewQuote }) {
  const { user } = useAuth()
  const isManager = user?.role === 'admin' || user?.role === 'sales_manager'
  const [customer, setCustomer] = useState(null)
  const [info, setInfo] = useState({ ...EMPTY_CUSTOMER_FIELDS, language: 'nl', notes: '' })
  const [loading, setLoading] = useState(!!customerId)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!customerId) return
    let cancelled = false
    api.getCustomer(customerId)
      .then((data) => {
        if (cancelled) return
        setCustomer(data)
        setInfo({ ...customerToInfo(data), notes: data.notes || '' })
      })
      .catch((err) => { if (!cancelled) setError('Kon klant niet laden: ' + err.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [customerId])

  const handleSave = async () => {
    if (!info.customerName.trim()) {
      setError('Vul minstens de naam van de klant in.')
      return
    }
    try {
      setSaving(true)
      setError('')
      const saved = customerId
        ? await api.updateCustomer(customerId, info)
        : await api.createCustomer(info)
      onSaved(saved)
    } catch (err) {
      setError('Opslaan mislukt: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  const handleDelete = async () => {
    if (!window.confirm(
      `${customer.number} ${customerLabel(customer)} uit de klantenlijst verwijderen? ` +
      'De offertes van deze klant blijven bestaan, maar zijn dan niet meer aan een klant gekoppeld.'
    )) return
    try {
      setSaving(true)
      await api.deleteCustomer(customerId)
      onSaved(null)
    } catch (err) {
      setError('Verwijderen mislukt: ' + err.message)
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="section-kicker">{customer ? `Klant ${customer.number}` : 'Klantenlijst'}</div>
            <h2 className="section-title" style={{ marginBottom: 0 }}>
              {customerId ? (customer ? customerLabel(customer) : '...') : 'Nieuwe klant'}
            </h2>
          </div>
          <button className="btn btn-outline" onClick={onClose}>Sluiten</button>
        </div>

        {error && <div className="error">{error}</div>}

        {loading ? (
          <div className="loading" style={{ minHeight: '200px' }}><div className="spinner" /></div>
        ) : (
          <div className="modal-body">
            <div className="modal-main">
              <CustomerForm customerInfo={info} onChange={setInfo} variant="client" excludeCustomerId={customerId || ''} />
              <p className="customer-link-hint" style={{ marginTop: '8px' }}>
                Alleen de naam is verplicht. Offertes die al gemaakt zijn, behouden de gegevens waarmee ze gemaakt werden.
              </p>

              {customer && (
                <>
                  <h3 className="section-title" style={{ fontSize: '1.1rem', marginTop: '20px' }}>
                    Offertes ({customer.quotes.length})
                  </h3>
                  {customer.quotes.length === 0 ? (
                    <p style={{ color: 'var(--muted)' }}>Nog geen offertes voor deze klant.</p>
                  ) : (
                    <div className="table-shell">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Nr.</th>
                            <th>Model</th>
                            <th>Totaal</th>
                            <th>Status</th>
                            <th>Verkoper</th>
                            <th>Datum</th>
                          </tr>
                        </thead>
                        <tbody>
                          {customer.quotes.map((q) => (
                            <tr key={q.id}>
                              <td style={{ whiteSpace: 'nowrap' }}>{q.number}</td>
                              <td>{q.vehicleLabel || '—'}</td>
                              <td style={{ whiteSpace: 'nowrap' }}>{formatPrice(q.totalPrice)}</td>
                              <td><span className={`badge ${q.status}`}>{STATUS_LABELS[q.status] || q.status}</span></td>
                              <td>{q.createdByName || '—'}</td>
                              <td style={{ whiteSpace: 'nowrap' }}>{formatDate(q.createdAt)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>

            <div className="modal-side">
              <div className="btn-group" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <button className="btn btn-primary" onClick={handleSave} disabled={saving}>
                  {saving ? 'Opslaan...' : customerId ? 'Wijzigingen opslaan' : 'Klant toevoegen'}
                </button>
                {customer && onNewQuote && (
                  <button className="btn btn-outline" onClick={() => onNewQuote(customer)} disabled={saving}>
                    Nieuwe offerte voor deze klant
                  </button>
                )}
                <button className="btn btn-outline" onClick={onClose} disabled={saving}>
                  Annuleren
                </button>
                {customer && isManager && (
                  <button className="btn btn-danger" onClick={handleDelete} disabled={saving}>
                    Verwijderen uit klantenlijst
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default CustomerModal
