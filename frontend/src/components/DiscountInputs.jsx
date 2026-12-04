import { useEffect, useState } from 'react'
import { DISCOUNT_TYPES, DISCOUNT_TYPE_LABELS, EXCEPTION_LIST_DISCOUNT, DEAL_TYPE_LABELS, dealTypeOptions, dealTypePercentage, exceptionListLowersPrice } from '../utils/constants'
import { exclVat, inclVat, roundCents, formatPrice } from '../utils/api'

// The trim's BMS-korting (vehicles.bmsDiscount, excl. BTW) as the incl.-BTW amount the
// discount fields store, or 0 when the trim has none.
export function bmsDiscountIncl(vehicle) {
  const excl = Number(vehicle?.bmsDiscount) || 0
  return excl > 0 ? roundCents(inclVat(excl)) : 0
}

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
//
// `dealType` is the type verkoop (BMS-actie, fleet, leasemaatschappij, Ayvens, or none),
// limited to what the chosen trim (`vehicle`) allows. Picking one fills in its discount:
// the trim's BMS amount as a fixed discount, or the fleet/lease percentage. The rep can
// still type another amount or a nettoprijs after that; the deal type stays, because the
// berekeningsblad uses it to know what Geely pays.
//
// "Geen actie" ('none') takes only a nettoprijs: no type korting, and ticking the paars box
// leaves the nettoprijs as typed (the €500 is then only Geely's support on the
// berekeningsblad, see exceptionListLowersPrice).
//
// type 'net' (nettoprijs) uses the same incl./excl. pair, but for the end price: the rep
// types what the customer pays and the backend works out the discount (no other discount
// applies on top). `actualTotal` is the total the pricing came back with, to flag a net
// price that can't be reached (below the non-discountable items, or above the list price).
//
// `netOnly` (tweedehands wagen): only the nettoprijs fields, no type verkoop, other
// discount types or uitzonderingslijst.
//
// `exceptionList` is the "Auto op uitzonderingslijst (paars)" checkbox: €500 incl. BTW extra
// on top of whichever discount is entered (for a net price: the total ends €500 below it).
// `exceptionListDiscount` is what the pricing actually took off for it.
export default function DiscountInputs({ type, value, onTypeChange, onValueChange, maxFixed, vehicle, dealType = 'none', onDealTypeChange, netOnly = false, actualTotal, exceptionList = false, onExceptionListChange, exceptionListDiscount = 0, idPrefix = 'discount' }) {
  const [editing, setEditing] = useState(null) // 'incl' | 'excl' | null
  const [draft, setDraft] = useState('')

  // Geen actie: only a nettoprijs. A quote that lands on 'none' with another discount type
  // (a new offer, or a deal type the chosen trim doesn't have) starts from the list price.
  const netForNoDeal = !!onDealTypeChange && !netOnly && dealType === 'none'
  useEffect(() => {
    if (netForNoDeal && type !== 'net') {
      setEditing(null)
      onTypeChange('net')
      onValueChange(0)
    }
  }, [netForNoDeal, type])
  const paarsLowersPrice = exceptionListLowersPrice(dealType, exceptionList)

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

  const bmsIncl = bmsDiscountIncl(vehicle)
  const dealOptionLabel = (t) => {
    if (t === 'bms') return `${DEAL_TYPE_LABELS.bms} (${formatPrice(Number(vehicle.bmsDiscount))} excl. BTW · ${formatPrice(bmsIncl)} incl. BTW)`
    const pct = dealTypePercentage(t, vehicle)
    return pct !== null ? `${DEAL_TYPE_LABELS[t]} (${pct}%)` : DEAL_TYPE_LABELS[t]
  }
  const applyDeal = (t) => {
    setEditing(null)
    onDealTypeChange(t)
    if (t === 'none') {
      // Keep what the customer pays now as the nettoprijs.
      onTypeChange('net')
      onValueChange(Number.isFinite(actualTotal) ? roundCents(actualTotal) : 0)
    } else if (t === 'bms') {
      onTypeChange('fixed')
      onValueChange(clampFixedIncl(bmsIncl))
    } else if (dealTypePercentage(t, vehicle) !== null) {
      onTypeChange('percentage')
      onValueChange(dealTypePercentage(t, vehicle))
    }
  }
  const dealSelect = onDealTypeChange && !netOnly && (
    <div className="form-group">
      <label htmlFor={`${idPrefix}-deal`}>Type verkoop</label>
      <select id={`${idPrefix}-deal`} value={dealType} onChange={(e) => applyDeal(e.target.value)}>
        {dealTypeOptions(vehicle).map((t) => (
          <option key={t} value={t}>{dealOptionLabel(t)}</option>
        ))}
      </select>
      <div className="discount-hint">
        {dealType === 'none'
          ? 'Geen actie: vul enkel de nettoprijs in. Kies een type verkoop om de korting volgens het BMS-overzicht in te vullen.'
          : 'De korting is ingevuld volgens het BMS-overzicht. Je kan ze nog aanpassen of een nettoprijs invullen.'}
      </div>
    </div>
  )

  const exceptionListToggle = onExceptionListChange && !netOnly && (
    <label className="exception-list-toggle" htmlFor={`${idPrefix}-exception-list`}>
      <input
        id={`${idPrefix}-exception-list`}
        type="checkbox"
        checked={exceptionList}
        onChange={(e) => onExceptionListChange(e.target.checked)}
      />
      <span className="exception-list-swatch" aria-hidden="true" />
      {netForNoDeal
        ? <>Auto op uitzonderingslijst (paars): {formatPrice(EXCEPTION_LIST_DISCOUNT)} support van Geely, de nettoprijs blijft dezelfde</>
        : <>Auto op uitzonderingslijst (paars): extra {formatPrice(EXCEPTION_LIST_DISCOUNT)} korting incl. BTW</>}
    </label>
  )

  const typeSelect = (
    <div className="form-group" style={{ maxWidth: '220px' }}>
      <label htmlFor={`${idPrefix}-type`}>Type korting</label>
      <select
        id={`${idPrefix}-type`}
        value={type}
        onChange={(e) => {
          setEditing(null)
          onTypeChange(e.target.value)
          // A net price starts at the price without discount, so the rep only edits it down.
          onValueChange(e.target.value === 'net' && Number.isFinite(maxFixed) ? roundCents(maxFixed) : 0)
        }}
      >
        {DISCOUNT_TYPES.map((t) => (
          <option key={t} value={t}>{DISCOUNT_TYPE_LABELS[t]}</option>
        ))}
      </select>
    </div>
  )

  if (type === 'percentage') {
    return (
      <>
      {dealSelect}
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
      {exceptionListToggle}
      </>
    )
  }

  const what = type === 'net' ? 'Nettoprijs' : 'Korting'
  // Only once the rep leaves the field, so it doesn't flash while they type.
  // The exception-list discount comes off the net price, so the expected total is that much lower.
  const netUnreachable = type === 'net' && editing === null && value > 0 && Number.isFinite(actualTotal) && roundCents(actualTotal) !== roundCents(value - (paarsLowersPrice ? exceptionListDiscount : 0))

  // Fixed amount / net price: the type selector gets its own line so the incl. and excl.
  // BTW fields always sit side by side (the form-row grid has two columns).
  return (
    <>
      {dealSelect}
      {!netOnly && !netForNoDeal && typeSelect}
      <div className="form-row">
        <div className="form-group">
          <label htmlFor={`${idPrefix}-incl`}>{what} incl. BTW (€)</label>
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
          <label htmlFor={`${idPrefix}-excl`}>{what} excl. BTW (€)</label>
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
      {type === 'net' && (
        <div className={netUnreachable ? 'error' : 'discount-hint'}>
          {netUnreachable
            ? `Deze nettoprijs is niet haalbaar: de eindprijs wordt ${formatPrice(actualTotal)}. Opties die niet kortbaar zijn (zoals het Delivery Pack) tellen altijd volledig mee, en de nettoprijs kan niet boven de prijs zonder korting liggen.`
            : paarsLowersPrice
              ? `Vul de nettoprijs in; de ${formatPrice(EXCEPTION_LIST_DISCOUNT)} van de uitzonderingslijst gaat er nog af.`
              : 'Vul de eindprijs in die de klant betaalt; de korting wordt daaruit berekend.'}
        </div>
      )}
      {exceptionListToggle}
    </>
  )
}
