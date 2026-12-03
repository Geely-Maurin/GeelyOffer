import { useEffect, useState } from 'react'
import { api, formatPrice } from '../utils/api'

const GROUP_LABELS = { stock: 'Stockwagen', demo: 'Demowagen', press: 'Perswagen' }
const STATUS_LABELS = { available: 'Beschikbaar', reserved: 'Gereserveerd' }

// "Wagen uit de stocklijst": the rep types the last 5 (or more) characters of the chassis
// number and picks the car; QuoteBuilder then fills in model, version, colour and interior
// (and for a tweedehands wagen the VKP as nettoprijs). Read-only: nothing is reserved in
// the stock list. Hidden when the link isn't set up on the server.
export default function StockLookup({ linked, onPick, onUnlink }) {
  const [configured, setConfigured] = useState(false)
  const [suffix, setSuffix] = useState('')
  const [results, setResults] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    api.stockLinkStatus().then((s) => setConfigured(!!s.configured)).catch(() => setConfigured(false))
  }, [])

  if (!configured) return null

  if (linked) {
    return (
      <div className="stock-lookup stock-lookup--linked">
        <div>
          <strong>Wagen uit de stocklijst:</strong> {linked.vin}
          <span className="stock-lookup-meta"> · {[linked.model, linked.version, linked.color].filter(Boolean).join(' · ')}</span>
          {linked.unmatched?.length > 0 && (
            <div className="discount-hint">Niet automatisch ingevuld, kies zelf: {linked.unmatched.join(', ')}.</div>
          )}
        </div>
        <button type="button" className="btn btn-outline" onClick={onUnlink}>Ontkoppelen</button>
      </div>
    )
  }

  const search = async (e) => {
    e.preventDefault()
    const value = suffix.replace(/\s+/g, '').toUpperCase()
    if (value.length < 5) {
      setError('Geef minstens de laatste 5 tekens van het chassisnummer.')
      return
    }
    setBusy(true)
    setError('')
    setResults(null)
    try {
      const { cars } = await api.lookupStockCar(value)
      setResults(cars)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="stock-lookup">
      <form className="stock-lookup-form" onSubmit={search}>
        <div className="form-group" style={{ marginBottom: 0 }}>
          <label htmlFor="stock-lookup-vin">Wagen uit de stocklijst? Laatste 5 tekens van het chassisnummer</label>
          <input
            id="stock-lookup-vin"
            value={suffix}
            maxLength={17}
            onChange={(e) => setSuffix(e.target.value)}
            placeholder="bv. 00792"
            autoComplete="off"
          />
        </div>
        <button type="submit" className="btn btn-outline" disabled={busy}>{busy ? 'Zoeken...' : 'Zoeken'}</button>
      </form>
      {error && <div className="error" style={{ marginTop: '8px' }}>{error}</div>}
      {results && results.length === 0 && (
        <div className="discount-hint">Geen (onverkochte) Geely-wagen gevonden met dat chassisnummer. Vul de wagen zelf in.</div>
      )}
      {results && results.length > 0 && (
        <ul className="stock-lookup-results">
          {results.map((car) => (
            <li key={car.vin}>
              <button type="button" className="stock-lookup-result" onClick={() => onPick(car)} disabled={!car.vehicleId}>
                <strong>{[car.model, car.version].filter(Boolean).join(' ')}</strong>
                <span>{[car.color, car.interior].filter(Boolean).join(' · ')}</span>
                <span className="stock-lookup-meta">
                  {car.vin} · {GROUP_LABELS[car.group] || car.group}
                  {car.location ? ` · ${car.location}` : ''}
                  {car.status && car.status !== 'available' ? ` · ${STATUS_LABELS[car.status] || car.status}` : ''}
                  {car.vkp ? ` · VKP ${formatPrice(car.vkp)}` : ''}
                </span>
                {!car.vehicleId && <span className="stock-lookup-meta">Dit model staat niet in de offerte-app.</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
