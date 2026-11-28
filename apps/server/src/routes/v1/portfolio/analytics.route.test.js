const express = require('express');
const request = require('supertest');

const { createPortfolioAnalyticsRouter } = require('./analytics.route');

const VOLATILITY_ERROR_CODES = Object.freeze({
  MIN_HOLDINGS_REQUIRED: 'PORTFOLIO_VOLATILITY_MIN_HOLDINGS_REQUIRED',
  INVALID_HOLDINGS: 'PORTFOLIO_VOLATILITY_INVALID_HOLDINGS',
  INSUFFICIENT_HISTORY: 'PORTFOLIO_VOLATILITY_INSUFFICIENT_HISTORY',
  PROVIDER_UNAVAILABLE: 'PORTFOLIO_VOLATILITY_PROVIDER_UNAVAILABLE',
  MIXED_DATA_ISSUE: 'PORTFOLIO_VOLATILITY_MIXED_DATA_ISSUE',
});

function createDiagnosticError(code, details = {}) {
  const error = new Error('Not enough assets could be processed to compute portfolio volatility.');
  error.code = code;
  error.details = { ...details, reasonCode: code };
  return error;
}

function createApp({ holdingsRaw, computeImplementation, xrayImplementation } = {}) {
  const app = express();
  const logger = { info: jest.fn() };
  const doc = {
    _id: 'portfolio-1',
    portfolioInput: { baseCurrency: 'EUR' },
    result: { holdings: holdingsRaw || [] },
  };
  const getPortfolioSelectionFromRequest = jest.fn((req) => ({
    bodyPortfolioId: req.body?.portfolioId,
  }));
  const findRequestedPortfolio = jest.fn(async () => doc);
  const computePortfolioVolatility = jest.fn(
    computeImplementation ||
      (async () => ({
        method: 'simple_asset_vol_map',
        okSymbols: ['AAA', 'BBB'],
        skipped: [],
        portfolioVolAnnualizedDiag: 0.12,
      }))
  );
  const buildPortfolioXrayAnalysis = jest.fn(
    xrayImplementation ||
      (async () => ({
        payload: {
          computedAt: '2026-07-27T12:00:00.000Z',
          coveragePct: 100,
          companyExposures: [],
          overlaps: [],
        },
      }))
  );
  app.locals.db = {};
  app.use(express.json());
  app.use(
    '/api/v1/portfolio',
    createPortfolioAnalyticsRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'private-user@example.com',
      getPortfolioSelectionFromRequest,
      handleApiError: (res, error) => res.status(error.status || 500).json({ error: error.message }),
      findRequestedPortfolio,
      withResolvedHoldingSymbols: jest.fn(async (_db, portfolioDoc) => portfolioDoc),
      resolvePortfolioAssetMap: jest.fn(async () => new Map()),
      resolveHoldingsSymbolsForAnalysis: jest.fn(async (_db, source) => source),
      getRequiredPortfolioBaseCurrencyFromDoc: () => 'EUR',
      normalizeWeight: (value) => {
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
      },
      computePortfolioVolatility,
      buildPortfolioXrayAnalysis,
      logger,
    })
  );

  return {
    app,
    buildPortfolioXrayAnalysis,
    computePortfolioVolatility,
    findRequestedPortfolio,
    getPortfolioSelectionFromRequest,
    logger,
  };
}

function readUnavailableLog(logger) {
  const call = logger.info.mock.calls.find(([message]) => message === 'portfolio_volatility_unavailable %s');
  return call ? JSON.parse(call[1]) : null;
}

describe('portfolio volatility route diagnostics', () => {
  test('one holding returns the stable minimum-holdings code and a sanitized log', async () => {
    const { app, computePortfolioVolatility, logger } = createApp({
      holdingsRaw: [{ symbol: 'SECRET_SINGLE_ISIN', weight: 123456 }],
    });

    const response = await request(app).post('/api/v1/portfolio/volatility').send({ lookbackDays: 90 });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: 'Need at least 2 holdings to compute portfolio volatility.',
      code: VOLATILITY_ERROR_CODES.MIN_HOLDINGS_REQUIRED,
    });
    expect(computePortfolioVolatility).not.toHaveBeenCalled();
    expect(readUnavailableLog(logger)).toMatchObject({
      portfolioId: 'portfolio-1',
      holdingsCount: 1,
      requestedRange: 90,
      reasonCode: VOLATILITY_ERROR_CODES.MIN_HOLDINGS_REQUIRED,
    });
    expect(readUnavailableLog(logger)).not.toHaveProperty('validHoldingsCount');
    const logOutput = JSON.stringify(logger.info.mock.calls);
    expect(logOutput).not.toContain('SECRET_SINGLE_ISIN');
    expect(logOutput).not.toContain('private-user@example.com');
    expect(logOutput).not.toContain('123456');
  });

  test('two rows but fewer than two valid holdings returns the invalid-holdings code', async () => {
    const { app, computePortfolioVolatility, logger } = createApp({
      holdingsRaw: [
        { symbol: 'AAA', weight: 50 },
        { symbol: 'SECRET_INVALID_ISIN', weight: 'not-a-weight' },
      ],
    });

    const response = await request(app).post('/api/v1/portfolio/volatility').send({});

    expect(response.status).toBe(400);
    expect(response.body.code).toBe(VOLATILITY_ERROR_CODES.INVALID_HOLDINGS);
    expect(computePortfolioVolatility).not.toHaveBeenCalled();
    expect(readUnavailableLog(logger)).toMatchObject({
      holdingsCount: 2,
      validHoldingsCount: 1,
      reasonCode: VOLATILITY_ERROR_CODES.INVALID_HOLDINGS,
    });
    expect(JSON.stringify(logger.info.mock.calls)).not.toContain('SECRET_INVALID_ISIN');
  });

  test.each([
    [
      'insufficient history',
      VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY,
      {
        validSeriesCount: 1,
        missingSeriesCount: 1,
        minimumRequiredPoints: 3,
        minimumActualPoints: 2,
        maximumActualPoints: 2,
        skippedReasonCounts: { [VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY]: 1 },
      },
    ],
    [
      'provider unavailable',
      VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE,
      {
        validSeriesCount: 1,
        missingSeriesCount: 1,
        upstreamStatus: 503,
        skippedReasonCounts: { [VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE]: 1 },
      },
    ],
    [
      'mixed causes',
      VOLATILITY_ERROR_CODES.MIXED_DATA_ISSUE,
      {
        validSeriesCount: 1,
        missingSeriesCount: 2,
        skippedReasonCounts: {
          [VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE]: 1,
          [VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY]: 1,
        },
      },
    ],
  ])('returns and logs %s without logging per-holding details', async (_label, code, details) => {
    const error = createDiagnosticError(code, {
      ...details,
      skipped: [
        {
          symbol: 'SECRET_SKIPPED_ISIN',
          error: 'Authorization: Bearer SECRET_TOKEN',
          details: { amount: 987654, apiKey: 'SECRET_API_KEY' },
        },
      ],
    });
    const { app, logger } = createApp({
      holdingsRaw: [
        { symbol: 'AAA', weight: 50 },
        { symbol: 'BBB', weight: 50 },
      ],
      computeImplementation: async () => {
        throw error;
      },
    });

    const response = await request(app).post('/api/v1/portfolio/volatility').send({ periodLength: 120 });

    expect(response.status).toBe(400);
    expect(response.body.code).toBe(code);
    expect(readUnavailableLog(logger)).toMatchObject({
      holdingsCount: 2,
      validHoldingsCount: 2,
      requestedRange: 120,
      reasonCode: code,
      ...details,
    });
    const logOutput = JSON.stringify(logger.info.mock.calls);
    expect(logOutput).not.toContain('SECRET_SKIPPED_ISIN');
    expect(logOutput).not.toContain('SECRET_TOKEN');
    expect(logOutput).not.toContain('SECRET_API_KEY');
    expect(logOutput).not.toContain('987654');
  });

  test('keeps a successful response unchanged and does not emit the unavailable event', async () => {
    const { app, logger } = createApp({
      holdingsRaw: [
        { symbol: 'AAA', weight: 50 },
        { symbol: 'BBB', weight: 50 },
      ],
    });

    const response = await request(app).post('/api/v1/portfolio/volatility').send({});

    expect(response.status).toBe(200);
    expect(response.body.portfolioVolAnnualizedDiag).toBe(0.12);
    expect(readUnavailableLog(logger)).toBeNull();
  });

  test('does not turn an unclassified upstream error into a diagnostic 400', async () => {
    const upstreamError = Object.assign(new Error('Upstream failed'), { status: 503 });
    const { app, logger } = createApp({
      holdingsRaw: [
        { symbol: 'AAA', weight: 50 },
        { symbol: 'BBB', weight: 50 },
      ],
      computeImplementation: async () => {
        throw upstreamError;
      },
    });

    const response = await request(app).post('/api/v1/portfolio/volatility').send({});

    expect(response.status).toBe(503);
    expect(readUnavailableLog(logger)).toBeNull();
  });
});

describe('portfolio X-Ray route', () => {
  test('uses the authenticated owner and selected portfolio before analyzing the requested holdings', async () => {
    const holdings = [
      { isin: 'IE00B3YLTY66', symbol: 'IMID.LSE', weight: 70 },
      { isin: 'US0378331005', symbol: 'AAPL.US', weight: 30 },
    ];
    const { app, buildPortfolioXrayAnalysis, findRequestedPortfolio } = createApp({
      holdingsRaw: holdings,
    });

    const response = await request(app).post('/api/v1/portfolio/xray').send({ portfolioId: 'portfolio-selected', holdings });

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      coveragePct: 100,
      computedAt: '2026-07-27T12:00:00.000Z',
    });
    expect(findRequestedPortfolio).toHaveBeenCalledWith(expect.anything(), 'private-user@example.com', {
      bodyPortfolioId: 'portfolio-selected',
    });
    expect(buildPortfolioXrayAnalysis).toHaveBeenCalledWith({ holdingsRaw: holdings });
  });
});
