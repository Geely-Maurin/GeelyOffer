// Km-stand and 1ste inschrijving of a tweedehands wagen, shared by QuoteBuilder and
// QuoteEditor. `value` is { usedMileage, usedFirstRegistration }: the mileage as typed
// (a string, '' when empty) and the date as YYYY-MM-DD.
export default function UsedCarFields({ value, onChange, idPrefix = 'used' }) {
  const today = new Date().toISOString().slice(0, 10)
  return (
    <div className="form-row">
      <div className="form-group">
        <label htmlFor={`${idPrefix}-mileage`}>Km-stand *</label>
        <input
          id={`${idPrefix}-mileage`}
          type="number"
          min="0"
          step="1"
          inputMode="numeric"
          value={value.usedMileage}
          onChange={(e) => onChange({ ...value, usedMileage: e.target.value.replace(/[^\d]/g, '') })}
          placeholder="bv. 45000"
        />
      </div>
      <div className="form-group">
        <label htmlFor={`${idPrefix}-first-registration`}>1ste inschrijving *</label>
        <input
          id={`${idPrefix}-first-registration`}
          type="date"
          max={today}
          value={value.usedFirstRegistration}
          onChange={(e) => onChange({ ...value, usedFirstRegistration: e.target.value })}
        />
      </div>
    </div>
  )
}

export const usedCarComplete = (value) => value.usedMileage !== '' && /^\d{4}-\d{2}-\d{2}$/.test(value.usedFirstRegistration)

// What the API expects: the mileage as a whole number.
export const usedCarPayload = (value) => ({
  usedMileage: parseInt(value.usedMileage, 10),
  usedFirstRegistration: value.usedFirstRegistration,
})
