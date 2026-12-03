import { allAsync } from '../database/init.js';
import { STANDARD_UPHOLSTERY } from '../data/orderFormText.js';

// The link with the stock list app (GitHub Geely-Maurin/stocklijst-ford-unicars, its Geely
// section): a rep types the last digits of a chassis number and gets the matching Geely car
// with its model, version, colour, interior and prices. Read-only: the stock list never
// reserves or changes a car for an offer (user's rule, 2026-12-03).
//
// STOCK_APP_URL is the stock list's address, STOCK_APP_KEY the shared key (OFFER_APP_KEY
// over there). Without them the lookup is off and the rep fills everything in by hand.
//
// The stock list's prices: netPrice = dealer's net purchase price excl. BTW, vkp = the
// rounded selling price incl. BTW (demo units and press cars).

const TIMEOUT_MS = 10000;

export function stockLinkConfigured() {
  return !!(process.env.STOCK_APP_URL && process.env.STOCK_APP_KEY);
}

function linkError(message, status = 502) {
  const error = new Error(message);
  error.status = status;
  return error;
}

// The stock list's unsold Geely cars whose chassis number ends in `suffix`.
export async function fetchStockCars(suffix) {
  if (!stockLinkConfigured()) throw linkError('De koppeling met de stocklijst is niet ingesteld', 503);
  const base = process.env.STOCK_APP_URL.replace(/\/+$/, '');
  let response;
  try {
    response = await fetch(`${base}/api/offer-link/geely/vin/${encodeURIComponent(suffix)}`, {
      headers: { Authorization: `Bearer ${process.env.STOCK_APP_KEY}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw linkError('De stocklijst is niet bereikbaar. Probeer het later opnieuw of vul de wagen zelf in.');
  }
  if (response.status === 400) throw linkError('Geef minstens de laatste 5 tekens van het chassisnummer', 400);
  if (!response.ok) throw linkError(`De stocklijst gaf een fout (${response.status})`);
  const data = await response.json();
  return Array.isArray(data.cars) ? data.cars : [];
}

// The stock list's model names ("E2", "E5", "E5 (new)", "Starray EM-i", "Monjaro") as this
// app's vehicle names.
export function offerModelName(stockModel) {
  const m = String(stockModel || '').toUpperCase();
  if (m.startsWith('E2')) return 'Geely E2';
  if (m.startsWith('E5')) return 'Geely E5';
  if (m.includes('STARRAY')) return 'Starray EM-i';
  if (m.includes('MONJARO')) return 'Monjaro EM-i';
  return null;
}

// "Metallic: Carbon Black" / "CARBON BLACK", "Bekleding: Horizon Grey TEP-leder" /
// "HORIZON GRAY": the same colour once prefix, case, TEP-leder and gray/grey are ignored.
export function sameColourName(a, b) {
  const norm = (text) => String(text || '')
    .replace(/^[^:]+:\s*/, '')
    .toLowerCase()
    .replace(/tep-?leder/g, '')
    .replace(/gray/g, 'grey')
    .replace(/[^a-z]/g, '');
  return !!norm(a) && norm(a) === norm(b);
}

function appliesTo(accessory, vehicle) {
  const models = JSON.parse(accessory.vehicleModels || '[]');
  const trims = JSON.parse(accessory.vehicleTrims || '[]');
  if (trims.length) return trims.includes(vehicle.id);
  return models.length === 0 || models.includes(vehicle.name);
}

// One stock car as the offer app needs it: the trim and option ids it matches here, and
// what couldn't be matched (so the rep checks it). netPrice stays on the server.
export async function matchStockCar(car, { vehicles, accessories }) {
  const name = offerModelName(car.model);
  const vehicle = vehicles.find((v) => v.name === name && String(v.model).trim().toUpperCase() === String(car.version || '').trim().toUpperCase()) || null;
  const unmatched = [];
  if (!vehicle) unmatched.push(`model ${[car.model, car.version].filter(Boolean).join(' ')}`);

  let colorAccessoryId = null;
  let interiorAccessoryId = null;
  if (vehicle) {
    const forVehicle = accessories.filter((a) => a.active !== 0 && appliesTo(a, vehicle));
    if (car.color) {
      const colour = forVehicle.find((a) => a.category === 'exterior' && sameColourName(a.name, car.color));
      if (colour) colorAccessoryId = colour.id;
      else unmatched.push(`kleur ${car.color}`);
    }
    if (car.interior && !sameColourName(STANDARD_UPHOLSTERY[vehicle.name], car.interior)) {
      const interior = forVehicle.find((a) => a.category === 'interior' && sameColourName(a.name, car.interior));
      if (interior) interiorAccessoryId = interior.id;
      else unmatched.push(`interieur ${car.interior}`);
    }
  }

  return {
    vin: car.vin,
    group: car.geelyGroup || 'stock',
    model: car.model,
    version: car.version,
    color: car.color,
    interior: car.interior,
    location: car.location,
    plate: car.plate,
    status: car.status,
    vkp: Number(car.vkp) > 0 ? Number(car.vkp) : null,
    hasPurchasePrice: Number(car.netPrice) > 0,
    vehicleId: vehicle?.id || null,
    colorAccessoryId,
    interiorAccessoryId,
    unmatched,
  };
}

export async function lookupStockCars(suffix) {
  const cars = await fetchStockCars(suffix);
  const vehicles = await allAsync('SELECT id, name, model FROM vehicles');
  const accessories = await allAsync('SELECT id, name, category, vehicleModels, vehicleTrims, active FROM accessories');
  return Promise.all(cars.map((car) => matchStockCar(car, { vehicles, accessories })));
}

// The stock list's net purchase price (excl. BTW) of exactly this chassis number, or null
// when the car isn't found or the stock list can't be reached (the rep then types it in).
export async function stockPurchasePrice(vin) {
  if (!stockLinkConfigured() || !vin) return null;
  try {
    const cars = await fetchStockCars(String(vin).toUpperCase());
    const car = cars.find((c) => String(c.vin).toUpperCase() === String(vin).toUpperCase());
    return car && Number(car.netPrice) > 0 ? Number(car.netPrice) : null;
  } catch {
    return null;
  }
}
