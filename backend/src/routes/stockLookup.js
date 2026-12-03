import express from 'express';
import { requireAuth, blockPendingPasswordChange } from '../middleware/auth.js';
import { lookupStockCars, stockLinkConfigured } from '../utils/stockLink.js';

// Looks a Geely car up in the stock list by the end of its chassis number, for the offer
// builder (see utils/stockLink.js). Every colleague who makes offers can use it.
const router = express.Router();
router.use(requireAuth, blockPendingPasswordChange);

router.get('/status', (req, res) => {
  res.json({ configured: stockLinkConfigured() });
});

router.get('/:suffix', async (req, res) => {
  const suffix = String(req.params.suffix || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{5,17}$/.test(suffix)) {
    return res.status(400).json({ error: 'Geef minstens de laatste 5 tekens van het chassisnummer' });
  }
  try {
    res.json({ cars: await lookupStockCars(suffix) });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

export default router;
