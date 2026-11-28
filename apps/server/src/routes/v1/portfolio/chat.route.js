const express = require('express');

function createPortfolioChatRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  findRequestedPortfolio,
  loadUserContentLocale,
  sanitizeChatText,
  normalizePortfolioChatHistory,
  buildPortfolioChatResult,
  aiService,
  buildPortfolioChatPrompt,
  mergeE2ERequestContext,
  getRequiredPortfolioBaseCurrencyFromDoc,
}) {
  const router = express.Router();

  router.post('/chat', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const question = sanitizeChatText(req.body?.question, 180);
      if (!question) {
        return res.status(400).json({ error: 'Question is required.' });
      }

      const history = normalizePortfolioChatHistory(req.body?.history);
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req), {
        projection: { portfolioInput: 1, result: 1 },
      });

      if (!doc?.result || !Array.isArray(doc.result.holdings) || doc.result.holdings.length === 0) {
        return res.status(404).json({
          error: 'No saved portfolio proposal available.',
        });
      }

      const contentLocale = await loadUserContentLocale(db, emailNorm);

      const result = await buildPortfolioChatResult({
        doc,
        question,
        history,
        contentLocale,
        aiService,
        buildPortfolioChatPrompt,
        mergeE2ERequestContext,
        getRequiredPortfolioBaseCurrencyFromDoc,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/chat');
    }
  });

  return router;
}

module.exports = {
  createPortfolioChatRouter,
};
