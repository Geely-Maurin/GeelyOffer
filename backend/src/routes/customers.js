import express from 'express';
import { allAsync, getAsync, runAsync } from '../database/init.js';
import { requireAuth, requireManager, blockPendingPasswordChange } from '../middleware/auth.js';
import { logAudit } from '../utils/auditLog.js';
import { formatQuoteNumber } from '../utils/quoteNumber.js';
import { buildCustomersWorkbook } from '../utils/customersWorkbook.js';
import {
  formatCustomerNumber,
  customerNumberSearch,
  customerFieldsFromInput,
  createCustomer,
  updateCustomerFields,
  normalizePhone,
  normalizeVatNumber,
  phoneMatchSql,
} from '../utils/customers.js';

// The klantenlijst. Every rep can search, add and edit clients (they share customers the
// same way they can see each other's offers); removing a client is for managers.
const router = express.Router();
router.use(requireAuth, blockPendingPasswordChange);

function toApi(customer) {
  return { ...customer, number: formatCustomerNumber(customer) };
}

// Clients matching a free-text search on klantnummer, name, company, e-mail, phone, VAT
// number or gemeente/postcode, with how many offers each has and when the last one was made.
router.get('/', async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 25));
    const offset = (page - 1) * limit;

    const conditions = [];
    const params = [];
    if (search) {
      const term = `%${search.toLowerCase()}%`;
      const searchConditions = [
        'LOWER(c.name) LIKE ?', 'LOWER(c.company) LIKE ?', 'LOWER(c.email) LIKE ?',
        'LOWER(c.vatNumber) LIKE ?', 'LOWER(c.city) LIKE ?', 'c.postalCode LIKE ?',
      ];
      params.push(term, term, term, term, term, `${search}%`);
      const number = customerNumberSearch(search);
      if (number !== null) {
        searchConditions.push('c.customerNumber = ?');
        params.push(number);
      }
      const phone = normalizePhone(search);
      if (/^\+?\d{4,}$/.test(phone)) {
        searchConditions.push(`REPLACE(REPLACE(REPLACE(REPLACE(c.phone, ' ', ''), '.', ''), '-', ''), '/', '') LIKE ?`);
        params.push(`%${phone.replace(/^0/, '')}%`);
      }
      const vat = normalizeVatNumber(search);
      if (vat && vat.startsWith('BE')) {
        searchConditions.push('c.vatNumber = ?');
        params.push(vat);
      }
      conditions.push(`(${searchConditions.join(' OR ')})`);
    }
    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';

    const totalRow = await getAsync(`SELECT COUNT(*) AS count FROM customers c ${whereClause}`, params);
    const customers = await allAsync(
      `SELECT c.*,
         (SELECT COUNT(*) FROM quotes q WHERE q.customerId = c.id) AS quoteCount,
         (SELECT MAX(q.createdAt) FROM quotes q WHERE q.customerId = c.id) AS lastQuoteAt
       FROM customers c ${whereClause}
       ORDER BY COALESCE(c.company, c.name) COLLATE NOCASE, c.customerNumber
       LIMIT ? OFFSET ?`,
      [...params, limit, offset]
    );

    res.json({
      customers: customers.map(toApi),
      total: totalRow.count,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalRow.count / limit)),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// The whole klantenlijst as an Excel file — beheerders only (role 'admin', not sales
// managers): it is every client's personal data in one portable file. Logged in the
// logboek (how many clients, not who).
router.get('/export.xlsx', async (req, res) => {
  try {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Enkel een beheerder kan de klantenlijst exporteren' });
    }
    const customers = await allAsync(
      `SELECT c.*,
         (SELECT COUNT(*) FROM quotes q WHERE q.customerId = c.id) AS quoteCount,
         (SELECT COUNT(*) FROM quotes q WHERE q.customerId = c.id AND q.status = 'accepted') AS acceptedCount,
         (SELECT MAX(q.createdAt) FROM quotes q WHERE q.customerId = c.id) AS lastQuoteAt
       FROM customers c ORDER BY c.customerNumber`
    );
    const buffer = await buildCustomersWorkbook(customers);
    await logAudit({ entityType: 'customer', entityId: 'klantenlijst', action: 'exported', details: { count: customers.length }, user: req.user });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="klantenlijst-${new Date().toISOString().slice(0, 10)}.xlsx"`);
    res.send(Buffer.from(buffer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Clients that already have this e-mail, phone or VAT number — so the customer form can
// point a rep who is typing in a known client's details at that client, instead of
// creating the same person twice.
router.get('/match', async (req, res) => {
  try {
    const email = String(req.query.email || '').trim().toLowerCase();
    const phone = normalizePhone(req.query.phone);
    const vatNumber = req.query.vatNumber ? normalizeVatNumber(req.query.vatNumber) : '';
    const conditions = [];
    const params = [];
    if (email) {
      conditions.push('LOWER(email) = ?');
      params.push(email);
    }
    if (phone) {
      conditions.push(phoneMatchSql('phone'));
      params.push(phone);
    }
    if (vatNumber) {
      conditions.push('vatNumber = ?');
      params.push(vatNumber);
    }
    if (conditions.length === 0) return res.json([]);
    let whereClause = `(${conditions.join(' OR ')})`;
    if (req.query.excludeId) {
      whereClause += ' AND id != ?';
      params.push(req.query.excludeId);
    }
    const customers = await allAsync(
      `SELECT * FROM customers WHERE ${whereClause} ORDER BY updatedAt DESC LIMIT 5`,
      params
    );
    res.json(customers.map(toApi));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// One client, with every offer made for them (newest first).
router.get('/:id', async (req, res) => {
  try {
    const customer = await getAsync('SELECT * FROM customers WHERE id = ?', [req.params.id]);
    if (!customer) {
      return res.status(404).json({ error: 'Klant niet gevonden' });
    }
    const quotes = await allAsync(
      `SELECT id, sequenceNumber, isShowroom, configuration, status, totalPrice, createdAt, createdByName
       FROM quotes WHERE customerId = ? ORDER BY createdAt DESC`,
      [customer.id]
    );
    res.json({
      ...toApi(customer),
      quotes: quotes.map((q) => {
        const configuration = JSON.parse(q.configuration || '{}');
        return {
          id: q.id,
          number: formatQuoteNumber(q),
          vehicleLabel: `${configuration.vehicleName || ''} ${configuration.vehicleModel || ''}`.trim(),
          status: q.status,
          totalPrice: q.totalPrice,
          createdAt: q.createdAt,
          createdByName: q.createdByName,
        };
      }),
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const { fields, error } = customerFieldsFromInput(req.body);
    if (error) {
      return res.status(400).json({ error });
    }
    const notes = String(req.body.notes || '').trim() || null;
    const customer = await createCustomer(fields, req.user, notes);
    await logAudit({ entityType: 'customer', entityId: customer.id, action: 'created', user: req.user });
    res.status(201).json(toApi(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Edits the client in the klantenlijst. Offers already made keep the details they were
// made with; the next offer picks up the new ones.
router.put('/:id', async (req, res) => {
  try {
    const existing = await getAsync('SELECT * FROM customers WHERE id = ?', [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Klant niet gevonden' });
    }
    const { fields, error } = customerFieldsFromInput(req.body);
    if (error) {
      return res.status(400).json({ error });
    }
    await updateCustomerFields(existing.id, fields);
    if (req.body.notes !== undefined) {
      await runAsync('UPDATE customers SET notes = ? WHERE id = ?', [String(req.body.notes || '').trim() || null, existing.id]);
    }
    // Which fields changed, not their values: the audit log is no place for a copy of
    // personal data that a GDPR erasure would then have to chase down too.
    const changed = Object.keys(fields).filter((key) => (fields[key] || null) !== (existing[key] || null));
    if (req.body.notes !== undefined && (String(req.body.notes || '').trim() || null) !== (existing.notes || null)) {
      changed.push('notes');
    }
    if (changed.length > 0) {
      await logAudit({ entityType: 'customer', entityId: existing.id, action: 'updated', details: { fields: changed }, user: req.user });
    }
    const customer = await getAsync('SELECT * FROM customers WHERE id = ?', [existing.id]);
    res.json(toApi(customer));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Removes a client from the klantenlijst. Their offers stay (with the details they were
// made with), just no longer linked to a client.
router.delete('/:id', requireManager, async (req, res) => {
  try {
    const existing = await getAsync('SELECT id FROM customers WHERE id = ?', [req.params.id]);
    if (!existing) {
      return res.status(404).json({ error: 'Klant niet gevonden' });
    }
    await runAsync('UPDATE quotes SET customerId = NULL WHERE customerId = ?', [existing.id]);
    await runAsync('DELETE FROM customers WHERE id = ?', [existing.id]);
    await logAudit({ entityType: 'customer', entityId: existing.id, action: 'deleted', user: req.user });
    res.status(204).send();
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;
