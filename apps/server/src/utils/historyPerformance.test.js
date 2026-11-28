jest.mock('./eodhdClient', () => ({
  eodhdGet: jest.fn(),
}));

// Each timezone needs a separate Node process with its own actual Date runtime.
// eslint-disable-next-line security/detect-child-process
const { execFileSync } = require('child_process');
const { eodhdGet } = require('./eodhdClient');
const {
  getPortfolioSeries,
  getPortfolioSnapshotSince,
  resolvePortfolioCreationDate,
  resolveSeriesStartDate,
} = require('./historyPerformance');

describe.each(['UTC', 'Europe/Zurich', 'America/New_York'])('historical date contract in %s', (timezone) => {
  test('uses the same six UTC dates near midnight, including the year boundary', () => {
    const code = `
      const { resolveSeriesStartDate } = require('./src/utils/historyPerformance');
      const ranges = ['1W', '1M', '1A', '3A', '5A', 'YTD'];
      const dates = ['2026-09-21T00:30:00Z', '2026-01-01T00:30:00Z'];
      console.log(JSON.stringify(dates.map(date => ranges.map(range =>
        resolveSeriesStartDate(range, new Date(date), {}, [], 'simulation').toISOString()
      ))));
    `;
    const result = JSON.parse(
      execFileSync(process.execPath, ['-e', code], {
        cwd: process.cwd(),
        env: { ...process.env, TZ: timezone },
        encoding: 'utf8',
      })
    );
    expect(result).toEqual(
      [
        ['2026-09-14', '2026-08-21', '2025-09-21', '2023-09-21', '2021-09-21', '2026-01-01'],
        ['2025-12-25', '2025-12-01', '2025-01-01', '2023-01-01', '2021-01-01', '2026-01-01'],
      ].map((row) => row.map((date) => `${date}T00:00:00.000Z`))
    );
  });
});

describe('historyPerformance real series origin', () => {
  beforeEach(() => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date('2026-07-27T22:00:00.000Z'));
    eodhdGet.mockReset();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  test('uses portfolio createdAt for real mode regardless of the selected display range', () => {
    const createdAt = new Date('2026-07-25T19:47:42.575Z');
    const start = resolveSeriesStartDate('1M', new Date('2026-07-27T22:00:00.000Z'), { createdAt }, [], 'real');

    expect(start).toEqual(createdAt);
  });

  test('prefers portfolio createdAt over an older holding market timestamp', () => {
    const createdAt = new Date('2026-07-25T19:47:42.575Z');
    const resolved = resolvePortfolioCreationDate({ createdAt }, [{ m: { asOf: '2026-07-20T00:00:00.000Z' } }]);

    expect(resolved).toEqual(createdAt);
  });

  test('keeps simulation mode anchored to the requested historical range', () => {
    const now = new Date('2026-07-27T22:00:00.000Z');
    const start = resolveSeriesStartDate('1M', now, { createdAt: '2026-07-25T19:47:42.575Z' }, [], 'simulation');

    expect(start.toISOString()).toBe('2026-06-27T00:00:00.000Z');
  });

  test('reconciles the 1W simulation series with the same seven-day snapshot', async () => {
    const now = new Date();
    const dashboardStart = new Date(now);
    dashboardStart.setDate(dashboardStart.getDate() - 7);
    const startDate = dashboardStart.toISOString().slice(0, 10);
    const doc = {
      createdAt: '2026-07-25T19:47:42.575Z',
      portfolioInput: { amount: 1000, baseCurrency: 'EUR' },
      result: { holdings: [{ symbol: 'TEST.XETRA', weight: 100, m: { ccy: 'EUR' } }] },
    };
    eodhdGet.mockResolvedValue([
      { date: startDate, adjusted_close: 100 },
      { date: '2026-07-27', adjusted_close: 110 },
    ]);

    const series = await getPortfolioSeries({ doc, range: '1W', mode: 'simulation' });
    const snapshot = await getPortfolioSnapshotSince({ doc, startDate });

    expect(series.range).toBe('1W');
    expect(series.points[0]).toEqual({ date: `${startDate}T00:00:00.000Z`, value: 1000 });
    expect(series.points[series.points.length - 1].value).toBe(1100);
    expect(snapshot.snapshot.startDate).toBe(startDate);
    const rowGain = snapshot.snapshot.holdings.reduce(
      (sum, holding) => sum + (snapshot.snapshot.notional_base_used * holding.weight * holding.return_pct) / 100,
      0
    );
    expect(rowGain).toBeCloseTo(series.points[series.points.length - 1].value - series.points[0].value, 8);
  });

  test('returns the creation origin and the first close after a weekend creation', async () => {
    eodhdGet.mockResolvedValue([
      { date: '2026-07-24', adjusted_close: 100 },
      { date: '2026-07-27', adjusted_close: 102 },
    ]);

    const result = await getPortfolioSeries({
      doc: {
        createdAt: new Date('2026-07-25T19:47:42.575Z'),
        portfolioInput: {
          amount: 195000,
          baseCurrency: 'CHF',
        },
        result: {
          holdings: [
            {
              symbol: 'TEST.SW',
              weight: 100,
              m: { asOf: '2026-07-26T20:41:16.481Z' },
            },
          ],
        },
      },
      range: '1M',
      mode: 'real',
    });

    expect(result.points).toEqual([
      {
        date: '2026-07-25T19:47:42.000Z',
        value: 195000,
      },
      {
        date: '2026-07-27T00:00:00.000Z',
        value: 198900,
      },
    ]);
  });
});

describe('historical quote units and measurement windows', () => {
  const now = '2026-09-22T12:00:00.000Z';

  function portfolio(holdings, createdAt = '2026-09-15T00:00:00.000Z') {
    return {
      createdAt,
      portfolioInput: { amount: 1000, baseCurrency: 'GBP' },
      result: { holdings },
    };
  }

  function serveHistory(rowsBySymbol, currencyBySymbol = {}) {
    eodhdGet.mockImplementation(async (path) => {
      const symbol = path.slice(path.lastIndexOf('/') + 1);
      if (path.startsWith('/eod/')) return rowsBySymbol[symbol] || [];
      if (path.startsWith('/v1.1/fundamentals/')) return { CurrencyCode: currencyBySymbol[symbol] };
      throw new Error(`Unexpected provider endpoint: ${path}`);
    });
  }

  beforeEach(() => {
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date(now));
    eodhdGet.mockReset();
  });

  afterEach(() => jest.useRealTimers());

  test.each(['GBX', 'GBp'])('normalizes raw Vodafone %s exactly once and keeps its percentage return', async (unit) => {
    const doc = portfolio([{ symbol: 'VOD.LSE', weight: 100, m: { px: 0.932913, ccy: 'GBP' } }]);
    const before = JSON.parse(JSON.stringify(doc));
    serveHistory(
      {
        'VOD.LSE': [
          { date: '2026-09-15', close: 100, adjusted_close: 93.2913 },
          { date: '2026-09-21', close: 127.9, adjusted_close: 127.9 },
        ],
      },
      { 'VOD.LSE': unit }
    );

    const result = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
    const row = result.snapshot.holdings[0];
    expect(row.price_ccy).toBe('GBP');
    expect(row.close_then).toBeCloseTo(0.932913, 12);
    expect(row.close_now).toBeCloseTo(1.279, 12);
    expect(row.return_pct).toBeCloseTo((127.9 / 93.2913 - 1) * 100, 10);
    expect(row.priceProvenance.then).toEqual({
      rawQuoteUnit: unit,
      normalizedCurrency: 'GBP',
      unitScale: 0.01,
      unitSource: 'eodhd_general',
      field: 'adjusted_close',
      rawValue: 93.2913,
      providerClose: 100,
      providerAdjustedClose: 93.2913,
    });
    for (const mode of ['real', 'simulation']) {
      const series = await getPortfolioSeries({ doc, range: '1W', mode });
      expect(series.coverageWeight).toBe(100);
      expect(series.points[series.points.length - 1].value).toBeCloseTo(result.snapshot.wallet_today_if_bought_then, 2);
      expect(series.dataMethod.priceUnits[0]).toMatchObject({ rawQuoteUnit: unit, unitScale: 0.01 });
    }
    expect(doc).toEqual(before);
  });

  test.each([
    ['IGLS.LSE', 125.1, 126.1],
    ['AGBP.LSE', 4.5195, 4.55],
  ])('keeps authoritative genuine GBP prices unchanged for %s', async (symbol, then, current) => {
    serveHistory(
      {
        [symbol]: [
          { date: '2026-09-15', close: then },
          { date: '2026-09-21', close: current },
        ],
      },
      { [symbol]: 'GBP' }
    );
    const result = await getPortfolioSnapshotSince({
      doc: portfolio([{ symbol, weight: 100, m: { ccy: 'GBP', px: then } }]),
      startDate: '2026-09-15',
    });
    expect(result.snapshot.holdings[0]).toMatchObject({ price_ccy: 'GBP', close_then: then, close_now: current });
    expect(result.snapshot.holdings[0].priceProvenance.now.unitScale).toBe(1);
  });

  test.each([
    [99, 1, 9.4],
    [99.5, 0.5, 9.7],
    [0.99, 0.01, 9.4],
  ])('normalizes the complete %s/%s weight vector without promoting small positions', async (first, second, expectedPct) => {
    serveHistory({
      'CORE.US': [
        { date: '2026-09-15', close: 100 },
        { date: '2026-09-21', close: 110 },
      ],
      'SATELLITE.US': [
        { date: '2026-09-15', close: 100 },
        { date: '2026-09-21', close: 50 },
      ],
    });
    const doc = portfolio([
      { symbol: 'CORE.US', weight: first, m: { ccy: 'USD' } },
      { symbol: 'SATELLITE.US', weight: second, m: { ccy: 'USD' } },
    ]);
    const snapshot = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
    expect(snapshot.snapshot.holdings.map((h) => h.weight)).toEqual([first / (first + second), second / (first + second)]);
    expect(snapshot.snapshot.portfolio_change_pct).toBeCloseTo(expectedPct, 10);
    for (const mode of ['real', 'simulation']) {
      const series = await getPortfolioSeries({ doc, range: '1W', mode });
      expect(series.coverageWeight).toBe(100);
      expect(series.points[series.points.length - 1].value).toBeCloseTo(1000 * (1 + expectedPct / 100), 2);
    }
  });

  test('uses adjusted IMID prices across the real 25:1 split without manufacturing a loss', async () => {
    serveHistory({
      'IMID.LSE': [
        { date: '2026-02-20', close: 303.665, adjusted_close: 12.1466 },
        { date: '2026-02-23', close: 12.15, adjusted_close: 12.15 },
        { date: '2026-09-21', close: 13.375, adjusted_close: 13.375 },
      ],
    });
    const doc = portfolio([{ symbol: 'IMID.LSE', weight: 100, m: { ccy: 'USD' } }], '2026-02-20T00:00:00.000Z');
    const snapshot = await getPortfolioSnapshotSince({ doc, startDate: '2026-02-20' });
    const series = await getPortfolioSeries({ doc, mode: 'real' });
    expect(snapshot.snapshot.holdings[0].close_then).toBe(12.1466);
    expect(snapshot.snapshot.holdings[0].priceProvenance.then.providerClose).toBe(303.665);
    expect(snapshot.snapshot.portfolio_change_pct).toBeCloseTo((13.375 / 12.1466 - 1) * 100, 10);
    expect(series.points[series.points.length - 1].value).toBeCloseTo(snapshot.snapshot.wallet_today_if_bought_then, 2);
    expect(series.coverageWeight).toBe(100);
  });

  test.each(['real', 'simulation'])(
    'excludes an intermediate mixed-unit GBPO bar in %s with original-weight coverage',
    async (mode) => {
      serveHistory(
        {
          'GBPO.LSE': [
            { date: '2026-09-15', close: 5.088, adjusted_close: 5.088 },
            { date: '2026-09-16', close: 508.75, adjusted_close: 508.75 },
            { date: '2026-09-21', close: 5.095, adjusted_close: 5.095 },
          ],
          'IGLS.LSE': [
            { date: '2026-09-15', close: 100 },
            { date: '2026-09-21', close: 110 },
          ],
        },
        { 'GBPO.LSE': 'GBX', 'IGLS.LSE': 'GBP' }
      );
      const doc = portfolio([
        { symbol: 'GBPO.LSE', weight: 40, m: { ccy: 'GBP' } },
        { symbol: 'IGLS.LSE', weight: 60, m: { ccy: 'GBP' } },
      ]);
      const result = await getPortfolioSeries({ doc, range: '1W', mode });
      expect(result.coverageWeight).toBe(60);
      expect(result.missingHoldings).toEqual([
        expect.objectContaining({ symbol: 'GBPO.LSE', weight: 0.4, reasonCode: 'PORTFOLIO_HISTORY_INCOHERENT_PRICE_UNITS' }),
      ]);
      expect(result.points).toEqual([]);
      expect(result.reasonCode).toBe('PORTFOLIO_HISTORY_PARTIAL_COVERAGE');
      expect(result.observedPoints[result.observedPoints.length - 1].contributionBase).toBeCloseTo(60, 10);
      expect(result.observedPoints[result.observedPoints.length - 1].contributionPct).toBeCloseTo(6, 10);
      expect(result.observedPoints.every((point) => point.value === undefined)).toBe(true);
      expect(result.dataMethod.portfolioMetricsComplete).toBe(false);
      const snapshot = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
      expect(snapshot.snapshot.coverage_weight_pct).toBe(60);
      expect(snapshot.snapshot.holdings[0].weight).toBe(0.6);
      expect(snapshot.snapshot.portfolio_change_pct).toBeNull();
      expect(snapshot.snapshot.wallet_today_if_bought_then).toBeNull();
      expect(snapshot.snapshot.cagr_pct).toBeNull();
      expect(snapshot.snapshot.observedContributionPct).toBeCloseTo(6, 10);
      expect(snapshot.snapshot.reasonCode).toBe('PORTFOLIO_HISTORY_PARTIAL_COVERAGE');
      expect(snapshot.snapshot.missing_holdings[0].reasonCode).toBe('PORTFOLIO_HISTORY_INCOHERENT_PRICE_UNITS');
    }
  );

  test('does not report zero return or an unchanged wallet when every history is ambiguous', async () => {
    serveHistory({
      'GBPO.LSE': [
        { date: '2026-09-15', adjusted_close: 5.088 },
        { date: '2026-09-21', adjusted_close: 508.75 },
      ],
    });
    const doc = portfolio([{ symbol: 'GBPO.LSE', weight: 100, m: { ccy: 'GBP' } }]);
    const result = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
    expect(result.snapshot).toMatchObject({
      holdings: [],
      coverage_weight_pct: 0,
      missing_weight_pct: 100,
      portfolio_change_pct: null,
      wallet_today_if_bought_then: null,
      cagr_pct: null,
    });
    const series = await getPortfolioSeries({ doc, mode: 'real' });
    expect(series.points).toEqual([]);
    expect(series.coverageWeight).toBe(0);
    expect(series.missingHoldings[0].reasonCode).toBe('PORTFOLIO_HISTORY_INCOHERENT_PRICE_UNITS');
  });

  test('ignores old discontinuities outside the effective anchor-to-end measurement window', async () => {
    serveHistory(
      {
        'GBPO.LSE': [
          { date: '2025-10-10', close: 5.088, adjusted_close: 5.088 },
          { date: '2025-10-13', close: 508.75, adjusted_close: 508.75 },
          { date: '2026-09-14', close: 529.25, adjusted_close: 529.25 },
          { date: '2026-09-21', close: 529.3, adjusted_close: 529.3 },
        ],
      },
      { 'GBPO.LSE': 'GBX' }
    );
    const doc = portfolio([{ symbol: 'GBPO.LSE', weight: 100, m: { ccy: 'GBP' } }]);
    const result = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
    expect(result.snapshot.holdings[0].close_then).toBeCloseTo(5.2925, 12);
    expect(result.snapshot.holdings[0].close_now).toBeCloseTo(5.293, 12);
    expect(result.snapshot.coverage_weight_pct).toBe(100);
    for (const mode of ['real', 'simulation']) {
      const series = await getPortfolioSeries({ doc, range: '1W', mode });
      expect(series.coverageWeight).toBe(100);
      expect(series.missingHoldings).toEqual([]);
    }
  });

  test.each([{}, 'No fundamentals available', { CurrencyCode: 'USD' }])(
    'fails closed on an unverified London GBP unit (%p)',
    async (general) => {
      eodhdGet.mockImplementation(async (path) =>
        path.startsWith('/eod/')
          ? [
              { date: '2026-09-15', close: 125 },
              { date: '2026-09-21', close: 126 },
            ]
          : general
      );
      const doc = portfolio([{ symbol: 'IGLS.LSE', weight: 100, m: { ccy: 'GBP' } }]);
      const result = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
      expect(result.snapshot.portfolio_change_pct).toBeNull();
      expect(result.snapshot.missing_holdings[0].reasonCode).toBe('PORTFOLIO_HISTORY_QUOTE_UNIT_UNAVAILABLE');
    }
  );

  test('does not mix adjusted and unadjusted bases within the measured window', async () => {
    serveHistory({
      'IMID.LSE': [
        { date: '2026-09-15', close: 303.665, adjusted_close: 12.1466 },
        { date: '2026-09-21', close: 12.15 },
      ],
    });
    const result = await getPortfolioSnapshotSince({
      doc: portfolio([{ symbol: 'IMID.LSE', weight: 100, m: { ccy: 'USD' } }]),
      startDate: '2026-09-15',
    });
    expect(result.snapshot.portfolio_change_pct).toBeNull();
    expect(result.snapshot.missing_holdings[0].reasonCode).toBe('PORTFOLIO_HISTORY_INCONSISTENT_PRICE_BASIS');
  });

  test('retains a genuine 95% crash instead of treating every large loss as a unit error', async () => {
    serveHistory({
      'TEST.XETRA': [
        { date: '2026-09-15', close: 100 },
        { date: '2026-09-21', close: 5 },
      ],
    });
    const doc = portfolio([{ symbol: 'TEST.XETRA', weight: 100, m: { ccy: 'EUR' } }]);
    const snapshot = await getPortfolioSnapshotSince({ doc, startDate: '2026-09-15' });
    expect(snapshot.snapshot.portfolio_change_pct).toBe(-95);
    expect(snapshot.snapshot.wallet_today_if_bought_then).toBeCloseTo(50, 10);
    expect(snapshot.snapshot.coverage_weight_pct).toBe(100);
  });
});
