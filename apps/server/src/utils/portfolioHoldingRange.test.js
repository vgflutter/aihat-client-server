const { getEffectivePortfolioHoldingRangeForInput, getPortfolioHoldingRangeForInput } = require('./portfolioHoldingRange');

describe('portfolio holding range', () => {
  test.each([
    [1999, 3, 'very_small'],
    [2000, 4, 'small'],
    [5000, 5, 'compact'],
    [15000, 7, 'standard'],
    [50000, 10, 'large'],
  ])('uses the amount-based desired maximum for amount %s', (amount, max, mode) => {
    expect(
      getPortfolioHoldingRangeForInput({
        amount,
      })
    ).toEqual(
      expect.objectContaining({
        min: 1,
        max,
        schemaLabel: `1..${max}`,
        mode,
      })
    );
  });
  test('uses the minimum proven by feasibility without deriving it from a uniform cap', () => {
    expect(
      getEffectivePortfolioHoldingRangeForInput(
        {
          amount: 18000,
        },
        {
          feasibleMinHoldings: 3,
          riskProfileResult: {
            constructionPolicy: {
              limits: {
                maxSingleAssetPct: 15,
              },
            },
          },
        }
      )
    ).toEqual(
      expect.objectContaining({
        baseMin: 1,
        baseMax: 7,
        min: 3,
        max: 7,
        schemaLabel: '3..7',
        adjustedForFeasibility: true,
      })
    );
  });
  test('does not let the legacy maxSingleAssetPct force the holdings count', () => {
    const input = {
      amount: 5000,
      objective: 'capital_preservation',
      horizonBucket: 'lt_12m',
    };
    const withLegacy15 = getEffectivePortfolioHoldingRangeForInput(input, {
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 15,
          },
        },
      },
    });
    const withLegacy20 = getEffectivePortfolioHoldingRangeForInput(input, {
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 20,
          },
        },
      },
    });
    expect(withLegacy15).toEqual(withLegacy20);
    expect(withLegacy15).toEqual(
      expect.objectContaining({
        min: 1,
        max: 5,
        schemaLabel: '1..5',
      })
    );
  });
});
