const { eodhdGet } = require('./eodhdClient');
const { VOLATILITY_ERROR_CODES, computePortfolioVolatility, normalizeWeights } = require('./portfolioVolatility');

jest.mock('./eodhdClient', () => ({
  eodhdGet: jest.fn(),
}));

const HOLDINGS = [
  { symbol: 'AAA', weight: 50 },
  { symbol: 'BBB', weight: 50 },
];

function history(closes = [100, 101, 99, 103]) {
  return closes.map((close, index) => ({
    date: `2026-01-0${index + 1}`,
    close,
  }));
}

function mockMarketData({ histories = {}, currencies = {}, errors = {} } = {}) {
  eodhdGet.mockImplementation(async (endpoint) => {
    const encodedSymbol = endpoint.split('/').pop();
    const symbol = decodeURIComponent(encodedSymbol).replace(/\.FOREX$/, '');
    if (endpoint.includes('/fundamentals/')) return { CurrencyCode: currencies[symbol] || 'EUR' };
    if (errors[symbol]) throw errors[symbol];
    if (Object.prototype.hasOwnProperty.call(histories, symbol)) return histories[symbol];
    return history();
  });
}

describe('portfolio volatility diagnostics', () => {
  beforeEach(() => {
    eodhdGet.mockReset();
  });

  test('normalizes one mixed percentage vector without turning 0.65% into 65%', () => {
    const weights = normalizeWeights([{ weight: 99.35 }, { weight: 0.65 }]);
    expect(weights[0]).toBeCloseTo(0.9935, 8);
    expect(weights[1]).toBeCloseTo(0.0065, 8);
  });

  test('classifies insufficient history using the existing three-price threshold', async () => {
    mockMarketData({ histories: { AAA: history([100, 101]), BBB: history() } });

    await expect(computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' })).rejects.toMatchObject({
      code: VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY,
      details: {
        validSeriesCount: 1,
        missingSeriesCount: 1,
        minimumRequiredPoints: 3,
        minimumActualPoints: 2,
        maximumActualPoints: 2,
        skippedReasonCounts: {
          [VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY]: 1,
        },
      },
    });
  });

  test('distinguishes a clearly identified provider error from insufficient history', async () => {
    const providerError = new Error('Service unavailable');
    providerError.isAxiosError = true;
    providerError.response = { status: 503 };
    mockMarketData({ errors: { AAA: providerError }, histories: { BBB: history() } });

    await expect(computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' })).rejects.toMatchObject({
      code: VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE,
      details: {
        validSeriesCount: 1,
        missingSeriesCount: 1,
        upstreamStatus: 503,
        skippedReasonCounts: {
          [VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE]: 1,
        },
      },
    });
  });

  test('keeps an ambiguous upstream response under the stable data-unavailable code', async () => {
    const ambiguousError = new Error('Request failed');
    ambiguousError.isAxiosError = true;
    ambiguousError.code = 'ERR_BAD_REQUEST';
    ambiguousError.response = { status: 404 };
    mockMarketData({ errors: { AAA: ambiguousError }, histories: { BBB: history() } });

    await expect(computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' })).rejects.toMatchObject({
      code: VOLATILITY_ERROR_CODES.DATA_UNAVAILABLE,
      details: {
        validSeriesCount: 1,
        missingSeriesCount: 1,
        skippedReasonCounts: {
          [VOLATILITY_ERROR_CODES.DATA_UNAVAILABLE]: 1,
        },
      },
    });
  });

  test('reports mixed causes without assigning an arbitrary precedence', async () => {
    const providerError = new Error('Service unavailable');
    providerError.isAxiosError = true;
    providerError.response = { status: 503 };
    mockMarketData({
      errors: { AAA: providerError },
      histories: { BBB: history([100, 101]), CCC: history() },
    });

    await expect(
      computePortfolioVolatility({
        holdings: [...HOLDINGS, { symbol: 'CCC', weight: 25 }],
        baseCurrency: 'EUR',
      })
    ).rejects.toMatchObject({
      code: VOLATILITY_ERROR_CODES.MIXED_DATA_ISSUE,
      details: {
        validSeriesCount: 1,
        missingSeriesCount: 2,
        skippedReasonCounts: {
          [VOLATILITY_ERROR_CODES.PROVIDER_UNAVAILABLE]: 1,
          [VOLATILITY_ERROR_CODES.INSUFFICIENT_HISTORY]: 1,
        },
      },
    });
  });

  test('keeps the existing non-blocking FX fallback', async () => {
    mockMarketData({
      histories: { AAA: history(), BBB: history() },
      currencies: { AAA: 'USD', BBB: 'USD' },
      errors: {
        USDEUR: Object.assign(new Error('Network error'), { code: 'ECONNRESET' }),
        EURUSD: Object.assign(new Error('Network error'), { code: 'ECONNRESET' }),
      },
    });

    const result = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' });

    expect(result.okSymbols).toEqual(['AAA', 'BBB']);
    expect(result.skipped).toEqual([]);
    expect(result.portfolioVolAnnualizedDiag).toEqual(expect.any(Number));
    expect(eodhdGet).toHaveBeenCalledWith('/eod/USDEUR.FOREX', { period: 'd', order: 'a' });
  });

  test('returns a successful result when at least two histories are usable', async () => {
    mockMarketData({ histories: { AAA: history(), BBB: history([200, 199, 202, 205]) } });

    const result = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' });

    expect(result.okSymbols).toEqual(['AAA', 'BBB']);
    expect(result.skipped).toEqual([]);
    expect(result.portfolioVolAnnualizedDiag).toEqual(expect.any(Number));
  });

  test('does not interpret an EODHD share split as an investment loss', async () => {
    const adjustedCloses = [12, 12.12, 12.2412, 12.118788];
    const splitHistory = history(adjustedCloses).map((row, index) => ({
      ...row,
      close: index < 2 ? row.close * 25 : row.close,
      adjusted_close: String(row.close),
    }));
    mockMarketData({ histories: { AAA: splitHistory, BBB: history([100, 100, 100, 100]) } });

    const splitResult = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' });
    mockMarketData({ histories: { AAA: history(adjustedCloses), BBB: history([100, 100, 100, 100]) } });
    const continuousResult = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' });

    // Economic returns are +1%, +1%, -1%; the 25:1 split must not affect volatility.
    expect(splitResult.portfolioVolAnnualizedDiag).toBeCloseTo(Math.sqrt(0.0004 / 3) * Math.sqrt(252) * 0.5, 10);
    expect(splitResult.portfolioVolAnnualizedDiag).toBeCloseTo(continuousResult.portfolioVolAnnualizedDiag, 10);
  });

  test.each([
    [5.088, 508.75, 509.25, 509.49],
    [509.25, 5.095, 5.096, 5.097],
  ])('excludes an ambiguous near-100x adjusted-price discontinuity: %j', async (...closes) => {
    const mixedUnits = history(closes).map((row) => ({ ...row, adjusted_close: row.close }));
    mockMarketData({ histories: { AAA: mixedUnits, BBB: history() } });

    const result = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR', minAssets: 1 });

    expect(result.okSymbols).toEqual(['BBB']);
    expect(result.assetsBySymbol.AAA).toEqual({ weight: 0.5, volAnnualized: null });
    expect(result.skipped).toEqual([
      expect.objectContaining({
        symbol: 'AAA',
        reasonCode: VOLATILITY_ERROR_CODES.INCOHERENT_HISTORY,
        details: expect.objectContaining({ date: '2026-01-02', actualReturns: 3 }),
      }),
    ]);
    // Missing weight is not redistributed to make partial coverage look complete.
    expect(result.portfolioVolAnnualizedDiag).toBeCloseTo(result.assetsBySymbol.BBB.volAnnualized * 0.5, 10);
  });

  test('does not let a discontinuity outside the selected return window invalidate current observations', async () => {
    mockMarketData({ histories: { AAA: history([5.088, 508.75, 509.25, 509.49]), BBB: history() } });

    const result = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR', periodLength: 2 });

    expect(result.okSymbols).toEqual(['AAA', 'BBB']);
    expect(result.skipped).toEqual([]);
  });

  test('reports unavailable volatility rather than zero when the only series has mixed units', async () => {
    mockMarketData({ histories: { AAA: history([5.088, 508.75, 509.25, 509.49]) } });

    await expect(
      computePortfolioVolatility({ holdings: [{ symbol: 'AAA', weight: 100 }], baseCurrency: 'EUR', minAssets: 1 })
    ).rejects.toMatchObject({
      code: VOLATILITY_ERROR_CODES.INCOHERENT_HISTORY,
      details: { validSeriesCount: 0, missingSeriesCount: 1 },
    });
  });

  test('retains a severe price fall outside the ambiguous quote-unit range', async () => {
    mockMarketData({ histories: { AAA: history([100, 5, 5.1, 5.2]), BBB: history() } });

    const result = await computePortfolioVolatility({ holdings: HOLDINGS, baseCurrency: 'EUR' });

    expect(result.okSymbols).toEqual(['AAA', 'BBB']);
    expect(result.skipped).toEqual([]);
    expect(result.assetsBySymbol.AAA.volAnnualized).toBeGreaterThan(1);
  });
});
