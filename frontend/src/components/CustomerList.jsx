import React, { useEffect, useRef, useState } from 'react'
import { api, formatDate } from '../utils/api'
import CustomerModal from './CustomerModal'
import { useAuth } from '../context/AuthContext'

const LIMIT = 25

// The klantenlijst: every client with their klantnummer. Any rep can search, add and edit
// clients here, and start a new offer for one.
function CustomerList({ onNewQuote }) {
  const { user } = useAuth()
  // The Excel export is for beheerders only (see routes/customers.js)
  const canExport = user?.role === 'admin'
  const [customers, setCustomers] = useState([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // undefined = closed, null = a new client, otherwise the client's id
  const [openCustomerId, setOpenCustomerId] = useState(undefined)

  const requestIdRef = useRef(0)
  const load = async () => {
    const requestId = ++requestIdRef.current
    try {
      setLoading(true)
      setError('')
      const data = await api.getCustomers({ search, page, limit: LIMIT })
      if (requestId !== requestIdRef.current) return
      setCustomers(data.customers)
      setTotal(data.total)
      setTotalPages(data.totalPages)
    } catch (err) {
      if (requestId !== requestIdRef.current) return
      setError('Kon klantenlijst niet laden: ' + err.message)
    } finally {
      if (requestId === requestIdRef.current) setLoading(false)
    }
  }

  useEffect(() => { load() }, [page, search]) // eslint-disable-line react-hooks/exhaustive-deps

  // Debounce the free-text search so we don't fire a request per keystroke
  useEffect(() => {
    const timeout = setTimeout(() => {
      setPage(1)
      setSearch(searchInput.trim())
    }, 300)
    return () => clearTimeout(timeout)
  }, [searchInput])

  return (
    <div>
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', marginBottom: '18px', flexWrap: 'wrap' }}>
          <div>
            <div className="section-kicker">Klanten</div>
            <h2 className="section-title" style={{ marginBottom: 0 }}>Klantenlijst</h2>
          </div>
          <div className="btn-group" style={{ margin: 0 }}>
            {canExport && (
              <a className="btn btn-outline" href={api.customersExcelUrl()}>Exporteer klantenlijst (Excel)</a>
            )}
            <button className="btn btn-primary" onClick={() => setOpenCustomerId(null)}>
              + Nieuwe klant
            </button>
          </div>
        </div>

        <div className="filter-row">
          <input
            type="search"
            placeholder="Zoek op klantnummer, naam, bedrijf, e-mail, telefoon, BTW-nummer of gemeente..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ maxWidth: '480px' }}
            autoFocus
          />
        </div>

        {error && <div className="error">{error}</div>}

        {customers.length === 0 && !loading ? (
          <p style={{ color: 'var(--muted)' }}>
            {search ? 'Geen klanten gevonden.' : 'Nog geen klanten. Ze worden toegevoegd met "+ Nieuwe klant" of bij het maken van een offerte.'}
          </p>
        ) : (
          <div className="table-shell">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Klantnr.</th>
                  <th>Klant</th>
                  <th>Contact</th>
                  <th>Adres</th>
                  <th>Offertes</th>
                  <th>Laatste offerte</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id} className="clickable-row" onClick={() => setOpenCustomerId(c.id)}>
                    <td style={{ whiteSpace: 'nowrap' }}><span className="customer-number">{c.number}</span></td>
                    <td>
                      {c.customerType === 'bedrijf' && c.company ? (
                        <>
                          <div style={{ fontWeight: 700 }}>{c.company}</div>
                          <div style={{ fontSize: '0.8rem', color: 'var(--muted)' }}>{c.name}{c.vatNumber ? ` · ${c.vatNumber}` : ''}</div>
                        </>
                      ) : (
                        <div style={{ fontWeight: 700 }}>{c.name}</div>
                      )}
                    </td>
                    <td style={{ fontSize: '0.85rem' }}>
                      <div>{c.email || '—'}</div>
                      {c.phone && <div style={{ color: 'var(--muted)' }}>{c.phone}</div>}
                    </td>
                    <td style={{ fontSize: '0.85rem' }}>
                      {c.street && <div>{c.street}</div>}
                      <div style={{ color: 'var(--muted)' }}>{[c.postalCode, c.city].filter(Boolean).join(' ') || (c.street ? '' : '—')}</div>
                    </td>
                    <td>{c.quoteCount}</td>
                    <td style={{ whiteSpace: 'nowrap' }}>{c.lastQuoteAt ? formatDate(c.lastQuoteAt) : '—'}</td>
                    <td>
                      <button className="btn btn-outline" onClick={(e) => { e.stopPropagation(); setOpenCustomerId(c.id) }}>
                        Bekijken
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div className="pagination">
            <button className="btn btn-outline" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>
              ← Vorige
            </button>
            <span>Pagina {page} van {totalPages} ({total} klanten)</span>
            <button className="btn btn-outline" onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages}>
              Volgende →
            </button>
          </div>
        )}
      </div>

      {openCustomerId !== undefined && (
        <CustomerModal
          customerId={openCustomerId}
          onClose={() => setOpenCustomerId(undefined)}
          onSaved={() => { setOpenCustomerId(undefined); load() }}
          onNewQuote={onNewQuote}
        />
      )}
    </div>
  )
}

export default CustomerList
