const {
  convertCurrentPortfolioPerformanceBase,
  buildPortfolioAssetsPerformance,
} = require('./portfolioPerformance.service');

describe('convertCurrentPortfolioPerformanceBase', () => {
  test('converts every monetary wallet value while preserving return and coverage', async () => {
    const getFxRate = jest.fn(async () => ({ rate: 0.8 }));
    const performance = {
      base: 'USD',
      wallet: {
        budgetBase: 1000,
        thenBase: 950,
        nowBase: 1045,
        retPctBase: 10,
        coverageWeight: 85,
        cashRoundingBase: 50,
      },
      dataMethod: { baseCurrency: 'USD', coverage: 85 },
      items: [{ isin: 'A', thenBase: 950, nowBase: 1045, retPctBase: 10 }],
    };

    const result = await convertCurrentPortfolioPerformanceBase({
      performance,
      targetBase: 'CHF',
      getFxRate,
    });

    expect(getFxRate).toHaveBeenCalledWith('USD', 'CHF', {});
    expect(result).toEqual({
      base: 'CHF',
      wallet: {
        budgetBase: 800,
        thenBase: 760,
        nowBase: 836,
        retPctBase: 10,
        coverageWeight: 85,
        cashRoundingBase: 40,
      },
      dataMethod: { baseCurrency: 'CHF', coverage: 85 },
      items: [{ isin: 'A', thenBase: 760, nowBase: 836, retPctBase: 10 }],
    });
  });

  test('does not request FX when the portfolio already uses the target currency', async () => {
    const getFxRate = jest.fn();
    const performance = { base: 'EUR', wallet: { nowBase: 100 } };

    const result = await convertCurrentPortfolioPerformanceBase({
      performance,
      targetBase: 'EUR',
      getFxRate,
    });

    expect(result).toBe(performance);
    expect(getFxRate).not.toHaveBeenCalled();
  });
});

describe('actual position values in performance/assets', () => {
  const makeDoc = () => ({
    portfolioInput: { amount: 1000, baseCurrency: 'EUR' },
    result: {
      holdings: [
        {
          isin: 'A',
          symbol: 'A.US',
          weight: 50,
          qty: 5,
          m: { px: 100, ccy: 'USD', asOf: '2026-08-30' },
          calc: { targetBase: 500, cashLeftInstr: 10 },
        },
        {
          isin: 'B',
          symbol: 'B.US',
          weight: 50,
          qty: 10,
          m: { px: 50, ccy: 'USD', asOf: '2026-08-30' },
          calc: { targetBase: 500, cashLeftInstr: 10 },
        },
      ],
    },
  });
  const options = () => ({
    doc: makeDoc(),
    resolvePortfolioAssetMap: jest.fn(),
    symbolToSnapshot: jest.fn(async (symbol) => ({ px: symbol === 'A.US' ? 110 : 40, ccy: 'USD' })),
    fxRateToBase: jest.fn(async () => 0.9),
  });

  test('keeps different current values for equal target weights and includes residual cash and FX', async () => {
    const input = options();
    const result = await buildPortfolioAssetsPerformance(input);
    expect(result.items.map((item) => item.valuation.nowBase)).toEqual([504, 369]);
    expect(result.items.map((item) => item.valuation.thenBase)).toEqual([500, 500]);
    expect(input.symbolToSnapshot).toHaveBeenCalledTimes(2);
    expect(result.items.reduce((sum, item) => sum + item.valuation.nowBase, 0)).toBe(873);
  });

  test('converts each valuation to the requested display base without converting local price returns', async () => {
    const result = await buildPortfolioAssetsPerformance({
      ...options(),
      targetBase: 'CHF',
      getFxRate: async () => ({ rate: 0.8 }),
    });
    expect(result.base).toBe('CHF');
    expect(result.items[0].valuation).toMatchObject({ base: 'CHF', thenBase: 400 });
    expect(result.items[0].valuation.nowBase).toBeCloseTo(403.2, 8);
    expect(result.items[0].retPctLocal).toBeCloseTo(10);
    expect(result.items[0].now.ccy).toBe('USD');
  });

  test('does not invent position amounts when a quote or a reliable baseline is missing', async () => {
    const input = options();
    input.doc.result.holdings[0].m.ex = 'BANK_DOCUMENT';
    input.symbolToSnapshot = async (symbol) => (symbol === 'B.US' ? null : { px: 110, ccy: 'USD' });
    const result = await buildPortfolioAssetsPerformance(input);
    expect(result.items.every((item) => item.valuation === null)).toBe(true);
  });

  test.each([undefined, null, '', '  '])(
    'preserves legacy quote rows when the portfolio currency is missing (%p)',
    async (baseCurrency) => {
      const input = options();
      input.doc.portfolioInput.baseCurrency = baseCurrency;
      const getFxRate = jest.fn();
      const result = await buildPortfolioAssetsPerformance({ ...input, targetBase: 'CHF', getFxRate });

      expect(result.base).toBeNull();
      expect(result.items).toHaveLength(2);
      expect(result.items[0]).toMatchObject({
        isin: 'A',
        symbol: 'A.US',
        then: { px: 100, ccy: 'USD' },
        now: { px: 110, ccy: 'USD' },
        valuation: null,
      });
      expect(result.items[0].retPctLocal).toBeCloseTo(10);
      expect(result.items.every((item) => item.valuation === null)).toBe(true);
      expect(result.warnings).toEqual(['Position values unavailable: missing portfolioInput.baseCurrency.']);
      expect(result.dataMethod).toMatchObject({ baseCurrency: null, fxIncluded: false, coverage: 0 });
      expect(input.symbolToSnapshot).toHaveBeenCalledTimes(2);
      expect(input.fxRateToBase).not.toHaveBeenCalled();
      expect(getFxRate).not.toHaveBeenCalled();
    }
  );
});
