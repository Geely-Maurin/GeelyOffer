import React from 'react'
import { formatPrice } from '../utils/api'
import { tradeInValuesFromEntry, enteredTradeInAmount } from '../utils/tradeInVat'

// Margewagen: the price is always incl. BTW. BTW-wagen: the rep enters it incl. or excl.
// BTW and the other amount is calculated at 21% and shown under the field.
const VAT_TYPES = [
  { id: 'marge', label: 'Margewagen' },
  { id: 'btw', label: 'BTW-wagen' },
]
const PRICE_BASES = [
  { id: 'incl', label: 'incl. BTW' },
  { id: 'excl', label: 'excl. BTW' },
]

const RADIO_LABEL = { display: 'flex', alignItems: 'center', gap: '6px', textTransform: 'none', fontWeight: 600, cursor: 'pointer' }
const RADIO_INPUT = { width: '16px', height: '16px' }

function TradeInForm({ tradeIn, onChange }) {
  const set = (field, value) => onChange({ ...tradeIn, [field]: value })
  // Re-derives both amounts from the number in the field, so switching regime or basis
  // keeps what the rep typed and recalculates the other one.
  const setPrice = (changes, amount = enteredTradeInAmount(tradeIn)) => {
    const next = { ...tradeIn, ...changes }
    onChange({ ...next, ...tradeInValuesFromEntry(next.tradeInVatType, next.tradeInPriceBasis, amount) })
  }
  const isBtw = tradeIn.tradeInVatType === 'btw'
  const entersExcl = isBtw && tradeIn.tradeInPriceBasis === 'excl'
  const entered = enteredTradeInAmount(tradeIn)

  return (
    <div>
      <label style={{ display: 'flex', alignItems: 'center', gap: '8px', textTransform: 'none', fontWeight: 700, marginBottom: tradeIn.tradeInEnabled ? '16px' : 0 }}>
        <input
          type="checkbox"
          checked={tradeIn.tradeInEnabled}
          onChange={(e) => set('tradeInEnabled', e.target.checked)}
          style={{ width: '16px', height: '16px' }}
        />
        Klant heeft een inruilwagen
      </label>

      {tradeIn.tradeInEnabled && (
        <>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tradeInMake">Merk</label>
              <input
                id="tradeInMake"
                type="text"
                value={tradeIn.tradeInMake || ''}
                onChange={(e) => set('tradeInMake', e.target.value)}
                placeholder="Volkswagen"
              />
            </div>
            <div className="form-group">
              <label htmlFor="tradeInModel">Model</label>
              <input
                id="tradeInModel"
                type="text"
                value={tradeIn.tradeInModel || ''}
                onChange={(e) => set('tradeInModel', e.target.value)}
                placeholder="Golf"
              />
            </div>
          </div>
          <div className="form-row">
            <div className="form-group">
              <label htmlFor="tradeInYear">Bouwjaar</label>
              <input
                id="tradeInYear"
                type="number"
                min="1980"
                max={new Date().getFullYear() + 1}
                value={tradeIn.tradeInYear ?? ''}
                onChange={(e) => set('tradeInYear', e.target.value ? parseInt(e.target.value, 10) : '')}
                placeholder="2019"
              />
            </div>
            <div className="form-group">
              <label htmlFor="tradeInMileage">Kilometerstand</label>
              <input
                id="tradeInMileage"
                type="number"
                min="0"
                value={tradeIn.tradeInMileage ?? ''}
                onChange={(e) => set('tradeInMileage', e.target.value ? parseInt(e.target.value, 10) : '')}
                placeholder="85000"
              />
            </div>
          </div>
          <div className="form-group">
            <label>Overname</label>
            <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
              {VAT_TYPES.map((type) => (
                <label key={type.id} style={RADIO_LABEL}>
                  <input
                    type="radio"
                    name="tradeInVatType"
                    checked={tradeIn.tradeInVatType === type.id}
                    onChange={() => setPrice({ tradeInVatType: type.id })}
                    style={RADIO_INPUT}
                  />
                  {type.label}
                </label>
              ))}
            </div>
          </div>
          {isBtw && (
            <div className="form-group">
              <label>Prijs ingeven</label>
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                {PRICE_BASES.map((basis) => (
                  <label key={basis.id} style={RADIO_LABEL}>
                    <input
                      type="radio"
                      name="tradeInPriceBasis"
                      checked={(tradeIn.tradeInPriceBasis || 'incl') === basis.id}
                      onChange={() => setPrice({ tradeInPriceBasis: basis.id })}
                      style={RADIO_INPUT}
                    />
                    {basis.label}
                  </label>
                ))}
              </div>
            </div>
          )}
          <div className="form-group" style={{ maxWidth: '260px' }}>
            <label htmlFor="tradeInValue">Inruilprijs {entersExcl ? 'excl.' : 'incl.'} BTW (€)</label>
            <input
              id="tradeInValue"
              type="number"
              min="0"
              step="50"
              value={entered ?? ''}
              onChange={(e) => setPrice({}, e.target.value !== '' ? parseFloat(e.target.value) : 0)}
              placeholder="0"
            />
          </div>
          {isBtw && tradeIn.tradeInValue > 0 && (
            <p style={{ fontSize: '0.85rem', marginTop: '-4px' }}>
              {entersExcl
                ? <>Incl. 21% BTW: <strong>{formatPrice(tradeIn.tradeInValue)}</strong></>
                : <>Excl. BTW: <strong>{formatPrice(tradeIn.tradeInValueExclVat)}</strong></>}
              {' '}· BTW: {formatPrice(Math.round((tradeIn.tradeInValue - tradeIn.tradeInValueExclVat) * 100) / 100)}
            </p>
          )}
          {tradeIn.tradeInVatType === 'marge' && (
            <p style={{ color: 'var(--muted)', fontSize: '0.8rem', marginTop: '-4px' }}>
              Margeregeling: de prijs is altijd incl. BTW, de BTW wordt niet apart vermeld.
            </p>
          )}
          {!tradeIn.tradeInVatType && tradeIn.tradeInValue > 0 && (
            <p style={{ color: 'var(--danger, #b42318)', fontSize: '0.8rem', marginTop: '-4px' }}>
              Kies of het een margewagen of een BTW-wagen is.
            </p>
          )}
          <p style={{ color: 'var(--muted)', fontSize: '0.8rem', marginTop: '-4px' }}>
            Het bedrag incl. BTW wordt apart getoond als aftrek op de offerte (saldo) en heeft geen
            invloed op de BTW-berekening van het voertuig zelf.
          </p>
        </>
      )}
    </div>
  )
}

export default TradeInForm
