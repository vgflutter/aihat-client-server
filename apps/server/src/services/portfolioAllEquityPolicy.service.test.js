const {
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
  getAllEquityAllocationIssue,
  getAllEquityCompatibilityIssues,
  getAllEquityEligibilityIssue,
  getEffectiveMaxEquityPct,
  isAllEquityRiskUsage,
  isUserDirectedAllEquityOverride,
  requiresDefensiveZeroEquity,
} = require('./portfolioAllEquityPolicy.service');

const { validateCreatePortfolioProposal } = require('./portfolioProposalValidation.service');

const ELIGIBLE_PROFILE = {
  profile: {
    code: 'aggressive',
    label: 'aggressive',
  },
  constructionPolicy: {
    limits: {
      maxEquityPct: 100,
    },
  },
};
const ELIGIBLE_INPUT = {
  objective: 'long_term_growth',
  horizonBucket: 'gt_7y',
  riskUsage: 'all_equity',
  incomeNeed: 'none',
};
describe('all-equity portfolio policy', () => {
  test('applies only an acknowledged create/import directive and records the server decision', () => {
    const now = new Date('2026-08-25T12:00:00.000Z');
    const result = applyUserDirectedAllEquityDirective(
      {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
      },
      {
        type: 'user_directed_all_equity',
        acknowledged: true,
      },
      { source: 'create', now }
    );

    expect(result).toMatchObject({
      applied: true,
      issue: null,
      portfolioInput: {
        riskUsage: 'all_equity',
        allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        constructionOverride: {
          version: 1,
          type: 'user_directed_all_equity',
          source: 'create',
          acknowledgedAt: now.toISOString(),
        },
      },
    });
    expect(isUserDirectedAllEquityOverride(result.portfolioInput)).toBe(true);
  });
  test.each([
    [{ type: 'user_directed_all_equity' }, 'PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED'],
    [{ type: 'different', acknowledged: true }, 'PORTFOLIO_ALL_EQUITY_DIRECTIVE_INVALID'],
  ])('rejects an invalid or unacknowledged directive', (directive, expectedCode) => {
    expect(
      applyUserDirectedAllEquityDirective({}, directive, {
        source: 'create',
        now: new Date('2026-08-25T12:00:00.000Z'),
      }).issue
    ).toEqual(expect.objectContaining({ code: expectedCode }));
  });
  test('does not trust an unsigned all_equity value supplied by the client', () => {
    const input = {
      objective: 'capital_preservation',
      horizonBucket: 'lt_12m',
      riskUsage: 'all_equity',
    };
    expect(isUserDirectedAllEquityOverride(input)).toBe(false);
    expect(getAllEquityEligibilityIssue(input, ELIGIBLE_PROFILE)).not.toBeNull();
  });
  test('keeps incompatibilities for audit but lets a trusted user decision override them', () => {
    const { portfolioInput } = applyUserDirectedAllEquityDirective(
      {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        incomeNeed: 'important',
        plannedWithdrawals: [{ amount: 1000, date: '2026-12-01' }],
      },
      { type: 'user_directed_all_equity', acknowledged: true },
      { source: 'import', now: new Date('2026-08-25T12:00:00.000Z') }
    );
    const conservativeProfile = {
      profile: { code: 'conservative', label: 'Prudente' },
      constructionPolicy: { limits: { maxEquityPct: 35 } },
    };

    expect(getAllEquityCompatibilityIssues(portfolioInput, conservativeProfile).map((issue) => issue.code)).toEqual([
      'PORTFOLIO_ALL_EQUITY_PROFILE_INCOMPATIBLE',
      'PORTFOLIO_ALL_EQUITY_OBJECTIVE_INCOMPATIBLE',
      'PORTFOLIO_ALL_EQUITY_HORIZON_INCOMPATIBLE',
      'PORTFOLIO_ALL_EQUITY_WITHDRAWALS_INCOMPATIBLE',
      'PORTFOLIO_ALL_EQUITY_INCOME_INCOMPATIBLE',
    ]);
    expect(getAllEquityEligibilityIssue(portfolioInput, conservativeProfile)).toBeNull();
  });
  test('uses an all-equity construction envelope with governed equity themes without changing profile identity', () => {
    const sourceProfile = {
      profile: { code: 'conservative', label: 'Prudente' },
      constructionPolicy: {
        limits: { maxEquityPct: 35, maxCommoditiesPct: 5, maxSingleAssetPct: 20 },
        budgets: { singleStocks: 10, satellites: 15, tilts: 10 },
      },
    };
    const { portfolioInput } = applyUserDirectedAllEquityDirective(
      {},
      { type: 'user_directed_all_equity', acknowledged: true },
      { source: 'create', now: new Date('2026-08-25T12:00:00.000Z') }
    );
    const effectiveProfile = applyUserDirectedAllEquityToRiskProfile(sourceProfile, portfolioInput);

    expect(effectiveProfile.profile).toEqual(sourceProfile.profile);
    expect(effectiveProfile.constructionPolicy.limits).toMatchObject({
      maxEquityPct: 100,
      maxCommoditiesPct: 0,
      maxSingleAssetPct: 20,
    });
    expect(effectiveProfile.constructionPolicy.budgets).toMatchObject({
      singleStocks: 0,
      satellites: 30,
      tilts: 25,
      highRiskBonds: 0,
      crypto: 0,
    });
    expect(sourceProfile.constructionPolicy.limits.maxEquityPct).toBe(35);
  });
  test('recognizes only the explicit all_equity risk usage', () => {
    expect(isAllEquityRiskUsage(ELIGIBLE_INPUT)).toBe(true);
    expect(
      isAllEquityRiskUsage({
        riskUsage: 'profile_consistent',
      })
    ).toBe(false);
    expect(isAllEquityRiskUsage({})).toBe(false);
  });
  test('accepts the explicit eligible combination', () => {
    expect(getAllEquityEligibilityIssue(ELIGIBLE_INPUT, ELIGIBLE_PROFILE)).toBeNull();
  });
  test.each([
    [
      'non-aggressive profile',
      ELIGIBLE_INPUT,
      {
        profile: {
          code: 'dynamic',
          label: 'dynamic',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 80,
          },
        },
      },
      'PORTFOLIO_ALL_EQUITY_PROFILE_INCOMPATIBLE',
    ],
    [
      'legacy 95% aggressive limit',
      ELIGIBLE_INPUT,
      {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 95,
          },
        },
      },
      'PORTFOLIO_ALL_EQUITY_PROFILE_INCOMPATIBLE',
    ],
    [
      'short horizon',
      { ...ELIGIBLE_INPUT, horizonBucket: '3_7y' },
      ELIGIBLE_PROFILE,
      'PORTFOLIO_ALL_EQUITY_HORIZON_INCOMPATIBLE',
    ],
    [
      'planned withdrawal',
      {
        ...ELIGIBLE_INPUT,
        plannedWithdrawals: [
          {
            amount: 10000,
            date: '2028-01-01',
          },
        ],
      },
      ELIGIBLE_PROFILE,
      'PORTFOLIO_ALL_EQUITY_WITHDRAWALS_INCOMPATIBLE',
    ],
    [
      'income need',
      { ...ELIGIBLE_INPUT, incomeNeed: 'important' },
      ELIGIBLE_PROFILE,
      'PORTFOLIO_ALL_EQUITY_INCOME_INCOMPATIBLE',
    ],
    [
      'incompatible objective',
      { ...ELIGIBLE_INPUT, objective: 'moderate_growth' },
      ELIGIBLE_PROFILE,
      'PORTFOLIO_ALL_EQUITY_OBJECTIVE_INCOMPATIBLE',
    ],
  ])('rejects %s', (_label, portfolioInput, riskProfileResult, expectedCode) => {
    expect(getAllEquityEligibilityIssue(portfolioInput, riskProfileResult)).toEqual(
      expect.objectContaining({
        code: expectedCode,
      })
    );
  });
  test('requires an exact 100/0/0/0 allocation', () => {
    expect(
      getAllEquityAllocationIssue(
        {
          equities: 100,
          bonds: 0,
          commodities: 0,
          cash: 0,
        },
        ELIGIBLE_INPUT
      )
    ).toBeNull();
    expect(
      getAllEquityAllocationIssue(
        {
          equities: 95,
          bonds: 0,
          commodities: 0,
          cash: 5,
        },
        ELIGIBLE_INPUT
      )
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_ALL_EQUITY_ALLOCATION_REQUIRED',
      })
    );
  });
  test('keeps the profile ceiling for every existing mode', () => {
    expect(getEffectiveMaxEquityPct(ELIGIBLE_INPUT, ELIGIBLE_PROFILE)).toBe(100);

    for (const riskUsage of ['auto', 'profile_consistent', 'more_defensive', undefined]) {
      expect(getEffectiveMaxEquityPct({ ...ELIGIBLE_INPUT, riskUsage }, ELIGIBLE_PROFILE)).toBe(100);
    }
  });
  test.each([
    ['cash parking', { objective: 'cash_parking' }],
    ['capital preservation', { objective: 'capital_preservation' }],
    ['legacy capital-protection objective', { objective: 'capital_protection' }],
    ['capital-protection risk usage', { riskUsage: 'capital_protection' }],
    ['horizon below twelve months', { horizonBucket: 'lt_12m' }],
    ['manual zero-equity allocation', { allocation: { equities: 0, bonds: 45, commodities: 0, cash: 55 } }],
  ])('sets the effective equity ceiling to zero for %s', (_label, override) => {
    expect(getEffectiveMaxEquityPct({ ...ELIGIBLE_INPUT, ...override }, ELIGIBLE_PROFILE)).toBe(0);
  });
  test.each([
    ['cash parking', { objective: 'cash_parking' }, true],
    ['capital preservation', { objective: 'capital_preservation' }, true],
    ['horizon below twelve months', { horizonBucket: 'lt_12m' }, true],
    ['manual zero-equity allocation', { allocation: { equities: 0, bonds: 80, commodities: 0, cash: 20 } }, false],
  ])('classifies %s correctly as a defensive-context zero-equity case', (_label, override, expected) => {
    expect(requiresDefensiveZeroEquity({ ...ELIGIBLE_INPUT, ...override })).toBe(expected);
  });
  test('does not affect every existing risk usage', () => {
    for (const riskUsage of ['auto', 'profile_consistent', 'more_defensive', 'capital_protection', undefined]) {
      expect(getAllEquityEligibilityIssue({ ...ELIGIBLE_INPUT, riskUsage }, ELIGIBLE_PROFILE)).toBeNull();
      expect(
        getAllEquityAllocationIssue(
          {
            equities: 60,
            bonds: 35,
            commodities: 0,
            cash: 5,
          },
          { ...ELIGIBLE_INPUT, riskUsage }
        )
      ).toBeNull();
    }
  });
  test('accepts a diversified exact all-equity proposal and rejects a 95/5 proposal', () => {
    const candidates = [
      {
        i: 'IE00B6R52259',
        k: 'ETF_EQ',
        l: 'Global core 1',
        cap: 25,
      },
      {
        i: 'IE00B4L5Y983',
        k: 'ETF_EQ',
        l: 'Global core 2',
        cap: 25,
      },
      {
        i: 'IE00BKM4GZ66',
        k: 'ETF_EQ',
        l: 'Emerging core',
        cap: 25,
      },
      {
        i: 'IE00BP3QZB59',
        k: 'ETF_EQ',
        l: 'Global factor',
        cap: 25,
      },
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money market',
        cap: 25,
      },
    ];

    const buildProposal = (weights, allocation) => ({
      summary_en: 'Summary',
      strategy_en: 'Strategy',
      asset_allocation: allocation,
      holdings: weights.map(([isin, weight]) => ({
        isin,
        name: candidates.find((candidate) => candidate.i === isin).l,
        weight,
      })),
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    });

    const context = {
      candidateUniverse: {
        candidates,
        aggregateBudgets: {},
      },
      riskProfileResult: {
        ...ELIGIBLE_PROFILE,
        constructionPolicy: {
          limits: {
            ...ELIGIBLE_PROFILE.constructionPolicy.limits,
            maxSingleAssetPct: 25,
            maxCommoditiesPct: 15,
            minLiquidityPct: 0,
          },
        },
      },
      portfolioInput: { ...ELIGIBLE_INPUT, amount: 100000 },
      enforceHoldingCount: false,
    };
    expect(
      validateCreatePortfolioProposal(
        buildProposal(
          candidates.slice(0, 4).map((candidate) => [candidate.i, 25]),
          {
            equities: 100,
            bonds: 0,
            commodities: 0,
            cash: 0,
          }
        ),
        context
      )
    ).toBeNull();
    expect(
      validateCreatePortfolioProposal(
        buildProposal(
          [
            [candidates[0].i, 25],
            [candidates[1].i, 25],
            [candidates[2].i, 25],
            [candidates[3].i, 20],
            [candidates[4].i, 5],
          ],
          {
            equities: 95,
            bonds: 0,
            commodities: 0,
            cash: 5,
          }
        ),
        context
      )
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_ALL_EQUITY_ALLOCATION_REQUIRED',
      })
    );
    expect(
      validateCreatePortfolioProposal(
        buildProposal(
          candidates.slice(0, 4).map((candidate) => [candidate.i, 25]),
          {
            equities: 100,
            bonds: 0,
            commodities: 0,
            cash: 0,
          }
        ),
        { ...context, portfolioInput: { ...context.portfolioInput, riskUsage: 'profile_consistent' } }
      )
    ).toBeNull();
  });
});
