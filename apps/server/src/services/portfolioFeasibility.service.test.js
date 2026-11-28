const { evaluateProfileConsistency, findPortfolioFeasibility } = require('./portfolioFeasibility.service');

function universe(
  candidates,
  aggregateBudgets = {
    singleStocks: 0,
    satellites: 0,
    tilts: 0,
    highRiskBonds: 0,
  },
  metadata = {}
) {
  return {
    candidates,
    aggregateBudgets,
    ...metadata,
  };
}

describe('portfolio feasibility', () => {
  test('requires an exact 100% equity witness for eligible all_equity input', () => {
    const result = findPortfolioFeasibility({
      candidateUniverse: universe([
        {
          i: 'EQ1',
          k: 'ETF_EQ',
          mw: 1,
          cap: 25,
        },
        {
          i: 'EQ2',
          k: 'ETF_EQ',
          mw: 1,
          cap: 25,
        },
        {
          i: 'EQ3',
          k: 'ETF_EQ',
          mw: 1,
          cap: 25,
        },
        {
          i: 'EQ4',
          k: 'ETF_EQ',
          mw: 1,
          cap: 25,
        },
        {
          i: 'BOND',
          k: 'ETF_BD',
          mw: 1,
          cap: 40,
        },
        {
          i: 'CASH',
          k: 'ETF_MM',
          mw: 1,
          cap: 40,
        },
      ]),
      portfolioInput: {
        amount: 100000,
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'all_equity',
        incomeNeed: 'none',
      },
      riskProfileResult: {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 100,
            minLiquidityPct: 0,
          },
        },
      },
    });
    expect(result.feasible).toBe(true);
    expect(result.witness.allocation).toEqual({
      equities: 100,
      bonds: 0,
      commodities: 0,
      cash: 0,
    });
  });
  test.each([
    [
      'dynamic profile',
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
    ],
    [
      'legacy aggressive cap',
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
    ],
  ])('rejects all_equity feasibility for %s', (_label, riskProfileResult) => {
    const result = findPortfolioFeasibility({
      candidateUniverse: universe([
        {
          i: 'EQ1',
          k: 'ETF_EQ',
          mw: 1,
          cap: 50,
        },
        {
          i: 'EQ2',
          k: 'ETF_EQ',
          mw: 1,
          cap: 50,
        },
      ]),
      portfolioInput: {
        amount: 100000,
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'all_equity',
      },
      riskProfileResult,
    });
    expect(result.feasible).toBe(false);
    expect(result.reason).toBe('PORTFOLIO_ALL_EQUITY_PROFILE_INCOMPATIBLE');
  });
  test('finds three holdings for CHF 5000 with caps 40/40/35', () => {
    const result = findPortfolioFeasibility({
      candidateUniverse: universe([
        {
          i: 'CASH',
          k: 'ETF_MM',
          mw: 1,
          cap: 40,
        },
        {
          i: 'GOV',
          k: 'ETF_BD',
          mw: 1,
          cap: 40,
        },
        {
          i: 'ULTRA',
          k: 'ETF_BD',
          mw: 1,
          cap: 35,
        },
      ]),
      portfolioInput: {
        amount: 5000,
      },
      riskProfileResult: {
        profile: {
          code: 'conservative',
          label: 'conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            minLiquidityPct: 5,
          },
        },
      },
    });
    expect(result).toEqual(
      expect.objectContaining({
        feasible: true,
        minHoldings: 3,
        maxHoldings: 5,
      })
    );
    expect(result.witness.holdings).toHaveLength(3);
  });
  test('aggregate budget violations make a universe infeasible', () => {
    const result = findPortfolioFeasibility({
      candidateUniverse: universe(
        [
          {
            i: 'Q',
            k: 'ETF_EQ',
            mw: 1,
            cap: 20,
            budgetGroup: 'tilts',
          },
          {
            i: 'V',
            k: 'ETF_EQ',
            mw: 1,
            cap: 20,
            budgetGroup: 'tilts',
          },
        ],
        {
          tilts: 15,
        }
      ),
      portfolioInput: {
        amount: 5000,
      },
      riskProfileResult: {
        profile: {
          code: 'balanced',
          label: 'balanced',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
          },
        },
      },
    });
    expect(result.feasible).toBe(false);
  });
  test('profile-consistent feasibility treats the investor profile as a ceiling', () => {
    const candidateUniverse = universe([
      {
        i: 'B1',
        k: 'ETF_BD',
        mw: 1,
        cap: 40,
      },
      {
        i: 'B2',
        k: 'ETF_BD',
        mw: 1,
        cap: 40,
      },
      {
        i: 'CASH',
        k: 'ETF_MM',
        mw: 1,
        cap: 40,
      },
    ]);
    const riskProfileResult = {
      profile: {
        code: 'aggressive',
        label: 'aggressive',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 95,
        },
      },
    };
    expect(
      findPortfolioFeasibility({
        candidateUniverse,
        portfolioInput: {
          amount: 5000,
          riskUsage: 'profile_consistent',
        },
        riskProfileResult,
      }).feasible
    ).toBe(true);
    expect(
      findPortfolioFeasibility({
        candidateUniverse,
        portfolioInput: {
          amount: 5000,
          allocation: {
            equities: 100,
          },
        },
        riskProfileResult,
      }).feasible
    ).toBe(true);
  });
  test.each([
    ['capital preservation', { objective: 'capital_preservation' }],
    ['cash parking', { objective: 'cash_parking' }],
    ['horizon below twelve months', { horizonBucket: 'lt_12m' }],
    ['a shorter uncertain scenario', { objective: 'mixed_or_unsure', horizonBucket: '1_3y' }],
  ])('allows profile_consistent to move downward for %s without changing the investor profile', (_label, context) => {
    const result = evaluateProfileConsistency(
      { equities: 0, bonds: 80, commodities: 0, cash: 20 },
      { riskUsage: 'profile_consistent', ...context },
      {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: {
          guardrail: { code: 'none' },
          limits: { maxEquityPct: 100 },
        },
      }
    );

    expect(result).toEqual(
      expect.objectContaining({
        respected: true,
        riskDistance: 2,
        downwardRiskAdjustment: true,
      })
    );
  });
  test('treats a manual lower-risk allocation as a valid ceiling-respecting choice', () => {
    const result = evaluateProfileConsistency(
      { equities: 0, bonds: 80, commodities: 0, cash: 20 },
      {
        riskUsage: 'profile_consistent',
        allocation: { equities: 0, bonds: 80, commodities: 0, cash: 20 },
      },
      {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: {
          guardrail: { code: 'none' },
          limits: { maxEquityPct: 100 },
        },
      }
    );

    expect(result).toEqual(
      expect.objectContaining({
        respected: true,
        riskDistance: 2,
        downwardRiskAdjustment: true,
      })
    );
  });
  test('still rejects a portfolio that is two risk ranks above the investor profile', () => {
    const result = evaluateProfileConsistency(
      { equities: 80, bonds: 10, commodities: 10, cash: 0 },
      { riskUsage: 'profile_consistent' },
      {
        profile: { code: 'conservative', label: 'conservative' },
        constructionPolicy: { limits: { maxEquityPct: 100 } },
      }
    );

    expect(result).toEqual(
      expect.objectContaining({
        respected: false,
        riskDistance: 2,
        downwardRiskAdjustment: false,
      })
    );
  });
  test('requires the selected architecture in the mathematical witness', () => {
    const riskProfileResult = {
      profile: {
        code: 'conservative',
        label: 'conservative',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 35,
          minLiquidityPct: 5,
        },
      },
    };
    const candidates = [
      {
        i: 'GLOBAL',
        k: 'ETF_EQ',
        cat: 'EQ_ALL_WORLD_CORE',
        mw: 1,
        cap: 35,
      },
      {
        i: 'BOND',
        k: 'ETF_BD',
        cat: 'BD_GOV_CORE',
        mw: 1,
        cap: 40,
      },
      {
        i: 'CASH',
        k: 'ETF_MM',
        cat: 'CASH_MMF_CORE',
        mw: 1,
        cap: 40,
      },
    ];
    const result = findPortfolioFeasibility({
      candidateUniverse: universe(candidates, undefined, {
        architecture: 'global_core',
      }),
      portfolioInput: {
        amount: 5000,
      },
      riskProfileResult,
    });
    expect(result.feasible).toBe(true);
    expect(result.witness.holdings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'GLOBAL',
          category: 'EQ_ALL_WORLD_CORE',
        }),
      ])
    );
    const missingCoreResult = findPortfolioFeasibility({
      candidateUniverse: universe(
        [
          {
            i: 'DEVELOPED',
            k: 'ETF_EQ',
            cat: 'EQ_DEV_WORLD_CORE',
            mw: 1,
            cap: 35,
          },
          ...candidates.slice(1),
        ],
        undefined,
        {
          architecture: 'global_core',
        }
      ),
      portfolioInput: {
        amount: 5000,
      },
      riskProfileResult,
    });
    expect(missingCoreResult.feasible).toBe(false);
  });
  test('finds the real conservative modular-core shape without exhausting the search limit', () => {
    const irrelevantBonds = Array.from(
      {
        length: 30,
      },
      (_, index) => ({
        i: `BOND_${index + 1}`,
        k: 'ETF_BD',
        cat: `BD_OPT_${index + 1}`,
        mw: 1,
        cap: 40,
      })
    );
    const result = findPortfolioFeasibility({
      candidateUniverse: universe(
        [
          {
            i: 'GAMING',
            k: 'ETF_EQ',
            cat: 'EQ_THEME_SAT',
            mw: 1,
            cap: 5,
            budgetGroup: 'satellites',
          },
          {
            i: 'CASH',
            k: 'ETF_MM',
            cat: 'CASH_MMF_CORE',
            mw: 1,
            cap: 70,
            budgetGroup: 'moneyMarketCore',
          },
          ...irrelevantBonds,
          {
            i: 'EM',
            k: 'ETF_EQ',
            cat: 'EQ_EM_CORE',
            mw: 1,
            cap: 25,
          },
          {
            i: 'DEVELOPED',
            k: 'ETF_EQ',
            cat: 'EQ_DEV_WORLD_CORE',
            mw: 1,
            cap: 35,
          },
        ],
        {
          moneyMarketCore: 70,
          satellites: 5,
          singleStocks: 0,
          tilts: 10,
          highRiskBonds: 5,
        },
        {
          architecture: 'modular_core',
        }
      ),
      portfolioInput: {
        amount: 100000,
        allocation: {
          equities: 100,
        },
        horizonBucket: 'gt_7y',
        riskUsage: 'auto',
        note: 'gaming',
      },
      riskProfileResult: {
        profile: {
          code: 'conservative',
          label: 'conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            maxCommoditiesPct: 5,
            minLiquidityPct: 5,
          },
        },
      },
      maxIterations: 5000,
    });
    expect(result).toEqual(
      expect.objectContaining({
        feasible: true,
        minHoldings: 3,
      })
    );
    expect(result.iterations).toBeLessThan(5000);
    expect(result.witness.allocation.equities).toBeLessThanOrEqual(35);
    expect(result.witness.allocation.cash).toBe(65);
    expect(result.witness.holdings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'DEVELOPED',
          category: 'EQ_DEV_WORLD_CORE',
        }),
        expect.objectContaining({
          isin: 'EM',
          category: 'EQ_EM_CORE',
        }),
        expect.objectContaining({
          isin: 'CASH',
          category: 'CASH_MMF_CORE',
        }),
      ])
    );
  });
});
