import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import http from 'node:http';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SERVER_ENTRY = path.join(__dirname, '../server.js');
const PORT = 5099;
const BASE_URL = `http://localhost:${PORT}`;
const ADMIN_EMAIL = 'integration-admin@geely.local';
const ADMIN_PASSWORD = 'IntegrationTest123!';

let serverProcess;
let tempDbPath;

// A stand-in for the stock list app's offer link (stocklijst-ford-unicars,
// routes/offerLink.js): one unsold E2 demo, behind the shared key.
const STOCK_PORT = 5097;
const STOCK_KEY = 'integration-stock-key';
const STOCK_CARS = [
  { vin: 'LB3EH20F2TX000792', geelyGroup: 'demo', model: 'E2', version: 'ULTRA', color: 'NEBULA BEIGE', interior: 'HORIZON GRAY', location: 'Brugge', status: 'available', netPrice: 20057.7, vkp: 25790 },
];
let stockServer;

async function waitForServer(timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE_URL}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error('Server did not become healthy in time');
}

before(async () => {
  stockServer = http.createServer((req, res) => {
    const match = /^\/api\/offer-link\/geely\/vin\/([A-Za-z0-9]+)$/.exec(req.url);
    if (req.headers.authorization !== `Bearer ${STOCK_KEY}`) { res.writeHead(401).end('{}'); return; }
    if (!match) { res.writeHead(404).end('{}'); return; }
    const suffix = match[1].toUpperCase();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ cars: STOCK_CARS.filter((c) => c.vin.endsWith(suffix)) }));
  });
  await new Promise((resolve) => stockServer.listen(STOCK_PORT, resolve));

  tempDbPath = path.join(os.tmpdir(), `geely-test-${Date.now()}.db`);
  serverProcess = spawn(process.execPath, [SERVER_ENTRY], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATABASE_PATH: tempDbPath,
      JWT_SECRET: 'integration-test-secret',
      ADMIN_EMAIL,
      ADMIN_PASSWORD,
      ADMIN_NAME: 'Integration Admin',
      NODE_ENV: 'development', // avoids the production JWT_SECRET fail-fast/static-file serving paths
      STOCK_APP_URL: `http://127.0.0.1:${STOCK_PORT}`,
      STOCK_APP_KEY: STOCK_KEY,
    },
    stdio: 'ignore',
  });
  await waitForServer();
});

after(async () => {
  if (serverProcess) {
    const exited = new Promise((resolve) => serverProcess.once('exit', resolve));
    serverProcess.kill();
    // Wait for the process to actually exit before touching its DB file — on Windows,
    // killing a process doesn't synchronously release its open file handles, so deleting
    // too early silently fails to remove the file.
    await Promise.race([exited, new Promise((resolve) => setTimeout(resolve, 3000))]);
  }
  if (stockServer) await new Promise((resolve) => stockServer.close(resolve));
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    try { fs.unlinkSync(tempDbPath + suffix); } catch { /* fine if it never existed */ }
  }
});

function extractCookie(response) {
  const setCookie = response.headers.get('set-cookie');
  if (!setCookie) return null;
  return setCookie.split(';')[0];
}

describe('server integration', () => {
  test('health check responds without auth', async () => {
    const res = await fetch(`${BASE_URL}/health`);
    assert.equal(res.status, 200);
  });

  test('protected routes reject unauthenticated requests', async () => {
    const res = await fetch(`${BASE_URL}/api/quotes`);
    assert.equal(res.status, 401);
  });

  test('login with wrong password is rejected', async () => {
    const res = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: 'not-the-password' }),
    });
    assert.equal(res.status, 401);
  });

  test('bootstrap admin can log in and reach protected routes', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = extractCookie(loginRes);
    assert.ok(cookie, 'login should set a session cookie');

    const meRes = await fetch(`${BASE_URL}/api/auth/me`, { headers: { Cookie: cookie } });
    assert.equal(meRes.status, 200);
    const { user } = await meRes.json();
    assert.equal(user.email, ADMIN_EMAIL);
    assert.equal(user.role, 'admin');
  });

  test('vehicles and accessories were seeded on first boot', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const vehiclesRes = await fetch(`${BASE_URL}/api/vehicles`, { headers: { Cookie: cookie } });
    const vehicles = await vehiclesRes.json();
    // 3x E5, 4x Starray EM-i (the ULTRA by seedStarrayUltraIfMissing), 3x Geely E2 (seedGeelyE2IfMissing in database/init.js), 4x
    // Monjaro EM-i (seedMonjaroEmiIfMissing). The old "coming soon" E2 placeholder row must
    // be gone.
    assert.equal(vehicles.length, 14);
    assert.deepEqual(
      vehicles.filter((v) => v.name === 'Geely E2').map((v) => [v.model, v.basePrice]).sort(),
      [['MAX', 23990], ['PRO', 21490], ['ULTRA', 26990]]
    );
    assert.deepEqual(
      vehicles.filter((v) => v.name === 'Monjaro EM-i').map((v) => [v.model, v.basePrice]).sort(),
      [['MAX', 42490], ['PRO+', 44490], ['PRO', 40490], ['ULTRA', 46490]]
    );
    assert.ok(!vehicles.some((v) => v.id === 'geely-e2'), 'the E2 placeholder should have been retired');

    const accessoriesRes = await fetch(`${BASE_URL}/api/accessories`, { headers: { Cookie: cookie } });
    const accessories = await accessoriesRes.json();
    // 12 from STANDARD_ACCESSORIES (paint colors + upholstery for E5/Starray) + 6 from
    // GEELY_E2_ACCESSORIES (5 paints + 1 upholstery) + 1 from GEELY_E5_LATER_ACCESSORIES
    // (Moss Green) + 1 Starray Alpine White + 1 E2 Moon White + 1 mandatory delivery pack (one row)
    // + 1 towing hook + 2 charging cables + 1 free standard white paint color (all models)
    // + 8 Club Serenity maintenance plans (4 for E2/E5, 4 for the Starray EM-i)
    // + 6 from MONJARO_EMI_ACCESSORIES (Cloud White + 4 metallics + Sand Beige)
    // — the non-STANDARD_ACCESSORIES rows are seeded on every boot, see database/init.js.
    assert.equal(accessories.length, 40);
  });

  test('every trim carries its drive, and an admin can change it to FWD / RWD / AWD only', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const vehicles = await (await fetch(`${BASE_URL}/api/vehicles`, { headers: { Cookie: cookie } })).json();
    const drives = Object.fromEntries(vehicles.map((v) => [`${v.name} ${v.model}`, v.drivetrain]));
    assert.deepEqual(drives, {
      'Geely E5 PRO': 'FWD', 'Geely E5 PRO+': 'FWD', 'Geely E5 MAX+': 'FWD',
      'Starray EM-i PRO': 'FWD', 'Starray EM-i PRO+': 'FWD', 'Starray EM-i MAX+': 'FWD', 'Starray EM-i ULTRA': 'AWD',
      'Geely E2 PRO': 'RWD', 'Geely E2 MAX': 'RWD', 'Geely E2 ULTRA': 'RWD',
      'Monjaro EM-i PRO': 'FWD', 'Monjaro EM-i MAX': 'FWD', 'Monjaro EM-i PRO+': 'AWD', 'Monjaro EM-i ULTRA': 'AWD',
    });

    const put = (drivetrain) => fetch(`${BASE_URL}/api/vehicles/starray-emi-max-plus`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ drivetrain }),
    });
    assert.equal((await put('XWD')).status, 400);
    const awdRes = await put('AWD');
    assert.equal(awdRes.status, 200);
    assert.equal((await awdRes.json()).drivetrain, 'AWD');
    assert.equal((await (await put('FWD')).json()).drivetrain, 'FWD');
  });

  test('every trim carries its BMS-korting excl. BTW, which an admin can change or clear', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const vehicles = await (await fetch(`${BASE_URL}/api/vehicles`, { headers: { Cookie: cookie } })).json();
    const bms = Object.fromEntries(vehicles.map((v) => [`${v.name} ${v.model}`, v.bmsDiscount]));
    assert.deepEqual(bms, {
      'Geely E2 PRO': 2066.12, 'Geely E2 MAX': 2479.34, 'Geely E2 ULTRA': 2479.34,
      'Geely E5 PRO': 5371.9, 'Geely E5 PRO+': 5214.88, 'Geely E5 MAX+': 5388.43,
      'Starray EM-i PRO': 4049.59, 'Starray EM-i PRO+': 4223.14, 'Starray EM-i MAX+': 4396.69, 'Starray EM-i ULTRA': 4570.25,
      'Monjaro EM-i PRO': 3966.94, 'Monjaro EM-i MAX': 4140.49, 'Monjaro EM-i PRO+': 4314.05, 'Monjaro EM-i ULTRA': 4487.6,
    });

    const put = (bmsDiscount) => fetch(`${BASE_URL}/api/vehicles/geely-e2-pro`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ bmsDiscount }),
    });
    assert.equal((await put(-5)).status, 400);
    assert.equal((await (await put(1500)).json()).bmsDiscount, 1500);
    // Cleared in Beheer: stored as 0, so the boot backfill never brings the old figure back.
    assert.equal((await (await put(null)).json()).bmsDiscount, 0);
    assert.equal((await (await put(2066.12)).json()).bmsDiscount, 2066.12);
  });

  test('a nettoprijs offer ends on exactly the typed price and keeps it when edited', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const createRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Netto Klant',
        selectedVehicleId: 'monjaro-emi-ultra',
        configuration: { vehicleName: 'Monjaro EM-i', vehicleModel: 'ULTRA' },
        accessories: [],
        discountType: 'net',
        discountValue: 42000,
      }),
    });
    assert.equal(createRes.status, 201);
    const quote = await createRes.json();
    assert.equal(quote.discountType, 'net');
    assert.equal(quote.discountEuro, 42000);
    assert.equal(quote.totalPrice, 42000);
    assert.equal(quote.discountAmount, quote.basePrice + quote.accessories - 42000);

    // An edit that doesn't touch the discount keeps the net price.
    const updateRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ notes: 'Nettoprijs afgesproken' }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await (await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { headers: { Cookie: cookie } })).json();
    assert.equal(updated.totalPrice, 42000);

    const pdfRes = await fetch(`${BASE_URL}/api/pdf/${quote.id}`, { headers: { Cookie: cookie } });
    assert.equal(pdfRes.status, 200);
  });

  test('the quote list finds an offer by its number and filters on model and verkoper', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const me = await (await fetch(`${BASE_URL}/api/auth/me`, { headers: { Cookie: cookie } })).json();
    const userId = (me.user || me).id;

    const quote = await (await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Nummer Zoeker',
        selectedVehicleId: 'monjaro-emi-ultra',
        configuration: { vehicleName: 'Monjaro EM-i', vehicleModel: 'ULTRA' },
        accessories: [],
      }),
    })).json();
    assert.ok(Number.isInteger(quote.sequenceNumber));
    const padded = String(quote.sequenceNumber).padStart(4, '0');

    const list = async (query) => (await fetch(`${BASE_URL}/api/quotes?${new URLSearchParams(query)}`, { headers: { Cookie: cookie } })).json();
    for (const search of [`OFF-${padded}`, `off ${padded}`, padded, String(quote.sequenceNumber)]) {
      const { quotes } = await list({ search });
      assert.deepEqual(quotes.map((q) => q.id), [quote.id], `search "${search}"`);
    }

    const filters = await (await fetch(`${BASE_URL}/api/quotes/filters`, { headers: { Cookie: cookie } })).json();
    assert.ok(filters.models.includes('Monjaro EM-i'));
    assert.ok(filters.salespeople.some((s) => s.id === userId && s.name));

    const monjaro = await list({ model: 'Monjaro EM-i', salesperson: userId, limit: 100 });
    assert.ok(monjaro.quotes.some((q) => q.id === quote.id));
    assert.ok(monjaro.quotes.every((q) => q.selectedVehicleId.startsWith('monjaro') && q.createdBy === userId));
    assert.equal((await list({ model: 'Geely E2', search: padded })).total, 0);
    assert.equal((await list({ salesperson: 'nobody' })).total, 0);

    await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  });

  test('a tweedehands wagen needs km-stand and 1ste inschrijving, takes only a nettoprijs, and gets its documents', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const create = (body) => fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Occasie Klant',
        selectedVehicleId: 'monjaro-emi-ultra',
        configuration: { vehicleName: 'Monjaro EM-i', vehicleModel: 'ULTRA' },
        accessories: [],
        isUsed: true,
        discountType: 'net',
        discountValue: 35000,
        usedMileage: 45000,
        usedFirstRegistration: '2024-03-14',
        ...body,
      }),
    });

    assert.equal((await create({ usedMileage: undefined })).status, 400);
    assert.equal((await create({ usedFirstRegistration: '2999-01-01' })).status, 400);
    assert.equal((await create({ discountType: 'fixed', discountValue: 1000 })).status, 400);
    assert.equal((await create({ exceptionList: true })).status, 400);

    const createRes = await create({});
    assert.equal(createRes.status, 201);
    const quote = await createRes.json();
    assert.equal(quote.isUsed, 1);
    assert.equal(quote.usedMileage, 45000);
    assert.equal(quote.usedFirstRegistration, '2024-03-14');
    assert.equal(quote.totalPrice, 35000);

    const updateRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ usedMileage: 46000, discountValue: 34000 }),
    });
    assert.equal(updateRes.status, 200);
    const updated = await updateRes.json();
    assert.equal(updated.usedMileage, 46000);
    assert.equal(updated.totalPrice, 34000);

    for (const path of ['pdf', 'order-form', 'calculation-sheet']) {
      const res = await fetch(`${BASE_URL}/api/${path}/${quote.id}`, { headers: { Cookie: cookie } });
      assert.equal(res.status, 200, path);
    }
  });

  test('a stock-list car is found by its last 5 characters, and its purchase price lands on the berekeningsblad', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const status = await (await fetch(`${BASE_URL}/api/stock-lookup/status`, { headers: { Cookie: cookie } })).json();
    assert.equal(status.configured, true);
    assert.equal((await fetch(`${BASE_URL}/api/stock-lookup/123`, { headers: { Cookie: cookie } })).status, 400);

    const { cars } = await (await fetch(`${BASE_URL}/api/stock-lookup/00792`, { headers: { Cookie: cookie } })).json();
    assert.equal(cars.length, 1);
    const car = cars[0];
    assert.equal(car.vehicleId, 'geely-e2-ultra');
    assert.equal(car.colorAccessoryId, 'e2-paint-nebula-beige');
    assert.equal(car.interiorAccessoryId, null, 'Horizon Gray is the standard upholstery');
    assert.deepEqual(car.unmatched, []);
    assert.equal(car.vkp, 25790);
    assert.equal(car.netPrice, undefined, 'the purchase price stays on the server');

    const createRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Stock Klant',
        selectedVehicleId: car.vehicleId,
        configuration: { vehicleName: 'Geely E2', vehicleModel: 'ULTRA' },
        accessories: [{ id: car.colorAccessoryId, quantity: 1 }],
        isUsed: true,
        discountType: 'net',
        discountValue: car.vkp,
        usedMileage: 3200,
        usedFirstRegistration: '2026-02-01',
        stockVin: car.vin,
      }),
    });
    assert.equal(createRes.status, 201);
    const quote = await createRes.json();
    const saved = await (await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { headers: { Cookie: cookie } })).json();
    assert.equal(saved.stockVin, 'LB3EH20F2TX000792');
    assert.equal(saved.stockPurchasePrice, 20057.7);
    assert.equal(saved.totalPrice, 25790);

    const sheetRes = await fetch(`${BASE_URL}/api/calculation-sheet/${quote.id}`, { headers: { Cookie: cookie } });
    assert.equal(sheetRes.status, 200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await sheetRes.arrayBuffer()));
    const byLabel = {};
    workbook.worksheets[0].eachRow((row) => { byLabel[row.getCell(1).value] = row; });
    assert.equal(byLabel['BESTELBONNUMMER / CHASSISNR'].getCell(2).value, 'LB3EH20F2TX000792');
    assert.equal(byLabel['NETTO AANKOOPPRIJS (stocklijst)'].getCell(3).value, 20057.7);
  });

  test('an auto op uitzonderingslijst gets €500 extra off with a type verkoop, kept on edit and on duplicate', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const createRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Paars Klant',
        selectedVehicleId: 'monjaro-emi-ultra',
        configuration: { vehicleName: 'Monjaro EM-i', vehicleModel: 'ULTRA' },
        accessories: [],
        discountType: 'fixed',
        discountValue: 1000,
        exceptionList: true,
        dealType: 'bms',
      }),
    });
    assert.equal(createRes.status, 201);
    const quote = await createRes.json();
    assert.equal(quote.exceptionList, 1);
    assert.equal(quote.discountEuro, 1000);
    assert.equal(quote.discountAmount, 1500);
    const listPrice = quote.basePrice + quote.accessories;
    assert.equal(quote.totalPrice, listPrice - 1500);

    const get = async (id) => (await fetch(`${BASE_URL}/api/quotes/${id}`, { headers: { Cookie: cookie } })).json();
    const put = (body) => fetch(`${BASE_URL}/api/quotes/${quote.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify(body),
    });

    // An edit that doesn't mention it keeps it.
    assert.equal((await put({ notes: 'Paarse lijst' })).status, 200);
    assert.equal((await get(quote.id)).totalPrice, listPrice - 1500);

    const dupRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}/duplicate`, { method: 'POST', headers: { Cookie: cookie } });
    const dup = await dupRes.json();
    assert.equal((await get(dup.id)).exceptionList, 1);

    // Unticked: back to only the €1000.
    assert.equal((await put({ exceptionList: false })).status, 200);
    const unticked = await get(quote.id);
    assert.equal(unticked.exceptionList, 0);
    assert.equal(unticked.totalPrice, listPrice - 1000);

    // Geen actie: the nettoprijs stays as typed, paars or not; the box is still stored for
    // the berekeningsblad.
    assert.equal((await put({ dealType: 'none', discountType: 'net', discountValue: 40000, exceptionList: true })).status, 200);
    const noDeal = await get(quote.id);
    assert.equal(noDeal.exceptionList, 1);
    assert.equal(noDeal.totalPrice, 40000);
  });

  test('the Monjaro EM-i gets the shared options, its free Cloud White and ULTRA-only Sand Beige', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const accessories = await (await fetch(`${BASE_URL}/api/accessories`, { headers: { Cookie: cookie } })).json();
    for (const id of ['delivery-pack', 'towing-hook']) {
      const row = accessories.find((a) => a.id === id);
      assert.ok(row && row.vehicleModels.includes('Monjaro EM-i'), `${id} should apply to the Monjaro EM-i`);
    }

    const post = (vehicleId, vehicleModel, accessoryIds) => fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Monjaro Test',
        selectedVehicleId: vehicleId,
        configuration: { vehicleName: 'Monjaro EM-i', vehicleModel },
        accessories: accessoryIds.map((id) => ({ id })),
      }),
    });

    const plainRes = await post('monjaro-emi-pro', 'PRO', []);
    assert.equal(plainRes.status, 201);
    const plain = await plainRes.json();
    assert.deepEqual(plain.items.filter((i) => i.category === 'exterior').map((i) => i.name), ['Standaardkleur: Cloud White']);
    assert.equal(plain.totalPrice, 40490);

    const ultraRes = await post('monjaro-emi-ultra', 'ULTRA', ['monjaro-paint-sky-blue', 'monjaro-upholstery-sand-beige']);
    assert.equal(ultraRes.status, 201);
    const ultra = await ultraRes.json();
    assert.equal(ultra.totalPrice, 46490 + 650 + 500);

    const proBeigeRes = await post('monjaro-emi-pro', 'PRO', ['monjaro-upholstery-sand-beige']);
    assert.equal(proBeigeRes.status, 400, 'Sand Beige is ULTRA-only');

    for (const q of [plain, ultra]) {
      await fetch(`${BASE_URL}/api/quotes/${q.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    }
  });

  test('a Club Serenity maintenance plan is billed at full price, scoped per model, and only one fits a quote', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const post = (vehicleId, vehicleName, vehicleModel, accessoryIds) => fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Club Serenity Test',
        selectedVehicleId: vehicleId,
        configuration: { vehicleName, vehicleModel },
        accessories: accessoryIds.map((id) => ({ id })),
        discountType: 'fixed',
        discountValue: 500,
      }),
    });

    const okRes = await post('geely-e2-pro', 'Geely E2', 'PRO', ['club-serenity-e2-e5-3']);
    assert.equal(okRes.status, 201);
    const quote = await okRes.json();
    assert.equal(quote.totalPrice, 21490 - 500 + 499, 'the plan is added at its full price, untouched by the discount');

    const twoRes = await post('geely-e2-pro', 'Geely E2', 'PRO', ['club-serenity-e2-e5-2', 'club-serenity-e2-e5-3']);
    assert.equal(twoRes.status, 400, 'two maintenance plans on one car are refused');

    const wrongModelRes = await post('geely-e2-pro', 'Geely E2', 'PRO', ['club-serenity-starray-2']);
    assert.equal(wrongModelRes.status, 400, 'a Starray plan does not apply to the E2');

    await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  });

  test('the Delivery Pack is billed when sent and can be left off, and the 3-fasige laadkabels are E5-only', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const accessories = await (await fetch(`${BASE_URL}/api/accessories`, { headers: { Cookie: cookie } })).json();
    const deliveryPack = accessories.find((a) => a.id === 'delivery-pack');
    assert.ok(deliveryPack && deliveryPack.vehicleModels.includes('Geely E2'), 'delivery-pack should apply to the Geely E2');
    // Only the E5 can charge on three phases.
    for (const id of ['laadkabel-3fasig-6m', 'laadkabel-3fasig-8m']) {
      const row = accessories.find((a) => a.id === id);
      assert.deepEqual(row.vehicleModels, ['Geely E5'], `${id} should only apply to the Geely E5`);
      assert.deepEqual(row.vehicleTrims, [], `${id} should not be scoped to any other trim`);
    }
    assert.ok(!accessories.find((a) => a.id === 'towing-hook').vehicleModels.includes('Geely E2'), 'the E2 cannot tow — no towing hook');

    const quoteRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'E2 Delivery Pack Test',
        selectedVehicleId: 'geely-e2-pro',
        configuration: { vehicleName: 'Geely E2', vehicleModel: 'PRO' },
        accessories: [{ id: 'delivery-pack' }],
        discountPercentage: 0,
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await quoteRes.json();
    assert.equal(quote.totalPrice, 21490 + 949, 'E2 PRO adviesprijs plus the Delivery Pack, exactly once');

    // A salesperson may untick the Delivery Pack: the server no longer forces it back in.
    const withoutRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ accessories: [] }),
    });
    assert.equal(withoutRes.status, 200);
    assert.equal((await withoutRes.json()).totalPrice, 21490, 'unticking the Delivery Pack removes it from the total');

    const deleteRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    assert.equal(deleteRes.status, 204);
  });

  test('creating a quote produces correct VAT-inclusive/exclusive totals end-to-end', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const vehiclesRes = await fetch(`${BASE_URL}/api/vehicles`, { headers: { Cookie: cookie } });
    const vehicles = await vehiclesRes.json();
    const e5pro = vehicles.find((v) => v.id === 'geely-e5-pro');
    assert.ok(e5pro, 'geely-e5-pro should exist in the seed data');

    const quoteRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Integration Test Klant',
        selectedVehicleId: 'geely-e5-pro',
        configuration: { vehicleName: e5pro.name, vehicleModel: e5pro.model },
        accessories: [],
        discountPercentage: 0,
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await quoteRes.json();

    // Nothing is added server-side: an empty accessories list bills the bare adviesprijs.
    assert.equal(quote.totalPrice, e5pro.basePrice, 'incl-VAT total should equal the adviesprijs with no discount/accessories');
    assert.ok(quote.subtotal < quote.totalPrice, 'excl-VAT subtotal should be lower than the incl-VAT total');
    assert.equal(Math.round((quote.subtotal + quote.vatAmount) * 100) / 100, quote.totalPrice);
    assert.equal(quote.createdByName, 'Integration Admin');

    // Clean up the quote we just created
    const deleteRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    assert.equal(deleteRes.status, 204);
  });

  test('a salesperson can add their own accessory with its own price', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const quoteRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Eigen Accessoire Test',
        selectedVehicleId: 'geely-e2-pro',
        configuration: { vehicleName: 'Geely E2', vehicleModel: 'PRO' },
        accessories: [{ id: 'custom-1', custom: true, name: 'Dakdragers', price: 349.5 }],
        discountType: 'fixed',
        discountValue: 1000,
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await quoteRes.json();
    const line = quote.items.find((i) => i.name === 'Dakdragers');
    assert.ok(line, 'the custom accessory is saved as a line on the quote');
    assert.equal(line.price, 349.5);
    // The discount comes off the car, not off the salesperson's own accessory.
    assert.equal(quote.totalPrice, 21490 + 349.5 - 1000);

    const badRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Eigen Accessoire Fout',
        selectedVehicleId: 'geely-e2-pro',
        configuration: { vehicleName: 'Geely E2', vehicleModel: 'PRO' },
        accessories: [{ id: 'custom-2', custom: true, name: '', price: 10 }],
      }),
    });
    assert.equal(badRes.status, 400, 'a custom accessory without a name is refused');

    // Same-named lines would be merged by the boot-time clean-up, so they are refused.
    for (const accessories of [
      [{ id: 'c1', custom: true, name: 'Matten', price: 50 }, { id: 'c2', custom: true, name: 'matten', price: 60 }],
      [{ id: 'c3', custom: true, name: 'Laadkabel 3 fasig (6m)', price: 10 }],
    ]) {
      const dupRes = await fetch(`${BASE_URL}/api/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ customerName: 'Dubbele Naam', selectedVehicleId: 'geely-e2-pro', configuration: { vehicleName: 'Geely E2', vehicleModel: 'PRO' }, accessories }),
      });
      assert.equal(dupRes.status, 400, 'a custom accessory may not repeat another line or catalog option name');
    }

    // A saved colour whose catalog row was switched off comes back from the edit form as a
    // custom 'exterior' line: it stays the quote's only colour, no default white is added.
    const colourRes = await fetch(`${BASE_URL}/api/quotes/${quote.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ accessories: [{ id: 'c4', custom: true, name: 'Metallic: Oud Rood', price: 650, category: 'exterior' }] }),
    });
    assert.equal(colourRes.status, 200);
    const colourItems = (await colourRes.json()).items.map((i) => i.itemName || i.name);
    assert.deepEqual(colourItems, ['Metallic: Oud Rood']);

    await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  });

  test('a Starray quote without a chosen colour gets its free Alpine White, not the shared white', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const quoteRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Starray Alpine White Test',
        selectedVehicleId: 'starray-emi-pro',
        configuration: { vehicleName: 'Starray EM-i', vehicleModel: 'PRO' },
        accessories: [],
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await quoteRes.json();
    const colours = quote.items.filter((i) => i.category === 'exterior').map((i) => i.name);
    assert.deepEqual(colours, ['Standaardkleur: Alpine White']);
    await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  });

  test('an option scoped to specific trims is only accepted on those trims', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    const vehicles = await (await fetch(`${BASE_URL}/api/vehicles`, { headers: { Cookie: cookie } })).json();
    const maxPlus = vehicles.find((v) => v.name === 'Starray EM-i' && v.model === 'MAX+');
    const pro = vehicles.find((v) => v.name === 'Starray EM-i' && v.model === 'PRO');
    assert.ok(maxPlus && pro, 'Starray EM-i MAX+ and PRO trims should exist');

    // An interior colour offered only on the MAX+ trim.
    const accRes = await fetch(`${BASE_URL}/api/accessories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ name: 'Bekleding: Nappa Zwart', price: 1200, category: 'interior', vehicleModels: [], vehicleTrims: [maxPlus.id] }),
    });
    assert.equal(accRes.status, 201);
    const trimOption = await accRes.json();
    assert.deepEqual(trimOption.vehicleTrims, [maxPlus.id], 'the API should echo back vehicleTrims');

    // Rejected on the PRO trim...
    const badQuote = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Trim Scope Test', customerEmail: 'x@y.be', customerPhone: '0470', customerStreet: 'S1', customerPostalCode: '8800', customerCity: 'R',
        selectedVehicleId: pro.id,
        configuration: { vehicleName: pro.name, vehicleModel: pro.model },
        accessories: [{ id: trimOption.id }],
      }),
    });
    assert.equal(badQuote.status, 400, 'a trim-scoped option must be rejected on a trim it is not scoped to');

    // ...accepted on the MAX+ trim, and priced in.
    const goodQuote = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        customerName: 'Trim Scope Test', customerEmail: 'x@y.be', customerPhone: '0470', customerStreet: 'S1', customerPostalCode: '8800', customerCity: 'R',
        selectedVehicleId: maxPlus.id,
        configuration: { vehicleName: maxPlus.name, vehicleModel: maxPlus.model },
        accessories: [{ id: trimOption.id }],
      }),
    });
    assert.equal(goodQuote.status, 201);
    const created = await goodQuote.json();
    assert.ok(created.items.some((i) => i.name === 'Bekleding: Nappa Zwart'), 'the trim-scoped option should be on the MAX+ quote');

    await fetch(`${BASE_URL}/api/quotes/${created.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    await fetch(`${BASE_URL}/api/accessories/${trimOption.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
  });

  test('the E5 defaults to its free Snowy White, and Moss Green is only offered on PRO+ / MAX+', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const customer = { customerName: 'E5 Colour Test', customerEmail: 'x@y.be', customerPhone: '0470', customerStreet: 'S1', customerPostalCode: '8800', customerCity: 'R' };
    const createQuote = (vehicleId, accessories) => fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ ...customer, selectedVehicleId: vehicleId, configuration: {}, accessories }),
    });

    // No colour chosen: the E5 gets Snowy White at €0, never the shared "Standaardkleur: Wit".
    const defaultRes = await createQuote('geely-e5-pro', []);
    assert.equal(defaultRes.status, 201);
    const defaultQuote = await defaultRes.json();
    const paint = defaultQuote.items.filter((i) => i.name.startsWith('Metallic:') || i.name.startsWith('Standaardkleur:'));
    assert.deepEqual(paint.map((i) => [i.name, i.price]), [['Standaardkleur: Snowy White', 0]]);

    // Moss Green: rejected on PRO, accepted on PRO+.
    assert.equal((await createQuote('geely-e5-pro', [{ id: 'e5-paint-moss-green' }])).status, 400);
    const mossRes = await createQuote('geely-e5-pro-plus', [{ id: 'e5-paint-moss-green' }]);
    assert.equal(mossRes.status, 201);
    const mossQuote = await mossRes.json();
    assert.ok(mossQuote.items.some((i) => i.name === 'Metallic: Moss Green' && i.price === 650));

    for (const q of [defaultQuote, mossQuote]) {
      await fetch(`${BASE_URL}/api/quotes/${q.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    }
  });

  test('a showroom offer carries no customer or offer number and is blocked from customer flows', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);

    // No customerName sent at all — a normal quote would 400 here.
    const createRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({
        isShowroom: true,
        selectedVehicleId: 'geely-e5-pro',
        configuration: { vehicleName: 'Geely E5', vehicleModel: 'PRO' },
        accessories: [],
      }),
    });
    assert.equal(createRes.status, 201);
    const showroom = await createRes.json();
    assert.equal(showroom.isShowroom, 1);
    assert.equal(showroom.sequenceNumber, null, 'a showroom offer gets no offer number');
    assert.equal(showroom.customerEmail, null);

    // It shows in the list (created just now, well within the 2h window)...
    const listRes = await fetch(`${BASE_URL}/api/quotes?limit=100`, { headers: { Cookie: cookie } });
    const list = await listRes.json();
    assert.ok(list.quotes.some((q) => q.id === showroom.id), 'showroom offer should be in the list within 2h');

    // ...but can't be mailed, duplicated, or edited.
    const mailRes = await fetch(`${BASE_URL}/api/quotes/${showroom.id}/send-email`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(mailRes.status, 400);
    const dupRes = await fetch(`${BASE_URL}/api/quotes/${showroom.id}/duplicate`, { method: 'POST', headers: { Cookie: cookie } });
    assert.equal(dupRes.status, 400);
    const editRes = await fetch(`${BASE_URL}/api/quotes/${showroom.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ notes: 'x' }),
    });
    assert.equal(editRes.status, 400);

    // It is left out of the managers' Excel export entirely.
    const xlsxRes = await fetch(`${BASE_URL}/api/quotes/export.xlsx`, { headers: { Cookie: cookie } });
    assert.equal(xlsxRes.status, 200);
    const xlsxBook = new (await import('exceljs')).default.Workbook();
    await xlsxBook.xlsx.load(Buffer.from(await xlsxRes.arrayBuffer()));
    const exportedNumbers = [];
    xlsxBook.getWorksheet('Offertes').eachRow((row) => exportedNumbers.push(row.getCell(1).value));
    assert.ok(!exportedNumbers.includes('Showroom'), 'showroom offer should not appear in the Excel export');

    const deleteRes = await fetch(`${BASE_URL}/api/quotes/${showroom.id}`, { method: 'DELETE', headers: { Cookie: cookie } });
    assert.equal(deleteRes.status, 204);
  });

  test('a sales-role user is blocked from admin-only routes', async () => {
    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminCookie = extractCookie(adminLogin);

    const createRes = await fetch(`${BASE_URL}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Sales Tester', email: 'sales-tester@geely.local', phone: '0470000000', password: 'SalesTester123!', role: 'sales' }),
    });
    assert.equal(createRes.status, 201);

    const salesLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'sales-tester@geely.local', password: 'SalesTester123!' }),
    });
    const salesCookie = extractCookie(salesLogin);

    const blockedRes = await fetch(`${BASE_URL}/api/users`, { headers: { Cookie: salesCookie } });
    assert.equal(blockedRes.status, 403);
    const exportRes = await fetch(`${BASE_URL}/api/quotes/export.xlsx`, { headers: { Cookie: salesCookie } });
    assert.equal(exportRes.status, 403, 'only managers get the Excel export');
  });

  test('the seeded branches carry the bestelbon letterhead phone and e-mail', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const branches = await (await fetch(`${BASE_URL}/api/branches`, { headers: { Cookie: cookie } })).json();
    const roeselare = branches.find((b) => b.id === 'roeselare');
    assert.equal(roeselare.phone, 'ROE 051 97 19 17');
    assert.equal(roeselare.email, 'verkoop.roeselare@geely-maurin.be');
  });

  test('an inruilwagen is stored as margewagen or BTW-wagen, with the other amount at 21%', async () => {
    const loginRes = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const cookie = extractCookie(loginRes);
    const headers = { 'Content-Type': 'application/json', Cookie: cookie };

    const created = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        customerName: 'BTW Inruil',
        selectedVehicleId: 'starray-emi-max-plus',
        configuration: { vehicleName: 'Starray EM-i', vehicleModel: 'MAX+' },
        accessories: [],
        tradeInEnabled: true,
        tradeInMake: 'BMW',
        tradeInModel: '320d',
        tradeInVatType: 'btw',
        tradeInPriceBasis: 'excl',
        tradeInValueExclVat: 4132.23,
        tradeInValue: 4999.99,
      }),
    });
    assert.equal(created.status, 201);
    const { id } = await created.json();
    const get = async () => (await fetch(`${BASE_URL}/api/quotes/${id}`, { headers })).json();
    let quote = await get();
    assert.equal(quote.tradeInVatType, 'btw');
    assert.equal(quote.tradeInPriceBasis, 'excl');
    assert.equal(quote.tradeInValueExclVat, 4132.23);
    assert.equal(quote.tradeInValue, 5000);

    for (const path of ['pdf', 'order-form']) {
      const res = await fetch(`${BASE_URL}/api/${path}/${id}`, { headers });
      assert.equal(res.status, 200, path);
    }

    // Switched to a margewagen: the price is incl. BTW and there is no excl. amount any more.
    const put = await fetch(`${BASE_URL}/api/quotes/${id}`, { method: 'PUT', headers, body: JSON.stringify({ tradeInVatType: 'marge', tradeInValue: 4500 }) });
    assert.equal(put.status, 200);
    quote = await get();
    assert.equal(quote.tradeInVatType, 'marge');
    assert.equal(quote.tradeInPriceBasis, null);
    assert.equal(quote.tradeInValueExclVat, null);
    assert.equal(quote.tradeInValue, 4500);

    const bad = await fetch(`${BASE_URL}/api/quotes/${id}`, { method: 'PUT', headers, body: JSON.stringify({ tradeInVatType: 'export' }) });
    assert.equal(bad.status, 400);
    await fetch(`${BASE_URL}/api/quotes/${id}`, { method: 'DELETE', headers });
  });

  test('a bestelbon downloads for a customer quote, but not for a showroom offer, and a rep’s large discount needs no approval', async () => {
    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminCookie = extractCookie(adminLogin);

    const quoteRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        customerName: 'Bestelbon Klant',
        customerEmail: 'klant@example.be',
        selectedVehicleId: 'geely-e2-max',
        configuration: { vehicleName: 'Geely E2', vehicleModel: 'MAX' },
        accessories: [],
        tradeInEnabled: true,
        tradeInMake: 'Volkswagen',
        tradeInModel: 'Golf',
        tradeInMileage: 112000,
        tradeInValue: 6500,
      }),
    });
    assert.equal(quoteRes.status, 201);
    const quote = await quoteRes.json();

    const pdfRes = await fetch(`${BASE_URL}/api/order-form/${quote.id}`, { headers: { Cookie: adminCookie } });
    assert.equal(pdfRes.status, 200);
    assert.equal(pdfRes.headers.get('content-type'), 'application/pdf');
    assert.match(pdfRes.headers.get('content-disposition'), /filename="Bestelbon_Geely_OFF-\d{4}_Bestelbon_Klant\.pdf"/);
    const pdf = Buffer.from(await pdfRes.arrayBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');

    const unauthenticated = await fetch(`${BASE_URL}/api/order-form/${quote.id}`);
    assert.equal(unauthenticated.status, 401);

    // A French quote gets the French "bon de commande".
    const frRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({
        customerName: 'Client Francophone',
        selectedVehicleId: 'starray-emi-pro',
        configuration: { vehicleName: 'Starray EM-i', vehicleModel: 'PRO' },
        accessories: [],
        language: 'fr',
      }),
    });
    assert.equal(frRes.status, 201);
    const frQuote = await frRes.json();
    const frPdf = await fetch(`${BASE_URL}/api/order-form/${frQuote.id}`, { headers: { Cookie: adminCookie } });
    assert.equal(frPdf.status, 200);
    assert.match(frPdf.headers.get('content-disposition'), /filename="Bon_de_commande_Geely_OFF-\d{4}_Client_Francophone\.pdf"/);
    assert.equal(Buffer.from(await frPdf.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');
    await fetch(`${BASE_URL}/api/quotes/${frQuote.id}`, { method: 'DELETE', headers: { Cookie: adminCookie } });

    const showroomRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ isShowroom: true, selectedVehicleId: 'geely-e5-pro', configuration: { vehicleName: 'Geely E5', vehicleModel: 'PRO' }, accessories: [] }),
    });
    const showroom = await showroomRes.json();
    const showroomPdf = await fetch(`${BASE_URL}/api/order-form/${showroom.id}`, { headers: { Cookie: adminCookie } });
    assert.equal(showroomPdf.status, 400);

    // A rep's large discount needs no manager sign-off: the bestelbon is available at once.
    const repEmail = 'order-form-rep@geely.local';
    const createRep = await fetch(`${BASE_URL}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Order Form Rep', email: repEmail, phone: '0470000001', password: 'OrderFormRep123!', role: 'sales' }),
    });
    assert.equal(createRep.status, 201);
    const repLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: repEmail, password: 'OrderFormRep123!' }),
    });
    const repCookie = extractCookie(repLogin);
    const changed = await fetch(`${BASE_URL}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: repCookie },
      body: JSON.stringify({ currentPassword: 'OrderFormRep123!', newPassword: 'OrderFormRep456!' }),
    });
    assert.equal(changed.status, 200);
    const pendingRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: repCookie },
      body: JSON.stringify({
        customerName: 'Grote Korting Klant',
        selectedVehicleId: 'geely-e5-pro',
        configuration: { vehicleName: 'Geely E5', vehicleModel: 'PRO' },
        accessories: [],
        discountType: 'percentage',
        discountValue: 20,
      }),
    });
    const pending = await pendingRes.json();
    assert.equal(pending.discountApprovalStatus, 'not_required');
    const pendingPdf = await fetch(`${BASE_URL}/api/order-form/${pending.id}`, { headers: { Cookie: repCookie } });
    assert.equal(pendingPdf.status, 200);

    for (const id of [quote.id, showroom.id, pending.id]) {
      await fetch(`${BASE_URL}/api/quotes/${id}`, { method: 'DELETE', headers: { Cookie: adminCookie } });
    }
  });

  test('the klantenlijst gives every client a klantnummer, links their offers, and any rep can find and edit it', async () => {
    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminCookie = extractCookie(adminLogin);
    const repEmail = 'klanten-rep@geely.local';
    await fetch(`${BASE_URL}/api/users`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify({ name: 'Klanten Rep', email: repEmail, phone: '0470000002', password: 'KlantenRep123!', role: 'sales' }),
    });
    const repLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: repEmail, password: 'KlantenRep123!' }),
    });
    const repCookie = extractCookie(repLogin);
    await fetch(`${BASE_URL}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: repCookie },
      body: JSON.stringify({ currentPassword: 'KlantenRep123!', newPassword: 'KlantenRep456!' }),
    });
    const call = (cookie, method, url, body) => fetch(`${BASE_URL}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: body ? JSON.stringify(body) : undefined,
    });
    const offer = (extra) => ({
      selectedVehicleId: 'geely-e5-pro',
      configuration: { vehicleName: 'Geely E5', vehicleModel: 'PRO' },
      accessories: [],
      ...extra,
    });
    const klant = {
      customerType: 'bedrijf',
      customerName: 'Els Klantenlijst',
      customerCompany: 'Klantenlijst BV',
      customerVatNumber: '0123.456.749',
      customerEmail: 'els@klantenlijst.be',
      customerPhone: '+32 470 99 88 77',
      customerStreet: 'Marktplein 1',
      customerPostalCode: '8800',
      customerCity: 'Roeselare',
    };

    // An offer with details typed in makes a new client with the next klantnummer.
    const first = await (await call(repCookie, 'POST', '/api/quotes', offer(klant))).json();
    assert.ok(first.customerId, 'the offer is linked to a client');
    const client = await (await call(repCookie, 'GET', `/api/customers/${first.customerId}`)).json();
    assert.match(client.number, /^KL-\d{4}$/);
    assert.equal(client.company, 'Klantenlijst BV');
    assert.equal(client.vatNumber, 'BE0123456749');
    assert.equal(client.quotes.length, 1);

    // Found by klantnummer, name, phone typed differently, or VAT number.
    for (const search of [client.number, 'els klanten', '0470998877', 'BE 0123 456 749']) {
      const found = await (await call(repCookie, 'GET', `/api/customers?search=${encodeURIComponent(search)}`)).json();
      assert.ok(found.customers.some((c) => c.id === client.id), `search "${search}" finds the client`);
    }
    const matches = await (await call(repCookie, 'GET', '/api/customers/match?phone=0470%2099%2088%2077')).json();
    assert.deepEqual(matches.map((c) => c.id), [client.id]);

    // A second offer for the picked client links to it and brings in the new address.
    const second = await (await call(repCookie, 'POST', '/api/quotes', offer({ ...klant, customerStreet: 'Nieuwe Straat 2', customerId: client.id }))).json();
    assert.equal(second.customerId, client.id);
    const updated = await (await call(repCookie, 'GET', `/api/customers/${client.id}`)).json();
    assert.equal(updated.street, 'Nieuwe Straat 2');
    assert.equal(updated.quotes.length, 2);

    // Re-saving the older offer without touching the customer leaves the client's newer address.
    assert.equal((await call(repCookie, 'PUT', `/api/quotes/${first.id}`, { ...klant, customerId: client.id, notes: 'bijgewerkt' })).status, 200);
    assert.equal((await (await call(repCookie, 'GET', `/api/customers/${client.id}`)).json()).street, 'Nieuwe Straat 2');

    // Any rep edits the klantenlijst; the offers keep the details they were made with.
    const editRes = await call(repCookie, 'PUT', `/api/customers/${client.id}`, { ...klant, customerPhone: '0471 11 22 33', notes: 'Belt liefst na 17u' });
    assert.equal(editRes.status, 200);
    const edited = await editRes.json();
    assert.equal(edited.phone, '0471 11 22 33');
    assert.equal(edited.notes, 'Belt liefst na 17u');
    assert.equal(edited.number, client.number, 'the klantnummer never changes');
    assert.equal((await (await call(repCookie, 'GET', `/api/quotes/${first.id}`)).json()).customerPhone, '+32 470 99 88 77');

    // A client can be added without an offer, and needs a name.
    assert.equal((await call(repCookie, 'POST', '/api/customers', { customerEmail: 'zonder@naam.be' })).status, 400);
    const added = await call(repCookie, 'POST', '/api/customers', { customerName: 'Los Toegevoegd', customerPhone: '0470123123' });
    assert.equal(added.status, 201);
    const addedClient = await added.json();
    assert.equal(addedClient.customerNumber, client.customerNumber + 1);

    // A showroom sheet and a duplicate's "(kopie)" placeholder are not clients.
    const showroom = await (await call(repCookie, 'POST', '/api/quotes', offer({ isShowroom: true }))).json();
    assert.equal(showroom.customerId, null);
    const copyRes = await call(repCookie, 'POST', `/api/quotes/${first.id}/duplicate`);
    const copy = await copyRes.json();
    assert.equal(copy.customerId, null);

    // Only a manager removes a client; its offers stay, unlinked.
    assert.equal((await call(repCookie, 'DELETE', `/api/customers/${client.id}`)).status, 403);
    assert.equal((await call(adminCookie, 'DELETE', `/api/customers/${client.id}`)).status, 204);
    assert.equal((await call(repCookie, 'GET', `/api/customers/${client.id}`)).status, 404);
    assert.equal((await (await call(repCookie, 'GET', `/api/quotes/${first.id}`)).json()).customerId, null);

    // GDPR: the klantenlijst is searched and erased alongside the offers.
    const gdpr = await (await call(adminCookie, 'GET', '/api/gdpr/search?q=Los%20Toegevoegd')).json();
    assert.deepEqual(gdpr.customers.map((c) => c.id), [addedClient.id]);
    const erased = await (await call(adminCookie, 'POST', '/api/gdpr/anonymize-customers', { customerIds: [addedClient.id] })).json();
    assert.equal(erased.removed, 1);

    for (const id of [first.id, second.id, showroom.id, copy.id]) {
      await call(adminCookie, 'DELETE', `/api/quotes/${id}`);
    }
  });

  test('only a beheerder can remove an offer or export the klantenlijst: not a salesperson, not a sales manager', async () => {
    const adminLogin = await fetch(`${BASE_URL}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: ADMIN_EMAIL, password: ADMIN_PASSWORD }),
    });
    const adminCookie = extractCookie(adminLogin);
    const loginAs = async (email, role) => {
      await fetch(`${BASE_URL}/api/users`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify({ name: email, email, phone: '0470000003', password: 'DeleteRule123!', role }),
      });
      const login = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password: 'DeleteRule123!' }),
      });
      const cookie = extractCookie(login);
      await fetch(`${BASE_URL}/api/auth/change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ currentPassword: 'DeleteRule123!', newPassword: 'DeleteRule456!' }),
      });
      return cookie;
    };
    const repCookie = await loginAs('delete-rule-rep@geely.local', 'sales');
    const managerCookie = await loginAs('delete-rule-manager@geely.local', 'sales_manager');

    const createRes = await fetch(`${BASE_URL}/api/quotes`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: repCookie },
      body: JSON.stringify({ customerName: 'Blijft Staan', selectedVehicleId: 'geely-e5-pro', configuration: { vehicleName: 'Geely E5', vehicleModel: 'PRO' }, accessories: [] }),
    });
    assert.equal(createRes.status, 201);
    const quote = await createRes.json();
    const remove = (cookie) => fetch(`${BASE_URL}/api/quotes/${quote.id}`, { method: 'DELETE', headers: { Cookie: cookie } });

    assert.equal((await remove(repCookie)).status, 403, 'the salesperson cannot remove their own offer');
    assert.equal((await remove(managerCookie)).status, 403, 'a sales manager cannot remove an offer');
    assert.equal((await fetch(`${BASE_URL}/api/quotes/${quote.id}`, { headers: { Cookie: repCookie } })).status, 200);
    assert.equal((await remove(adminCookie)).status, 204, 'a beheerder can');

    const log = await (await fetch(`${BASE_URL}/api/audit-log?entityType=quote&entityId=${quote.id}`, { headers: { Cookie: adminCookie } })).json();
    const entries = log.entries || log;
    assert.ok(entries.some((e) => e.action === 'deleted'), 'the removal is in the logboek');

    // The klantenlijst's Excel export is for beheerders only as well.
    const exportAs = (cookie) => fetch(`${BASE_URL}/api/customers/export.xlsx`, { headers: { Cookie: cookie } });
    assert.equal((await exportAs(repCookie)).status, 403, 'a rep cannot export the klantenlijst');
    assert.equal((await exportAs(managerCookie)).status, 403, 'a sales manager cannot export the klantenlijst');
    const exportRes = await exportAs(adminCookie);
    assert.equal(exportRes.status, 200);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(Buffer.from(await exportRes.arrayBuffer()));
    const sheet = workbook.getWorksheet('Klanten');
    assert.equal(sheet.getRow(1).getCell(1).value, 'Klantnummer');
    const names = [];
    sheet.eachRow((row, n) => { if (n > 1) names.push(row.getCell(3).value); });
    assert.ok(names.includes('Blijft Staan'), 'the client made with the offer is in the export');
  });
});
