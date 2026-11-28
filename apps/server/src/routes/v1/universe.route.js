const express = require('express');

const requireInternalJwt = require('../../middlewares/requireInternalJwt');
const { listUniverseCatalog } = require('../../services/universeCatalog.service');

const router = express.Router();

router.get('/catalog', requireInternalJwt, async (req, res) => {
  const db = req.app?.locals?.db;
  if (!db) {
    return res.status(500).json({ error: 'Universe catalog unavailable.' });
  }

  try {
    const catalog = await listUniverseCatalog({ db, includeMarketPrices: true });
    return res.json(catalog);
  } catch (_error) {
    return res.status(500).json({ error: 'Universe catalog unavailable.' });
  }
});

module.exports = router;
