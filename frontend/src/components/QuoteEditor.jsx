import React, { useEffect, useState } from 'react'
import { api } from '../utils/api'
import {
  QUOTE_STATUSES, STATUS_LABELS,
  SINGLE_SELECT_CATEGORIES, isEuroDiscount, isDealTypeAllowed, exceptionListLowersPrice,
} from '../utils/constants'
import { accessoriesForVehicle, standardPaintFor } from '../utils/accessoryScope'
import { missingCustomerFields } from '../utils/customerInfo'
import { useAuth } from '../context/AuthContext'
import CustomerForm from './CustomerForm'
import TradeInForm from './TradeInForm'
import { TRADE_IN_DEFAULTS, tradeInVatTypeMissing } from '../utils/tradeInVat'
import MissingCustomerInfoModal from './MissingCustomerInfoModal'
import AccessoriesSelector from './AccessoriesSelector'
import PricingSummary from './PricingSummary'
import DiscountInputs from './DiscountInputs'
import UsedCarFields, { usedCarComplete, usedCarPayload } from './UsedCarFields'

function QuoteEditor({ quoteId, onClose, onSaved }) {
  const { user } = useAuth()
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // Required customer fields still empty when "Wijzigingen opslaan" was clicked; non-null
  // shows the pop-up listing them.
  const [missingFields, setMissingFields] = useState(null)

  const [vehicle, setVehicle] = useState(null)
  const [accessoriesCatalog, setAccessoriesCatalog] = useState([])
  const [selectedAccessories, setSelectedAccessories] = useState([])
  const [discountType, setDiscountType] = useState('percentage')
  const [discountValue, setDiscountValue] = useState(0)
  const [exceptionList, setExceptionList] = useState(false)
  const [dealType, setDealType] = useState('none')
  // Tweedehands wagen: km-stand and 1ste inschrijving; only a nettoprijs as discount.
  const [isUsed, setIsUsed] = useState(false)
  const [usedCar, setUsedCar] = useState({ usedMileage: '', usedFirstRegistration: '' })
  // Chassis number of the stock-list car this offer was made for (read-only here).
  const [stockVin, setStockVin] = useState(null)
  const [status, setStatus] = useState('draft')
  const [customerInfo, setCustomerInfo] = useState({
    customerId: null,
    customerName: '', customerEmail: '', customerPhone: '',
    customerType: 'particulier', customerCompany: '', customerVatNumber: '',
    customerStreet: '', customerPostalCode: '', customerCity: '', notes: '', language: 'nl',
  })
  const [tradeIn, setTradeIn] = useState({
    tradeInEnabled: false, tradeInMake: '', tradeInModel: '',
    tradeInYear: '', tradeInMileage: '', tradeInValue: 0,
    ...TRADE_IN_DEFAULTS,
  })
  const [pricing, setPricing] = useState(null)
  // The quote's status as it was when THIS edit session loaded — not the live `status`
  // state below, which the rep might be about to change. A customer who already accepted
  // this quote signed off on a specific price/configuration, so a plain rep shouldn't be
  // able to silently change it afterward (the backend enforces this too, on PUT /:id — see
  // routes/quotes.js); a manager still can, to correct a genuine mistake.
  const [originalStatus, setOriginalStatus] = useState('draft')
  const isLockedAccepted = originalStatus === 'accepted' && !['admin', 'sales_manager'].includes(user.role)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        setLoading(true)
        const [quote, catalog] = await Promise.all([api.getQuote(quoteId), api.getAccessories()])
        if (cancelled) return

        const vehicleData = await api.getVehicle(quote.selectedVehicleId)
        if (cancelled) return

        setVehicle(vehicleData)
        setAccessoriesCatalog(catalog)
        // Rebuild the selected-options list from the quote's saved line items by matching
        // names against the catalog — but only against options actually scoped to this
        // exact trim (accessoryAppliesToVehicle), so opening a quote never silently picks
        // up a same-named option meant for a different model or trim.
        // If the catalog somehow holds two options with the same name that both apply to
        // this vehicle (e.g. a "Delivery Pack" that has drifted to also being "all models"
        // alongside the model-specific one), keep only one per name — preferring the more
        // specific row — so the quote doesn't load, show and re-save that line twice.
        const matched = accessoriesForVehicle(catalog, vehicleData).filter((acc) =>
          quote.items?.some((item) => item.itemName === acc.name)
        )
        const scopeCount = (a) => (a.vehicleModels?.length || 0) + (a.vehicleTrims?.length || 0)
        const dedupedByName = []
        for (const acc of matched) {
          const i = dedupedByName.findIndex((a) => a.name === acc.name)
          if (i === -1) dedupedByName.push(acc)
          else if (scopeCount(acc) && !scopeCount(dedupedByName[i])) dedupedByName[i] = acc
        }
        // Saved lines that match no catalog option for this trim are the salesperson's own
        // accessories (or an option since removed from the catalog): keep them as custom
        // lines at their saved price, so editing the quote doesn't silently drop them.
        const customLines = (quote.items || [])
          .filter((item) => !dedupedByName.some((acc) => acc.name === item.itemName))
          // An older quote's shared "Standaardkleur: Wit" on a model that now has its own free
          // colour is not kept: the model's own standard colour is filled in instead.
          .filter((item) => item.itemName !== 'Standaardkleur: Wit')
          .map((item) => ({
            id: `custom-${item.id}`,
            custom: true,
            name: item.itemName,
            price: item.unitPrice,
            quantity: item.quantity || 1,
            // A colour or upholstery whose catalog row was switched off keeps its slot, so
            // it still counts as the quote's colour instead of turning into an accessory.
            category: /^(Metallic|Standaardlak|Standaardkleur):/.test(item.itemName)
              ? 'exterior'
              : item.itemName.startsWith('Bekleding:') ? 'interior'
              : item.itemName.startsWith('Club Serenity:') ? 'onderhoud' : 'techniek',
            discountable: !!item.discountable,
          }))
        setSelectedAccessories([...dedupedByName, ...customLines])
        let loadedDiscountType = quote.discountType || 'percentage'
        let loadedDiscountValue = (isEuroDiscount(loadedDiscountType) ? quote.discountEuro : quote.discountPercentage) || 0
        // "Geen actie" only takes a nettoprijs, and paars no longer comes off it: an older
        // offer that had a korting or paars on top opens with what the customer pays now
        // as its nettoprijs, so its price doesn't move.
        if ((quote.dealType || 'none') === 'none' && (loadedDiscountType !== 'net' || quote.exceptionList)) {
          loadedDiscountType = 'net'
          loadedDiscountValue = quote.totalPrice
        }
        setDiscountType(loadedDiscountType)
        setDiscountValue(loadedDiscountValue)
        setExceptionList(!!quote.exceptionList)
        setDealType(quote.dealType || 'none')
        setIsUsed(!!quote.isUsed)
        setStockVin(quote.stockVin || null)
        setUsedCar({
          usedMileage: quote.usedMileage != null ? String(quote.usedMileage) : '',
          usedFirstRegistration: quote.usedFirstRegistration || '',
        })
        setStatus(quote.status || 'draft')
        setOriginalStatus(quote.status || 'draft')
        setCustomerInfo({
          customerId: quote.customerId || null,
          customerName: quote.customerName || '',
          customerEmail: quote.customerEmail || '',
          customerPhone: quote.customerPhone || '',
          customerType: quote.customerType || 'particulier',
          customerCompany: quote.customerCompany || '',
          customerVatNumber: quote.customerVatNumber || '',
          customerStreet: quote.customerStreet || '',
          customerPostalCode: quote.customerPostalCode || '',
          customerCity: quote.customerCity || '',
          notes: quote.notes || '',
          language: quote.language || 'nl',
        })
        setTradeIn({
          tradeInEnabled: !!quote.tradeInEnabled,
          tradeInMake: quote.tradeInMake || '',
          tradeInModel: quote.tradeInModel || '',
          tradeInYear: quote.tradeInYear || '',
          tradeInMileage: quote.tradeInMileage || '',
          tradeInValue: quote.tradeInValue || 0,
          tradeInVatType: quote.tradeInVatType || '',
          tradeInPriceBasis: quote.tradeInPriceBasis || 'incl',
          tradeInValueExclVat: quote.tradeInValueExclVat ?? null,
        })
      } catch (err) {
        if (!cancelled) setError('Kon offerte niet laden: ' + err.message)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [quoteId])

  useEffect(() => {
    if (!vehicle) return
    // Guards against a slower, stale response overwriting a newer one — rapid discount
    // edits can fire overlapping requests, and without this the one that happens to
    // resolve last (not the one matching the current form) would win. Same "cancelled"
    // guard as the load() effect above.
    let cancelled = false
    const lineTotal = (acc) => acc.price * (acc.quantity || 1)
    const accessoriesTotal = selectedAccessories.reduce((sum, acc) => sum + lineTotal(acc), 0)
    const nonDiscountableAccessoriesTotal = selectedAccessories.filter((acc) => !acc.discountable).reduce((sum, acc) => sum + lineTotal(acc), 0)
    api.calculatePricing(vehicle.basePrice, accessoriesTotal, discountType, discountValue, nonDiscountableAccessoriesTotal, exceptionListLowersPrice(dealType, exceptionList))
      .then((data) => { if (!cancelled) setPricing(data) })
      .catch((err) => { if (!cancelled) setError('Kon prijs niet berekenen: ' + err.message) })
    return () => { cancelled = true }
  }, [vehicle, selectedAccessories, discountType, discountValue, exceptionList, dealType])

  // A deal type the trim no longer has (e.g. its BMS action was removed in Beheer) is dropped.
  useEffect(() => {
    if (vehicle && !isDealTypeAllowed(dealType, vehicle)) setDealType('none')
  }, [vehicle, dealType])

  // Same reasoning as QuoteBuilder.jsx: every quote carries an exterior-colour line, so
  // the free "Standaardkleur: Wit" (€0) stands in whenever the exterior category is empty
  // — a quote that predates this feature, or the rep clearing a paid colour. Picking a
  // paid colour swaps it out via the single-select branch in the selector's onSelect
  // handler. The backend applies the same fallback on save (applyDefaultPaintColor).
  useEffect(() => {
    if (!vehicle || accessoriesCatalog.length === 0) return
    const standardColor = standardPaintFor(accessoriesCatalog, vehicle)
    if (!standardColor) return
    setSelectedAccessories((prev) =>
      prev.some((a) => a.category === 'exterior') ? prev : [...prev, standardColor]
    )
  }, [vehicle, accessoriesCatalog, selectedAccessories])

  const handleSave = async () => {
    const missing = missingCustomerFields(customerInfo)
    if (missing.length > 0) {
      setMissingFields(missing)
      return
    }
    if (isUsed && !usedCarComplete(usedCar)) {
      setError('Vul de km-stand en de 1ste inschrijving van de tweedehands wagen in.')
      return
    }
    if (tradeInVatTypeMissing(tradeIn)) {
      setError('Kies bij de inruilwagen of het een margewagen of een BTW-wagen is.')
      return
    }
    try {
      setSaving(true)
      setError('')
      await api.updateQuote(quoteId, {
        ...customerInfo,
        ...tradeIn,
        discountType,
        discountValue,
        exceptionList,
        dealType,
        ...(isUsed ? usedCarPayload(usedCar) : {}),
        accessories: selectedAccessories,
        status,
      })
      onSaved()
    } catch (err) {
      setError('Opslaan mislukt: ' + err.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div>
            <div className="section-kicker">Offerte bewerken</div>
            <h2 className="section-title" style={{ marginBottom: 0 }}>
              {vehicle ? `${vehicle.name} ${vehicle.model}` : '...'}
            </h2>
          </div>
          <button className="btn btn-outline" onClick={onClose}>Sluiten</button>
        </div>

        {error && <div className="error">{error}</div>}
        {missingFields && (
          <MissingCustomerInfoModal
            missingFields={missingFields}
            message="De wijzigingen kunnen nog niet opgeslagen worden."
            onClose={() => setMissingFields(null)}
          />
        )}
        {isLockedAccepted && (
          <div className="customer-history-notice">
            <strong>Al geaccepteerd door de klant.</strong> Deze offerte kan niet meer gewijzigd worden — enkel een sales manager of beheerder kan een reeds geaccepteerde offerte nog aanpassen.
          </div>
        )}

        {loading ? (
          <div className="loading" style={{ minHeight: '200px' }}><div className="spinner" /></div>
        ) : (
          <div className="modal-body">
            <div className="modal-main">
              <h3 className="section-title" style={{ fontSize: '1.1rem' }}>Klantgegevens</h3>
              <CustomerForm customerInfo={customerInfo} onChange={setCustomerInfo} excludeId={quoteId} />

              {stockVin && (
                <div className="discount-hint" style={{ marginTop: '16px' }}>
                  Wagen uit de stocklijst: <strong>{stockVin}</strong>
                </div>
              )}

              {isUsed && (
                <>
                  <h3 className="section-title" style={{ fontSize: '1.1rem', marginTop: '20px' }}>Tweedehands wagen</h3>
                  <UsedCarFields idPrefix="editor-used" value={usedCar} onChange={setUsedCar} />
                </>
              )}

              <h3 className="section-title" style={{ fontSize: '1.1rem', marginTop: '20px' }}>Inruilwagen</h3>
              <TradeInForm tradeIn={tradeIn} onChange={setTradeIn} />

              <h3 className="section-title" style={{ fontSize: '1.1rem', marginTop: '20px' }}>Opties</h3>
              {vehicle && (
                <AccessoriesSelector
                  accessories={accessoriesCatalog}
                  selectedAccessories={selectedAccessories}
                  vehicle={vehicle}
                  onSelectAccessory={(acc) => {
                    setSelectedAccessories((prev) => {
                      if (prev.some((a) => a.id === acc.id)) return prev.filter((a) => a.id !== acc.id)
                      if (SINGLE_SELECT_CATEGORIES.includes(acc.category)) {
                        return [...prev.filter((a) => a.category !== acc.category), acc]
                      }
                      return [...prev, acc]
                    })
                  }}
                />
              )}

              <div style={{ marginTop: '20px' }}>
                <DiscountInputs
                  idPrefix="editor-discount"
                  type={discountType}
                  value={discountValue}
                  onTypeChange={setDiscountType}
                  onValueChange={setDiscountValue}
                  maxFixed={pricing?.subtotalBeforeDiscount}
                  vehicle={vehicle}
                  dealType={dealType}
                  onDealTypeChange={setDealType}
                  netOnly={isUsed}
                  actualTotal={pricing?.total}
                  exceptionList={exceptionList}
                  onExceptionListChange={setExceptionList}
                  exceptionListDiscount={pricing?.exceptionListDiscount}
                />
              </div>

              <div className="form-row" style={{ marginTop: '16px' }}>
                <div className="form-group">
                  <label htmlFor="editor-status">Status</label>
                  <select id="editor-status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    {QUOTE_STATUSES.map((s) => (
                      <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="modal-side">
              {pricing && <PricingSummary pricing={pricing} tradeInValue={tradeIn.tradeInEnabled ? tradeIn.tradeInValue : 0} />}
              <div className="btn-group" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                <button
                  className="btn btn-primary"
                  onClick={handleSave}
                  disabled={saving || isLockedAccepted}
                  title={isLockedAccepted ? 'Al geaccepteerd door de klant — enkel een sales manager of beheerder kan dit nog wijzigen' : undefined}
                >
                  {saving ? 'Opslaan...' : 'Wijzigingen opslaan'}
                </button>
                <button className="btn btn-outline" onClick={onClose} disabled={saving}>
                  Annuleren
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export default QuoteEditor
