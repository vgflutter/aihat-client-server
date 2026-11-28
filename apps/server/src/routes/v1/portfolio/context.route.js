const express = require('express');
const { serializePortfolioContext, updatePortfolioContext } = require('../../../services/portfolioContext.service');

function createPortfolioContextRouter({
  requireInternalJwt,
  normalizeEmail,
  normalizePortfolioObjectId,
  loadInvestorDefaults,
  handleApiError,
}) {
  const router = express.Router();
  async function contextRequest(req, res) {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });
    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });
    const rawId = req.method === 'GET' ? req.query?.portfolioId : req.body?.portfolioId;
    // Unlike general portfolio reads, context edits always address an explicit ID.
    if (typeof rawId !== 'string' || !/^[a-f0-9]{24}$/i.test(rawId)) {
      return res.status(400).json({ error: 'INVALID_PORTFOLIO_ID', message: 'A valid portfolioId is required.' });
    }
    const portfolioId = normalizePortfolioObjectId(rawId);
    try {
      const doc = await db.collection('portfolios').findOne({ _id: portfolioId, userEmail: emailNorm });
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });
      const investorDefaults = await loadInvestorDefaults(db, emailNorm);
      if (req.method === 'GET') return res.json(serializePortfolioContext(doc, investorDefaults));
      const result = await updatePortfolioContext({ db, emailNorm, doc, investorDefaults, body: req.body });
      return res.status(result.status).json(result.body);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/context');
    }
  }
  router.get('/context', requireInternalJwt, contextRequest);
  router.patch('/context', requireInternalJwt, contextRequest);
  return router;
}

module.exports = { createPortfolioContextRouter };
