const express = require('express');
const request = require('supertest');

const { createPortfolioRuntimeRouter } = require('./runtime.route');
const { buildDiagnosisAiFingerprint } = require('../../../services/portfolioRuntimeAnalysis.service');

function createApp({ policyMode, rebalanceSnapshot = null }) {
  const doc = {
    _id: 'portfolio-1',
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    updatedAt: new Date('2026-07-25T19:47:42.575Z'),
    result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
  };
  const buildPortfolioAiFingerprint = jest.fn((_portfolio, context) => `${context.flow}:${context.policyMode || 'none'}`);
  const resolvePolicyMode = jest.fn(() => policyMode);
  const getRebalanceAvailability = jest.fn(() => ({
    isAvailable: true,
    isRecommended: false,
    recommendedAt: '2026-08-30T00:00:00.000Z',
    daysUntilRecommended: 37,
  }));
  const findLatestFreshAiSnapshotForPortfolioState = jest.fn(async () => rebalanceSnapshot);
  const serializeFreshAiSnapshotStatus = jest.fn((snapshot, fallback) => ({
    ...fallback,
    isFresh: Boolean(snapshot),
  }));
  const app = express();
  app.locals.db = { collection: jest.fn(() => ({ findOne: jest.fn(async () => null) })) };
  app.use(
    createPortfolioRuntimeRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'user@example.com',
      getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
      findRequestedPortfolio: jest.fn(async () => doc),
      loadInvestorDefaults: jest.fn(async () => null),
      loadUserContentLocale: jest.fn(async () => 'it'),
      buildPortfolioAiFingerprint,
      resolvePolicyMode,
      findFreshAiSnapshot: jest.fn(async () => null),
      findLatestFreshAiSnapshotForPortfolioState,
      getAdaptationAiUsageStatus: jest.fn(async () => ({
        isAvailable: true,
        used: 0,
        limit: 2,
        remaining: 2,
        nextAvailableAt: null,
        daysRemaining: 0,
      })),
      serializeFreshAiSnapshotStatus,
      daysRemainingUntil: jest.fn(() => 0),
      getRebalanceAvailability,
      handleApiError: jest.fn(),
    })
  );

  return {
    app,
    buildPortfolioAiFingerprint,
    doc,
    findLatestFreshAiSnapshotForPortfolioState,
    getRebalanceAvailability,
    resolvePolicyMode,
    serializeFreshAiSnapshotStatus,
  };
}

describe('portfolio snapshot status policy mode', () => {
  test('uses the same diagnosis analysis versions as snapshot generation', async () => {
    const { app, buildPortfolioAiFingerprint, doc } = createApp({ policyMode: 'enabled' });

    const response = await request(app).get('/ai-snapshots/status');

    expect(response.status).toBe(200);
    expect(buildPortfolioAiFingerprint).toHaveBeenCalledWith(doc, {
      portfolioId: 'portfolio-1',
      flow: 'diagnosis_insights',
      analysisVersion: 'diagnosis_fx_v2:diagnosis_evidence_v3:diagnosis_equity_stress_v1:diagnosis_volatility_signal_v2',
    });
    expect(buildPortfolioAiFingerprint).toHaveBeenCalledWith(doc, {
      portfolioId: 'portfolio-1',
      flow: 'diagnosis_rates',
      analysisVersion: 'diagnosis_evidence_v3',
    });
  });

  test('reports diagnosis as saved when both generated snapshot fingerprints match', async () => {
    const doc = {
      _id: 'portfolio-1',
      createdAt: new Date('2026-07-01T00:00:00.000Z'),
      updatedAt: new Date('2026-07-25T19:47:42.575Z'),
      result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
    };
    const expiresAt = new Date('2026-09-01T00:00:00.000Z');
    const buildPortfolioAiFingerprint = jest.fn((_portfolio, context) =>
      context.analysisVersion
        ? `${context.flow}:${context.analysisVersion}`
        : `${context.flow}:${context.policyMode || 'none'}`
    );
    const investorDefaults = { result: { profile: { code: 'balanced' } } };
    const loadInvestorDefaults = jest.fn(async () => investorDefaults);
    const loadUserContentLocale = jest.fn(async () => 'en');
    const findMacro = jest.fn(async () => ({ macroInjection: 'Macro A' }));
    const snapshotsByFingerprint = new Map(
      ['insights', 'rates'].map((segment) => [
        buildDiagnosisAiFingerprint(doc, {
          segment,
          investorDefaults,
          contentLocale: 'en',
          macroText: 'Macro A',
          buildPortfolioAiFingerprint,
        }),
        { createdAt: new Date('2026-08-01T00:00:00.000Z'), expiresAt },
      ])
    );
    const findFreshAiSnapshot = jest.fn(async (_db, query) => snapshotsByFingerprint.get(query.portfolioFingerprint));
    const buildSavedPortfolioAnalysisContext = jest.fn();
    const invokeAI = jest.fn();
    const getProvider = jest.fn();
    const app = express();
    app.locals.db = { collection: jest.fn(() => ({ findOne: findMacro })) };
    app.use(
      createPortfolioRuntimeRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => 'user@example.com',
        getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
        findRequestedPortfolio: jest.fn(async () => doc),
        loadInvestorDefaults,
        loadUserContentLocale,
        buildSavedPortfolioAnalysisContext,
        aiService: { invokeAI },
        FinancialDataService: { getInstance: getProvider },
        buildPortfolioAiFingerprint,
        findFreshAiSnapshot,
        findLatestFreshAiSnapshotForPortfolioState: jest.fn(async () => null),
        getAdaptationAiUsageStatus: jest.fn(async () => ({ isAvailable: true })),
        serializeFreshAiSnapshotStatus: jest.fn(() => ({ isFresh: false })),
        daysRemainingUntil: jest.fn(() => 20),
        getRebalanceAvailability: jest.fn(() => ({ isAvailable: true })),
        handleApiError: jest.fn(),
      })
    );

    const response = await request(app).get('/ai-snapshots/status');

    expect(response.status).toBe(200);
    expect(response.body.artifacts.diagnosis).toMatchObject({
      isFresh: true,
      type: 'diagnosis',
      daysRemaining: 20,
    });
    expect(findFreshAiSnapshot).toHaveBeenCalledTimes(2);
    expect(app.locals.db.collection).toHaveBeenCalledWith('macro_reports');
    expect(findMacro).toHaveBeenCalledWith({}, { sort: { createdAt: -1 }, projection: { macroInjection: 1 } });

    loadUserContentLocale.mockResolvedValueOnce('it');
    expect((await request(app).get('/ai-snapshots/status')).body.artifacts.diagnosis.isFresh).toBe(false);
    loadInvestorDefaults.mockResolvedValueOnce({ result: { profile: { code: 'prudent' } } });
    expect((await request(app).get('/ai-snapshots/status')).body.artifacts.diagnosis.isFresh).toBe(false);
    findMacro.mockResolvedValueOnce({ macroInjection: 'Macro B' });
    expect((await request(app).get('/ai-snapshots/status')).body.artifacts.diagnosis.isFresh).toBe(false);
    doc.updatedAt = new Date('2026-08-01T00:00:00.000Z');
    expect((await request(app).get('/ai-snapshots/status')).body.artifacts.diagnosis.isFresh).toBe(false);
    expect(buildSavedPortfolioAnalysisContext).not.toHaveBeenCalled();
    expect(invokeAI).not.toHaveBeenCalled();
    expect(getProvider).not.toHaveBeenCalled();
  });

  test.each(['enabled', 'disabled'])('includes the effective %s mode in the rebalance fingerprint', async (policyMode) => {
    const { app, buildPortfolioAiFingerprint, doc, resolvePolicyMode } = createApp({ policyMode });

    const response = await request(app).get('/ai-snapshots/status');

    expect(response.status).toBe(200);
    expect(resolvePolicyMode).toHaveBeenCalledTimes(1);
    expect(buildPortfolioAiFingerprint).toHaveBeenCalledWith(doc, {
      portfolioId: 'portfolio-1',
      flow: 'rebalance_suggest',
      policyMode,
    });
    expect(response.body.portfolioFingerprint).toBe(`rebalance_suggest:${policyMode}`);
  });

  test('reports diagnosis as immediately available and the rebalance age recommendation', async () => {
    const { app, doc, getRebalanceAvailability } = createApp({ policyMode: 'enabled' });

    const response = await request(app).get('/ai-snapshots/status');

    expect(response.status).toBe(200);
    expect(getRebalanceAvailability).toHaveBeenCalledWith(doc.createdAt);
    expect(response.body.availability).toEqual({
      diagnosis: { isAvailable: true },
      rebalance: {
        isAvailable: true,
        isRecommended: false,
        recommendedAt: '2026-08-30T00:00:00.000Z',
        daysUntilRecommended: 37,
      },
      adaptation: {
        isAvailable: true,
        used: 0,
        limit: 2,
        remaining: 2,
        nextAvailableAt: null,
        daysRemaining: 0,
      },
    });
  });

  test('reports a saved rebalance for the exact persisted portfolio state regardless of runtime fingerprint inputs', async () => {
    const rebalanceSnapshot = {
      _id: 'snapshot-1',
      portfolioFingerprint: 'full-generation-fingerprint',
    };
    const { app, doc, findLatestFreshAiSnapshotForPortfolioState, serializeFreshAiSnapshotStatus } = createApp({
      policyMode: 'enabled',
      rebalanceSnapshot,
    });

    const response = await request(app).get('/ai-snapshots/status');

    expect(response.status).toBe(200);
    expect(findLatestFreshAiSnapshotForPortfolioState).toHaveBeenCalledWith(expect.anything(), {
      emailNorm: 'user@example.com',
      portfolioId: 'portfolio-1',
      type: 'rebalance',
      segment: 'suggestion',
      portfolioUpdatedAt: doc.updatedAt,
      portfolioContextRevision: 0,
    });
    expect(serializeFreshAiSnapshotStatus).toHaveBeenCalledWith(
      rebalanceSnapshot,
      expect.objectContaining({
        portfolioFingerprint: 'full-generation-fingerprint',
      })
    );
    expect(response.body.artifacts.rebalance.isFresh).toBe(true);
  });
});

describe('portfolio interest rates provider configuration', () => {
  test('returns 503 before analysis when the EODHD service is not configured', async () => {
    const app = express();
    app.use(express.json());
    app.locals.db = {
      collection: jest.fn(() => ({ findOne: jest.fn(async () => null) })),
    };
    const buildInterestRatesCheckResult = jest.fn();

    app.use(
      createPortfolioRuntimeRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => 'user@example.com',
        getPortfolioSelectionFromRequest: () => ({ portfolioId: 'portfolio-1' }),
        findRequestedPortfolio: jest.fn(async () => ({ _id: 'portfolio-1', result: { holdings: [] } })),
        loadInvestorDefaults: jest.fn(async () => ({})),
        loadUserContentLocale: jest.fn(async () => 'it'),
        FinancialDataService: {
          getInstance: () => {
            const error = new Error('EODHD_API_TOKEN is not configured');
            error.code = 'EODHD_TOKEN_MISSING';
            throw error;
          },
        },
        buildInterestRatesCheckResult,
        logger: { error: jest.fn() },
      })
    );

    const response = await request(app).post('/interest-rates-check').send({});

    expect(response.status).toBe(503);
    expect(response.body).toEqual({ error: 'Financial data provider is not configured.' });
    expect(buildInterestRatesCheckResult).not.toHaveBeenCalled();
  });
});
