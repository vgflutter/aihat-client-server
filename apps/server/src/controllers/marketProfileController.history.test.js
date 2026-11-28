jest.mock('../utils/eodhdClient', () => ({
  eodhdGet: jest.fn(),
}));

let eodhdGet;
let getMarketHistory;

function responseMock() {
  return {
    status: jest.fn().mockReturnThis(),
    json: jest.fn().mockReturnThis(),
  };
}

describe('market history quote-unit normalization', () => {
  beforeEach(() => {
    jest.resetModules();
    ({ eodhdGet } = jest.requireMock('../utils/eodhdClient'));
    ({ getMarketHistory } = jest.requireActual('./marketProfileController'));
    jest.useFakeTimers('modern');
    jest.setSystemTime(new Date('2026-09-22T12:00:00.000Z'));
  });

  afterEach(() => jest.useRealTimers());

  async function requestHistory(symbol, rows, currency, query = {}) {
    eodhdGet.mockImplementation(async (path) => {
      if (path.includes('/fundamentals/')) return { CurrencyCode: currency };
      if (path.includes('/eod/')) return rows;
      throw new Error(`Unexpected EODHD path: ${path}`);
    });
    const res = responseMock();
    await getMarketHistory({ query: { symbol, ...query } }, res);
    return { res, body: res.json.mock.calls[0][0] };
  }

  test('converts GBX historical closes to GBP before returning the chart series', async () => {
    eodhdGet.mockImplementation(async (path) => {
      if (path.includes('/fundamentals/')) return { CurrencyCode: 'GBX' };
      if (path.includes('/eod/')) {
        return [
          { date: '2026-07-20', close: 525.6, adjusted_close: 525.6, volume: 10 },
          { date: '2026-07-21', close: 530, adjusted_close: 530, volume: 12 },
        ];
      }
      throw new Error(`Unexpected EODHD path: ${path}`);
    });
    const req = { query: { symbol: 'GBPO.LSE', maxPoints: '600' } };
    const res = responseMock();

    await getMarketHistory(req, res);

    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: 'GBPO.LSE',
        points: [
          expect.objectContaining({ close: 5.256, perfPct: 0, index100: 100 }),
          expect.objectContaining({ close: 5.3 }),
        ],
      })
    );
  });

  test('leaves GBP historical closes unchanged', async () => {
    eodhdGet.mockImplementation(async (path) => {
      if (path.includes('/fundamentals/')) return { CurrencyCode: 'GBP' };
      if (path.includes('/eod/')) return [{ date: '2026-07-21', close: 5.25, adjusted_close: 5.25 }];
      throw new Error(`Unexpected EODHD path: ${path}`);
    });
    const req = { query: { symbol: 'GBPTEST.LSE', maxPoints: '600' } };
    const res = responseMock();

    await getMarketHistory(req, res);

    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({ points: [expect.objectContaining({ close: 5.25 })] }));
  });

  test.each(['GBX', 'GBp'])('preserves Vodafone returns with transparent %s to GBP conversion', async (unit) => {
    const { res, body } = await requestHistory(
      'VOD.LSE',
      [
        { date: '2026-09-15', close: 100, adjusted_close: 93.2913 },
        { date: '2026-09-21', close: 127.9, adjusted_close: 127.9 },
      ],
      unit
    );
    expect(res.status).not.toHaveBeenCalled();
    expect(body.currency).toBe('GBP');
    expect(body.dataMethod).toMatchObject({
      coverage: 100,
      priceBasis: 'adjusted_close',
      priceUnit: { rawQuoteUnit: unit, normalizedCurrency: 'GBP', unitScale: 0.01, unitSource: 'eodhd_general' },
    });
    expect(body.points[0].close).toBeCloseTo(0.932913, 12);
    expect(body.points[1].close).toBeCloseTo(1.279, 12);
    expect(body.points[1].perfPct).toBeCloseTo((127.9 / 93.2913 - 1) * 100, 10);
    expect(body.points[0].priceProvenance).toEqual({
      field: 'adjusted_close',
      rawValue: 93.2913,
      providerClose: 100,
      providerAdjustedClose: 93.2913,
    });
  });

  test('uses adjusted IMID history through the 25:1 split and keeps the original chart anchor', async () => {
    const { body } = await requestHistory(
      'IMID.LSE',
      [
        { date: '2026-02-20', close: 303.665, adjusted_close: 12.1466 },
        { date: '2026-02-23', close: 12.15, adjusted_close: 12.15 },
        { date: '2026-09-21', close: 13.375, adjusted_close: 13.375 },
      ],
      'USD',
      { maxPoints: '2' }
    );
    expect(body.points).toHaveLength(2);
    expect(body.points[0]).toMatchObject({ date: '2026-02-20', close: 12.1466, perfPct: 0 });
    expect(body.points[1].perfPct).toBeCloseTo((13.375 / 12.1466 - 1) * 100, 10);
    expect(body.dataMethod).toMatchObject({ originDate: '2026-02-20', originClose: 12.1466 });
  });

  test.each(['1', '2'])('rejects mixed-unit GBPO before downsampling to %s points', async (maxPoints) => {
    const { res, body } = await requestHistory(
      'GBPO.LSE',
      [
        { date: '2025-10-10', close: 5.088, adjusted_close: 5.088 },
        { date: '2025-10-13', close: 508.75, adjusted_close: 508.75 },
        { date: '2025-10-22', close: 5.095, adjusted_close: 5.095 },
      ],
      'GBX',
      { maxPoints }
    );
    expect(res.status).toHaveBeenCalledWith(502);
    expect(body).toMatchObject({
      error: 'EODHD_HISTORY_FAILED',
      reasonCode: 'PORTFOLIO_HISTORY_INCOHERENT_PRICE_UNITS',
      points: [],
      dataMethod: { coverage: 0 },
    });
  });

  test('does not label unknown London raw units as valid chart prices', async () => {
    const { res, body } = await requestHistory('VOD.LSE', [{ date: '2026-09-21', close: 127.9 }], null);
    expect(res.status).toHaveBeenCalledWith(502);
    expect(body).toMatchObject({
      reasonCode: 'PORTFOLIO_HISTORY_QUOTE_UNIT_UNAVAILABLE',
      points: [],
      dataMethod: { coverage: 0 },
    });
  });

  test('does not silently mix adjusted and unadjusted prices', async () => {
    const { res, body } = await requestHistory(
      'IMID.LSE',
      [
        { date: '2026-02-20', close: 303.665, adjusted_close: 12.1466 },
        { date: '2026-02-23', close: 12.15 },
      ],
      'USD'
    );
    expect(res.status).toHaveBeenCalledWith(502);
    expect(body.reasonCode).toBe('PORTFOLIO_HISTORY_INCONSISTENT_PRICE_BASIS');
  });

  test('retains the full-window return when only the latest chart point is requested', async () => {
    const { body } = await requestHistory(
      'IGLS.LSE',
      [
        { date: '2026-09-15', close: 125.1 },
        { date: '2026-09-16', close: 125.5 },
        { date: '2026-09-21', close: 126.1 },
      ],
      'GBP',
      { maxPoints: '1' }
    );
    expect(body.points).toHaveLength(1);
    expect(body.points[0].close).toBe(126.1);
    expect(body.points[0].perfPct).toBeCloseTo((126.1 / 125.1 - 1) * 100, 10);
    expect(body.dataMethod.priceUnit.unitScale).toBe(1);
    expect(body.dataMethod.originClose).toBe(125.1);
  });

  test('keeps the explicit unadjusted option and discloses its limitations', async () => {
    const { body } = await requestHistory(
      'VOD.LSE',
      [
        { date: '2026-09-15', close: 100, adjusted_close: 93.2913 },
        { date: '2026-09-21', close: 127.9, adjusted_close: 127.9 },
      ],
      'GBX',
      { adj: 'light' }
    );
    expect(body.points[0].close).toBe(1);
    expect(body.points[1].perfPct).toBeCloseTo(27.9, 10);
    expect(body.dataMethod).toMatchObject({ priceBasis: 'close', limitations: [expect.stringContaining('splits')] });
  });

  test('does not suppress a real large price loss that is not a near-100x discontinuity', async () => {
    const { res, body } = await requestHistory(
      'CRASH.US',
      [
        { date: '2026-09-15', close: 100 },
        { date: '2026-09-21', close: 5 },
      ],
      'USD'
    );
    expect(res.status).not.toHaveBeenCalled();
    expect(body.points[1].perfPct).toBe(-95);
  });
});
