const express = require('express');
const crypto = require('crypto');

const VOLATILITY_ERROR_CODES = Object.freeze({
  MIN_HOLDINGS_REQUIRED: 'PORTFOLIO_VOLATILITY_MIN_HOLDINGS_REQUIRED',
  INVALID_HOLDINGS: 'PORTFOLIO_VOLATILITY_INVALID_HOLDINGS',
  INSUFFICIENT_HISTORY: 'PORTFOLIO_VOLATILITY_INSUFFICIENT_HISTORY',
  PROVIDER_UNAVAILABLE: 'PORTFOLIO_VOLATILITY_PROVIDER_UNAVAILABLE',
  MIXED_DATA_ISSUE: 'PORTFOLIO_VOLATILITY_MIXED_DATA_ISSUE',
  DATA_UNAVAILABLE: 'PORTFOLIO_VOLATILITY_DATA_UNAVAILABLE',
});
const VOLATILITY_ERROR_CODE_SET = new Set(Object.values(VOLATILITY_ERROR_CODES));

const VOLATILITY_LOG_FIELDS = Object.freeze([
  'traceId',
  'portfolioId',
  'holdingsCount',
  'validHoldingsCount',
  'requestedRange',
  'validSeriesCount',
  'missingSeriesCount',
  'minimumRequiredPoints',
  'minimumActualPoints',
  'maximumActualPoints',
  'reasonCode',
  'skippedReasonCounts',
  'upstreamStatus',
  'fxFallbackUsed',
]);

function logPortfolioVolatilityUnavailable(logger, metadata = {}) {
  if (!logger || typeof logger.info !== 'function') return;
  const safeMetadata = Object.fromEntries(
    VOLATILITY_LOG_FIELDS.filter((key) => metadata[key] !== undefined && metadata[key] !== null).map((key) => [
      key,
      metadata[key],
    ])
  );
  logger.info('portfolio_volatility_unavailable %s', JSON.stringify(safeMetadata));
}

function resolveVolatilityErrorCode(error) {
  const candidate = error?.code || error?.details?.reasonCode;
  return VOLATILITY_ERROR_CODE_SET.has(candidate) ? candidate : VOLATILITY_ERROR_CODES.DATA_UNAVAILABLE;
}

function createPortfolioAnalyticsRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  findRequestedPortfolio,
  withResolvedHoldingSymbols,
  resolvePortfolioAssetMap,
  resolveHoldingsSymbolsForAnalysis,
  getRequiredPortfolioBaseCurrencyFromDoc,
  computePortfolioVolatility,
  buildGeographicAllocationAnalysis,
  buildSectorAllocationAnalysis,
  buildLiquidityAnalysis,
  buildInvestmentFactorsAnalysis,
  buildMacroeconomicExposureAnalysis,
  buildPortfolioXrayAnalysis,
  DEFAULT_UNIVERSE_SET_ID,
  DEFAULT_UNIVERSE_TAXONOMY_ID,
  resolveClassicUniverseMembershipFilter,
  logger,
}) {
  const router = express.Router();

  router.post('/volatility', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const {
      lookbackDays = null,
      periodLength = null,
      annualizationDays = 252,
      holdings: holdingsOverride = null,
    } = req.body || {};
    const traceId = `portfolio-volatility-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const requestedRange = Number(periodLength) || Number(lookbackDays) || 252;
    const diagnostics = {
      traceId,
      requestedRange,
    };

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId,
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });
      diagnostics.portfolioId = doc?._id ? String(doc._id) : undefined;

      const baseCurrency = getRequiredPortfolioBaseCurrencyFromDoc(doc);
      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;

      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId,
        resolvePortfolioAssetMap,
      });
      diagnostics.holdingsCount = Array.isArray(holdingsRaw) ? holdingsRaw.length : 0;

      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 2) {
        diagnostics.reasonCode = VOLATILITY_ERROR_CODES.MIN_HOLDINGS_REQUIRED;
        logPortfolioVolatilityUnavailable(logger, diagnostics);
        return res.status(400).json({
          error: 'Need at least 2 holdings to compute portfolio volatility.',
          code: VOLATILITY_ERROR_CODES.MIN_HOLDINGS_REQUIRED,
        });
      }

      const holdings = holdingsRaw
        .map((h) => {
          const symbol = h?.symbol ?? null;
          const weight = Number(h?.weight ?? h?.allocation ?? h?.weightPct);
          return { symbol, weight };
        })
        .filter((h) => h.symbol && typeof h.weight === 'number' && Number.isFinite(h.weight));
      diagnostics.validHoldingsCount = holdings.length;

      if (holdings.length < 2) {
        diagnostics.reasonCode = VOLATILITY_ERROR_CODES.INVALID_HOLDINGS;
        logPortfolioVolatilityUnavailable(logger, diagnostics);
        return res.status(400).json({
          error: 'Not enough valid holdings. Each holding must include { symbol, weight }.',
          code: VOLATILITY_ERROR_CODES.INVALID_HOLDINGS,
          details: {
            received: holdingsRaw.map((h) => ({
              symbol: h?.symbol ?? null,
              weight: h?.weight ?? h?.allocation ?? h?.weightPct ?? null,
            })),
          },
        });
      }

      const result = await computePortfolioVolatility({
        holdings,
        periodLength: requestedRange,
        lookbackDays: Number(lookbackDays) || null,
        annualizationDays: Number(annualizationDays) || 252,
        baseCurrency,
      });

      const response = {
        asOf: new Date().toISOString(),
        baseCurrency,
        ...result,
      };

      return res.json(response);
    } catch (error) {
      if (error?.details && error?.message) {
        const reasonCode = resolveVolatilityErrorCode(error);
        logPortfolioVolatilityUnavailable(logger, {
          ...diagnostics,
          validSeriesCount: error.details.validSeriesCount,
          missingSeriesCount: error.details.missingSeriesCount,
          minimumRequiredPoints: error.details.minimumRequiredPoints,
          minimumActualPoints: error.details.minimumActualPoints,
          maximumActualPoints: error.details.maximumActualPoints,
          reasonCode,
          skippedReasonCounts: error.details.skippedReasonCounts,
          upstreamStatus: error.details.upstreamStatus,
          fxFallbackUsed: error.details.fxFallbackUsed,
        });
        return res.status(400).json({ error: error.message, code: reasonCode, details: error.details });
      }
      return handleApiError(res, error, '/portfolio/volatility');
    }
  });

  router.post('/geographic-allocation', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'sector-allocation',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;
      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId: 'geographic-allocation',
        resolvePortfolioAssetMap,
      });
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildGeographicAllocationAnalysis({
        holdingsRaw,
        knownHoldings: doc?.result?.holdings || [],
        baseCurrency: getRequiredPortfolioBaseCurrencyFromDoc(doc),
      });
      if (analysis.error) return res.status(analysis.error.status).json(analysis.error.payload);

      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/geographic-allocation');
    }
  });

  router.post('/sector-allocation', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'liquidity-analysis',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;
      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId: 'sector-allocation',
        resolvePortfolioAssetMap,
      });
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildSectorAllocationAnalysis({
        holdingsRaw,
        knownHoldings: doc?.result?.holdings || [],
        baseCurrency: getRequiredPortfolioBaseCurrencyFromDoc(doc),
      });
      if (analysis.error) return res.status(analysis.error.status).json(analysis.error.payload);

      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/sector-allocation');
    }
  });

  router.post('/xray', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;
      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId: 'portfolio-xray',
        resolvePortfolioAssetMap,
      });
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildPortfolioXrayAnalysis({ holdingsRaw });
      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/xray');
    }
  });

  router.post('/liquidity-analysis', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'liquidity-analysis',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;
      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId: 'liquidity-analysis',
        resolvePortfolioAssetMap,
      });
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildLiquidityAnalysis({
        holdingsRaw,
        baseCurrency: getRequiredPortfolioBaseCurrencyFromDoc(doc),
      });
      if (analysis.error) return res.status(analysis.error.status).json(analysis.error.payload);

      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/liquidity-analysis');
    }
  });

  router.post('/investment-factors', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const defaultHoldings = doc?.result?.holdings ?? [];
      const holdingsSource = Array.isArray(holdingsOverride) ? holdingsOverride : defaultHoldings;
      const holdingsRaw = await resolveHoldingsSymbolsForAnalysis(db, holdingsSource, {
        traceId: 'investment-factors',
        resolvePortfolioAssetMap,
      });
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildInvestmentFactorsAnalysis({
        db,
        holdingsRaw,
        setId: DEFAULT_UNIVERSE_SET_ID,
        taxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
        resolveClassicUniverseMembershipFilter,
        resolvePortfolioAssetMap,
      });
      if (analysis.error) return res.status(analysis.error.status).json(analysis.error.payload);

      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/investment-factors');
    }
  });

  router.post('/macroeconomic-exposure', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const { holdings: holdingsOverride = null } = req.body || {};

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req));
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const holdingsRaw = Array.isArray(holdingsOverride) ? holdingsOverride : doc?.result?.holdings ?? [];
      if (!Array.isArray(holdingsRaw) || holdingsRaw.length < 1) {
        return res.status(400).json({ error: 'No holdings available.' });
      }

      const analysis = await buildMacroeconomicExposureAnalysis({
        db,
        doc,
        holdingsRaw,
        setId: DEFAULT_UNIVERSE_SET_ID,
        taxonomyId: DEFAULT_UNIVERSE_TAXONOMY_ID,
        resolveClassicUniverseMembershipFilter,
        resolvePortfolioAssetMap,
      });
      if (analysis.error) return res.status(analysis.error.status).json(analysis.error.payload);

      return res.json(analysis.payload);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/macroeconomic-exposure');
    }
  });

  return router;
}

module.exports = {
  createPortfolioAnalyticsRouter,
};
