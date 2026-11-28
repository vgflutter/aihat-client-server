const {
  applyConcentrationPolicyToCandidates,
  classifyCandidate,
  evaluatePortfolioConcentrationConstraints,
  resolveAggregateBudgets,
  resolveConcentrationProfile,
} = require('./portfolioConcentrationPolicy.service');

const { CORE_BUDGETS } = require('../config/portfolioConcentrationPolicy');
const {
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
} = require('./portfolioAllEquityPolicy.service');

const ZERO_EXPECTED_BUDGETS = Object.freeze({
  singleStocks: 0,
  satellites: 0,
  tilts: 0,
  highRiskBonds: 0,
  crypto: 0,
  longGovernmentBondTilts: 0,
  inflationLinkedBondTilts: 0,
});
const BOND_TILT_PROFILE_BUDGETS = Object.freeze({
  very_conservative: {
    longGovernmentBondTilts: 0,
    inflationLinkedBondTilts: 5,
  },
  conservative: {
    longGovernmentBondTilts: 5,
    inflationLinkedBondTilts: 10,
  },
  balanced: {
    longGovernmentBondTilts: 10,
    inflationLinkedBondTilts: 15,
  },
  dynamic: {
    longGovernmentBondTilts: 15,
    inflationLinkedBondTilts: 20,
  },
  aggressive: {
    longGovernmentBondTilts: 15,
    inflationLinkedBondTilts: 20,
  },
});

function candidate(i, cat, overrides = {}) {
  return {
    i,
    k: 'ETF_EQ',
    ac: 'equity',
    cat,
    risk: 'medium',
    x: 3,
    mw: 1,
    ...overrides,
  };
}

describe('portfolio concentration policy', () => {
  test('caps retained emerging-core exceptions at 5% aggregate inside a global-core architecture', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [candidate('EM_ONE', 'EQ_EM_CORE'), candidate('EM_TWO', 'EQ_EM_CORE')],
      flow: 'import_improved',
      architecture: 'global_core',
      riskProfileResult: {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: { limits: { maxEquityPct: 100 } },
      },
      portfolioInput: {},
      existingHoldings: [
        { isin: 'EM_ONE', categoryId: 'EQ_EM_CORE', weightPct: 20 },
        { isin: 'EM_TWO', categoryId: 'EQ_EM_CORE', weightPct: 10 },
      ],
    });

    expect(result.aggregateBudgets.globalCoreEmergingTilt).toBe(5);
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ i: 'EM_ONE', cap: 5, budgetGroup: 'globalCoreEmergingTilt' }),
        expect.objectContaining({ i: 'EM_TWO', cap: 5, budgetGroup: 'globalCoreEmergingTilt' }),
      ])
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'EM_ONE', weight: 3 },
          { isin: 'EM_TWO', weight: 2 },
        ],
        candidateUniverse: result,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'EM_ONE', weight: 4 },
          { isin: 'EM_TWO', weight: 2 },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: expect.objectContaining({ budgetGroup: 'globalCoreEmergingTilt', weight: 6, budget: 5 }),
      })
    );
  });

  test('keeps the existing modular-core EM cap and does not add the global-core tilt budget', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [candidate('EM', 'EQ_EM_CORE')],
      flow: 'import_improved',
      architecture: 'modular_core',
      riskProfileResult: {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: { limits: { maxEquityPct: 100 } },
      },
      portfolioInput: {},
      existingHoldings: [{ isin: 'EM', categoryId: 'EQ_EM_CORE', weightPct: 25 }],
    });

    expect(result.candidates).toEqual([expect.objectContaining({ i: 'EM', cap: 25 })]);
    expect(result.candidates[0]).not.toHaveProperty('budgetGroup');
    expect(result.aggregateBudgets).not.toHaveProperty('globalCoreEmergingTilt');
  });

  test('grandfathers global-core EM overlap during rebalance while blocking new additions to the over-budget group', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('EM_EXISTING_ONE', 'EQ_EM_CORE'),
        candidate('EM_EXISTING_TWO', 'EQ_EM_CORE'),
        candidate('EM_NEW', 'EQ_EM_CORE'),
      ],
      flow: 'rebalance_suggest',
      architecture: 'global_core',
      riskProfileResult: {
        profile: { code: 'balanced', label: 'balanced' },
        constructionPolicy: { limits: { maxEquityPct: 60 } },
      },
      portfolioInput: {},
      existingHoldings: [
        { isin: 'EM_EXISTING_ONE', categoryId: 'EQ_EM_CORE', weightPct: 8 },
        { isin: 'EM_EXISTING_TWO', categoryId: 'EQ_EM_CORE', weightPct: 7 },
      ],
    });

    expect(result.aggregateBudgets.globalCoreEmergingTilt).toBe(15);
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ i: 'EM_EXISTING_ONE', cap: 8 }),
        expect.objectContaining({ i: 'EM_EXISTING_TWO', cap: 7 }),
      ])
    );
    expect(result.candidates.map((row) => row.i)).not.toContain('EM_NEW');
    expect(result.policiesByIsin.EM_NEW).toEqual(
      expect.objectContaining({
        architectureBudgetGroup: 'globalCoreEmergingTilt',
        budgetMode: 'grandfathered_existing',
        allowNewGroupPositions: false,
        effectiveCapPct: 0,
      })
    );
  });

  test('keeps up to three thematic ETFs in a user-directed all-equity portfolio', () => {
    const { portfolioInput } = applyUserDirectedAllEquityDirective(
      {
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        preferenceTags: ['defense_aerospace', 'cybersecurity', 'artificial_intelligence'],
      },
      { type: 'user_directed_all_equity', acknowledged: true },
      { source: 'create', now: new Date('2026-08-31T12:00:00.000Z') }
    );
    const effectiveRiskProfile = applyUserDirectedAllEquityToRiskProfile(
      {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: {
          limits: { maxEquityPct: 100, maxCommoditiesPct: 0 },
          budgets: {
            singleStocks: 20,
            satellites: 20,
            tilts: 25,
            highRiskBonds: 20,
            crypto: 5,
            longGovernmentBondTilts: 15,
            inflationLinkedBondTilts: 20,
          },
        },
      },
      portfolioInput
    );
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('DEFENCE', 'EQ_SECTOR_SAT'),
        candidate('CYBERSECURITY', 'EQ_THEME_SAT'),
        candidate('ARTIFICIAL_INTELLIGENCE', 'EQ_THEME_SAT'),
        candidate('DEFENCE_ALTERNATIVE', 'EQ_SECTOR_SAT'),
      ],
      flow: 'create',
      riskProfileResult: effectiveRiskProfile,
      portfolioInput,
    });

    expect(result.aggregateBudgets.satellites).toBe(30);
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ i: 'DEFENCE', cap: 10, budgetGroup: 'satellites' }),
        expect.objectContaining({ i: 'CYBERSECURITY', cap: 10, budgetGroup: 'satellites' }),
        expect.objectContaining({ i: 'ARTIFICIAL_INTELLIGENCE', cap: 10, budgetGroup: 'satellites' }),
      ])
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'DEFENCE', weight: 10 },
          { isin: 'CYBERSECURITY', weight: 10 },
          { isin: 'ARTIFICIAL_INTELLIGENCE', weight: 10 },
        ],
        candidateUniverse: result,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'DEFENCE', weight: 8 },
          { isin: 'CYBERSECURITY', weight: 8 },
          { isin: 'ARTIFICIAL_INTELLIGENCE', weight: 8 },
          { isin: 'DEFENCE_ALTERNATIVE', weight: 7 },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: { budgetGroup: 'satellites', weight: 31, budget: 30 },
      })
    );
  });

  test('resolves the five-level profile without promoting ambiguous legacy data', () => {
    expect(
      resolveConcentrationProfile({
        profile: {
          code: 'dynamic',
          label: 'dynamic',
        },
      })
    ).toEqual({
      code: 'dynamic',
      source: 'profileCode',
      fallback: false,
    });
    expect(resolveConcentrationProfile({}).code).toBe('very_conservative');
    expect(resolveConcentrationProfile({ constructionPolicy: { limits: { maxEquityPct: 35 } } }).code).toBe(
      'very_conservative'
    );
    expect(
      resolveConcentrationProfile({
        profile: {
          code: 'conservative',
          label: 'conservative',
        },
      }).code
    ).toBe('conservative');
    expect(resolveConcentrationProfile({}).code).toBe('very_conservative');
    expect(
      resolveConcentrationProfile({
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
          },
        },
      })
    ).toEqual({ code: 'aggressive', source: 'profileCode', fallback: false });
    expect(
      resolveConcentrationProfile({
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
      })
    ).toEqual({ code: 'aggressive', source: 'profileCode', fallback: false });
  });
  test('always classifies MinVol and Quality as tilts', () => {
    expect(classifyCandidate(candidate('MINVOL', 'EQ_FACTOR_MINVOL_TILT'))).toEqual(
      expect.objectContaining({
        constructionClass: 'equity_minvol_tilt',
      })
    );
    expect(classifyCandidate(candidate('QUALITY', 'EQ_FACTOR_QUALITY_TILT'))).toEqual(
      expect.objectContaining({
        constructionClass: 'equity_quality_tilt',
      })
    );
  });
  test('distinguishes standalone cores from partial developed and bond building blocks', () => {
    expect(classifyCandidate(candidate('ALL_WORLD', 'EQ_ALL_WORLD_CORE'))).toEqual(
      expect.objectContaining({
        constructionClass: 'all_world_equity_core',
      })
    );
    expect(classifyCandidate(candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE'))).toEqual(
      expect.objectContaining({
        constructionClass: 'developed_equity_core',
      })
    );
    expect(
      classifyCandidate(
        candidate('GLOBAL_AGG', 'BD_GLOBAL_AGG_CORE', {
          k: 'ETF_BD',
          ac: 'bonds',
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'global_aggregate_bond_core',
      })
    );
    expect(
      classifyCandidate(
        candidate('GOV', 'BD_GOV_CORE', {
          k: 'ETF_BD',
          ac: 'bonds',
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'broad_bond_core',
      })
    );
    expect(
      classifyCandidate(
        candidate('LONG_GOV', 'BD_GOV_LONG_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'long_government_bond_tilt',
        classificationStatus: 'confirmed',
      })
    );
    expect(
      classifyCandidate(
        candidate('INFLATION', 'BD_INFLATION_LINKED_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'inflation_linked_bond_tilt',
        classificationStatus: 'confirmed',
      })
    );
  });
  test('keeps optional regional exposures in the tilt budget when modular core is already defined by developed and emerging', () => {
    expect(
      classifyCandidate(candidate('USA', 'EQ_US_BROAD_OPT'), {
        architecture: 'modular_core',
      })
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'regional_optional_tilt',
        classificationStatus: 'confirmed',
      })
    );
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE'),
        candidate('EMERGING', 'EQ_EM_CORE'),
        candidate('USA', 'EQ_US_BROAD_OPT'),
      ],
      flow: 'create',
      riskProfileResult: {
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
      portfolioInput: {
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
      architecture: 'modular_core',
    });
    expect(result.candidates.find((row) => row.i === 'USA')).toEqual(
      expect.objectContaining({
        cap: 20,
        budgetGroup: 'tilts',
      })
    );
    expect(result.aggregateBudgets.tilts).toBe(25);
  });
  test('allows 70 percent only for standalone cores while partial cores retain lower caps', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('ALL_WORLD', 'EQ_ALL_WORLD_CORE'),
        candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE'),
        candidate('GLOBAL_AGG', 'BD_GLOBAL_AGG_CORE', {
          k: 'ETF_BD',
          ac: 'bonds',
        }),
        candidate('GOV', 'BD_GOV_CORE', {
          k: 'ETF_BD',
          ac: 'bonds',
        }),
        candidate('CASH', 'CASH_MMF_CORE', {
          k: 'ETF_MM',
          ac: 'cash',
        }),
        candidate('SHORT_GOV', 'BD_GOV_SHORT_CORE', {
          k: 'ETF_BD',
          ac: 'bonds',
        }),
      ],
      flow: 'create',
      riskProfileResult: {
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
      portfolioInput: {},
      architecture: 'global_core',
    });
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          i: 'ALL_WORLD',
          cap: 95,
        }),
        expect.objectContaining({
          i: 'DEVELOPED',
          cap: 50,
        }),
        expect.objectContaining({
          i: 'GLOBAL_AGG',
          cap: 70,
        }),
        expect.objectContaining({
          i: 'GOV',
          cap: 40,
        }),
        expect.objectContaining({
          i: 'CASH',
          cap: 70,
        }),
        expect.objectContaining({
          i: 'SHORT_GOV',
          cap: 70,
        }),
      ])
    );
    expect(result.aggregateBudgets).toEqual(expect.objectContaining(CORE_BUDGETS));
    expect(result.candidates.find((row) => row.i === 'ALL_WORLD')).toEqual(
      expect.objectContaining({
        budgetGroup: 'allWorldEquityCore',
      })
    );
  });
  test('does not let equivalent standalone core alternatives multiply their shared capacity', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [candidate('ALL_WORLD_A', 'EQ_ALL_WORLD_CORE'), candidate('ALL_WORLD_B', 'EQ_ALL_WORLD_CORE')],
      flow: 'create',
      riskProfileResult: {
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
      portfolioInput: {},
      architecture: 'global_core',
    });
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'ALL_WORLD_A',
            weight: 40,
          },
          {
            isin: 'ALL_WORLD_B',
            weight: 30,
          },
        ],
        candidateUniverse: result,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'ALL_WORLD_A',
            weight: 55,
          },
          {
            isin: 'ALL_WORLD_B',
            weight: 46,
          },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: {
          budgetGroup: 'allWorldEquityCore',
          weight: 101,
          budget: 100,
        },
      })
    );
  });
  test('uses prudent unknown fallbacks and excludes unknown high-risk equity', () => {
    expect(
      classifyCandidate(
        candidate('LOW', '', {
          risk: 'low',
          x: 2,
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: 'unknown_equity_low_medium',
        classificationStatus: 'fallback',
      })
    );
    expect(
      classifyCandidate(
        candidate('HIGH', '', {
          risk: 'high',
          x: 5,
        })
      )
    ).toEqual(
      expect.objectContaining({
        constructionClass: null,
        classificationStatus: 'excluded',
      })
    );
  });
  test('applies deterministic defensive context overrides', () => {
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: 'dynamic',
            label: 'dynamic',
          },
        },
        portfolioInput: {
          riskUsage: 'more_defensive',
        },
      }).budgets
    ).toEqual({
      ...CORE_BUDGETS,
      singleStocks: 0,
      satellites: 0,
      tilts: 10,
      highRiskBonds: 0,
      crypto: 0,
      longGovernmentBondTilts: 0,
      inflationLinkedBondTilts: 10,
    });
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
        },
        portfolioInput: {
          horizonBucket: 'lt_12m',
        },
      }).budgets
    ).toEqual({ ...CORE_BUDGETS, ...ZERO_EXPECTED_BUDGETS });
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
        },
        portfolioInput: {
          objective: 'capital_preservation',
        },
      }).budgets
    ).toEqual({ ...CORE_BUDGETS, ...ZERO_EXPECTED_BUDGETS });
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
        },
        portfolioInput: {
          plannedWithdrawals: [
            {
              amount: 1000,
              date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
              probability: 'certain',
            },
          ],
        },
      }).budgets
    ).toEqual({
      ...CORE_BUDGETS,
      singleStocks: 0,
      satellites: 0,
      tilts: 5,
      highRiskBonds: 0,
      crypto: 0,
      longGovernmentBondTilts: 0,
      inflationLinkedBondTilts: 5,
    });

    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
        },
        portfolioInput: {
          plannedWithdrawals: [
            {
              amount: 1000,
              date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
              probability: 'possible',
            },
          ],
        },
      }).budgets
    ).toEqual({
      ...CORE_BUDGETS,
      singleStocks: 20,
      satellites: 20,
      tilts: 25,
      highRiskBonds: 20,
      crypto: 5,
      ...BOND_TILT_PROFILE_BUDGETS.aggressive,
    });
  });

  test('uses the complete canonical construction budgets without recalculating them from the profile', () => {
    const constructionBudgets = {
      singleStocks: 5,
      satellites: 5,
      tilts: 10,
      highRiskBonds: 5,
      crypto: 0,
      longGovernmentBondTilts: 5,
      inflationLinkedBondTilts: 10,
    };
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'aggressive' },
          constructionPolicy: { budgets: constructionBudgets },
        },
        portfolioInput: {},
      }).budgets
    ).toEqual({ ...CORE_BUDGETS, ...constructionBudgets });
  });
  test.each([
    [
      'very_conservative',
      {
        singleStocks: 0,
        satellites: 0,
        tilts: 5,
        highRiskBonds: 0,
        crypto: 0,
      },
    ],
    [
      'conservative',
      {
        singleStocks: 0,
        satellites: 5,
        tilts: 10,
        highRiskBonds: 5,
        crypto: 0,
      },
    ],
    [
      'balanced',
      {
        singleStocks: 10,
        satellites: 10,
        tilts: 15,
        highRiskBonds: 10,
        crypto: 0,
      },
    ],
    [
      'dynamic',
      {
        singleStocks: 15,
        satellites: 15,
        tilts: 20,
        highRiskBonds: 15,
        crypto: 3,
      },
    ],
    [
      'aggressive',
      {
        singleStocks: 20,
        satellites: 20,
        tilts: 25,
        highRiskBonds: 20,
        crypto: 5,
      },
    ],
  ])('resolves the %s aggregate budgets', (profileCode, expectedBudgets) => {
    expect(
      resolveAggregateBudgets({
        riskProfileResult: {
          profile: {
            code: profileCode,
            label: profileCode,
          },
        },
        portfolioInput: {},
      }).budgets
    ).toEqual({ ...CORE_BUDGETS, ...expectedBudgets, ...BOND_TILT_PROFILE_BUDGETS[profileCode] });
  });
  test('applies explicit individual and aggregate caps to long-duration and inflation-linked bond tilts', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('LONG_A', 'BD_GOV_LONG_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
          risk: 'high',
          x: 4,
        }),
        candidate('LONG_B', 'BD_GOV_LONG_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
          risk: 'high',
          x: 4,
        }),
        candidate('INFLATION_A', 'BD_INFLATION_LINKED_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
          risk: 'medium',
          x: 2,
        }),
        candidate('INFLATION_B', 'BD_INFLATION_LINKED_TILT', {
          k: 'ETF_BD',
          ac: 'bonds',
          risk: 'medium',
          x: 2,
        }),
      ],
      flow: 'create',
      riskProfileResult: {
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
      portfolioInput: {
        horizonBucket: 'gt_7y',
      },
    });
    expect(result.candidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          i: 'LONG_A',
          cap: 10,
          budgetGroup: 'longGovernmentBondTilts',
        }),
        expect.objectContaining({
          i: 'INFLATION_A',
          cap: 15,
          budgetGroup: 'inflationLinkedBondTilts',
        }),
      ])
    );
    expect(result.aggregateBudgets).toEqual(
      expect.objectContaining({
        longGovernmentBondTilts: 15,
        inflationLinkedBondTilts: 20,
      })
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'LONG_A',
            weight: 8,
          },
          {
            isin: 'LONG_B',
            weight: 8,
          },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: {
          budgetGroup: 'longGovernmentBondTilts',
          weight: 16,
          budget: 15,
        },
      })
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'INFLATION_A',
            weight: 10,
          },
          {
            isin: 'INFLATION_B',
            weight: 10,
          },
        ],
        candidateUniverse: result,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'INFLATION_A',
            weight: 11,
          },
          {
            isin: 'INFLATION_B',
            weight: 10,
          },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: {
          budgetGroup: 'inflationLinkedBondTilts',
          weight: 21,
          budget: 20,
        },
      })
    );
  });
  test.each([
    ['very_conservative', 0],
    ['conservative', 0],
    ['balanced', 0],
    ['dynamic', 3],
    ['aggressive', 5],
  ])('applies the %s crypto suitability ceiling', (profileCode, expectedCap) => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('BTC', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
          rank: 1,
        }),
        candidate('ETH', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
          rank: 2,
        }),
      ],
      flow: 'create',
      riskProfileResult: {
        profile: {
          code: profileCode,
          label: profileCode,
        },
        constructionPolicy: {
          limits: {
            maxCommoditiesPct: 15,
          },
        },
      },
      portfolioInput: {
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
    });
    expect(result.aggregateBudgets.crypto).toBe(expectedCap);
    expect(result.candidates).toHaveLength(expectedCap > 0 ? 2 : 0);
    result.candidates.forEach((row) => {
      expect(row).toEqual(
        expect.objectContaining({
          cap: expectedCap,
          budgetGroup: 'crypto',
        })
      );
    });
  });
  test('enforces the crypto budget across multiple ETC holdings', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('BTC', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
        }),
        candidate('ETH', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
        }),
      ],
      flow: 'create',
      riskProfileResult: {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxCommoditiesPct: 15,
          },
        },
      },
      portfolioInput: {
        horizonBucket: 'gt_7y',
      },
    });
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'BTC',
            weight: 3,
          },
          {
            isin: 'ETH',
            weight: 3,
          },
        ],
        candidateUniverse: result,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: {
          budgetGroup: 'crypto',
          weight: 6,
          budget: 5,
        },
      })
    );
  });
  test.each(['create', 'portfolio_import', 'rebalance_suggest', 'rebalance_adapt'])(
    'uses the same crypto policy in %s',
    (flow) => {
      const result = applyConcentrationPolicyToCandidates({
        candidates: [
          candidate('BTC', 'ALT_CRYPTO_ETP_SAT', {
            k: 'ETC',
            ac: 'alternatives',
            risk: 'high',
            x: 5,
          }),
        ],
        flow,
        riskProfileResult: {
          profile: {
            code: 'dynamic',
            label: 'dynamic',
          },
          constructionPolicy: {
            limits: {
              maxCommoditiesPct: 10,
            },
          },
        },
        portfolioInput: {
          horizonBucket: 'gt_7y',
          riskUsage: 'profile_consistent',
        },
      });
      expect(result.candidates).toEqual([
        expect.objectContaining({
          i: 'BTC',
          cap: 3,
          budgetGroup: 'crypto',
          k: 'ETC',
          cat: 'ALT_CRYPTO_ETP_SAT',
        }),
      ]);
    }
  );
  test('does not grandfather crypto above the profile ceiling during rebalance', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('BTC', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
        }),
      ],
      flow: 'rebalance_suggest',
      riskProfileResult: {
        profile: {
          code: 'dynamic',
          label: 'dynamic',
        },
        constructionPolicy: {
          limits: {
            maxCommoditiesPct: 10,
          },
        },
      },
      portfolioInput: {
        horizonBucket: 'gt_7y',
      },
      existingHoldings: [
        {
          isin: 'BTC',
          weightPct: 9,
        },
      ],
    });
    expect(result.aggregateBudgets.crypto).toBe(3);
    expect(result.candidates).toEqual([
      expect.objectContaining({
        i: 'BTC',
        cap: 3,
        budgetGroup: 'crypto',
      }),
    ]);
  });
  test('removes existing crypto from rebalance for an unauthorized profile', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('BTC', 'ALT_CRYPTO_ETP_SAT', {
          k: 'ETC',
          ac: 'alternatives',
          risk: 'high',
          x: 5,
        }),
      ],
      flow: 'rebalance_suggest',
      riskProfileResult: {
        profile: {
          code: 'balanced',
          label: 'balanced',
        },
        constructionPolicy: {
          limits: {
            maxCommoditiesPct: 8,
          },
        },
      },
      portfolioInput: {
        horizonBucket: 'gt_7y',
      },
      existingHoldings: [
        {
          isin: 'BTC',
          weightPct: 4,
        },
      ],
    });
    expect(result.candidates).toHaveLength(0);
    expect(result.excluded).toEqual([
      expect.objectContaining({
        isin: 'BTC',
        reason: 'policy_cap_zero',
      }),
    ]);
  });
  test('excludes raw mw 20.004 above cap 20 but accepts exact 20', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('TOO_EXPENSIVE', 'EQ_FACTOR_QUALITY_TILT', {
          mwRaw: 20.004,
        }),
        candidate('EXACT', 'EQ_FACTOR_QUALITY_TILT', {
          mwRaw: 20,
        }),
      ],
      flow: 'create',
      riskProfileResult: {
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
      portfolioInput: {},
      architecture: 'global_core',
    });
    expect(result.candidates.map((row) => row.i)).toEqual(['EXACT']);
    expect(result.candidates[0]).toEqual(
      expect.objectContaining({
        mw: 20,
        cap: 20,
        budgetGroup: 'tilts',
      })
    );
    expect(result.excluded[0]).toEqual(
      expect.objectContaining({
        isin: 'TOO_EXPENSIVE',
        reason: 'mw_exceeds_policy_cap',
      })
    );
    expect(result.policiesByIsin.EXACT).toEqual(
      expect.objectContaining({
        constructionClass: 'equity_quality_tilt',
        budgetGroup: 'tilts',
        policyCapPct: 20,
        effectiveCapPct: 20,
        capMode: 'strict_new_position',
        policyBudgetPct: 20,
        effectiveBudgetPct: 20,
        budgetMode: 'strict',
        allowNewGroupPositions: true,
        minimumWeightRawPct: 20,
        minimumWeightIntegerPct: 20,
        classificationStatus: 'confirmed',
        policyReasons: expect.arrayContaining(['class_cap_20', 'tilts_budget_20', 'asset_class_ceiling_80']),
      })
    );
  });
  test('grandfathers only existing rebalance exposure and keeps import improved strict', () => {
    const candidates = [
      candidate('EXISTING', 'STOCK_LARGE_OPT', {
        k: 'STOCK',
      }),
      candidate('NEW', 'STOCK_LARGE_OPT', {
        k: 'STOCK',
      }),
    ];
    const existingHoldings = [
      {
        isin: 'EXISTING',
        weightPct: 18,
      },
    ];
    const riskProfileResult = {
      profile: {
        code: 'dynamic',
        label: 'dynamic',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 80,
        },
      },
    };
    const rebalance = applyConcentrationPolicyToCandidates({
      candidates,
      flow: 'rebalance_suggest',
      riskProfileResult,
      portfolioInput: {},
      architecture: 'global_core',
      existingHoldings,
    });
    expect(rebalance.candidates).toEqual([
      expect.objectContaining({
        i: 'EXISTING',
        cap: 18,
        budgetGroup: 'singleStocks',
      }),
    ]);
    expect(rebalance.aggregateBudgets.singleStocks).toBe(18);
    const improved = applyConcentrationPolicyToCandidates({
      candidates,
      flow: 'import_improved',
      riskProfileResult,
      portfolioInput: {},
      architecture: 'global_core',
      existingHoldings,
    });
    expect(improved.candidates).toEqual([
      expect.objectContaining({
        i: 'EXISTING',
        cap: 7,
      }),
      expect.objectContaining({
        i: 'NEW',
        cap: 7,
      }),
    ]);
    expect(improved.aggregateBudgets.singleStocks).toBe(15);
  });

  test('keeps sub-one percentage weights on the full portfolio scale during rebalance', () => {
    const candidates = [
      candidate('CORE', 'EQ_ALL_WORLD_CORE'),
      candidate('SMALL_EXISTING', 'EQ_SECTOR_SAT'),
      candidate('NEW_SATELLITE', 'EQ_SECTOR_SAT'),
    ];
    const result = applyConcentrationPolicyToCandidates({
      candidates,
      flow: 'rebalance_suggest',
      riskProfileResult: {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: { limits: { maxEquityPct: 100 } },
      },
      portfolioInput: {},
      existingHoldings: [
        { isin: 'CORE', weight: 99.51 },
        { isin: 'SMALL_EXISTING', weight: 0.49 },
      ],
    });

    expect(result.currentGroupWeights.satellites).toBe(0.49);
    expect(result.candidates.map((row) => row.i)).toContain('NEW_SATELLITE');
    expect(result.policiesByIsin.NEW_SATELLITE).toEqual(
      expect.objectContaining({
        budgetMode: 'strict',
        allowNewGroupPositions: true,
      })
    );
  });

  test('never grandfathers an existing position through a hard suitability exclusion', () => {
    const result = applyConcentrationPolicyToCandidates({
      candidates: [
        candidate('EXISTING', 'STOCK_LARGE_OPT', {
          k: 'STOCK',
        }),
      ],
      flow: 'rebalance_suggest',
      riskProfileResult: {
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
      portfolioInput: {
        riskUsage: 'capital_protection',
      },
      existingHoldings: [
        {
          isin: 'EXISTING',
          categoryId: 'STOCK_LARGE_OPT',
          weightPct: 18,
        },
      ],
    });
    expect(result.candidates).toEqual([]);
    expect(result.policiesByIsin.EXISTING).toEqual(
      expect.objectContaining({
        effectiveCapPct: 0,
        capMode: 'hard_suitability_exclusion',
      })
    );
  });
  test('validates the aggregate budget independently from individual candidate caps', () => {
    const candidateUniverse = {
      candidates: [
        {
          i: 'QUALITY',
          cap: 20,
          mw: 1,
          budgetGroup: 'tilts',
        },
        {
          i: 'MINVOL',
          cap: 20,
          mw: 1,
          budgetGroup: 'tilts',
        },
      ],
      aggregateBudgets: {
        tilts: 10,
      },
    };
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'QUALITY',
            weight: 6,
          },
          {
            isin: 'MINVOL',
            weight: 4,
          },
        ],
        candidateUniverse,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          {
            isin: 'QUALITY',
            weight: 10,
          },
          {
            isin: 'MINVOL',
            weight: 5,
          },
        ],
        candidateUniverse,
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        details: {
          budgetGroup: 'tilts',
          weight: 15,
          budget: 10,
        },
      })
    );
  });
});
