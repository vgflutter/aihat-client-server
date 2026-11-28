const express = require('express');
const request = require('supertest');

const { createPortfolioPerformanceRouter } = require('./performance.route');

const PERFORMANCE_ENDPOINTS = [
  '/api/v1/portfolio/performance',
  '/api/v1/portfolio/performance/assets',
  '/api/v1/portfolio/performance/snapshot',
  '/api/v1/portfolio/performance/series',
];

function createApp({ doc }) {
  const app = express();
  const services = {
    buildCurrentPortfolioPerformance: jest.fn(async () => ({ ok: true, endpoint: 'performance' })),
    convertCurrentPortfolioPerformanceBase: jest.fn(async ({ performance, targetBase }) => ({
      ...performance,
      base: targetBase,
    })),
    buildPortfolioAssetsPerformance: jest.fn(async () => ({ ok: true, endpoint: 'assets', items: [] })),
    buildPortfolioPerformanceSnapshot: jest.fn(async () => ({ ok: true, endpoint: 'snapshot' })),
    buildPortfolioPerformanceSeries: jest.fn(async () => ({ ok: true, endpoint: 'series', points: [] })),
    buildPortfolioContributionPlan: jest.fn(async () => ({ ok: true, endpoint: 'contribution-plan' })),
    getEodFxRate: jest.fn(async () => ({ rate: 1 })),
    resolvePortfolioHoldingEodPriceMap: jest.fn(async () => new Map()),
  };

  app.locals.db = {};
  app.use(express.json());
  app.use(
    '/api/v1/portfolio',
    createPortfolioPerformanceRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'user@example.com',
      getPortfolioSelectionFromRequest: () => ({}),
      handleApiError: (res, error) => res.status(500).json({ error: error.message }),
      findRequestedPortfolio: jest.fn(async () => doc),
      withResolvedHoldingSymbols: jest.fn(async (_db, portfolioDoc) => portfolioDoc),
      resolvePortfolioAssetMap: jest.fn(async () => new Map()),
      symbolToSnapshot: jest.fn(async () => null),
      normalizeQuoteUnit: jest.fn((px, ccy) => ({ px, ccy })),
      getFxRate: jest.fn(async () => ({ rate: 1 })),
      ...services,
    })
  );

  return { app, services };
}

describe('portfolio performance route missing portfolio handling', () => {
  test.each(PERFORMANCE_ENDPOINTS)('%s returns 404 when portfolio does not exist', async (endpoint) => {
    const { app, services } = createApp({ doc: null });

    const response = await request(app).get(endpoint);

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ error: 'Portfolio not found.' });
    expect(services.buildCurrentPortfolioPerformance).not.toHaveBeenCalled();
    expect(services.buildPortfolioAssetsPerformance).not.toHaveBeenCalled();
    expect(services.buildPortfolioPerformanceSnapshot).not.toHaveBeenCalled();
    expect(services.buildPortfolioPerformanceSeries).not.toHaveBeenCalled();
  });

  test.each(PERFORMANCE_ENDPOINTS)('%s does not 404 when portfolio exists with empty holdings', async (endpoint) => {
    const { app } = createApp({
      doc: {
        portfolioInput: { baseCurrency: 'EUR', amount: 1000 },
        result: { holdings: [] },
      },
    });

    const response = await request(app).get(endpoint);

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
  });

  test('converts current performance to the requested dashboard currency', async () => {
    const { app, services } = createApp({
      doc: {
        portfolioInput: { baseCurrency: 'USD', amount: 1000 },
        result: { holdings: [] },
      },
    });

    const response = await request(app).get('/api/v1/portfolio/performance?baseCurrency=CHF');

    expect(response.status).toBe(200);
    expect(response.body.base).toBe('CHF');
    expect(services.convertCurrentPortfolioPerformanceBase).toHaveBeenCalledWith({
      performance: { ok: true, endpoint: 'performance' },
      targetBase: 'CHF',
      getFxRate: expect.any(Function),
    });
  });

  test('rejects an invalid dashboard currency without calculating performance', async () => {
    const { app, services } = createApp({
      doc: {
        portfolioInput: { baseCurrency: 'USD', amount: 1000 },
        result: { holdings: [] },
      },
    });

    const response = await request(app).get('/api/v1/portfolio/performance?baseCurrency=US');

    expect(response.status).toBe(400);
    expect(response.body.error).toBe('INVALID_BASE_CURRENCY');
    expect(services.buildCurrentPortfolioPerformance).not.toHaveBeenCalled();
  });

  test('builds a contribution plan only after loading the authenticated portfolio', async () => {
    const doc = {
      portfolioInput: { baseCurrency: 'CHF', amount: 1000 },
      result: { holdings: [{ isin: 'A', weight: 100, qty: 10 }] },
    };
    const { app, services } = createApp({ doc });

    const response = await request(app)
      .post('/api/v1/portfolio/contribution-plan')
      .send({ portfolioId: '507f1f77bcf86cd799439011', contributionAmount: 500 });

    expect(response.status).toBe(200);
    expect(response.body.endpoint).toBe('contribution-plan');
    expect(services.resolvePortfolioHoldingEodPriceMap).toHaveBeenCalledWith(doc.result.holdings, {
      db: app.locals.db,
    });
    expect(services.buildPortfolioAssetsPerformance).not.toHaveBeenCalled();
    expect(services.buildPortfolioContributionPlan).toHaveBeenCalledWith(
      expect.objectContaining({
        doc,
        contributionAmount: 500,
        assetsPerformance: { asOf: expect.any(String), items: [] },
        getFxRate: services.getEodFxRate,
      })
    );
  });

  test('returns 404 without loading market data for another or missing portfolio', async () => {
    const { app, services } = createApp({ doc: null });

    const response = await request(app)
      .post('/api/v1/portfolio/contribution-plan')
      .send({ portfolioId: '507f1f77bcf86cd799439011', contributionAmount: 500 });

    expect(response.status).toBe(404);
    expect(services.buildPortfolioAssetsPerformance).not.toHaveBeenCalled();
    expect(services.resolvePortfolioHoldingEodPriceMap).not.toHaveBeenCalled();
    expect(services.buildPortfolioContributionPlan).not.toHaveBeenCalled();
  });
});
