const express = require('express');
const {
  resolvePolicyMode: defaultResolvePolicyMode,
} = require('../../../services/portfolioConstructionUniverseShaper.service');
const { buildDiagnosisAiFingerprint } = require('../../../services/portfolioRuntimeAnalysis.service');

function createPortfolioRuntimeRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  findRequestedPortfolio,
  loadInvestorDefaults,
  loadUserContentLocale,
  buildSavedPortfolioAnalysisContext,
  aiService,
  FinancialDataService,
  logger,
  logRequest,
  safeJsonParse,
  removeEmptyArrays,
  filterAssetClassImpact,
  mergeE2ERequestContext,
  decisionUsefulInsightsPrompt,
  interestRatesPrompt,
  buildPortfolioAiFingerprint,
  findFreshAiSnapshot,
  findLatestFreshAiSnapshotForPortfolioState,
  getAdaptationAiUsageStatus,
  adaptationAiGenerationLimit = 2,
  saveAiSnapshot,
  serializeAiSnapshotMeta,
  withAiSnapshotMeta,
  serializeFreshAiSnapshotStatus,
  daysRemainingUntil,
  getRebalanceAvailability,
  getPortfolioHealthCheck,
  buildPortfolioInsightsResult,
  buildInterestRatesCheckResult,
  resolvePolicyMode = defaultResolvePolicyMode,
}) {
  const router = express.Router();

  router.get('/health-check', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc?.result) {
        return res.status(404).json({ error: 'No saved portfolio available for health check.' });
      }

      const portfolioFingerprint = buildPortfolioAiFingerprint(doc, {
        portfolioId: String(doc._id),
        flow: 'portfolio_health',
      });
      const healthCheck = await getPortfolioHealthCheck({
        db,
        emailNorm,
        doc,
        portfolioFingerprint,
      });

      return res.json(healthCheck);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/health-check');
    }
  });

  router.get('/ai-snapshots/status', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      const rebalanceAvailability = getRebalanceAvailability(doc?.createdAt);
      if (!doc?.result || !Array.isArray(doc?.result?.holdings) || doc.result.holdings.length === 0) {
        return res.json({
          portfolioFingerprint: null,
          availability: {
            diagnosis: { isAvailable: true },
            rebalance: rebalanceAvailability,
            adaptation: {
              isAvailable: true,
              used: 0,
              limit: adaptationAiGenerationLimit,
              remaining: adaptationAiGenerationLimit,
              nextAvailableAt: null,
              daysRemaining: 0,
            },
          },
          artifacts: {
            diagnosis: { isFresh: false, daysRemaining: 0, nextAvailableAt: null },
            rebalance: { isFresh: false, daysRemaining: 0, nextAvailableAt: null },
          },
        });
      }

      const portfolioId = String(doc._id);
      const [investorDefaults, macroDoc, contentLocale] = await Promise.all([
        loadInvestorDefaults(db, emailNorm),
        db.collection('macro_reports').findOne(
          {},
          {
            sort: { createdAt: -1 },
            projection: { macroInjection: 1 },
          }
        ),
        loadUserContentLocale(db, emailNorm),
      ]);
      const diagnosisContext = {
        investorDefaults,
        macroText: macroDoc?.macroInjection ?? null,
        contentLocale,
        buildPortfolioAiFingerprint,
      };
      const diagnosisInsightsFingerprint = buildDiagnosisAiFingerprint(doc, {
        ...diagnosisContext,
        segment: 'insights',
      });
      const diagnosisRatesFingerprint = buildDiagnosisAiFingerprint(doc, {
        ...diagnosisContext,
        segment: 'rates',
      });
      const effectivePolicyMode = resolvePolicyMode();
      const portfolioFingerprint = buildPortfolioAiFingerprint(doc, {
        portfolioId,
        flow: 'rebalance_suggest',
        policyMode: effectivePolicyMode,
      });
      const [diagnosisInsights, diagnosisRates, rebalanceSuggestion, adaptationUsage] = await Promise.all([
        findFreshAiSnapshot(db, {
          emailNorm,
          portfolioId,
          type: 'diagnosis',
          segment: 'insights',
          portfolioFingerprint: diagnosisInsightsFingerprint,
        }),
        findFreshAiSnapshot(db, {
          emailNorm,
          portfolioId,
          type: 'diagnosis',
          segment: 'rates',
          portfolioFingerprint: diagnosisRatesFingerprint,
        }),
        findLatestFreshAiSnapshotForPortfolioState(db, {
          emailNorm,
          portfolioId,
          type: 'rebalance',
          segment: 'suggestion',
          portfolioUpdatedAt: doc.updatedAt,
          portfolioContextRevision: doc.contextRevision || 0,
        }),
        getAdaptationAiUsageStatus(db, {
          emailNorm,
          portfolioId,
        }),
      ]);

      const diagnosisFresh = !!diagnosisInsights && !!diagnosisRates;
      const diagnosisExpiresAtMs =
        diagnosisFresh && diagnosisInsights.expiresAt && diagnosisRates.expiresAt
          ? Math.min(new Date(diagnosisInsights.expiresAt).getTime(), new Date(diagnosisRates.expiresAt).getTime())
          : NaN;
      const diagnosisCreatedAtMs =
        diagnosisFresh && diagnosisInsights.createdAt && diagnosisRates.createdAt
          ? Math.max(new Date(diagnosisInsights.createdAt).getTime(), new Date(diagnosisRates.createdAt).getTime())
          : NaN;
      const diagnosisExpiresAt = Number.isFinite(diagnosisExpiresAtMs) ? new Date(diagnosisExpiresAtMs) : null;
      const diagnosisCreatedAt = Number.isFinite(diagnosisCreatedAtMs) ? new Date(diagnosisCreatedAtMs) : null;

      return res.json({
        portfolioFingerprint,
        availability: {
          diagnosis: { isAvailable: true },
          rebalance: rebalanceAvailability,
          adaptation: adaptationUsage,
        },
        artifacts: {
          diagnosis: diagnosisFresh
            ? {
                isFresh: true,
                type: 'diagnosis',
                portfolioFingerprint,
                createdAt: diagnosisCreatedAt ? diagnosisCreatedAt.toISOString() : null,
                expiresAt: diagnosisExpiresAt ? diagnosisExpiresAt.toISOString() : null,
                nextAvailableAt: diagnosisExpiresAt ? diagnosisExpiresAt.toISOString() : null,
                daysRemaining: daysRemainingUntil(diagnosisExpiresAt),
              }
            : {
                isFresh: false,
                type: 'diagnosis',
                portfolioFingerprint,
                createdAt: null,
                expiresAt: null,
                nextAvailableAt: null,
                daysRemaining: 0,
              },
          rebalance: serializeFreshAiSnapshotStatus(rebalanceSuggestion, {
            type: 'rebalance',
            segment: 'suggestion',
            portfolioFingerprint: rebalanceSuggestion?.portfolioFingerprint || portfolioFingerprint,
          }),
        },
      });
    } catch (error) {
      return handleApiError(res, error, '/portfolio/ai-snapshots/status');
    }
  });

  router.post('/insights', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const aiSetup = req.body?.aiSetup;

    try {
      const [doc, investorDefaults, macroDoc, contentLocale] = await Promise.all([
        findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        loadInvestorDefaults(db, emailNorm),
        db.collection('macro_reports').findOne(
          {},
          {
            sort: { createdAt: -1 },
            projection: { macroInjection: 1 },
          }
        ),
        loadUserContentLocale(db, emailNorm),
      ]);

      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const result = await buildPortfolioInsightsResult({
        db,
        emailNorm,
        doc,
        investorDefaults,
        macroText: macroDoc?.macroInjection ?? null,
        contentLocale,
        aiSetup,
        aiService,
        logger,
        logRequest,
        buildSavedPortfolioAnalysisContext,
        decisionUsefulInsightsPrompt,
        buildPortfolioAiFingerprint,
        findFreshAiSnapshot,
        saveAiSnapshot,
        serializeAiSnapshotMeta,
        withAiSnapshotMeta,
        mergeE2ERequestContext,
        safeJsonParse,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('portfolio -> /insights failed: %s', error?.message || String(error));
      return handleApiError(res, error, '/portfolio/insights');
    }
  });

  router.post('/interest-rates-check', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const aiSetup = req.body?.aiSetup;

    try {
      const [doc, investorDefaults, macroDoc, contentLocale] = await Promise.all([
        findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        loadInvestorDefaults(db, emailNorm),
        db.collection('macro_reports').findOne(
          {},
          {
            sort: { createdAt: -1 },
            projection: { macroInjection: 1 },
          }
        ),
        loadUserContentLocale(db, emailNorm),
      ]);

      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      let financialDataService;
      try {
        financialDataService = FinancialDataService.getInstance();
      } catch (error) {
        logger.error('portfolio -> /interest-rates-check provider unavailable: %s', error?.message || String(error));
        return res.status(503).json({ error: 'Financial data provider is not configured.' });
      }

      const result = await buildInterestRatesCheckResult({
        db,
        emailNorm,
        doc,
        investorDefaults,
        macroText: macroDoc?.macroInjection ?? null,
        contentLocale,
        aiSetup,
        aiService,
        financialDataService,
        logger,
        logRequest,
        buildSavedPortfolioAnalysisContext,
        interestRatesPrompt,
        buildPortfolioAiFingerprint,
        findFreshAiSnapshot,
        saveAiSnapshot,
        serializeAiSnapshotMeta,
        withAiSnapshotMeta,
        mergeE2ERequestContext,
        safeJsonParse,
        filterAssetClassImpact,
        removeEmptyArrays,
      });

      return res.status(result.status).json(result.body);
    } catch (error) {
      logger.error('portfolio -> /interest-rates-check failed: %s', error?.message || String(error));
      return handleApiError(res, error, '/portfolio/interest-rates-check');
    }
  });

  return router;
}

module.exports = {
  createPortfolioRuntimeRouter,
};
