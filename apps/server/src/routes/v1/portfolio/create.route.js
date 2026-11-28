const express = require('express');

function createPortfolioCreateRouter({
  requireInternalJwt,
  normalizeEmail,
  handleApiError,
  createPortfolioFromWizard,
  logger,
  loadInvestorDefaults,
  loadUserContentLocale,
  sanitizePortfolioInput,
  getPortfolioInputQualityIssue,
  getPortfolioLimitStatus,
  portfolioLimitPayload,
  getUniverseForLLM,
  getExecutableUniverseForPrompt,
  toInvestorDefaultsForLLM,
  portfolioGeneratePrompt,
  mergeE2ERequestContext,
  generatePortfolioProposalWithWholeShareRetry,
  buildWholeShareAmountIssuePayload,
  getIncompleteEnrichedHoldings,
  insertPortfolio,
  deleteStalePortfolioAiSnapshots,
  isAiProviderError,
  isAiProviderTimeoutError,
  CREATE_PORTFOLIO_AI_TIMEOUT_MS,
  DEFAULT_UNIVERSE_SET_ID,
  DEFAULT_UNIVERSE_TAXONOMY_ID,
}) {
  const router = express.Router();

  router.post('/', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { portfolioInput, portfolioMeta = null, portfolioConstructionDirective = null } = req.body || {};
    const traceId = `pf-gen-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

    try {
      const result = await createPortfolioFromWizard({
        app: req.app,
        db,
        emailNorm,
        portfolioInput,
        portfolioMeta,
        portfolioConstructionDirective,
        traceId,
        logger,
        loadInvestorDefaults,
        loadUserContentLocale,
        sanitizePortfolioInput,
        getPortfolioInputQualityIssue,
        getPortfolioLimitStatus,
        portfolioLimitPayload,
        getUniverseForLLM,
        getExecutableUniverseForPrompt,
        toInvestorDefaultsForLLM,
        portfolioGeneratePrompt,
        mergeE2ERequestContext,
        generatePortfolioProposalWithWholeShareRetry,
        buildWholeShareAmountIssuePayload,
        getIncompleteEnrichedHoldings,
        insertPortfolio,
        deleteStalePortfolioAiSnapshots,
        isAiProviderError,
        isAiProviderTimeoutError,
        createPortfolioAiTimeoutMs: CREATE_PORTFOLIO_AI_TIMEOUT_MS,
        universeSetId: DEFAULT_UNIVERSE_SET_ID,
        universeTaxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      return handleApiError(res, error, '/portfolio');
    }
  });

  return router;
}

module.exports = {
  createPortfolioCreateRouter,
};
