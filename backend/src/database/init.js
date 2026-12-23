import sqlite3 from 'sqlite3';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { STANDARD_ACCESSORIES, GEELY_E2_ACCESSORIES, GEELY_E5_LATER_ACCESSORIES, MONJARO_EMI_ACCESSORIES, CLUB_SERENITY_PLANS } from '../data/accessoriesSeed.js';
import { calculatePricing, storedDiscountValue, exceptionListLowersPrice } from '../utils/pricing.js';
import { defaultDrivetrain } from '../data/drivetrain.js';
import { defaultBmsDiscount } from '../data/bmsDiscount.js';
import { backfillCustomersFromQuotes } from '../utils/customers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(__dirname, '../../data/quotation.db');

let db;

export function getDatabasePath() {
  return DB_PATH;
}

function ensureDatabaseDirectory() {
  const dataDir = path.dirname(DB_PATH);
  if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
  }
}

export function getDatabase() {
  if (!db) {
    db = new sqlite3.Database(DB_PATH, (err) => {
      if (err) {
        console.error('Database connection error:', err);
      } else {
        console.log(`✓ Connected to SQLite database at ${DB_PATH}`);
      }
    });
  }
  return db;
}

// Adds a column to an existing table if it isn't already there. SQLite has no
// "ADD COLUMN IF NOT EXISTS", so we attempt the migration and swallow the
// "duplicate column" error that means it already ran on a previous boot.
function addColumnIfMissing(database, table, column, definition) {
  database.run(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`, (err) => {
    if (err && !/duplicate column/i.test(err.message)) {
      console.error(`Migration error adding ${table}.${column}:`, err.message);
    }
  });
}

// Every model the mandatory Delivery Pack is charged on.
const DELIVERY_PACK_MODELS = ['Geely E5', 'Starray EM-i', 'Geely E2', 'Monjaro EM-i'];

// Accessories that the business wants on the E2 as well as the E5 / Starray. The E2 cannot
// tow (0 kg trailer weight), so the towing hook is not here, and it cannot charge on three
// phases, so neither are the 3-fasige laadkabels (see seedChargingCablesIfMissing).
const E2_SHARED_ACCESSORY_IDS = ['delivery-pack'];

// Same for the Monjaro EM-i, which can tow (1500 kg braked), so it gets the towing hook too.
// It cannot charge on three phases either.
const MONJARO_SHARED_ACCESSORY_IDS = ['delivery-pack', 'towing-hook'];

// Adds a newly seeded model to the model scope of the given shared accessories on a
// database that was seeded before that model existed. Called only at the moment the
// model's trims are first inserted (see seedGeelyE2IfMissing / seedMonjaroEmiIfMissing), so
// it runs once per database — an admin who later removes the model from one of these in
// Beheer → Opties is not overridden on the next boot. Leaves a row alone if it is universal
// (empty scope already covers every model) or already lists the model.
function addModelToSharedAccessories(database, modelName, accessoryIds) {
  const placeholders = accessoryIds.map(() => '?').join(', ');
  database.all(`SELECT id, vehicleModels, vehicleTrims FROM accessories WHERE id IN (${placeholders})`, accessoryIds, (err, rows) => {
    if (err) {
      console.error(`Error reading accessories to extend to the ${modelName}:`, err.message);
      return;
    }
    rows.forEach((row) => {
      const models = JSON.parse(row.vehicleModels || '[]');
      const trims = JSON.parse(row.vehicleTrims || '[]');
      if ((models.length === 0 && trims.length === 0) || models.includes(modelName)) return;
      database.run('UPDATE accessories SET vehicleModels = ? WHERE id = ?', [JSON.stringify([...models, modelName]), row.id], (updateErr) => {
        if (updateErr) {
          console.error(`Failed to extend ${row.id} to the ${modelName}:`, updateErr.message);
          return;
        }
        console.log(`✓ ${row.id} now also applies to the ${modelName}`);
      });
    });
  });
}

// The live site already had E2 trims entered by hand in Beheer → Voertuigen (random ids)
// before the seeded ones below arrived, so every E2 trim showed twice in "Kies je
// uitvoering". Deactivates any other active row of the same model with the same trim name
// as a seeded trim, keeping the seeded row — only that one carries the trim-only upholstery
// scoping (vehicleTrims) and the ids the rest of the code refers to. Deactivated, not
// deleted: quotes and stock that point at a hand-added row keep resolving. Runs on every
// boot, but only while the seeded trim itself is active — an admin who deliberately
// switches the seeded row off to keep their own is left alone. Used for the Monjaro EM-i
// as well, in case its trims were also entered by hand before this seed arrived.
function retireHandAddedDuplicates(database, modelName, trim) {
  database.run(
    `UPDATE vehicles SET active = 0
     WHERE name = ? AND id <> ? AND LOWER(TRIM(model)) = LOWER(?) AND active = 1
       AND EXISTS (SELECT 1 FROM vehicles WHERE id = ? AND active = 1)`,
    [modelName, trim.id, trim.model, trim.id],
    function onRetired(err) {
      if (err) {
        console.error(`Failed to retire duplicate ${modelName} ${trim.model} rows:`, err.message);
        return;
      }
      if (this.changes > 0) console.log(`✓ Deactivated ${this.changes} duplicate ${modelName} ${trim.model} row(s)`);
    }
  );
}

// Geely E2 trims, transcribed from the official "Geely E2 Prijslijst 2026 | België" (prices
// valid 01.07.2026, page 3 "Versieprijzen"). power is in pk; the brochure's spec table
// (page 13) garbles the PRO's figure as "60 / 85" in its text layer, but its own printed
// table and the price-list table both say 60 kW / 81 pk.
const GEELY_E2_TRIMS = [
  {
    id: 'geely-e2-pro',
    model: 'PRO',
    basePrice: 21490,
    power: 81,
    consumption: 15.9,
    specifications: { category: 'Hatchback Electric', battery: '35 kWh LFP', range: '252 km WLTP', charger: '6.6 kW AC / 60 kW DC' },
  },
  {
    id: 'geely-e2-max',
    model: 'MAX',
    basePrice: 23990,
    power: 115,
    consumption: 15.5,
    specifications: { category: 'Hatchback Electric', battery: '47 kWh LFP', range: '345 km WLTP', charger: '6.6 kW AC / 80 kW DC' },
  },
  {
    id: 'geely-e2-ultra',
    model: 'ULTRA',
    basePrice: 26990,
    power: 115,
    consumption: 15.5,
    specifications: { category: 'Hatchback Electric', battery: '47 kWh LFP', range: '345 km WLTP', wheels: '16 inch lichtmetaal', charger: '6.6 kW AC / 80 kW DC' },
  },
];

// Runs on every boot (unlike the seedVehicles block above, which only fires once on a
// totally empty table) so the E2 reaches databases that were already seeded before it
// existed. Each trim is inserted only if its id is missing, so prices an admin later edits
// in Beheer → Voertuigen are never overwritten.
//
// Also retires the old single "coming soon" placeholder row (id 'geely-e2', model 'N.t.b.')
// that stood in for the E2 before its price list was published: deleted when nothing
// references it, otherwise just deactivated so old quotes/stock that point at it keep
// resolving. Only touches it while it is still the untouched placeholder.
function seedGeelyE2IfMissing(database) {
  GEELY_E2_TRIMS.forEach((trim) => {
    database.get('SELECT id FROM vehicles WHERE id = ?', [trim.id], (err, row) => {
      if (err) {
        console.error(`Error checking for ${trim.id} seed row:`, err.message);
        return;
      }
      if (row) {
        retireHandAddedDuplicates(database, 'Geely E2', trim);
        return;
      }

      database.run(
        `INSERT INTO vehicles (id, name, model, basePrice, fuel, transmission, power, torque, consumption, specifications, imageUrl, comingSoon, drivetrain, bmsDiscount)
         VALUES (?, 'Geely E2', ?, ?, 'Elektrisch', 'Automatisch', ?, 150, ?, ?, '🔋', 0, ?, ?)`,
        [trim.id, trim.model, trim.basePrice, trim.power, trim.consumption, JSON.stringify(trim.specifications), defaultDrivetrain('Geely E2', trim.model), defaultBmsDiscount('Geely E2', trim.model)],
        (insertErr) => {
          if (insertErr) {
            console.error(`Failed to seed ${trim.id}:`, insertErr.message);
            return;
          }
          console.log(`✓ Added Geely E2 ${trim.model}`);
          if (trim.id === 'geely-e2-pro') addModelToSharedAccessories(database, 'Geely E2', E2_SHARED_ACCESSORY_IDS);
          retireHandAddedDuplicates(database, 'Geely E2', trim);
        }
      );
    });
  });

  database.get(
    `SELECT
       (SELECT COUNT(*) FROM quotes WHERE selectedVehicleId = 'geely-e2') +
       (SELECT COUNT(*) FROM inventory WHERE vehicleId = 'geely-e2') AS refs`,
    (err, row) => {
      if (err) {
        console.error('Error checking Geely E2 placeholder references:', err.message);
        return;
      }
      const placeholder = "id = 'geely-e2' AND model = 'N.t.b.' AND comingSoon = 1";
      if (row.refs === 0) {
        database.run(`DELETE FROM vehicles WHERE ${placeholder}`);
      } else {
        database.run(`UPDATE vehicles SET active = 0 WHERE ${placeholder}`);
      }
    }
  );
}

// Geely Monjaro EM-i trims, transcribed from the official "Monjaro EM-i Prijslijst 2026 |
// België" (prices valid 01.11.2026, page 3 "Versieprijzen"; specs from pages 13–14).
// power is the combined system output in pk and torque the combined system torque in Nm.
// PRO / MAX: front-wheel drive, 18,4 kWh; PRO+ / ULTRA: e-AWD, 29,8 kWh.
const MONJARO_EMI_TRIMS = [
  {
    id: 'monjaro-emi-pro',
    model: 'PRO',
    basePrice: 40490,
    power: 273,
    torque: 544,
    consumption: 2.6,
    specifications: { category: 'SUV Plug-in Hybrid', battery: '18.4 kWh LFP', evRange: '82 km', totalRange: '922 km', wheels: '19 inch', charger: '6.6 kW AC / 38 kW DC' },
  },
  {
    id: 'monjaro-emi-max',
    model: 'MAX',
    basePrice: 42490,
    power: 273,
    torque: 544,
    consumption: 2.6,
    specifications: { category: 'SUV Plug-in Hybrid', battery: '18.4 kWh LFP', evRange: '82 km', totalRange: '922 km', wheels: '19 inch', charger: '6.6 kW AC / 38 kW DC' },
  },
  {
    id: 'monjaro-emi-pro-plus',
    model: 'PRO+',
    basePrice: 44490,
    power: 334,
    torque: 667,
    consumption: 2.4,
    specifications: { category: 'SUV Plug-in Hybrid', battery: '29.8 kWh LFP', evRange: '116 km', totalRange: '906 km', wheels: '20 inch', charger: '6.6 kW AC / 78 kW DC' },
  },
  {
    id: 'monjaro-emi-ultra',
    model: 'ULTRA',
    basePrice: 46490,
    power: 334,
    torque: 667,
    consumption: 2.4,
    specifications: { category: 'SUV Plug-in Hybrid', battery: '29.8 kWh LFP', evRange: '116 km', totalRange: '906 km', wheels: '20 inch', charger: '6.6 kW AC / 78 kW DC' },
  },
];

// Runs on every boot (same reasoning as seedGeelyE2IfMissing) so the Monjaro EM-i reaches
// databases seeded before it existed. Insert-only per trim id, so prices an admin later
// edits in Beheer → Voertuigen are never overwritten.
function seedMonjaroEmiIfMissing(database) {
  MONJARO_EMI_TRIMS.forEach((trim) => {
    database.get('SELECT id FROM vehicles WHERE id = ?', [trim.id], (err, row) => {
      if (err) {
        console.error(`Error checking for ${trim.id} seed row:`, err.message);
        return;
      }
      if (row) {
        retireHandAddedDuplicates(database, 'Monjaro EM-i', trim);
        return;
      }

      database.run(
        `INSERT INTO vehicles (id, name, model, basePrice, fuel, transmission, power, torque, consumption, specifications, imageUrl, comingSoon, drivetrain, bmsDiscount)
         VALUES (?, 'Monjaro EM-i', ?, ?, 'Plug-in Hybrid', 'Automatisch', ?, ?, ?, ?, '🔌', 0, ?, ?)`,
        [trim.id, trim.model, trim.basePrice, trim.power, trim.torque, trim.consumption, JSON.stringify(trim.specifications), defaultDrivetrain('Monjaro EM-i', trim.model), defaultBmsDiscount('Monjaro EM-i', trim.model)],
        (insertErr) => {
          if (insertErr) {
            console.error(`Failed to seed ${trim.id}:`, insertErr.message);
            return;
          }
          console.log(`✓ Added Monjaro EM-i ${trim.model}`);
          if (trim.id === 'monjaro-emi-pro') addModelToSharedAccessories(database, 'Monjaro EM-i', MONJARO_SHARED_ACCESSORY_IDS);
          retireHandAddedDuplicates(database, 'Monjaro EM-i', trim);
        }
      );
    });
  });
}

// Starray EM-i ULTRA, from "Pricelist Starray EM-i - November 2026 Belux" (prices valid
// 31.12.2026): a MAX+ with e-AWD and 220 kW / 306 pk, 1,7 L/100 km, 38 g/km CO₂,
// €39.490 incl. BTW. Only what that list states is stored: no battery, charger or range
// figures (not copied from the MAX+). torque follows the other Starray rows, which hold the
// system output in kW there.
const STARRAY_EMI_ULTRA = {
  id: 'starray-emi-ultra',
  model: 'ULTRA',
  basePrice: 39490,
  power: 306,
  torque: 220,
  consumption: 1.7,
  specifications: { category: 'SUV Plug-in Hybrid', wheels: '19 inch' },
};

// Runs on every boot (same reasoning as seedGeelyE2IfMissing): insert-only, so a price an
// admin later edits in Beheer → Voertuigen is never overwritten. The Amber Brown upholstery
// is MAX+/ULTRA-only; if an admin narrowed it to the MAX+ trim in Beheer → Opties, the
// ULTRA is added to that list when the trim is first seeded.
function seedStarrayUltraIfMissing(database) {
  const trim = STARRAY_EMI_ULTRA;
  database.get('SELECT id FROM vehicles WHERE id = ?', [trim.id], (err, row) => {
    if (err) {
      console.error(`Error checking for ${trim.id} seed row:`, err.message);
      return;
    }
    if (row) {
      retireHandAddedDuplicates(database, 'Starray EM-i', trim);
      return;
    }

    database.run(
      `INSERT INTO vehicles (id, name, model, basePrice, fuel, transmission, power, torque, consumption, specifications, imageUrl, comingSoon, drivetrain, bmsDiscount)
       VALUES (?, 'Starray EM-i', ?, ?, 'Plug-in Hybrid', 'Automatisch', ?, ?, ?, ?, '🔌', 0, ?, ?)`,
      [trim.id, trim.model, trim.basePrice, trim.power, trim.torque, trim.consumption, JSON.stringify(trim.specifications), defaultDrivetrain('Starray EM-i', trim.model), defaultBmsDiscount('Starray EM-i', trim.model)],
      (insertErr) => {
        if (insertErr) {
          console.error(`Failed to seed ${trim.id}:`, insertErr.message);
          return;
        }
        console.log('✓ Added Starray EM-i ULTRA');
        retireHandAddedDuplicates(database, 'Starray EM-i', trim);
        database.all(`SELECT id, vehicleTrims FROM accessories WHERE vehicleTrims LIKE '%starray-emi-max-plus%'`, (selErr, rows) => {
          if (selErr) return console.error('Error reading MAX+-scoped accessories:', selErr.message);
          rows.forEach((acc) => {
            const trims = JSON.parse(acc.vehicleTrims || '[]');
            if (!trims.includes('starray-emi-max-plus') || trims.includes(trim.id)) return;
            database.run('UPDATE accessories SET vehicleTrims = ? WHERE id = ?', [JSON.stringify([...trims, trim.id]), acc.id]);
          });
        });
      }
    );
  });
}

// Runs on every boot (same reasoning as seedGeelyE2IfMissing) so this mandatory fee
// reaches databases that were already seeded before it existed. Price is entered as
// €784.30 excl. BTW by the business — stored incl. 21% BTW (€949.00) like every other
// price in this app, so it adds cleanly to basePrice/accessoriesTotal without special-
// casing the VAT math anywhere else.
//
// There is ONE Delivery Pack row, scoped to every model it applies to. It used to be
// split into delivery-pack-e5 / delivery-pack-emi (one per model, both named "Delivery
// Pack"), which showed up in Beheer → Opties as a confusing "duplicate" that got deleted
// and re-seeded over and over. This function also migrates that old split to the single
// row. Self-contained (only touches delivery-pack* ids, which nothing else seeds) so it
// can't race the other seeders.
function seedDeliveryPackIfMissing(database) {
  const DELIVERY_PACK_PRICE_INCL_VAT = 949.00;
  const MODELS_JSON = JSON.stringify(DELIVERY_PACK_MODELS);

  database.get("SELECT id FROM accessories WHERE id = 'delivery-pack'", (err, canonical) => {
    if (err) {
      console.error('Error checking for delivery-pack seed row:', err.message);
      return;
    }
    if (canonical) {
      // Canonical row already present — clear out any leftover per-model rows.
      database.run("DELETE FROM accessories WHERE id IN ('delivery-pack-e5', 'delivery-pack-emi')");
      return;
    }
    // Reuse the price from an old per-model row if one exists (an admin may have edited it),
    // otherwise the default.
    database.get("SELECT price FROM accessories WHERE id IN ('delivery-pack-e5', 'delivery-pack-emi') ORDER BY id LIMIT 1", (priceErr, oldRow) => {
      if (priceErr) {
        console.error('Error reading old Delivery Pack price:', priceErr.message);
        return;
      }
      const price = oldRow ? oldRow.price : DELIVERY_PACK_PRICE_INCL_VAT;
      database.run(
        `INSERT INTO accessories (id, name, price, category, vehicleModels, vehicleTrims, active, mandatory, discountable)
         VALUES ('delivery-pack', 'Delivery Pack', ?, 'verplicht', ?, '[]', 1, 1, 0)`,
        [price, MODELS_JSON],
        (insertErr) => {
          if (insertErr) {
            console.error('Failed to seed delivery-pack:', insertErr.message);
            return;
          }
          database.run("DELETE FROM accessories WHERE id IN ('delivery-pack-e5', 'delivery-pack-emi')");
          console.log(oldRow ? '✓ Consolidated the two Delivery Pack rows into one' : '✓ Added mandatory Delivery Pack');
        }
      );
    });
  });
}

// Runs on every boot (same reasoning as seedDeliveryPackIfMissing above) so this optional
// accessory reaches databases that were already seeded before it existed. Price entered
// as €788,99 excl. BTW by the business — stored incl. 21% BTW (€954,68). One row covers
// both models since nothing about it differs by model. Optional (mandatory = 0, a
// customer chooses it) but still excluded from the vehicle discount (discountable = 0),
// same as the mandatory delivery pack — a "true accessory" bolted on at full price
// regardless of any negotiated discount on the car itself.
function seedTowingHookIfMissing(database) {
  const TOWING_HOOK_PRICE_INCL_VAT = 954.68;
  database.get('SELECT id FROM accessories WHERE id = ?', ['towing-hook'], (err, row) => {
    if (err) {
      console.error('Error checking for towing-hook seed row:', err);
      return;
    }
    if (row) return;

    database.run(
      `INSERT INTO accessories (id, name, price, category, vehicleModels, active, mandatory, discountable)
       VALUES (?, ?, ?, ?, ?, 1, 0, 0)`,
      ['towing-hook', 'Trekhaak', TOWING_HOOK_PRICE_INCL_VAT, 'techniek', JSON.stringify(['Geely E5', 'Starray EM-i', 'Monjaro EM-i'])],
      (insertErr) => {
        if (insertErr) {
          console.error('Failed to seed towing-hook:', insertErr.message);
          return;
        }
        console.log('✓ Added Trekhaak (towing hook) accessory');
      }
    );
  });
}

// Runs on every boot (same reasoning as seedTowingHookIfMissing above) so these optional
// accessories reach databases that were already seeded before they existed. Prices entered
// by the business excl. BTW (€219,01 / €260,33) — stored incl. 21% BTW. Optional (mandatory
// = 0) but non-discountable (discountable = 0), same as the towing hook: a "true accessory"
// bolted on at full price regardless of any negotiated discount on the car itself.
// The 3-fasige laadkabels are for the Geely E5 only: the E2, the Starray EM-i and the
// Monjaro EM-i cannot charge on three phases. Inserted for the E5; on every boot the models
// that can't use them are also taken off existing rows (they used to be scoped to all four
// models), since offering one on those cars is always a mistake. Older quotes that already
// carry a cable keep it as a line of their own (see QuoteEditor).
const THREE_PHASE_CABLE_MODELS = ['Geely E5'];
const NO_THREE_PHASE_MODELS = ['Geely E2', 'Starray EM-i', 'Monjaro EM-i'];

function seedChargingCablesIfMissing(database) {
  const CABLES = [
    { id: 'laadkabel-3fasig-6m', name: 'Laadkabel 3 fasig (6m)', priceInclVat: 265.00 },
    { id: 'laadkabel-3fasig-8m', name: 'Laadkabel 3 fasig (8m)', priceInclVat: 315.00 },
  ];
  CABLES.forEach(({ id, name, priceInclVat }) => {
    database.get('SELECT id FROM accessories WHERE id = ?', [id], (err, row) => {
      if (err) {
        console.error(`Error checking for ${id} seed row:`, err);
        return;
      }
      if (row) {
        restrictThreePhaseCable(database, id);
        return;
      }

      database.run(
        `INSERT INTO accessories (id, name, price, category, vehicleModels, active, mandatory, discountable)
         VALUES (?, ?, ?, ?, ?, 1, 0, 0)`,
        [id, name, priceInclVat, 'techniek', JSON.stringify(THREE_PHASE_CABLE_MODELS)],
        (insertErr) => {
          if (insertErr) {
            console.error(`Failed to seed ${id}:`, insertErr.message);
            return;
          }
          console.log(`✓ Added ${name} accessory`);
        }
      );
    });
  });
}

function restrictThreePhaseCable(database, id) {
  database.get('SELECT vehicleModels, vehicleTrims FROM accessories WHERE id = ?', [id], (err, row) => {
    if (err || !row) return;
    const models = JSON.parse(row.vehicleModels || '[]');
    const trims = JSON.parse(row.vehicleTrims || '[]');
    // A row left universal (no scope at all) would also reach those models.
    const next = models.length === 0 && trims.length === 0
      ? THREE_PHASE_CABLE_MODELS
      : models.filter((m) => !NO_THREE_PHASE_MODELS.includes(m));
    const nextTrims = trims.filter((t) => !/^(geely-e2|starray-emi|monjaro-emi)-/.test(t));
    if (next.length === models.length && nextTrims.length === trims.length && models.length > 0) return;
    // Never leave it with an empty scope, which would mean "every model".
    const finalModels = next.length === 0 && nextTrims.length === 0 ? THREE_PHASE_CABLE_MODELS : next;
    database.run('UPDATE accessories SET vehicleModels = ?, vehicleTrims = ? WHERE id = ?', [JSON.stringify(finalModels), JSON.stringify(nextTrims), id], (updateErr) => {
      if (updateErr) console.error(`Failed to restrict ${id} to three-phase models:`, updateErr.message);
      else console.log(`✓ ${id} is no longer offered on the E2 / Starray EM-i / Monjaro EM-i`);
    });
  });
}

// Runs on every boot (same reasoning as seedTowingHookIfMissing above) so it also reaches
// databases seeded before it existed. This is the free standard paint colour every car
// has unless the customer upgrades to a paid metallic — €0, applicable to every model
// (empty vehicleModels). It is deliberately NOT mandatory: 'exterior' is single-select,
// so flagging it mandatory would make mergeMandatoryAccessories (routes/quotes.js) reject
// any quote that also carries a paid colour. Instead the quote routes fall back to it only
// when no exterior colour was chosen (applyDefaultPaintColor), and the quote builder and
// editor pre-select it in the live preview. discountable = 1 to match the paid paint rows
// (moot at €0, but it keeps the "(accessoire)" non-discountable tag off the PDF line).
function seedStandardPaintColorIfMissing(database) {
  const id = 'paint-standard-white';
  database.get('SELECT id FROM accessories WHERE id = ?', [id], (err, row) => {
    if (err) {
      console.error(`Error checking for ${id} seed row:`, err);
      return;
    }
    if (row) return;

    database.run(
      `INSERT INTO accessories (id, name, price, category, vehicleModels, active, mandatory, discountable, colorHex)
       VALUES (?, ?, 0, 'exterior', '[]', 1, 0, 1, ?)`,
      [id, 'Standaardkleur: Wit', '#FFFFFF'],
      (insertErr) => {
        if (insertErr) {
          console.error(`Failed to seed ${id}:`, insertErr.message);
          return;
        }
        console.log('✓ Added standard white paint colour (all models)');
      }
    );
  });
}

// Runs on every boot (same reasoning as seedGeelyE2IfMissing) so the paint and upholstery
// options of the E2, the Monjaro EM-i and the later E5 colours reach databases seeded
// before those existed. Insert-only per id, so
// an option an admin has since edited (price, name, scope) is never overwritten — though,
// like every other *IfMissing seeder here, a row an admin deletes comes back on next boot
// (deactivate it in Beheer → Opties instead).
function seedGeelyE2AccessoriesIfMissing(database) {
  [...GEELY_E2_ACCESSORIES, ...GEELY_E5_LATER_ACCESSORIES, ...MONJARO_EMI_ACCESSORIES].forEach((acc) => {
    database.get('SELECT id FROM accessories WHERE id = ?', [acc.id], (err, row) => {
      if (err) {
        console.error(`Error checking for ${acc.id} seed row:`, err.message);
        return;
      }
      if (row) return;

      database.run(
        `INSERT INTO accessories (id, name, price, category, vehicleModels, vehicleTrims, active, colorHex)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
        [acc.id, acc.name, acc.price, acc.category, JSON.stringify(acc.vehicleModels), JSON.stringify(acc.vehicleTrims), acc.colorHex || null],
        (insertErr) => {
          if (insertErr) {
            console.error(`Failed to seed ${acc.id}:`, insertErr.message);
            return;
          }
          console.log(`✓ Added ${acc.name}`);
        }
      );
    });
  });
}

// Runs on every boot (same reasoning as seedGeelyE2AccessoriesIfMissing above) so the Club
// Serenity maintenance plans reach databases seeded before they existed. Insert-only per
// id: a price an admin changes in Beheer → Opties is never overwritten. Optional and
// non-discountable (a fixed Club Serenity tariff, like the towing hook).
function seedMaintenancePlansIfMissing(database) {
  CLUB_SERENITY_PLANS.forEach((plan) => {
    database.run(
      `INSERT OR IGNORE INTO accessories (id, name, price, category, vehicleModels, vehicleTrims, active, mandatory, discountable)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0)`,
      [plan.id, plan.name, plan.price, plan.category, JSON.stringify(plan.vehicleModels), JSON.stringify(plan.vehicleTrims)],
      function onInsert(insertErr) {
        if (insertErr) {
          console.error(`Failed to seed ${plan.id}:`, insertErr.message);
          return;
        }
        if (this.changes > 0) console.log(`✓ Added ${plan.name} (${plan.vehicleModels.join(', ')})`);
      }
    );
  });
}

// Phone and e-mail are as printed on each branch's paper bestelbon letterhead ("T ROE 051
// 97 19 17", "M verkoop.roeselare@geely-maurin.be"), branch code included.
const DEFAULT_BRANCHES = [
  { id: 'roeselare', name: 'Geely Roeselare', address: 'Ovenstraat 15, 8800 Roeselare', phone: 'ROE 051 97 19 17', email: 'verkoop.roeselare@geely-maurin.be' },
  { id: 'brugge', name: 'Geely Brugge', address: 'Pathoekeweg 7, 8000 Brugge', phone: 'BRU 050 17 04 17', email: 'verkoop.brugge@geely-maurin.be' },
  { id: 'oostende', name: 'Geely Oostende', address: 'Torhoutsesteenweg 710, 8400 Oostende', phone: 'OST 059 47 17 10', email: 'verkoop.oostende@geely-maurin.be' },
];

function seedBranchesIfEmpty(database) {
  database.get('SELECT COUNT(*) AS count FROM branches', (err, row) => {
    if (err) {
      console.error('Error checking branches seed count:', err);
      return;
    }
    if (row.count > 0) return;

    const insertBranch = database.prepare('INSERT INTO branches (id, name, address, phone, email, active) VALUES (?, ?, ?, ?, ?, 1)');
    DEFAULT_BRANCHES.forEach((b) => insertBranch.run(b.id, b.name, b.address, b.phone, b.email));
    insertBranch.finalize();
    console.log('✓ Seeded default branches');
  });
}

// Branches seeded before the phone/email columns existed (matched by seeded id, or by
// name for one an admin entered by hand) get the letterhead details filled in once. Only
// NULL is filled — an admin who clears a field in Beheer → Vestigingen stores '' instead,
// which is left alone.
function backfillBranchContactIfMissing(database) {
  DEFAULT_BRANCHES.forEach((b) => {
    database.run('UPDATE branches SET phone = ? WHERE phone IS NULL AND (id = ? OR name = ?)', [b.phone, b.id, b.name]);
    database.run('UPDATE branches SET email = ? WHERE email IS NULL AND (id = ? OR name = ?)', [b.email, b.id, b.name]);
  });
}

function seedAccessoriesIfEmpty(database) {
  database.get('SELECT COUNT(*) AS count FROM accessories', (err, row) => {
    if (err) {
      console.error('Error checking accessories seed count:', err);
      return;
    }
    if (row.count > 0) return;

    // OR IGNORE: fixAccessoryColorDataIfStale may already have put Snowy White in.
    const insertAccessory = database.prepare(
      `INSERT OR IGNORE INTO accessories (id, name, price, category, vehicleModels, active, colorHex)
       VALUES (?, ?, ?, ?, ?, 1, ?)`
    );
    STANDARD_ACCESSORIES.forEach((acc) => {
      insertAccessory.run(acc.id, acc.name, acc.price, acc.category, JSON.stringify(acc.vehicleModels || []), acc.colorHex || null);
    });
    insertAccessory.finalize();
    console.log('✓ Seeded default accessories');
  });
}

// Runs on every boot to correct/backfill data on databases that were already seeded
// before this data was verified against Geely's official color lineup: "Metallic: Moss
// Green" was never a real Geely E5 color (confirmed via Geely's official color lineup —
// the real 5th color is Snowy White) and colorHex swatches didn't exist yet. Only
// touches rows still at their original seeded value, so it never overwrites something
// an admin has since edited by hand.
function fixAccessoryColorDataIfStale(database) {
  database.run(
    `UPDATE accessories SET name = 'Standaardkleur: Snowy White' WHERE id = 'e5-paint-moss' AND name = 'Metallic: Moss Green'`
  );
  // Snowy White is the E5's free standard colour, so a deleted row is put back (a row an
  // admin switched off stays off; INSERT OR IGNORE leaves existing rows alone).
  const snowyWhite = STANDARD_ACCESSORIES.find((acc) => acc.id === 'e5-paint-moss');
  database.run(
    `INSERT OR IGNORE INTO accessories (id, name, price, category, vehicleModels, active, colorHex)
     VALUES (?, ?, ?, ?, ?, 1, ?)`,
    [snowyWhite.id, snowyWhite.name, snowyWhite.price, snowyWhite.category, JSON.stringify(snowyWhite.vehicleModels), snowyWhite.colorHex]
  );
  // It was seeded at €650 before. Only that original price is corrected, so any other
  // price an admin sets is kept.
  database.run(
    `UPDATE accessories SET price = 0 WHERE id = 'e5-paint-moss' AND name IN ('Metallic: Snowy White', 'Standaardkleur: Snowy White') AND price = 650`
  );
  // Every white is a solid (non-metallic) paint: Snowy White was stored as "Metallic:".
  // Renamed on the catalog row and on the quote lines that carry it, so the offer, the
  // bestelbon and the edit form all show the corrected name.
  database.run(
    `UPDATE accessories SET name = 'Standaardkleur: Snowy White' WHERE id = 'e5-paint-moss' AND name = 'Metallic: Snowy White'`
  );
  database.run(
    `UPDATE quote_items SET itemName = 'Standaardkleur: Snowy White' WHERE itemName = 'Metallic: Snowy White'`
  );
  STANDARD_ACCESSORIES.forEach((acc) => {
    if (!acc.colorHex) return;
    database.run(
      `UPDATE accessories SET colorHex = ? WHERE id = ? AND colorHex IS NULL`,
      [acc.colorHex, acc.id]
    );
  });
}

// The discountable column defaults new rows to 1 (discountable), which is wrong for the
// mandatory delivery pack rows already sitting in an existing database from before this
// column existed — those need to flip to 0. Every mandatory accessory happens to be
// non-discountable in this catalog, so keying off `mandatory` here (rather than hardcoding
// the delivery pack's ids) also automatically covers any future mandatory fee.
function backfillAccessoryDiscountableIfMissing(database) {
  database.run(`UPDATE accessories SET discountable = 0 WHERE mandatory = 1`);
}

// Mirrors the accessories backfill above, but for the quote_items already written against
// those mandatory rows before this column existed — matched by name (the delivery pack's
// name is a fixed constant), since quote_items has no link back to the accessories catalog
// to join against.
function backfillQuoteItemDiscountableIfMissing(database) {
  database.run(`UPDATE quote_items SET discountable = 0 WHERE itemName = 'Delivery Pack'`);
}

// The single Delivery Pack row must stay scoped to the models that carry the fee. If its
// scope is cleared — the API stores an empty vehicleModels list as "all models", and
// clearing every checkbox in Beheer → Opties produces exactly that — it would be charged
// on every model, including ones with no delivery fee. Repairs that on boot. Deliberately
// narrow: only touches the row when BOTH scope lists are empty, so an admin who
// deliberately scopes it to specific trims (vehicleTrims) is left alone.
function restoreDeliveryPackScopingIfWidened(database) {
  database.run(
    `UPDATE accessories SET vehicleModels = ? WHERE id = 'delivery-pack' AND vehicleModels = '[]' AND vehicleTrims = '[]'`,
    [JSON.stringify(DELIVERY_PACK_MODELS)]
  );
}

// Last-line-of-defence self-heal for the recurring "Delivery Pack appears twice on the
// Starray" report: whatever the trigger, this collapses any quote_items rows that share a
// name within one quote down to a single line, then re-derives that quote's stored
// accessories total and price ladder from what's left (same maths as routes/quotes.js).
// Runs on every boot. A correctly-built quote never has same-named line items, so this is
// a no-op in the normal case; it only ever touches a quote that is already wrong.
function dedupeDoubledQuoteItems(database) {
  database.all(
    `SELECT id, basePrice, discountType, discountPercentage, discountEuro, exceptionList, dealType FROM quotes
      WHERE id IN (SELECT quoteId FROM quote_items GROUP BY quoteId, itemName HAVING COUNT(*) > 1)`,
    (err, quotes) => {
      if (err) { console.error('Error scanning for doubled quote items:', err.message); return; }
      (quotes || []).forEach((q) => {
        database.all(
          'SELECT id, itemName, unitPrice, quantity, discountable FROM quote_items WHERE quoteId = ? ORDER BY rowid',
          [q.id],
          (itemsErr, items) => {
            if (itemsErr) { console.error(`Error loading items for quote ${q.id}:`, itemsErr.message); return; }
            const seen = new Set();
            const keep = [];
            const dropIds = [];
            for (const it of items) {
              if (seen.has(it.itemName)) dropIds.push(it.id);
              else { seen.add(it.itemName); keep.push(it); }
            }
            if (dropIds.length === 0) return;
            dropIds.forEach((dropId) => database.run('DELETE FROM quote_items WHERE id = ?', [dropId]));

            const accessoriesTotal = keep.reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
            const nonDiscountable = keep.filter((it) => !it.discountable).reduce((sum, it) => sum + it.unitPrice * it.quantity, 0);
            const discountType = q.discountType || 'percentage';
            const discountValue = storedDiscountValue(q);
            const pricing = calculatePricing(q.basePrice, accessoriesTotal, discountType, discountValue, nonDiscountable, exceptionListLowersPrice(q.dealType, !!q.exceptionList));
            database.run(
              'UPDATE quotes SET accessories = ?, discountAmount = ?, subtotal = ?, vatAmount = ?, totalPrice = ?, updatedAt = CURRENT_TIMESTAMP WHERE id = ?',
              [accessoriesTotal, pricing.discountAmount, pricing.subtotal, pricing.vat, pricing.total, q.id]
            );
            console.log(`✓ Removed ${dropIds.length} duplicate line item(s) from quote ${q.id} and re-priced it`);
          }
        );
      });
    }
  );
}

// Quotes that reached 'sent' before the sentAt column existed would otherwise never
// surface for a follow-up reminder (the needsFollowup filter requires sentAt IS NOT
// NULL) until someone happens to edit them again. updatedAt is the closest available
// approximation of when that send actually happened, so it's used as a one-time
// backfill; already-populated rows (real sends since this feature shipped) are untouched.
// Trims from before the drivetrain column existed get their drive from the price lists.
// Only rows without one are touched, so a drive picked in Beheer → Voertuigen stays.
function backfillVehicleDrivetrainIfMissing(database) {
  database.all('SELECT id, name, model FROM vehicles WHERE drivetrain IS NULL', (err, rows) => {
    if (err) {
      console.error('Error checking vehicle drivetrains:', err.message);
      return;
    }
    rows.forEach((row) => {
      const drivetrain = defaultDrivetrain(row.name, row.model);
      if (drivetrain) database.run('UPDATE vehicles SET drivetrain = ? WHERE id = ? AND drivetrain IS NULL', [drivetrain, row.id]);
    });
  });
}

// Trims from before the bmsDiscount column existed get the figure from the BMS overview.
// Only ever runs once per row: afterwards the column holds that figure or whatever was set
// in Beheer → Voertuigen, and an admin clearing it stores 0 rather than NULL, so a cleared
// BMS-korting doesn't come back on the next boot.
function backfillVehicleBmsDiscountIfMissing(database) {
  database.all('SELECT id, name, model FROM vehicles WHERE bmsDiscount IS NULL', (err, rows) => {
    if (err) {
      console.error('Error checking vehicle BMS discounts:', err.message);
      return;
    }
    rows.forEach((row) => {
      const bmsDiscount = defaultBmsDiscount(row.name, row.model);
      if (bmsDiscount !== null) database.run('UPDATE vehicles SET bmsDiscount = ? WHERE id = ? AND bmsDiscount IS NULL', [bmsDiscount, row.id]);
    });
  });
}

function backfillSentAtIfMissing(database) {
  database.run(`UPDATE quotes SET sentAt = updatedAt WHERE status = 'sent' AND sentAt IS NULL`);
}

// Quotes created before createdByEmail existed would otherwise show no salesperson
// e-mail on their PDF until someone re-saves them — backfilled from the current user
// record (a one-time best-effort join, not a live lookup) so already-sent quotes get it
// too. A quote whose creator account was since deleted just stays without one.
function backfillCreatedByEmailIfMissing(database) {
  database.run(`
    UPDATE quotes SET createdByEmail = (SELECT email FROM users WHERE users.id = quotes.createdBy)
    WHERE createdByEmail IS NULL AND createdBy IS NOT NULL
  `);
}

// Mirrors backfillCreatedByEmailIfMissing above, for the salesperson phone number shown
// alongside it on the PDF.
function backfillCreatedByPhoneIfMissing(database) {
  database.run(`
    UPDATE quotes SET createdByPhone = (SELECT phone FROM users WHERE users.id = quotes.createdBy)
    WHERE createdByPhone IS NULL AND createdBy IS NOT NULL
  `);
}

// One-time assignment of a trackable 0-based offer number to quotes that predate the
// sequenceNumber column, oldest first — new quotes get theirs immediately at creation
// (see routes/quotes.js) as MAX(sequenceNumber)+1, so this only ever has work to do once,
// on the first boot after this column was added. A plain fetch-then-update-per-row loop
// rather than a single UPDATE, since portably assigning a running index to a set of rows
// isn't expressible as one statement without SQL window-function support this codebase
// doesn't otherwise rely on.
function backfillSequenceNumberIfMissing(database) {
  database.all(`SELECT id FROM quotes WHERE sequenceNumber IS NULL ORDER BY createdAt ASC`, (err, rows) => {
    if (err) {
      console.error('Error checking for quotes missing sequenceNumber:', err);
      return;
    }
    rows.forEach((row, index) => {
      database.run(`UPDATE quotes SET sequenceNumber = ? WHERE id = ?`, [index, row.id]);
    });
    if (rows.length > 0) {
      console.log(`✓ Backfilled sequenceNumber for ${rows.length} existing quote(s)`);
    }
  });
}

function bootstrapAdminIfNoUsers(database) {
  database.get('SELECT COUNT(*) AS count FROM users', (err, row) => {
    if (err) {
      console.error('Error checking user count:', err);
      return;
    }
    if (row.count > 0) return;

    const email = (process.env.ADMIN_EMAIL || 'admin@geely.local').toLowerCase();
    const name = process.env.ADMIN_NAME || 'Beheerder';
    // Optional — unlike the regular "add colleague" form, the one-time bootstrap account
    // doesn't require a phone number, since there's no one to fill it in interactively at
    // first boot. Set via Beheer → Gebruikers afterward if left unset.
    const phone = process.env.ADMIN_PHONE || null;
    const providedPassword = process.env.ADMIN_PASSWORD;
    const password = providedPassword || crypto.randomBytes(9).toString('base64url');
    const passwordHash = bcrypt.hashSync(password, 12);
    const id = uuidv4();

    database.run(
      `INSERT INTO users (id, name, email, phone, passwordHash, role) VALUES (?, ?, ?, ?, ?, 'admin')`,
      [id, name, email, phone, passwordHash],
      (insertErr) => {
        if (insertErr) {
          console.error('Failed to create bootstrap admin user:', insertErr.message);
          return;
        }
        console.log('✓ Created initial admin account:');
        console.log(`  Email:    ${email}`);
        if (!providedPassword) {
          console.log(`  Password: ${password}  (generated — set ADMIN_EMAIL/ADMIN_PASSWORD env vars to control this)`);
        } else {
          console.log('  Password: (from ADMIN_PASSWORD env var)');
        }
      }
    );
  });
}

export function initializeDatabase() {
  ensureDatabaseDirectory();
  const database = getDatabase();

  database.serialize(() => {
    // Users table (colleagues who log in to the tool)
    database.run(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        email TEXT NOT NULL UNIQUE,
        passwordHash TEXT NOT NULL,
        role TEXT NOT NULL DEFAULT 'sales',
        active BOOLEAN DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    addColumnIfMissing(database, 'users', 'mustChangePassword', 'BOOLEAN DEFAULT 0');
    addColumnIfMissing(database, 'users', 'passwordResetTokenHash', 'TEXT');
    addColumnIfMissing(database, 'users', 'passwordResetExpires', 'DATETIME');
    addColumnIfMissing(database, 'users', 'branchId', 'TEXT');
    // Shown on the quote PDF next to the salesperson's name/e-mail (see
    // quotes.createdByPhone below) so a customer has a direct number to call, not just an
    // e-mail address.
    addColumnIfMissing(database, 'users', 'phone', 'TEXT');

    // Branches (physical dealership locations) — a user belongs to one, and every quote
    // they create snapshots that branch's name/address at creation time (see the
    // quotes.branchName/branchAddress migration below) so it shows up on the PDF and can
    // be filtered on in reports, regardless of whether the user later changes branch.
    database.run(`
      CREATE TABLE IF NOT EXISTS branches (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        address TEXT NOT NULL,
        active BOOLEAN DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // Printed in the branch letterhead on the bestelbon (routes/orderForm.js). Optional.
    addColumnIfMissing(database, 'branches', 'phone', 'TEXT');
    addColumnIfMissing(database, 'branches', 'email', 'TEXT');

    // Vehicles table
    database.run(`
      CREATE TABLE IF NOT EXISTS vehicles (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        model TEXT NOT NULL,
        basePrice REAL NOT NULL,
        fuel TEXT NOT NULL,
        transmission TEXT NOT NULL,
        power INTEGER,
        torque INTEGER,
        consumption REAL,
        specifications TEXT,
        imageUrl TEXT,
        active BOOLEAN DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    addColumnIfMissing(database, 'vehicles', 'comingSoon', 'BOOLEAN DEFAULT 0');
    // Free-text so a manager can write "Op voorraad", "8-10 weken", or a specific date —
    // whatever's accurate at the time — without the rigidity of a strict date field.
    addColumnIfMissing(database, 'vehicles', 'deliveryEstimate', 'TEXT');
    // FWD / RWD / AWD, see data/drivetrain.js. Filled in for existing rows by
    // backfillVehicleDrivetrainIfMissing.
    addColumnIfMissing(database, 'vehicles', 'drivetrain', 'TEXT');
    // BMS-korting excl. BTW (data/bmsDiscount.js); NULL = no BMS action for this trim.
    // Filled in for existing rows by backfillVehicleBmsDiscountIfMissing.
    addColumnIfMissing(database, 'vehicles', 'bmsDiscount', 'REAL');

    // Accessories / options table (paint, upholstery, comfort add-ons, ...)
    database.run(`
      CREATE TABLE IF NOT EXISTS accessories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        price REAL NOT NULL,
        category TEXT NOT NULL,
        vehicleModels TEXT NOT NULL DEFAULT '[]',
        active BOOLEAN DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    // A mandatory accessory (e.g. a delivery pack fee) is always added to a matching
    // quote server-side — see resolveMandatoryAccessories() in routes/quotes.js — and
    // shown on the quote builder as a checked, non-removable line rather than an
    // optional one.
    addColumnIfMissing(database, 'accessories', 'mandatory', 'BOOLEAN DEFAULT 0');
    // Representative swatch color for paint/color options (nullable — only meaningful
    // for color-style accessories), shown as a small preview circle so a customer gets
    // an idea of the shade without needing to see the physical car.
    addColumnIfMissing(database, 'accessories', 'colorHex', 'TEXT');
    // Whether a discount percentage/amount applies to this item's price at all — distinct
    // from `mandatory` (whether it's auto-added and non-removable). The delivery pack is
    // both mandatory AND non-discountable; a towing hook is optional but ALSO
    // non-discountable (a customer picks it, but a negotiated vehicle discount never
    // reduces its price) — see calculatePricing in utils/pricing.js. Defaults to true so
    // every pre-existing accessory (paint, upholstery) keeps behaving exactly as before.
    addColumnIfMissing(database, 'accessories', 'discountable', 'BOOLEAN DEFAULT 1');
    // Optional per-trim scoping — a JSON array of vehicle ids (e.g.
    // ["starray-emi-max-plus"]), distinct from vehicleModels which scopes by whole-model
    // name. An accessory applies to a vehicle when it has neither list set (universal), OR
    // its model name is in vehicleModels, OR its exact trim id is in vehicleTrims — see
    // accessoryAppliesToVehicle() in routes/quotes.js. Lets, for example, an interior
    // colour be offered on only some trims of a model. Existing rows default to '[]', so
    // nothing about their availability changes.
    addColumnIfMissing(database, 'accessories', 'vehicleTrims', "TEXT NOT NULL DEFAULT '[]'");

    // Quotes table
    database.run(`
      CREATE TABLE IF NOT EXISTS quotes (
        id TEXT PRIMARY KEY,
        customerName TEXT NOT NULL,
        customerEmail TEXT,
        customerPhone TEXT,
        customerCompany TEXT,
        selectedVehicleId TEXT NOT NULL,
        configuration TEXT NOT NULL,
        basePrice REAL NOT NULL,
        accessories REAL DEFAULT 0,
        discountPercentage REAL DEFAULT 0,
        discountAmount REAL DEFAULT 0,
        subtotal REAL NOT NULL,
        vatAmount REAL NOT NULL,
        totalPrice REAL NOT NULL,
        status TEXT DEFAULT 'draft',
        notes TEXT,
        expiresAt DATETIME,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (selectedVehicleId) REFERENCES vehicles(id)
      )
    `);

    // Migrations for columns added after the original release
    addColumnIfMissing(database, 'quotes', 'createdBy', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'createdByName', 'TEXT');
    // Snapshotted alongside createdByName so the PDF can show the salesperson's contact
    // e-mail without a join — same reasoning as branchName/branchAddress below: it should
    // read the same on the PDF even if that colleague's account e-mail later changes.
    addColumnIfMissing(database, 'quotes', 'createdByEmail', 'TEXT');
    // Same reasoning as createdByEmail — the salesperson's phone number, shown alongside
    // it on the PDF.
    addColumnIfMissing(database, 'quotes', 'createdByPhone', 'TEXT');
    // Snapshotted from the creating user's branch at creation time — not a live FK
    // lookup, so it stays accurate on the PDF even if that user later moves branches.
    addColumnIfMissing(database, 'quotes', 'branchId', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'branchName', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'branchAddress', 'TEXT');
    // Campaign discounts: a quote's discount is either a percentage (existing
    // discountPercentage column, unchanged) or a flat euro amount (discountEuro) —
    // discountType says which one is in effect, defaulting existing rows to 'percentage'
    // so nothing about already-stored quotes changes.
    addColumnIfMissing(database, 'quotes', 'discountType', "TEXT DEFAULT 'percentage'");
    addColumnIfMissing(database, 'quotes', 'discountEuro', 'REAL DEFAULT 0');
    // 1 = auto op uitzonderingslijst (paars): EXCEPTION_LIST_DISCOUNT extra off, on top of
    // the discount above — see calculatePricing in utils/pricing.js.
    addColumnIfMissing(database, 'quotes', 'exceptionList', 'INTEGER DEFAULT 0');
    // Type verkoop (BMS-actie, fleet, leasemaatschappij, ...), see data/dealTypes.js: decides
    // what Geely pays of the discount on the berekeningsblad. Existing quotes: 'none'.
    addColumnIfMissing(database, 'quotes', 'dealType', "TEXT DEFAULT 'none'");
    // Tweedehands wagen: an offer for a used car of a catalogue trim. Only a nettoprijs as
    // discount, no Geely action; km-stand and 1ste inschrijving (YYYY-MM-DD) are required
    // and printed on the offer and bestelbon. The berekeningsblad shows the winstmarge.
    addColumnIfMissing(database, 'quotes', 'isUsed', 'BOOLEAN DEFAULT 0');
    addColumnIfMissing(database, 'quotes', 'usedMileage', 'INTEGER');
    addColumnIfMissing(database, 'quotes', 'usedFirstRegistration', 'TEXT');
    // A car picked from the stock list by its chassis number (utils/stockLink.js): the full
    // chassis number, and the stock list's net purchase price excl. BTW at that moment, both
    // filled in on the berekeningsblad.
    addColumnIfMissing(database, 'quotes', 'stockVin', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'stockPurchasePrice', 'REAL');
    // Legacy column from the dropped discount-approval workflow (salespeople may now give
    // any discount without a manager's sign-off). Kept so old rows stay readable; every
    // quote is released from any pending/rejected state it was left in.
    addColumnIfMissing(database, 'quotes', 'discountApprovalStatus', "TEXT DEFAULT 'not_required'");
    database.run(`UPDATE quotes SET discountApprovalStatus = 'not_required' WHERE discountApprovalStatus != 'not_required'`);
    // Customer detail expansion: type distinguishes which fields apply (a VAT number and
    // company name only make sense for 'bedrijf'), the address columns are split rather
    // than one free-text field so they read cleanly on the PDF and so a VIES lookup can
    // fill them in individually. Existing quotes default to 'particulier' with blank
    // address/VAT fields — nothing retroactive is inferred for them.
    addColumnIfMissing(database, 'quotes', 'customerType', "TEXT DEFAULT 'particulier'");
    addColumnIfMissing(database, 'quotes', 'customerVatNumber', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'customerStreet', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'customerPostalCode', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'customerCity', 'TEXT');
    // Trade-in (inruilwagen): a purely informational deduction shown to the customer on
    // the offer, kept deliberately separate from basePrice/subtotal/vatAmount/totalPrice
    // — those stay "what the car itself sells for" for revenue reporting, while the
    // trade-in value is just subtracted at display time to show what the customer still
    // owes out of pocket. Belgian VAT treatment of a trade-in can involve a margin
    // scheme depending on the situation, which this app has no business modeling —
    // sales enters a plain estimated value, not a tax computation.
    addColumnIfMissing(database, 'quotes', 'tradeInEnabled', 'BOOLEAN DEFAULT 0');
    addColumnIfMissing(database, 'quotes', 'tradeInMake', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'tradeInModel', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'tradeInYear', 'INTEGER');
    addColumnIfMissing(database, 'quotes', 'tradeInMileage', 'INTEGER');
    addColumnIfMissing(database, 'quotes', 'tradeInValue', 'REAL DEFAULT 0');
    // BTW-regime of the inruilwagen — see data/tradeInVat.js. 'marge' or 'btw' (NULL on
    // quotes from before it could be picked); for a BTW-wagen, whether the price was entered
    // incl. or excl. BTW, and the excl. amount. tradeInValue stays the amount incl. BTW.
    addColumnIfMissing(database, 'quotes', 'tradeInVatType', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'tradeInPriceBasis', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'tradeInValueExclVat', 'REAL');
    // Online acceptance: a hashed, single-use-per-send token (same scheme as the
    // password-reset flow in routes/auth.js) lets a customer accept an offer from the
    // e-mailed link without an account. Re-sending the e-mail issues a fresh token,
    // invalidating any previous link — nothing here is ever stored in plaintext.
    addColumnIfMissing(database, 'quotes', 'acceptanceTokenHash', 'TEXT');
    addColumnIfMissing(database, 'quotes', 'acceptanceTokenExpires', 'DATETIME');
    addColumnIfMissing(database, 'quotes', 'acceptedAt', 'DATETIME');
    addColumnIfMissing(database, 'quotes', 'acceptedByName', 'TEXT');
    // Set only when status actually transitions to 'sent' (see routes/quotes.js) — unlike
    // updatedAt, this doesn't bump on unrelated edits to an already-sent quote, so
    // "days since sent" for the follow-up reminder stays meaningful instead of resetting
    // every time a rep fixes a typo in the notes.
    addColumnIfMissing(database, 'quotes', 'sentAt', 'DATETIME');
    // Language the customer-facing PDF/e-mail is generated in ('nl' or 'fr') — chosen by
    // the rep per quote based on the customer's preference. The internal app UI itself
    // stays Dutch-only for staff regardless of this value.
    addColumnIfMissing(database, 'quotes', 'language', "TEXT DEFAULT 'nl'");
    // Human-trackable offer number ("OFF-0007"), assigned once at creation as
    // MAX(sequenceNumber)+1 — see routes/quotes.js. Distinct from `id` (a UUID, used
    // internally/in URLs but meaningless to read out over the phone or spot in a folder of
    // downloaded PDFs). Backfilled for pre-existing quotes below, oldest first from 0.
    addColumnIfMissing(database, 'quotes', 'sequenceNumber', 'INTEGER');
    // A "showroomaanbieding" — a throwaway spec/price sheet a rep prints to stand next to
    // a car on the floor. It carries no customer data, never gets a sequenceNumber
    // (formatQuoteNumber shows "Showroom" instead), can't be sent/edited/duplicated, and
    // is purged from the list and the database ~2 hours after creation
    // (purgeExpiredShowroomQuotes in routes/quotes.js). Existing quotes default to 0.
    addColumnIfMissing(database, 'quotes', 'isShowroom', 'BOOLEAN DEFAULT 0');

    // Klantenlijst: one row per client, with a klantnummer (customerNumber, shown as
    // "KL-0007", see utils/customers.js). Any rep can find and edit it. A quote keeps its own
    // snapshot of the customer's details (a sent PDF must never change afterwards) and points
    // at its client through quotes.customerId.
    database.run(`
      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        customerNumber INTEGER NOT NULL UNIQUE,
        customerType TEXT NOT NULL DEFAULT 'particulier',
        name TEXT NOT NULL,
        company TEXT,
        vatNumber TEXT,
        email TEXT,
        phone TEXT,
        street TEXT,
        postalCode TEXT,
        city TEXT,
        language TEXT DEFAULT 'nl',
        notes TEXT,
        createdBy TEXT,
        createdByName TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
    addColumnIfMissing(database, 'quotes', 'customerId', 'TEXT');

    // Quote Items (accessories/options) table
    database.run(`
      CREATE TABLE IF NOT EXISTS quote_items (
        id TEXT PRIMARY KEY,
        quoteId TEXT NOT NULL,
        itemName TEXT NOT NULL,
        quantity INTEGER DEFAULT 1,
        unitPrice REAL NOT NULL,
        totalPrice REAL NOT NULL,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (quoteId) REFERENCES quotes(id) ON DELETE CASCADE
      )
    `);
    // Snapshotted from the accessory's discountable flag at the time this line was added
    // to the quote (same reasoning as unitPrice/itemName already being snapshots rather
    // than live lookups) — lets an edit that doesn't resubmit accessories still know which
    // of a quote's existing lines are excluded from the discount, without re-deriving it
    // from a catalog item that might since have changed or been deleted.
    addColumnIfMissing(database, 'quote_items', 'discountable', 'BOOLEAN DEFAULT 1');

    // Pricing tiers table
    database.run(`
      CREATE TABLE IF NOT EXISTS pricing_tiers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        minQuantity INTEGER,
        maxQuantity INTEGER,
        discountPercentage REAL NOT NULL,
        active BOOLEAN DEFAULT 1,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Audit trail: who changed a discount, price, or quote status, and when. Generic
    // by design (entityType + entityId) so it can cover quotes, accessories, and
    // vehicles without a separate table per entity.
    database.run(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id TEXT PRIMARY KEY,
        entityType TEXT NOT NULL,
        entityId TEXT NOT NULL,
        action TEXT NOT NULL,
        details TEXT,
        performedBy TEXT,
        performedByName TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Uploaded documents (price lists, campaign/discount docs, ...). Spreadsheets
    // (xlsx/csv) get parsed into proposedChanges for review; PDF/Word are stored for
    // reference only — nothing is applied to real prices without an explicit,
    // itemized confirmation via the /apply endpoint.
    database.run(`
      CREATE TABLE IF NOT EXISTS imports (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        storedFilename TEXT NOT NULL,
        fileSize INTEGER,
        kind TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'uploaded',
        proposedChanges TEXT,
        unmatchedRows TEXT,
        parseError TEXT,
        appliedAt DATETIME,
        uploadedBy TEXT,
        uploadedByName TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);

    // Physical stock units per branch — separate from the `vehicles` table, which is the
    // abstract price-list catalog (a model+trim, not a specific car). One row here is one
    // real unit a branch either has, has coming, has set aside for someone, or has sold.
    database.run(`
      CREATE TABLE IF NOT EXISTS inventory (
        id TEXT PRIMARY KEY,
        vehicleId TEXT NOT NULL,
        branchId TEXT,
        vin TEXT,
        colorAccessoryId TEXT,
        interiorAccessoryId TEXT,
        status TEXT NOT NULL DEFAULT 'in_stock',
        expectedArrival DATE,
        reservedFor TEXT,
        notes TEXT,
        createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
        FOREIGN KEY (vehicleId) REFERENCES vehicles(id),
        FOREIGN KEY (branchId) REFERENCES branches(id),
        FOREIGN KEY (colorAccessoryId) REFERENCES accessories(id),
        FOREIGN KEY (interiorAccessoryId) REFERENCES accessories(id)
      )
    `);
    // CREATE TABLE IF NOT EXISTS above only takes effect on a brand-new database — an
    // already-deployed one (this column didn't exist when inventory tracking first
    // shipped) needs it added the same way every other post-launch column in this file
    // does.
    addColumnIfMissing(database, 'inventory', 'interiorAccessoryId', 'TEXT');

    database.get('SELECT COUNT(*) AS count FROM vehicles', (err, row) => {
      if (err) {
        console.error('Error checking vehicle seed count:', err);
        return;
      }

      if (row.count === 0) {
        const seedVehicles = [
          // Geely E5 - Electric
          {
            id: 'geely-e5-pro',
            name: 'Geely E5',
            model: 'PRO',
            basePrice: 36490,
            fuel: 'Elektrisch',
            transmission: 'Automatisch',
            power: 218,
            torque: 320,
            consumption: 15.8,
            specifications: JSON.stringify({
              category: 'SUV Electric',
              battery: '60 kWh LFP',
              range: '430 km WLTP',
              charger: '11 kW AC / 100 kW DC'
            }),
            imageUrl: '🔋'
          },
          {
            id: 'geely-e5-pro-plus',
            name: 'Geely E5',
            model: 'PRO+',
            basePrice: 38490,
            fuel: 'Elektrisch',
            transmission: 'Automatisch',
            power: 218,
            torque: 320,
            consumption: 16.0,
            specifications: JSON.stringify({
              category: 'SUV Electric',
              battery: '68 kWh LFP',
              range: '475 km WLTP',
              charger: '11 kW AC / 100 kW DC'
            }),
            imageUrl: '🔋'
          },
          {
            id: 'geely-e5-max-plus',
            name: 'Geely E5',
            model: 'MAX+',
            basePrice: 40490,
            fuel: 'Elektrisch',
            transmission: 'Automatisch',
            power: 218,
            torque: 320,
            consumption: 16.9,
            specifications: JSON.stringify({
              category: 'SUV Electric',
              battery: '68 kWh LFP',
              range: '450 km WLTP',
              wheels: '19 inch',
              charger: '11 kW AC / 100 kW DC'
            }),
            imageUrl: '🔋'
          },
          // Starray EM-i - Plug-in Hybrid
          {
            id: 'starray-emi-pro',
            name: 'Starray EM-i',
            model: 'PRO',
            basePrice: 33490,
            fuel: 'Plug-in Hybrid',
            transmission: 'Automatisch',
            power: 262,
            torque: 193,
            consumption: 2.4,
            specifications: JSON.stringify({
              category: 'SUV Plug-in Hybrid',
              battery: '18.4 kWh LFP',
              evRange: '83 km',
              totalRange: '1002 km',
              charger: '6.6 kW AC / 30 kW DC'
            }),
            imageUrl: '🔌'
          },
          {
            id: 'starray-emi-pro-plus',
            name: 'Starray EM-i',
            model: 'PRO+',
            basePrice: 35490,
            fuel: 'Plug-in Hybrid',
            transmission: 'Automatisch',
            power: 262,
            torque: 193,
            consumption: 1.5,
            specifications: JSON.stringify({
              category: 'SUV Plug-in Hybrid',
              battery: '29.8 kWh LFP',
              evRange: '136 km',
              totalRange: '1055 km',
              charger: '6.6 kW AC / 60 kW DC'
            }),
            imageUrl: '🔌'
          },
          {
            id: 'starray-emi-max-plus',
            name: 'Starray EM-i',
            model: 'MAX+',
            basePrice: 37490,
            fuel: 'Plug-in Hybrid',
            transmission: 'Automatisch',
            power: 262,
            torque: 193,
            consumption: 1.5,
            specifications: JSON.stringify({
              category: 'SUV Plug-in Hybrid',
              battery: '29.8 kWh LFP',
              evRange: '136 km',
              totalRange: '1055 km',
              wheels: '19 inch',
              charger: '6.6 kW AC / 60 kW DC'
            }),
            imageUrl: '🔌'
          }
        ];

        const insertVehicle = (vehicle) => {
          database.run(
            `INSERT INTO vehicles (id, name, model, basePrice, fuel, transmission, power, torque, consumption, specifications, imageUrl, drivetrain, bmsDiscount)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              vehicle.id,
              vehicle.name,
              vehicle.model,
              vehicle.basePrice,
              vehicle.fuel,
              vehicle.transmission,
              vehicle.power,
              vehicle.torque,
              vehicle.consumption,
              vehicle.specifications,
              vehicle.imageUrl,
              defaultDrivetrain(vehicle.name, vehicle.model),
              defaultBmsDiscount(vehicle.name, vehicle.model),
            ]
          );
        };

        seedVehicles.forEach(insertVehicle);
        console.log('✓ Seeded default Geely vehicles');
      }
    });

    seedGeelyE2IfMissing(database);
    seedMonjaroEmiIfMissing(database);
    seedStarrayUltraIfMissing(database);
    backfillVehicleDrivetrainIfMissing(database);
    backfillVehicleBmsDiscountIfMissing(database);
    seedBranchesIfEmpty(database);
    backfillBranchContactIfMissing(database);
    seedAccessoriesIfEmpty(database);
    seedGeelyE2AccessoriesIfMissing(database);
    fixAccessoryColorDataIfStale(database);
    seedDeliveryPackIfMissing(database);
    seedTowingHookIfMissing(database);
    seedChargingCablesIfMissing(database);
    seedStandardPaintColorIfMissing(database);
    seedMaintenancePlansIfMissing(database);
    restoreDeliveryPackScopingIfWidened(database);
    dedupeDoubledQuoteItems(database);
    backfillAccessoryDiscountableIfMissing(database);
    backfillQuoteItemDiscountableIfMissing(database);
    backfillSentAtIfMissing(database);
    backfillCreatedByEmailIfMissing(database);
    backfillCreatedByPhoneIfMissing(database);
    backfillSequenceNumberIfMissing(database);
    bootstrapAdminIfNoUsers(database);
    // Queued behind every statement above (serialize), so the customers table and the
    // quotes.customerId column exist by the time it runs.
    database.get('SELECT 1', () => {
      backfillCustomersFromQuotes()
        .then((linked) => {
          if (linked > 0) console.log(`✓ Klantenlijst: ${linked} existing quote(s) linked to a client`);
        })
        .catch((err) => console.error('Error building the klantenlijst from existing quotes:', err));
    });

    console.log('✓ Database tables initialized');
  });
}

export function runAsync(sql, params = []) {
  const database = getDatabase();
  return new Promise((resolve, reject) => {
    database.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve({ id: this.lastID, changes: this.changes });
    });
  });
}

export function getAsync(sql, params = []) {
  const database = getDatabase();
  return new Promise((resolve, reject) => {
    database.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

export function allAsync(sql, params = []) {
  const database = getDatabase();
  return new Promise((resolve, reject) => {
    database.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}
