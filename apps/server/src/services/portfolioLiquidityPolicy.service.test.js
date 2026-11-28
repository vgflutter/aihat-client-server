const {
  applyPortfolioLiquidityPolicyToRiskProfile,
  resolvePortfolioLiquidityPolicy,
} = require('./portfolioLiquidityPolicy.service');

describe('portfolio liquidity policy', () => {
  test.each([
    ['growth', 'gt_7y', 'auto'],
    ['moderate_growth', '3_7y', 'profile_consistent'],
    ['income', '1_3y', 'more_defensive'],
  ])('does not add strategic cash for %s without a specific liquidity need', (objective, horizonBucket, riskUsage) => {
    expect(
      resolvePortfolioLiquidityPolicy({
        objective,
        horizonBucket,
        riskUsage,
      })
    ).toMatchObject({
      strategicCashAllowed: false,
      minLiquidityPct: 0,
      maxLiquidityPct: 0,
      reason: 'none',
    });
  });
  test('honours an explicit manual money-market allocation exactly', () => {
    expect(
      resolvePortfolioLiquidityPolicy({
        allocation: {
          equities: 40,
          bonds: 50,
          commodities: 0,
          cash: 10,
        },
      })
    ).toMatchObject({
      strategicCashRequired: true,
      minLiquidityPct: 10,
      maxLiquidityPct: 10,
      reason: 'manual_allocation',
    });
  });
  test('requires a meaningful monetary sleeve for cash parking', () => {
    expect(
      resolvePortfolioLiquidityPolicy({
        objective: 'cash_parking',
      })
    ).toMatchObject({
      strategicCashRequired: true,
      minLiquidityPct: 70,
      maxLiquidityPct: 100,
      reason: 'cash_parking',
    });
  });
  test('allows monetary instruments for capital protection without imposing a profile floor', () => {
    expect(
      resolvePortfolioLiquidityPolicy({
        riskUsage: 'capital_protection',
      })
    ).toMatchObject({
      strategicCashAllowed: true,
      strategicCashRequired: false,
      minLiquidityPct: 0,
      reason: 'capital_protection',
    });
  });
  test('sizes a certain withdrawal sleeve against investable capital', () => {
    expect(
      resolvePortfolioLiquidityPolicy(
        {
          amount: 30000,
          plannedWithdrawals: [
            {
              amount: 8000,
              date: '2026-12',
              probability: 'certain',
            },
          ],
        },
        {
          now: new Date('2026-08-12T00:00:00.000Z'),
        }
      )
    ).toMatchObject({
      strategicCashRequired: true,
      minLiquidityPct: 27,
      reason: 'planned_withdrawal',
    });
  });
  test('does not reserve strategic cash today for a withdrawal more than twelve months away', () => {
    expect(
      resolvePortfolioLiquidityPolicy(
        {
          amount: 30000,
          plannedWithdrawals: [
            {
              amount: 8000,
              date: '2028-12',
              probability: 'certain',
            },
          ],
        },
        {
          now: new Date('2026-08-12T00:00:00.000Z'),
        }
      )
    ).toMatchObject({
      strategicCashRequired: false,
      minLiquidityPct: 0,
      reason: 'none',
    });
  });
  test('near-term withdrawals take priority over a generic short-horizon allowance', () => {
    expect(
      resolvePortfolioLiquidityPolicy(
        {
          amount: 30000,
          horizonBucket: 'lt_12m',
          riskUsage: 'capital_protection',
          plannedWithdrawals: [
            {
              amount: 8000,
              date: '2026-12',
              probability: 'probable',
            },
          ],
        },
        {
          now: new Date('2026-08-12T00:00:00.000Z'),
        }
      )
    ).toMatchObject({
      strategicCashRequired: true,
      minLiquidityPct: 27,
      reason: 'planned_withdrawal',
    });
  });
  test('near-term withdrawals take priority over a smaller manual cash preference', () => {
    expect(
      resolvePortfolioLiquidityPolicy(
        {
          amount: 30000,
          allocation: {
            equities: 40,
            bonds: 50,
            commodities: 5,
            cash: 5,
          },
          plannedWithdrawals: [
            {
              amount: 8000,
              date: '2026-12',
              probability: 'certain',
            },
          ],
        },
        {
          now: new Date('2026-08-12T00:00:00.000Z'),
        }
      )
    ).toMatchObject({
      strategicCashRequired: true,
      minLiquidityPct: 27,
      reason: 'planned_withdrawal',
    });
  });
  test('a trusted all-equity decision removes strategic cash even from an otherwise defensive request', () => {
    expect(
      resolvePortfolioLiquidityPolicy(
        {
          amount: 30000,
          objective: 'cash_parking',
          horizonBucket: 'lt_12m',
          allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
          plannedWithdrawals: [{ amount: 8000, date: '2026-12', probability: 'certain' }],
          constructionOverride: {
            version: 1,
            type: 'user_directed_all_equity',
            source: 'create',
            acknowledgedAt: '2026-08-25T12:00:00.000Z',
          },
        },
        { now: new Date('2026-08-25T12:00:00.000Z') }
      )
    ).toMatchObject({
      strategicCashAllowed: false,
      strategicCashRequired: false,
      minLiquidityPct: 0,
      maxLiquidityPct: 0,
      reason: 'none',
    });
  });
  test('overrides legacy stored profile cash floors without mutating the source profile', () => {
    const stored = {
      profile: {
        code: 'very_conservative',
        label: 'very_conservative',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 20,
          minLiquidityPct: 10,
        },
      },
    };
    const effective = applyPortfolioLiquidityPolicyToRiskProfile(stored, {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      riskUsage: 'auto',
    });
    expect(effective.constructionPolicy.limits).not.toHaveProperty('minLiquidityPct');
    expect(effective.liquidityPolicy.minLiquidityPct).toBe(0);
    expect(stored.constructionPolicy.limits.minLiquidityPct).toBe(10);
  });
});
