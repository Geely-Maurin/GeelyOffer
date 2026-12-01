import React from 'react'
import { VEHICLE_IMAGES } from '../utils/vehicleImages'
import { compareModelNames, modelDrivetrains } from '../utils/constants'

function VehicleSelector({ vehicles, selectedModel, onSelect }) {
  // One card per model, in MODEL_ORDER (the Monjaro last).
  const models = []
  const modelMap = {}

  vehicles.forEach(vehicle => {
    if (!modelMap[vehicle.name]) {
      modelMap[vehicle.name] = vehicle
      models.push(vehicle)
    }
  })
  models.sort((a, b) => compareModelNames(a.name, b.name))

  return (
    <div className="vehicles-grid">
      {models.map(vehicle => {
        const comingSoon = !!vehicle.comingSoon
        const drive = modelDrivetrains(vehicles.filter((v) => v.name === vehicle.name))
        return (
          <div
            key={vehicle.name}
            className={`vehicle-card ${selectedModel === vehicle.name ? 'selected' : ''} ${comingSoon ? 'coming-soon' : ''}`}
            onClick={() => { if (!comingSoon) onSelect(vehicle.name) }}
            title={comingSoon ? 'Binnenkort beschikbaar — nog geen prijzen of opties' : undefined}
          >
            {VEHICLE_IMAGES[vehicle.name] ? (
              <div className="vehicle-image">
                <img src={VEHICLE_IMAGES[vehicle.name]} alt={vehicle.name} />
              </div>
            ) : (
              <div className="vehicle-image-placeholder">{comingSoon ? 'Coming soon' : vehicle.name}</div>
            )}
            <div className="vehicle-info">
              <div className="vehicle-caption">Geely</div>
              <div className="vehicle-name">{vehicle.name}</div>
              {comingSoon ? (
                <div className="vehicle-spec">Binnenkort beschikbaar — nog geen prijzen of opties</div>
              ) : (
                <div className="vehicle-badges">
                  <span className="vehicle-badge">{vehicle.fuel}</span>
                  {drive && <span className="vehicle-badge">{drive}</span>}
                  <span className="vehicle-badge">{vehicle.power} pk</span>
                </div>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default VehicleSelector
