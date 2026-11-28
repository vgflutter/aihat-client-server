/* eslint-disable no-restricted-syntax, no-await-in-loop */
const express = require('express');

function createPortfolioStoreRouter({
  requireInternalJwt,
  normalizeEmail,
  handleApiError,
  loadInvestorDefaults,
  getPortfolioLimitStatus,
  getUserDefaultPortfolioId,
  normalizePortfolioObjectId,
  findDefaultPortfolio,
  findCurrentPortfolio,
  withResolvedHoldingSymbols,
  withPortfolioProductCost,
  resolvePortfolioAssetMap,
  listUserPortfolios,
}) {
  const router = express.Router();

  router.get('/', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);

    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const investorDefaults = await loadInvestorDefaults(db, emailNorm);
      const [limitStatus, defaultPortfolioId] = await Promise.all([
        getPortfolioLimitStatus(db, emailNorm),
        getUserDefaultPortfolioId(db, emailNorm),
      ]);
      const rawRequestedPortfolioId = typeof req.query?.portfolioId === 'string' ? req.query.portfolioId.trim() : '';
      const requestedPortfolioId = rawRequestedPortfolioId ? normalizePortfolioObjectId(rawRequestedPortfolioId) : null;
      if (rawRequestedPortfolioId && !requestedPortfolioId) {
        return res.status(400).json({
          error: 'INVALID_PORTFOLIO_ID',
          message: 'A valid portfolioId is required.',
        });
      }

      let doc = requestedPortfolioId
        ? await db.collection('portfolios').findOne({ _id: requestedPortfolioId, userEmail: emailNorm })
        : await findDefaultPortfolio(db, emailNorm, defaultPortfolioId);
      if (requestedPortfolioId && !doc) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }
      if (!doc) {
        doc = await findCurrentPortfolio(db, emailNorm);
      }
      if (doc) {
        doc = await withResolvedHoldingSymbols(db, doc, {
          traceId: 'portfolio-get',
          resolvePortfolioAssetMap,
        });
        doc = await withPortfolioProductCost(db, doc);
      }
      const portfolios = await listUserPortfolios(db, emailNorm, defaultPortfolioId, {
        resolvePortfolio: async (portfolioDoc) => {
          const resolved = await withResolvedHoldingSymbols(db, portfolioDoc, {
            traceId: 'portfolio-list',
            resolvePortfolioAssetMap,
          });
          return withPortfolioProductCost(db, resolved);
        },
      });

      return res.json({
        portfolioId: doc?._id ? String(doc._id) : null,
        portfolioInput: doc?.portfolioInput ?? null,
        portfolioMeta: doc?.portfolioMeta ?? null,
        investorDefaults,
        result: doc?.result ?? null,
        portfolios,
        defaultPortfolioId,
        portfolioCount: limitStatus.portfolioCount,
        portfolioLimit: limitStatus.portfolioLimit,
        portfolioLimitReached: limitStatus.portfolioLimitReached,
        premiumRequired: limitStatus.premiumRequired,
        updatedAt: doc?.updatedAt ?? null,
        createdAt: doc?.createdAt ?? null,
      });
    } catch (error) {
      return handleApiError(res, error, '/portfolio');
    }
  });

  router.post('/default', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);

    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const portfolioId = normalizePortfolioObjectId(req.body?.portfolioId);
      if (!portfolioId) {
        return res.status(400).json({
          error: 'INVALID_PORTFOLIO_ID',
          message: 'A valid portfolioId is required.',
        });
      }

      const selected = await db
        .collection('portfolios')
        .findOne({ _id: portfolioId, userEmail: emailNorm }, { projection: { _id: 1 } });

      if (!selected) {
        return res.status(404).json({ error: 'Portfolio not found.' });
      }

      const now = new Date();
      await db.collection('users').updateOne(
        { email: emailNorm },
        {
          $set: {
            'preferences.defaultPortfolioId': String(portfolioId),
            'preferences.defaultPortfolioUpdatedAt': now,
          },
        }
      );
      const limitStatus = await getPortfolioLimitStatus(db, emailNorm);
      return res.json({
        ok: true,
        defaultPortfolioId: String(portfolioId),
        portfolioId: String(portfolioId),
        portfolioCount: limitStatus.portfolioCount,
        portfolioLimit: limitStatus.portfolioLimit,
        portfolioLimitReached: limitStatus.portfolioLimitReached,
        premiumRequired: limitStatus.premiumRequired,
      });
    } catch (error) {
      return handleApiError(res, error, '/portfolio/default');
    }
  });

  return router;
}

function createPortfolioDeleteRouter({
  requireInternalJwt,
  normalizeEmail,
  getPortfolioSelectionFromRequest,
  handleApiError,
  findRequestedPortfolio,
  getPortfolioLimitStatus,
  findCurrentPortfolio,
  getUserDefaultPortfolioId,
  deletePortfolioAiSnapshots,
  logger,
}) {
  const router = express.Router();

  router.delete('/', requireInternalJwt, async (req, res) => {
    const emailNorm = normalizeEmail(req);
    if (!emailNorm) return res.status(401).json({ error: 'Unauthorized' });

    const db = req.app?.locals?.db;
    if (!db) return res.status(500).json({ error: 'MongoDB not initialized (app.locals.db missing).' });

    try {
      const doc = await findRequestedPortfolio(db, emailNorm, getPortfolioSelectionFromRequest(req), {
        projection: { _id: 1, portfolioInput: 1, result: 1 },
      });
      if (!doc) {
        const [limitStatus, nextDoc] = await Promise.all([
          getPortfolioLimitStatus(db, emailNorm),
          findCurrentPortfolio(db, emailNorm, { projection: { _id: 1 } }),
        ]);
        return res.json({
          ok: true,
          deleted: false,
          portfolioCount: limitStatus.portfolioCount,
          portfolioLimit: limitStatus.portfolioLimit,
          portfolioLimitReached: limitStatus.portfolioLimitReached,
          premiumRequired: limitStatus.premiumRequired,
          nextPortfolioId: nextDoc?._id ? String(nextDoc._id) : null,
        });
      }

      const defaultPortfolioId = await getUserDefaultPortfolioId(db, emailNorm);
      const deletedDefaultPortfolio = defaultPortfolioId && String(doc._id) === defaultPortfolioId;
      const r = await db.collection('portfolios').deleteOne({ _id: doc._id, userEmail: emailNorm });
      if (deletedDefaultPortfolio) {
        await db
          .collection('users')
          .updateOne(
            { email: emailNorm },
            { $unset: { 'preferences.defaultPortfolioId': '', 'preferences.defaultPortfolioUpdatedAt': '' } }
          );
      }
      const nextDoc = await findCurrentPortfolio(db, emailNorm, {
        projection: { _id: 1, portfolioInput: 1, result: 1 },
      });
      if (deletedDefaultPortfolio && nextDoc) {
        await db.collection('users').updateOne(
          { email: emailNorm },
          {
            $set: {
              'preferences.defaultPortfolioId': String(nextDoc._id),
              'preferences.defaultPortfolioUpdatedAt': new Date(),
            },
          }
        );
      }
      const cleanupResult = await deletePortfolioAiSnapshots(db, {
        emailNorm,
        portfolioId: String(doc._id),
      });
      if (cleanupResult.deletedCount) {
        logger.info('portfolio -> DELETE removed stale AI snapshots deleted=%d', cleanupResult.deletedCount);
      }
      const limitStatus = await getPortfolioLimitStatus(db, emailNorm);

      return res.json({
        ok: true,
        deleted: r.deletedCount === 1,
        portfolioCount: limitStatus.portfolioCount,
        portfolioLimit: limitStatus.portfolioLimit,
        portfolioLimitReached: limitStatus.portfolioLimitReached,
        premiumRequired: limitStatus.premiumRequired,
        nextPortfolioId: nextDoc?._id ? String(nextDoc._id) : null,
      });
    } catch (error) {
      return handleApiError(res, error, '/portfolio');
    }
  });

  return router;
}

module.exports = {
  createPortfolioStoreRouter,
  createPortfolioDeleteRouter,
};
