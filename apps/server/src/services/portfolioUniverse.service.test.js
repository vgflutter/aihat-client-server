jest.mock('../utils/portfolioOperationalPricing', () => ({
  resolveUniverseEodPriceMap: jest.fn(async (isins) => {
    return new Map(
      isins.map((isin, index) => [
        isin,
        {
          symbol: `SYM${index + 1}`,
          price: 100,
          currency: 'CHF',
        },
      ])
    );
  }),
  getEodFxRate: jest.fn(async () => ({
    rate: 1,
  })),
}));

const { getExecutableUniverseForPrompt } = require('./portfolioUniverse.service');

const { resolveUniverseEodPriceMap } = require('../utils/portfolioOperationalPricing');

function baseArgs(maxSingleAssetPct) {
  return {
    app: {
      locals: {
        db: {},
        executableUniverseCache: new Map(),
      },
    },
    universe: [
      {
        i: 'IE00B4L5Y983',
        k: 'ETF_BD',
        l: 'Bond ETF',
      },
    ],
    baseCurrency: 'CHF',
    amount: 50000,
    portfolioInput: {
      amount: 50000,
      baseCurrency: 'CHF',
    },
    riskProfileResult: {
      constructionPolicy: {
        limits: {
          maxSingleAssetPct,
        },
      },
    },
    traceId: 'pf-universe-test',
    contextLabel: 'generate',
    logger: {
      info: jest.fn(),
    },
  };
}

function loggedStats(args) {
  const logCall = args.logger.info.mock.calls.find((call) => String(call[0]).includes('executable-universe'));
  return JSON.parse(logCall[2]);
}

describe('getExecutableUniverseForPrompt logging', () => {
  test('does not derive the effective holding range from maxSingleAssetPct 15', async () => {
    const args = baseArgs(15);
    await getExecutableUniverseForPrompt(args);
    expect(loggedStats(args)).toEqual(
      expect.objectContaining({
        holdingRange: '1..10',
        baseHoldingRange: '1..10',
        effectiveHoldingRange: '1..10',
        preShapingCandidateCount: 1,
      })
    );
  });
  test('does not derive the effective holding range from maxSingleAssetPct 20', async () => {
    const args = baseArgs(20);
    await getExecutableUniverseForPrompt(args);
    expect(loggedStats(args)).toEqual(
      expect.objectContaining({
        holdingRange: '1..10',
        baseHoldingRange: '1..10',
        effectiveHoldingRange: '1..10',
      })
    );
  });
});
describe('getExecutableUniverseForPrompt transient market-data failures', () => {
  beforeEach(() => {
    resolveUniverseEodPriceMap.mockClear();
  });
  afterEach(() => {
    resolveUniverseEodPriceMap.mockImplementation(async (isins) => {
      return new Map(
        isins.map((isin, index) => [
          isin,
          {
            symbol: `SYM${index + 1}`,
            price: 100,
            currency: 'CHF',
          },
        ])
      );
    });
  });
  test('returns a controlled 503 when no candidate can be priced', async () => {
    resolveUniverseEodPriceMap.mockResolvedValueOnce(new Map());
    const result = await getExecutableUniverseForPrompt(baseArgs(20));
    expect(result).toEqual(
      expect.objectContaining({
        universe: [],
        error: {
          status: 503,
          payload: expect.objectContaining({
            error: 'PORTFOLIO_MARKET_DATA_UNAVAILABLE',
            pricedCount: 0,
          }),
        },
      })
    );
  });
  test('does not cache an empty pricing result, so a retry resolves market data again', async () => {
    const args = baseArgs(20);
    resolveUniverseEodPriceMap.mockResolvedValueOnce(new Map()).mockResolvedValueOnce(
      new Map([
        [
          'IE00B4L5Y983',
          {
            symbol: 'RECOVERED',
            price: 100,
            currency: 'CHF',
          },
        ],
      ])
    );
    const first = await getExecutableUniverseForPrompt(args);
    const second = await getExecutableUniverseForPrompt(args);
    expect(first.error?.payload?.error).toBe('PORTFOLIO_MARKET_DATA_UNAVAILABLE');
    expect(second.error).toBeUndefined();
    expect(second.universe).toEqual([
      expect.objectContaining({
        i: 'IE00B4L5Y983',
        p: 100,
      }),
    ]);
    expect(resolveUniverseEodPriceMap).toHaveBeenCalledTimes(2);
  });
});
describe('getExecutableUniverseForPrompt risk compatibility', () => {
  function riskUniverseArgs(risk) {
    const coreRows = Array.from(
      {
        length: 6,
      },
      (_, index) => ({
        i: `IE00B4L5Y98${index + 1}`,
        k: 'ETF_BD',
        l: `Core bond ${index + 1}`,
        x: 2,
      })
    );
    return {
      ...baseArgs(20),
      universe: [
        ...coreRows,
        {
          i: 'US0000000001',
          k: 'STOCK',
          l: 'Single stock',
          x: 4,
        },
        {
          i: 'IE00B4L5Y999',
          k: 'ETF_EQ',
          l: 'High risk equity',
          x: 5,
        },
      ],
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'CHF',
        risk,
      },
    };
  }

  test('keeps the conservative filter set unchanged', async () => {
    const result = await getExecutableUniverseForPrompt(riskUniverseArgs('conservative'));
    expect(result.universe).toHaveLength(6);
    expect(result.universe.every((row) => row.k === 'ETF_BD' && row.x === 2)).toBe(true);
  });
  test('keeps the balanced filter set unchanged', async () => {
    const result = await getExecutableUniverseForPrompt(riskUniverseArgs('balanced'));
    expect(result.universe).toHaveLength(7);
    expect(result.universe.some((row) => row.k === 'STOCK')).toBe(true);
    expect(result.universe.some((row) => row.x === 5)).toBe(false);
  });
});
