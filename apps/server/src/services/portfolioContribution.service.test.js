const { buildContributionAllocation, buildPortfolioContributionPlan } = require('./portfolioContribution.service');

describe('portfolioContribution service', () => {
  test('uses the post-contribution denominator and reaches an exact target when feasible', () => {
    const result = buildContributionAllocation({
      contributionAmount: 10000,
      positions: [
        { isin: 'A', name: 'Global equity', targetWeightPct: 70, currentValue: 76000 },
        { isin: 'B', name: 'Swiss equity', targetWeightPct: 10, currentValue: 9000 },
        { isin: 'C', name: 'Bonds', targetWeightPct: 15, currentValue: 11000 },
        { isin: 'D', name: 'Money market', targetWeightPct: 5, currentValue: 4000 },
      ],
    });

    expect(result.rows.map((row) => row.suggestedAmount)).toEqual([1000, 2000, 5500, 1500]);
    expect(result.rows.map((row) => row.projectedWeightPct)).toEqual([70, 10, 15, 5]);
    expect(result.driftAfterPct).toBe(0);
    expect(result.unallocatedAmount).toBe(0);
  });

  test('does not fund a position that remains overweight after the contribution', () => {
    const result = buildContributionAllocation({
      contributionAmount: 10000,
      positions: [
        { isin: 'A', name: 'Equity', targetWeightPct: 70, currentValue: 80000 },
        { isin: 'B', name: 'Bonds', targetWeightPct: 30, currentValue: 20000 },
      ],
    });

    expect(result.rows[0].suggestedAmount).toBe(0);
    expect(result.rows[0].reason).toBe('already_overweight');
    expect(result.rows[1].suggestedAmount).toBe(10000);
    expect(result.driftAfterPct).toBeLessThan(result.driftBeforePct);
  });

  test('builds current values from quantities, prices and FX without changing target weights', async () => {
    const doc = {
      portfolioInput: { baseCurrency: 'CHF' },
      result: {
        holdings: [
          { isin: 'A', name: 'A', weight: 60, qty: 10 },
          { isin: 'B', name: 'B', weight: 40, calc: { qty: 5 } },
        ],
      },
    };
    const result = await buildPortfolioContributionPlan({
      doc,
      contributionAmount: 100,
      assetsPerformance: {
        asOf: '2026-07-27T10:00:00.000Z',
        items: [
          { isin: 'A', symbol: 'A.SW', now: { px: 10, ccy: 'CHF' } },
          { isin: 'B', symbol: 'B.LSE', now: { px: 10, ccy: 'USD' } },
        ],
      },
      getFxRate: jest.fn(async () => ({ rate: 0.8 })),
    });

    expect(result.baseCurrency).toBe('CHF');
    expect(result.currentPortfolioValue).toBe(140);
    expect(result.rows.map((row) => row.targetWeightPct)).toEqual([60, 40]);
    expect(result.rows.reduce((sum, row) => sum + row.suggestedAmount, 0)).toBe(100);
  });

  test('fails closed when one holding cannot be valued', async () => {
    await expect(
      buildPortfolioContributionPlan({
        doc: {
          portfolioInput: { baseCurrency: 'EUR' },
          result: {
            holdings: [
              { isin: 'A', weight: 50, qty: 2 },
              { isin: 'B', weight: 50, qty: 2 },
            ],
          },
        },
        contributionAmount: 1000,
        assetsPerformance: {
          items: [{ isin: 'A', now: { px: 10, ccy: 'EUR' } }],
        },
        getFxRate: jest.fn(),
      })
    ).rejects.toMatchObject({
      code: 'PORTFOLIO_CONTRIBUTION_DATA_INCOMPLETE',
      missingIsins: ['B'],
    });
  });
});
