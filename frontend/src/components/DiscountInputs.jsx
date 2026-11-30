import { useState } from 'react'
import { DISCOUNT_TYPES, DISCOUNT_TYPE_LABELS } from '../utils/constants'
import { exclVat, inclVat, roundCents } from '../utils/api'

// Discount controls shared by QuoteBuilder and QuoteEditor.
//
// A fixed discount can be typed either incl. or excl. BTW; the other field follows
// automatically. The single source of truth is always `value` = the incl.-BTW amount in
// whole cents — that's what the backend's calculatePricing deducts from the (VAT-inclusive)
// price, so the end price is computed exactly one way whichever field the rep used.
//
// Round trip is lossless: typing X excl. stores round(X * 1.21) incl., and showing that
// back as round(incl / 1.21) gives X again (the incl. rounding error is at most €0.005,
// which shrinks to < €0.0042 after dividing by 1.21, so it can't flip the cent).
//
// While a field has focus it shows exactly what the rep is typing (a draft string), so it
// isn't reformatted under their cursor; on blur it snaps to the stored, rounded value.
export default function DiscountInputs({ type, value, onTypeChange, onValueChange, maxFixed, idPrefix = 'discount' }) {
  const [editing, setEditing] = useState(null) // 'incl' | 'excl' | null
  const [draft, setDraft] = useState('')

  const clampFixedIncl = (incl) => {
    let v = Math.max(0, roundCents(incl))
    // A fixed discount above the pre-discount total is never meaningful (the backend caps
    // the actual deduction anyway — see calculatePricing — but letting it through here
    // makes PricingSummary show two disagreeing figures for the same discount).
    if (Number.isFinite(maxFixed)) v = Math.min(v, roundCents(maxFixed))
    return v
  }

  const parse = (s) => {
    const n = parseFloat(String(s).replace(',', '.'))
    return Number.isFinite(n) ? n : 0
  }

  const handleFixedChange = (field, raw) => {
    setEditing(field)
    setDraft(raw)
    const n = parse(raw)
    // Excl. input is rounded to cents first, so the rep's own figure is what gets grossed up.
    onValueChange(clampFixedIncl(field === 'excl' ? inclVat(roundCents(n)) : n))
  }

  const shown = (field) => {
    if (editing === field) return draft
    const amount = field === 'incl' ? value : roundCents(exclVat(value))
    return amount ? String(roundCents(amount)) : '0'
  }

  const typeSelect = (
    <div className="form-group" style={{ maxWidth: '220px' }}>
      <label htmlFor={`${idPrefix}-type`}>Type korting</label>
      <select
        id={`${idPrefix}-type`}
        value={type}
        onChange={(e) => { setEditing(null); onTypeChange(e.target.value); onValueChange(0) }}
      >
        {DISCOUNT_TYPES.map((t) => (
          <option key={t} value={t}>{DISCOUNT_TYPE_LABELS[t]}</option>
        ))}
      </select>
    </div>
  )

  if (type === 'percentage') {
    return (
      <div className="form-row">
        {typeSelect}
        <div className="form-group" style={{ maxWidth: '220px' }}>
          <label htmlFor={`${idPrefix}-value`}>Korting (%)</label>
          <input
            id={`${idPrefix}-value`}
            type="number"
            min="0"
            max="100"
            step="0.5"
            value={value}
            onChange={(e) => onValueChange(Math.min(100, Math.max(0, parse(e.target.value))))}
          />
        </div>
      </div>
    )
  }

  // Fixed amount: the type selector gets its own line so the incl. and excl. BTW fields
  // always sit side by side (the form-row grid has two columns).
  return (
    <>
      {typeSelect}
      <div className="form-row">
        <div className="form-group">
          <label htmlFor={`${idPrefix}-incl`}>Korting incl. BTW (€)</label>
          <input
            id={`${idPrefix}-incl`}
            type="number"
            min="0"
            max={maxFixed}
            step="0.01"
            value={shown('incl')}
            onChange={(e) => handleFixedChange('incl', e.target.value)}
            onBlur={() => setEditing(null)}
          />
        </div>
        <div className="form-group">
          <label htmlFor={`${idPrefix}-excl`}>Korting excl. BTW (€)</label>
          <input
            id={`${idPrefix}-excl`}
            type="number"
            min="0"
            max={Number.isFinite(maxFixed) ? roundCents(exclVat(maxFixed)) : undefined}
            step="0.01"
            value={shown('excl')}
            onChange={(e) => handleFixedChange('excl', e.target.value)}
            onBlur={() => setEditing(null)}
          />
        </div>
      </div>
    </>
  )
}
