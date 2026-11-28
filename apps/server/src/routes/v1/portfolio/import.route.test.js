const express = require('express');
const multer = require('multer');
const request = require('supertest');

jest.mock('../../../services/universeTaxonomy.service', () => ({
  findUniverseTaxonomy: jest.fn(),
}));

const {
  MAX_PORTFOLIO_IMPORT_BYTES,
  MAX_PORTFOLIO_IMPORT_FILES,
  extractTextFromPortfolioImportFiles,
  portfolioImportSource,
} = require('../../../services/portfolioImportUpload.service');
const {
  buildImportedPortfolioDiagnostics,
  calculateImportedTotalAmountInBase,
  inferImportedFallbackClassification,
  normalizeImportedAnalyzeRequest,
  partitionImportableHoldings,
} = require('../../../services/portfolioImport.service');
const { buildImportedAsIsProposalFromReview } = require('../../../services/portfolioImportAccept.service');
const {
  fallbackInvestmentFactorsForCategory,
  fallbackMacroExposureForCategory,
} = require('../../../services/portfolioAnalytics.service');
const { analyzeImportedPortfolio } = require('../../../services/portfolioImportAnalyze.service');
const { getPortfolioInputQualityIssue } = require('../../../services/portfolioProposalExecution.service');
const { findUniverseTaxonomy } = require('../../../services/universeTaxonomy.service');
const { createPortfolioImportRouter } = require('./import.route');

const VALID_ISINS = ['IE00B4L5Y983', 'US0378331005', 'IE00B3WJKG14'];

function defaultMarketData(isin, overrides = {}) {
  return {
    isin,
    symbol: `${isin.slice(0, 4)}.TEST`,
    name: `Instrument ${isin}`,
    price: 100,
    priceSource: 'test',
    priceAsOf: '2026-08-28',
    priceFallbackUsed: false,
    currency: 'EUR',
    exchange: 'XETRA',
    provider: 'test-provider',
    providerStatus: 'verified',
    missing: [],
    historicalAvailable: true,
    historyPoints: 300,
    historySource: 'test-history',
    historyLatestDate: '2026-08-28',
    assetClass: 'equity',
    categoryId: 'EQ_WORLD_CORE',
    classificationSource: 'eodhd',
    classificationConfidence: 'medium',
    source: 'test-provider',
    ...overrides,
  };
}

function createAnalyzeDb(membershipRows) {
  const toArray = jest.fn(async () => membershipRows);
  const find = jest.fn(() => ({ toArray }));
  return {
    db: {
      collection: jest.fn((name) => {
        if (name !== 'universe_memberships') throw new Error(`Unexpected collection: ${name}`);
        return { find };
      }),
    },
    find,
    toArray,
  };
}

function createAnalyzeTestApp({
  marketDataByIsin = {},
  membershipRows = VALID_ISINS.map((isin) => ({ isin, categoryId: 'EQ_WORLD_CORE' })),
  taxonomyCategories = [
    {
      id: 'EQ_WORLD_CORE',
      name: 'World equity',
      assetClass: 'equity',
      investmentFactors: { growth: 0.3, value: 0.2, quality: 0.3, smallCap: 0.05, income: 0.15 },
      macroExposure: { cyclical: 0.7, defensive: 0.3 },
    },
  ],
  getFxRate = jest.fn(async (from, to) => ({ pair: `${from}_${to}`, rate: 0.9, asOf: '2026-08-28' })),
  getPortfolioInputQualityIssue: inputQualityIssue = getPortfolioInputQualityIssue,
  resolvePortfolioAssetMap,
} = {}) {
  const { db, find } = createAnalyzeDb(membershipRows);
  const logger = { info: jest.fn() };
  const handleApiError = jest.fn((res, error, endpoint) => res.status(500).json({ error: error.message, endpoint }));
  const resolveAssetMap =
    resolvePortfolioAssetMap ||
    jest.fn(async (isins) => new Map(isins.map((isin) => [isin, marketDataByIsin[isin] || defaultMarketData(isin)])));

  findUniverseTaxonomy.mockResolvedValue({ categories: taxonomyCategories });
  const analyzePortfolio = (options) =>
    analyzeImportedPortfolio({
      ...options,
      logger,
      normalizeImportedAnalyzeRequest,
      getPortfolioInputQualityIssue: inputQualityIssue,
      universeSetId: 'universe_set_default_v1',
      universeTaxonomyId: 'universe_taxonomy_v2_1',
      resolveClassicUniverseMembershipFilter: jest.fn(async () => ({
        categoryId: { $nin: ['HIGH_VOL_BETS'] },
      })),
      resolvePortfolioAssetMap: resolveAssetMap,
      getFxRate,
      inferImportedFallbackClassification,
      partitionImportableHoldings,
      fallbackInvestmentFactorsForCategory,
      fallbackMacroExposureForCategory,
      buildImportedPortfolioDiagnostics,
      loadUserContentLocale: jest.fn(async () => 'it'),
    });

  const app = express();
  app.use(express.json());
  app.locals.db = db;
  app.use(
    createPortfolioImportRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'test@example.com',
      handleApiError,
      logger,
      analyzeImportedPortfolio: analyzePortfolio,
      getPortfolioInputQualityIssue: inputQualityIssue,
      DEFAULT_UNIVERSE_TAXONOMY_ID: 'universe_taxonomy_v2_1',
    })
  );

  return { app, db, find, handleApiError, logger, resolvePortfolioAssetMap: resolveAssetMap };
}

function createTestApp({ extractTextFromImportFile, extractVisualFilesText }) {
  const app = express();
  const importUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_PORTFOLIO_IMPORT_BYTES },
  });

  app.use(
    createPortfolioImportRouter({
      requireInternalJwt: (_req, _res, next) => next(),
      normalizeEmail: () => 'test@example.com',
      handleApiError: (res, error) => res.status(500).json({ error: error.message }),
      importUpload,
      maxPortfolioImportFiles: MAX_PORTFOLIO_IMPORT_FILES,
      normalizeImportedCurrency: (currency) => currency,
      extractTextFromImportFile,
      extractTextFromPortfolioImportFiles,
      extractScannedPdfText: jest.fn(),
      extractVisualFilesText,
      portfolioImportSource,
      extractImportedHoldingsFromText: () => ({
        holdings: [{ isin: 'IE00B5ZW6Z28', amount: 10_000, currency: 'EUR' }],
        warnings: [],
      }),
      calculateImportedTotalAmountInBase,
      logger: { info: jest.fn() },
    })
  );

  return app;
}

describe('portfolio import upload route', () => {
  test('accepts two screenshots under the same multipart field', async () => {
    const extractVisualFilesText = jest.fn().mockResolvedValue('visual positions');
    const app = createTestApp({
      extractTextFromImportFile: jest.fn(),
      extractVisualFilesText,
    });

    const response = await request(app)
      .post('/import/extract')
      .field('baseCurrency', 'EUR')
      .attach('file', Buffer.from('first'), { filename: 'screen-1.png', contentType: 'image/png' })
      .attach('file', Buffer.from('second'), { filename: 'screen-2.jpg', contentType: 'image/jpeg' })
      .expect(200);

    expect(extractVisualFilesText).toHaveBeenCalledWith([
      expect.objectContaining({ originalname: 'screen-1.png', mimetype: 'image/png' }),
      expect.objectContaining({ originalname: 'screen-2.jpg', mimetype: 'image/jpeg' }),
    ]);
    expect(response.body.source).toMatchObject({
      fileName: 'screen-1.png, screen-2.jpg',
      fileNames: ['screen-1.png', 'screen-2.jpg'],
      parser: 'image_vision',
    });
    expect(response.body).toMatchObject({
      baseCurrency: 'EUR',
      totalAmountBase: 10_000,
    });
  });

  test('preserves the existing single-file CSV upload', async () => {
    const extractTextFromImportFile = jest.fn().mockResolvedValue({ text: 'csv positions', format: 'csv' });
    const app = createTestApp({
      extractTextFromImportFile,
      extractVisualFilesText: jest.fn(),
    });

    await request(app)
      .post('/import/extract')
      .field('baseCurrency', 'EUR')
      .attach('file', Buffer.from('csv'), { filename: 'portfolio.csv', contentType: 'text/csv' })
      .expect(200);

    expect(extractTextFromImportFile).toHaveBeenCalledWith(
      expect.objectContaining({ originalname: 'portfolio.csv', mimetype: 'text/csv' }),
      { extractScannedPdfText: expect.any(Function) }
    );
  });
});

describe('portfolio import analyze route contract', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('preserves the complete successful response used by review and as-imported accept', async () => {
    const { app, find } = createAnalyzeTestApp();
    const requestBody = {
      baseCurrency: 'EUR',
      holdings: [
        { isin: VALID_ISINS[0], amount: 6_000, currency: 'EUR' },
        { isin: VALID_ISINS[1], amount: 4_000, currency: 'EUR' },
      ],
    };

    const response = await request(app).post('/import/analyze').send(requestBody).expect(200);

    expect(response.body).toEqual({
      asOf: expect.any(String),
      importedPortfolio: {
        baseCurrency: 'EUR',
        totalAmount: 10_000,
        holdings: expect.any(Array),
      },
      excludedHoldings: [],
      diagnostics: expect.objectContaining({
        headline: expect.any(String),
        summary: expect.any(String),
        metrics: expect.any(Object),
      }),
    });
    expect(response.body.importedPortfolio.holdings).toHaveLength(2);
    expect(Object.keys(response.body.importedPortfolio.holdings[0]).sort()).toEqual(
      [
        'amount',
        'amountOriginal',
        'assetClass',
        'categoryId',
        'classificationConfidence',
        'classificationSource',
        'currency',
        'documentSection',
        'exchange',
        'isin',
        'marketData',
        'minimumWholeShareAmount',
        'name',
        'price',
        'priceCcy',
        'productType',
        'providerPrice',
        'securityType',
        'source',
        'sourceName',
        'symbol',
        'verification',
        'weight',
        'wholeShareEligible',
      ].sort()
    );
    expect(response.body.importedPortfolio.holdings.map((holding) => holding.weight)).toEqual([60, 40]);
    expect(Number.isNaN(Date.parse(response.body.asOf))).toBe(false);
    expect(find).toHaveBeenCalledWith(
      {
        isin: { $in: [VALID_ISINS[0], VALID_ISINS[1]] },
        setId: 'universe_set_default_v1',
        taxonomyId: 'universe_taxonomy_v2_1',
        categoryId: { $nin: ['HIGH_VOL_BETS'] },
      },
      { projection: { isin: 1, categoryId: 1 } }
    );
    expect(findUniverseTaxonomy).toHaveBeenCalledWith(expect.any(Object), 'universe_taxonomy_v2_1', {
      projection: { categories: 1, investmentFactorsModel: 1, macroeconomicExposureModel: 1 },
    });

    const asImported = buildImportedAsIsProposalFromReview({
      review: { request: requestBody, response: response.body },
      contentLocale: 'it',
    });
    expect(asImported.error).toBeNull();
    expect(asImported.holdings).toHaveLength(2);
    expect(asImported.holdings.map((holding) => holding.weight)).toEqual([60, 40]);
  });

  test('keeps valid rows while reporting an invalid ISIN as excluded input', async () => {
    const { app, resolvePortfolioAssetMap } = createAnalyzeTestApp();

    const response = await request(app)
      .post('/import/analyze')
      .send({
        baseCurrency: 'EUR',
        holdings: [
          { isin: 'DE0006289389', amount: 1_500, currency: 'EUR' },
          { isin: VALID_ISINS[0], amount: 2_500, currency: 'EUR' },
        ],
      })
      .expect(200);

    expect(response.body.importedPortfolio).toMatchObject({
      totalAmount: 2_500,
      holdings: [{ isin: VALID_ISINS[0], weight: 100 }],
    });
    expect(response.body.excludedHoldings).toEqual([
      {
        isin: 'DE0006289389',
        name: 'DE0006289389',
        amount: null,
        currency: null,
        reason: 'INVALID_INPUT',
        missing: ['Invalid ISIN check digit.'],
      },
    ]);
    expect(resolvePortfolioAssetMap).toHaveBeenCalledWith(
      [VALID_ISINS[0]],
      expect.objectContaining({ validateHistory: true, includeFundDetails: true })
    );
  });

  test('returns the existing 400 payload when normalization leaves no valid rows', async () => {
    const { app, resolvePortfolioAssetMap } = createAnalyzeTestApp();

    const response = await request(app)
      .post('/import/analyze')
      .send({ baseCurrency: 'EUR', holdings: [{ isin: 'DE0006289389', amount: 1_500, currency: 'EUR' }] })
      .expect(400);

    expect(response.body).toEqual({
      error: 'No valid imported holdings.',
      invalid: [{ index: 0, isin: 'DE0006289389', error: 'Invalid ISIN check digit.' }],
    });
    expect(resolvePortfolioAssetMap).not.toHaveBeenCalled();
  });

  test('preserves provider fallback classification outside the taxonomy universe', async () => {
    const { app } = createAnalyzeTestApp({
      membershipRows: [],
      marketDataByIsin: {
        [VALID_ISINS[0]]: defaultMarketData(VALID_ISINS[0], {
          name: 'Global aggregate bond ETF',
          assetClass: null,
          categoryId: null,
          classificationSource: 'eodhd',
        }),
      },
    });

    const response = await request(app)
      .post('/import/analyze')
      .send({ baseCurrency: 'EUR', holdings: [{ isin: VALID_ISINS[0], amount: 3_000, currency: 'EUR' }] })
      .expect(200);

    expect(response.body.importedPortfolio.holdings[0]).toMatchObject({
      isin: VALID_ISINS[0],
      assetClass: 'bonds',
      categoryId: 'PROVIDER_FALLBACK_BONDS',
      classificationSource: 'provider_fallback',
      classificationConfidence: 'medium',
    });
  });

  test('excludes unavailable market data and recalculates total and weights', async () => {
    const { app } = createAnalyzeTestApp({
      marketDataByIsin: {
        [VALID_ISINS[1]]: defaultMarketData(VALID_ISINS[1], {
          price: null,
          historicalAvailable: false,
          missing: ['price'],
        }),
      },
    });

    const response = await request(app)
      .post('/import/analyze')
      .send({
        baseCurrency: 'EUR',
        holdings: [
          { isin: VALID_ISINS[0], amount: 3_000, currency: 'EUR' },
          { isin: VALID_ISINS[1], amount: 2_000, currency: 'EUR' },
        ],
      })
      .expect(200);

    expect(response.body.importedPortfolio).toMatchObject({
      totalAmount: 3_000,
      holdings: [{ isin: VALID_ISINS[0], weight: 100 }],
    });
    expect(response.body.excludedHoldings).toEqual([
      expect.objectContaining({
        isin: VALID_ISINS[1],
        amount: 2_000,
        reason: 'MARKET_DATA_UNAVAILABLE',
        missing: ['price', 'history'],
      }),
    ]);
  });

  test('returns 422 when every recognized row is unavailable', async () => {
    const { app } = createAnalyzeTestApp({
      marketDataByIsin: {
        [VALID_ISINS[0]]: defaultMarketData(VALID_ISINS[0], {
          symbol: null,
          price: null,
          assetClass: null,
          historicalAvailable: false,
          missing: ['symbol', 'price', 'profile'],
        }),
      },
    });

    const response = await request(app)
      .post('/import/analyze')
      .send({ baseCurrency: 'EUR', holdings: [{ isin: VALID_ISINS[0], amount: 3_000, currency: 'EUR' }] })
      .expect(422);

    expect(response.body).toEqual({
      error: 'NO_IMPORTABLE_HOLDINGS',
      message: 'No imported positions could be recognized and priced.',
      excludedHoldings: [
        expect.objectContaining({
          isin: VALID_ISINS[0],
          reason: 'MARKET_DATA_UNAVAILABLE',
          missing: ['symbol', 'price', 'history'],
        }),
      ],
    });
  });

  test('preserves document certificate classification over taxonomy and provider values', async () => {
    const { app } = createAnalyzeTestApp();

    const response = await request(app)
      .post('/import/analyze')
      .send({
        baseCurrency: 'EUR',
        holdings: [
          {
            isin: VALID_ISINS[0],
            amount: 3_000,
            currency: 'EUR',
            productType: 'certificate',
            documentSection: 'Certificati',
          },
        ],
      })
      .expect(200);

    expect(response.body.importedPortfolio.holdings[0]).toMatchObject({
      productType: 'certificate',
      securityType: 'certificate',
      documentSection: 'Certificati',
      assetClass: 'structured_products',
      categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
      classificationSource: 'document_section',
      classificationConfidence: 'high',
    });
    expect(response.body.diagnostics.metrics.assetAllocation.structured_products).toBe(100);
  });

  test('keeps the holding when minimum whole-share FX cannot be calculated', async () => {
    const getFxRate = jest.fn(async () => {
      throw new Error('FX unavailable');
    });
    const { app } = createAnalyzeTestApp({
      getFxRate,
      marketDataByIsin: {
        [VALID_ISINS[0]]: defaultMarketData(VALID_ISINS[0], { currency: 'USD', price: 120 }),
      },
    });

    const response = await request(app)
      .post('/import/analyze')
      .send({ baseCurrency: 'EUR', holdings: [{ isin: VALID_ISINS[0], amount: 3_000, currency: 'EUR' }] })
      .expect(200);

    expect(getFxRate).toHaveBeenCalledWith('USD', 'EUR', expect.any(Object));
    expect(response.body.importedPortfolio.holdings[0]).toMatchObject({
      isin: VALID_ISINS[0],
      priceCcy: 'USD',
      minimumWholeShareAmount: null,
      wholeShareEligible: null,
    });
  });

  test('keeps route-level error mapping when an analyze dependency throws', async () => {
    const { app, handleApiError } = createAnalyzeTestApp({
      resolvePortfolioAssetMap: jest.fn(async () => {
        throw new Error('provider failed');
      }),
    });

    const response = await request(app)
      .post('/import/analyze')
      .send({ baseCurrency: 'EUR', holdings: [{ isin: VALID_ISINS[0], amount: 3_000, currency: 'EUR' }] })
      .expect(500);

    expect(response.body).toEqual({ error: 'provider failed', endpoint: '/portfolio/import/analyze' });
    expect(handleApiError).toHaveBeenCalledWith(expect.any(Object), expect.any(Error), '/portfolio/import/analyze');
  });
});
