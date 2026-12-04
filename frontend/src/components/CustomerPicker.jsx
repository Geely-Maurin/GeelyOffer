import React, { useEffect, useRef, useState } from 'react'
import { api } from '../utils/api'
import { customerLabel } from '../utils/customerInfo'

// Search box over the klantenlijst: type a klantnummer, name, company, e-mail, phone, VAT
// number or gemeente, pick a client from the suggestions (mouse, or arrows + Enter).
function CustomerPicker({ onSelect, autoFocus = false }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [active, setActive] = useState(0)
  const requestIdRef = useRef(0)

  // Debounced, and a slower earlier answer never replaces a newer one.
  useEffect(() => {
    const term = query.trim()
    if (term.length < 2) {
      requestIdRef.current += 1
      setResults([])
      setLoading(false)
      return undefined
    }
    const timeout = setTimeout(async () => {
      const requestId = ++requestIdRef.current
      setLoading(true)
      try {
        const data = await api.getCustomers({ search: term, limit: 8 })
        if (requestId !== requestIdRef.current) return
        setResults(data.customers)
        setActive(0)
      } catch {
        if (requestId !== requestIdRef.current) return
        setResults([])
      } finally {
        if (requestId === requestIdRef.current) setLoading(false)
      }
    }, 250)
    return () => clearTimeout(timeout)
  }, [query])

  const choose = (customer) => {
    onSelect(customer)
    setQuery('')
    setResults([])
    setOpen(false)
  }

  const onKeyDown = (e) => {
    if (e.key === 'Escape') { setOpen(false); return }
    if (!results.length) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % results.length) }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => (i - 1 + results.length) % results.length) }
    if (e.key === 'Enter' && open) { e.preventDefault(); choose(results[active]) }
  }

  const showList = open && query.trim().length >= 2

  return (
    <div className="customer-picker">
      <input
        type="search"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true) }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={onKeyDown}
        placeholder="Zoek op klantnummer, naam, bedrijf, e-mail, telefoon of BTW-nummer..."
        aria-label="Zoek in de klantenlijst"
        autoFocus={autoFocus}
      />
      {showList && (
        <div className="customer-picker-results" role="listbox">
          {loading && results.length === 0 && <div className="customer-picker-empty">Zoeken...</div>}
          {!loading && results.length === 0 && <div className="customer-picker-empty">Geen klant gevonden.</div>}
          {results.map((customer, index) => (
            <button
              type="button"
              key={customer.id}
              role="option"
              aria-selected={index === active}
              className={`customer-picker-item ${index === active ? 'active' : ''}`}
              // mousedown rather than click: the input's blur (which closes the list) comes first otherwise
              onMouseDown={(e) => { e.preventDefault(); choose(customer) }}
              onMouseEnter={() => setActive(index)}
            >
              <span className="customer-number">{customer.number}</span>
              <span className="customer-picker-main">
                <strong>{customerLabel(customer)}</strong>
                <span className="customer-picker-sub">
                  {[customer.email, customer.phone, [customer.postalCode, customer.city].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                </span>
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

export default CustomerPicker
