const express = require('express');

function createPortfolioPerformanceRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  findRequestedPortfolio,
  withResolvedHoldingSymbols,
  resolvePortfolioAssetMap,
  symbolToSnapshot,
  normalizeQuoteUnit,
  buildCurrentPortfolioPerformance,
  convertCurrentPortfolioPerformanceBase,
  getFxRate,
  buildPortfolioPerformanceSnapshot,
  buildPortfolioPerformanceSeries,
  buildPortfolioAssetsPerformance,
  buildPortfolioContributionPlan,
  getEodFxRate,
  resolvePortfolioHoldingEodPriceMap,
}) {
  const router = express.Router();

  router.get('/performance', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'performance',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const requestedBase = typeof req.query?.baseCurrency === 'string' ? req.query.baseCurrency.trim().toUpperCase() : '';
      if (requestedBase && !/^[A-Z]{3}$/.test(requestedBase)) {
        return res.status(400).json({
          error: 'INVALID_BASE_CURRENCY',
          message: 'baseCurrency must be a valid three-letter currency code.',
        });
      }

      const currentPerformance = await buildCurrentPortfolioPerformance({
        doc,
        now: new Date(),
        symbolToSnapshot,
      });
      const out = requestedBase
        ? await convertCurrentPortfolioPerformanceBase({
            performance: currentPerformance,
            targetBase: requestedBase,
            getFxRate,
          })
        : currentPerformance;

      return res.json(out);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/performance');
    }
  });

  router.post('/contribution-plan', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'portfolio-contribution-plan',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const now = new Date();
      const priceByIsin = await resolvePortfolioHoldingEodPriceMap(doc?.result?.holdings, { db });
      const assetsPerformance = {
        asOf: now.toISOString(),
        items: [...priceByIsin.entries()].map(([isin, price]) => ({
          isin,
          symbol: price.symbol,
          now: { px: price.price, ccy: price.currency },
        })),
      };
      const out = await buildPortfolioContributionPlan({
        doc,
        contributionAmount: req.body?.contributionAmount,
        assetsPerformance,
        getFxRate: getEodFxRate,
        now,
      });

      return res.json(out);
    } catch (error) {
      if (
        error?.code === 'INVALID_CONTRIBUTION_AMOUNT' ||
        error?.code === 'PORTFOLIO_CONTRIBUTION_DATA_INCOMPLETE' ||
        error?.code === 'PORTFOLIO_CONTRIBUTION_CURRENT_VALUE_UNAVAILABLE' ||
        error?.code === 'PORTFOLIO_CONTRIBUTION_HOLDINGS_REQUIRED' ||
        error?.code === 'PORTFOLIO_CONTRIBUTION_TARGET_REQUIRED' ||
        error?.code === 'PORTFOLIO_BASE_CURRENCY_REQUIRED'
      ) {
        return res.status(error.status || 422).json({
          error: error.code,
          message: error.message,
          coveragePct: error.coveragePct ?? null,
          missingIsins: Array.isArray(error.missingIsins) ? error.missingIsins : [],
        });
      }
      return handleApiError(res, error, '/portfolio/contribution-plan');
    }
  });

  router.get('/performance/snapshot', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    const startDate = String(req.query.start || '2019-01-01');

    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'performance-snapshot',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const out = await buildPortfolioPerformanceSnapshot({ doc, startDate });
      return res.json(out);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/performance/snapshot');
    }
  });

  router.get('/performance/series', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    const range = String(req.query.range || 'YTD');
    const mode = String(req.query.mode || 'real');

    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'performance-series',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const out = await buildPortfolioPerformanceSeries({ doc, range, mode });
      return res.json(out);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/performance/series');
    }
  });

  router.get('/performance/assets', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    const requestedBase = typeof req.query?.baseCurrency === 'string' ? req.query.baseCurrency.trim().toUpperCase() : '';
    if (requestedBase && !/^[A-Z]{3}$/.test(requestedBase)) {
      return res
        .status(400)
        .json({ error: 'INVALID_BASE_CURRENCY', message: 'baseCurrency must be a valid three-letter currency code.' });
    }

    try {
      const doc = await withResolvedHoldingSymbols(
        db,
        await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req)),
        {
          traceId: 'performance-assets',
          resolvePortfolioAssetMap,
        }
      );
      if (!doc) return res.status(404).json({ error: 'Portfolio not found.' });

      const out = await buildPortfolioAssetsPerformance({
        db,
        doc,
        now: new Date(),
        resolvePortfolioAssetMap,
        symbolToSnapshot,
        normalizeQuoteUnit,
        targetBase: requestedBase || null,
        getFxRate,
      });
      return res.json(out);
    } catch (error) {
      return handleApiError(res, error, '/portfolio/performance/assets');
    }
  });

  return router;
}

module.exports = {
  createPortfolioPerformanceRouter,
};
