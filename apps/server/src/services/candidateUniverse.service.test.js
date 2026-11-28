const {
  applyCategoryCaps,
  applyCandidateExclusions,
  buildCandidateUniverseForPromptV1,
  finalizeCompactCandidateUniverseForPromptV1,
  finalizeCandidateUniverseForPromptV1,
  getPromptUniverseCandidates,
  getCandidateExclusionReason,
  scoreCandidate,
} = require('./candidateUniverse.service');

const { shapePromptUniverseForPortfolioConstruction } = require('./portfolioConstructionUniverseShaper.service');

const { buildCandidateUniversePromptBlock } = require('../prompts/portfolio/portfolioCreatePromptV3');

const ISINS = ['IE00B4L5Y983', 'IE00B3RBWM25', 'IE00B5BMR087', 'US0378331005', 'CH0038863350', 'IE00B1FZS350'];
const GAMING_ISIN = 'IE00BLR6Q544';

function asset(isin, overrides = {}) {
  return {
    _id: isin,
    isin,
    k: 'ETF_EQ',
    l: `Asset ${isin.slice(-4)}`,
    d: 'Long description should not reach compact output.',
    x: 3,
    yield: 'accumulating',
    quoteCurrency: 'CHF',
    hedged: true,
    hedgeTo: 'CHF',
    provider: 'test-provider',
    fundMetrics: {
      annualCostPct: 0.2,
    },
    ...overrides,
  };
}

function membership(isin, categoryId, overrides = {}) {
  return {
    isin,
    setId: 'universe_set_default_v1',
    taxonomyId: 'universe_taxonomy_v2_1',
    categoryId,
    rank: 1,
    riskLabel: 'medium',
    enabled: true,
    ...overrides,
  };
}

function category(id, overrides = {}) {
  return {
    id,
    name: id,
    assetClass: 'equity',
    role: 'core',
    description_en: 'Category description.',
    ...overrides,
  };
}

function pricesFor(isins, mw = 1) {
  return new Map(
    isins.map((isin, index) => [
      isin,
      {
        p: 100 + index,
        mw,
      },
    ])
  );
}

function candidate(overrides = {}) {
  return {
    isin: overrides.isin || `TEST${Math.random().toString(36).slice(2, 10).toUpperCase()}`,
    k: 'ETF_EQ',
    label: 'Test candidate',
    assetClass: 'equity',
    categoryId: 'EQ_ALL_WORLD_CORE',
    role: 'core',
    membershipRiskLabel: 'medium',
    x: 3,
    price: 100,
    minimumWeight: 1,
    ...overrides,
  };
}

function categoriesOf(rows) {
  return rows.map((row) => row.categoryId || row.cat).sort();
}

function build(overrides = {}) {
  return buildCandidateUniverseForPromptV1({
    universeAssets: [asset(ISINS[0])],
    universeMemberships: [membership(ISINS[0], 'EQ_ALL_WORLD_CORE')],
    taxonomy: {
      categories: [category('EQ_ALL_WORLD_CORE')],
    },
    portfolioInput: {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      instruments: 'dont_know',
    },
    riskProfileResult: {
      profile: {
        code: 'conservative',
        label: 'conservative',
      },
      constructionPolicy: {
        limits: {
          maxSingleAssetPct: 15,
        },
      },
    },
    pricesByIsin: pricesFor([ISINS[0]]),
    amount: 10000,
    ...overrides,
  });
}

describe('candidate hard exclusions', () => {
  test('reads prompt candidates from both supported universe representations', () => {
    const candidates = [
      {
        i: ISINS[0],
      },
      {
        i: ISINS[1],
      },
    ];
    expect(getPromptUniverseCandidates(candidates)).toEqual(candidates);
    expect(
      getPromptUniverseCandidates({
        candidates,
      })
    ).toEqual(candidates);
    expect(getPromptUniverseCandidates(null)).toEqual([]);
  });
  test.each(['none', 'all', 'bonds_only', 'dont_know'])(
    'excludes a third-currency hedge before the prompt when currencyHedge=%s',
    (currencyHedge) => {
      const result = applyCandidateExclusions(
        [
          candidate({ isin: 'EUR_HEDGED', hedged: true, hedgeTo: 'EUR', quoteCurrency: 'EUR' }),
          candidate({ isin: 'GBP_HEDGED', hedged: true, hedgeTo: 'GBP', quoteCurrency: 'GBP' }),
          candidate({ isin: 'USD_UNHEDGED', hedged: false, hedgeTo: null, quoteCurrency: 'USD' }),
        ],
        {
          portfolioInput: {
            baseCurrency: 'GBP',
            currencyHedge,
            instruments: 'dont_know',
          },
        }
      );

      expect(result.candidates.map((row) => row.isin)).toEqual(['GBP_HEDGED', 'USD_UNHEDGED']);
      expect(result.excluded).toEqual([
        expect.objectContaining({
          isin: 'EUR_HEDGED',
          reason: 'third_currency_hedge_incompatible',
        }),
      ]);
    }
  );
  test('does not infer a third-currency hedge exclusion when base currency is unavailable', () => {
    expect(
      getCandidateExclusionReason(candidate({ hedged: true, hedgeTo: 'EUR', quoteCurrency: 'EUR' }), {
        portfolioInput: { currencyHedge: 'dont_know', instruments: 'dont_know' },
      })
    ).toBeNull();
  });
  test('keeps equity candidates for a trusted all-equity decision despite defensive answers', () => {
    expect(
      getCandidateExclusionReason(candidate(), {
        portfolioInput: {
          objective: 'capital_preservation',
          horizonBucket: 'lt_12m',
          riskUsage: 'all_equity',
          constructionOverride: {
            version: 1,
            type: 'user_directed_all_equity',
            source: 'create',
            acknowledgedAt: '2026-08-25T12:00:00.000Z',
          },
        },
        riskProfileResult: {
          constructionPolicy: { limits: { maxEquityPct: 100, maxCommoditiesPct: 0 } },
        },
      })
    ).toBeNull();
  });
  test('candidateUniverseDebug stats do not derive holding count from maxSingleAssetPct 15', () => {
    const result = build({
      portfolioInput: {
        amount: 50000,
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        instruments: 'dont_know',
      },
      riskProfileResult: {
        profile: {
          code: 'conservative',
          label: 'conservative',
        },
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 15,
          },
        },
      },
    });
    expect(result.stats).toEqual(
      expect.objectContaining({
        holdingRange: '1..10',
        baseHoldingRange: '1..10',
        effectiveHoldingRange: '1..10',
      })
    );
  });
  test('candidateUniverseDebug stats do not derive holding count from maxSingleAssetPct 20', () => {
    const result = build({
      portfolioInput: {
        amount: 50000,
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        instruments: 'dont_know',
      },
      riskProfileResult: {
        profile: {
          code: 'balanced',
          label: 'balanced',
        },
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 20,
          },
        },
      },
    });
    expect(result.stats).toEqual(
      expect.objectContaining({
        holdingRange: '1..10',
        baseHoldingRange: '1..10',
        effectiveHoldingRange: '1..10',
      })
    );
  });
  test('protezione capitale + meno di 12 mesi keeps only very short defensive candidates', () => {
    const context = {
      portfolioInput: {
        objective: 'capital_protection',
        horizonBucket: 'lt_12m',
        horizonYears: 0.5,
        instruments: 'ETF/ETC + obbligazioni singole',
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            maxCommoditiesPct: 5,
            maxSingleAssetPct: 15,
          },
        },
      },
    };
    const result = applyCandidateExclusions(
      [
        candidate({
          k: 'ETF_MM',
          assetClass: 'cash',
          categoryId: 'CASH_MMF_CORE',
          membershipRiskLabel: 'low',
          x: 1,
        }),
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          categoryId: 'CASH_ULTRASHORT_OPT',
          membershipRiskLabel: 'low',
          x: 1,
        }),
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          categoryId: 'BD_GOV_SHORT_CORE',
          membershipRiskLabel: 'low',
          x: 1,
        }),
        candidate({
          k: 'ETF_EQ',
          assetClass: 'equity',
          categoryId: 'EQ_ALL_WORLD_CORE',
        }),
        candidate({
          k: 'ETF_EQ',
          assetClass: 'equity',
          categoryId: 'EQ_DEV_WORLD_CORE',
        }),
        candidate({
          k: 'ETF_CM',
          assetClass: 'commodities',
          categoryId: 'CM_BROAD_OPT',
        }),
        candidate({
          k: 'ETC',
          assetClass: 'commodities',
          categoryId: 'CM_GOLD_OPT',
        }),
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          categoryId: 'BD_INFLATION_LINKED_TILT',
          role: 'tilt',
        }),
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          categoryId: 'BD_GLOBAL_AGG_CORE',
        }),
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          categoryId: 'BD_GOV_INTERMEDIATE_OPT',
        }),
      ],
      context
    );
    expect(categoriesOf(result.candidates)).toEqual(['BD_GOV_SHORT_CORE', 'CASH_MMF_CORE', 'CASH_ULTRASHORT_OPT']);
    expect(result.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categoryId: 'EQ_ALL_WORLD_CORE',
          reason: 'short_horizon_excludes_equity',
        }),
        expect.objectContaining({
          categoryId: 'EQ_DEV_WORLD_CORE',
          reason: 'short_horizon_excludes_equity',
        }),
        expect.objectContaining({
          categoryId: 'CM_BROAD_OPT',
          reason: 'short_horizon_excludes_commodities',
        }),
        expect.objectContaining({
          categoryId: 'CM_GOLD_OPT',
          reason: 'short_horizon_excludes_commodities',
        }),
        expect.objectContaining({
          categoryId: 'BD_INFLATION_LINKED_TILT',
          reason: 'short_horizon_excludes_tilt',
        }),
        expect.objectContaining({
          categoryId: 'BD_GLOBAL_AGG_CORE',
          reason: 'short_horizon_excludes_non_defensive_asset',
        }),
        expect.objectContaining({
          categoryId: 'BD_GOV_INTERMEDIATE_OPT',
          reason: 'short_horizon_excludes_non_defensive_asset',
        }),
      ])
    );
  });
  test('growth + long horizon does not exclude equity or commodities only because of asset class', () => {
    const context = {
      portfolioInput: {
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        horizonYears: 10,
        instruments: 'Lascia decidere al motore',
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 80,
            maxCommoditiesPct: 10,
            maxSingleAssetPct: 20,
          },
        },
      },
    };
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_EQ',
          assetClass: 'equity',
        }),
        context
      )
    ).toBeNull();
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_CM',
          assetClass: 'commodities',
          categoryId: 'CM_BROAD_OPT',
        }),
        context
      )
    ).toBeNull();
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETC',
          assetClass: 'alternatives',
          categoryId: 'ALT_CRYPTO_ETP_SAT',
          role: 'satellite',
          membershipRiskLabel: 'high',
          x: 5,
        }),
        context
      )
    ).toBeNull();
  });
  test('defensive contexts still exclude crypto ETC before concentration policy', () => {
    const crypto = candidate({
      k: 'ETC',
      assetClass: 'alternatives',
      categoryId: 'ALT_CRYPTO_ETP_SAT',
      role: 'satellite',
      membershipRiskLabel: 'high',
      x: 5,
    });
    expect(
      getCandidateExclusionReason(crypto, {
        portfolioInput: {
          horizonBucket: 'lt_12m',
        },
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxCommoditiesPct: 15,
            },
          },
        },
      })
    ).toBe('short_horizon_excludes_commodities');
    expect(
      getCandidateExclusionReason(crypto, {
        portfolioInput: {
          horizonBucket: 'gt_7y',
          riskUsage: 'more_defensive',
        },
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxCommoditiesPct: 15,
            },
          },
        },
      })
    ).toBe('risk_usage_more_defensive_excludes_satellite');
  });
  test('solo ETF/ETC excludes stocks, bonds and funds', () => {
    const context = {
      portfolioInput: {
        instruments: 'Solo ETF/ETC diversificati',
      },
      riskProfileResult: {},
    };
    const result = applyCandidateExclusions(
      [
        candidate({
          k: 'ETF_EQ',
          categoryId: 'ETF_EQ',
        }),
        candidate({
          k: 'ETF_BD',
          categoryId: 'ETF_BD',
          assetClass: 'bonds',
        }),
        candidate({
          k: 'ETC',
          categoryId: 'ETC',
          assetClass: 'commodities',
        }),
        candidate({
          k: 'STOCK',
          categoryId: 'STOCK',
        }),
        candidate({
          k: 'BOND',
          categoryId: 'BOND',
          assetClass: 'bonds',
        }),
        candidate({
          k: 'FUND_BD',
          categoryId: 'FUND_BD',
          assetClass: 'bonds',
        }),
      ],
      context
    );
    expect(categoriesOf(result.candidates)).toEqual(['ETC', 'ETF_BD', 'ETF_EQ']);
    expect(categoriesOf(result.excluded)).toEqual(['BOND', 'FUND_BD', 'STOCK']);
    expect(result.excluded.every((row) => row.reason === 'instrument_not_allowed')).toBe(true);
  });
  test('ETF/ETC + obbligazioni singole excludes stocks and funds but keeps bonds', () => {
    const context = {
      portfolioInput: {
        instruments: 'ETF/ETC + obbligazioni singole',
      },
      riskProfileResult: {},
    };
    const result = applyCandidateExclusions(
      [
        candidate({
          k: 'ETF_EQ',
          categoryId: 'ETF_EQ',
        }),
        candidate({
          k: 'ETF_BD',
          categoryId: 'ETF_BD',
          assetClass: 'bonds',
        }),
        candidate({
          k: 'ETC',
          categoryId: 'ETC',
          assetClass: 'commodities',
        }),
        candidate({
          k: 'BOND',
          categoryId: 'BOND',
          assetClass: 'bonds',
        }),
        candidate({
          k: 'STOCK',
          categoryId: 'STOCK',
        }),
        candidate({
          k: 'FUND_BD',
          categoryId: 'FUND_BD',
          assetClass: 'bonds',
        }),
      ],
      context
    );
    expect(categoriesOf(result.candidates)).toEqual(['BOND', 'ETC', 'ETF_BD', 'ETF_EQ']);
    expect(categoriesOf(result.excluded)).toEqual(['FUND_BD', 'STOCK']);
  });
  test('risk profile max equity 0 excludes equity', () => {
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_EQ',
          assetClass: 'equity',
        }),
        {
          portfolioInput: {
            objective: 'long_term_growth',
            horizonYears: 10,
          },
          riskProfileResult: {
            constructionPolicy: {
              limits: {
                maxEquityPct: 0,
              },
            },
          },
        }
      )
    ).toBe('risk_profile_excludes_equity');
  });
  test('risk profile max commodities 0 excludes commodities', () => {
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETC',
          assetClass: 'commodities',
          categoryId: 'CM_GOLD_OPT',
        }),
        {
          portfolioInput: {},
          riskProfileResult: {
            constructionPolicy: {
              limits: {
                maxCommoditiesPct: 0,
              },
            },
          },
        }
      )
    ).toBe('risk_profile_excludes_commodities');
  });
  test('whole-share feasibility is independent from the legacy max single asset limit', () => {
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_MM',
          assetClass: 'cash',
          minimumWeight: 15.2,
        }),
        {
          portfolioInput: {},
          riskProfileResult: {
            constructionPolicy: {
              limits: {
                maxSingleAssetPct: 15,
              },
            },
          },
        }
      )
    ).toBeNull();
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_MM',
          assetClass: 'cash',
          minimumWeight: 100.01,
        }),
        {
          portfolioInput: {},
          riskProfileResult: {
            constructionPolicy: {
              limits: {
                maxSingleAssetPct: 15,
              },
            },
          },
        }
      )
    ).toBe('minimum_whole_share_weight_exceeds_total_capital');
  });
  test('more_defensive excludes satellite and high risk but keeps medium-risk equity core', () => {
    const context = {
      portfolioInput: {
        riskUsage: 'more_defensive',
      },
      riskProfileResult: {},
    };
    const result = applyCandidateExclusions(
      [
        candidate({
          categoryId: 'EQ_THEME_SAT',
          role: 'satellite',
          membershipRiskLabel: 'medium',
          x: 3,
        }),
        candidate({
          categoryId: 'BD_HIGH_RISK_CORE',
          assetClass: 'bonds',
          k: 'ETF_BD',
          membershipRiskLabel: 'high',
          x: 4,
        }),
        candidate({
          categoryId: 'EQ_CORE_MEDIUM',
          assetClass: 'equity',
          k: 'ETF_EQ',
          role: 'core',
          membershipRiskLabel: 'medium',
          x: 3,
        }),
      ],
      context
    );
    expect(categoriesOf(result.candidates)).toEqual(['EQ_CORE_MEDIUM']);
    expect(result.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categoryId: 'EQ_THEME_SAT',
          reason: 'risk_usage_more_defensive_excludes_satellite',
        }),
        expect.objectContaining({
          categoryId: 'BD_HIGH_RISK_CORE',
          reason: 'risk_usage_more_defensive_excludes_high_risk',
        }),
      ])
    );
  });
  test('conservative profile defers concentration choices to the canonical policy', () => {
    const context = {
      portfolioInput: {
        riskUsage: 'auto',
        objective: 'moderate_growth',
        horizonBucket: 'gt_7y',
      },
      riskProfileResult: {
        profile: {
          code: 'conservative',
          label: 'Prudente',
        },
      },
    };
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'STOCK',
          role: 'optional',
        }),
        context
      )
    ).toBeNull();
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_EQ',
          role: 'satellite',
          x: 3,
        }),
        context
      )
    ).toBeNull();
    expect(
      getCandidateExclusionReason(
        candidate({
          k: 'ETF_BD',
          assetClass: 'bonds',
          role: 'core',
          membershipRiskLabel: 'high',
          x: 4,
        }),
        context
      )
    ).toBeNull();
  });
  test('plannedWithdrawals leaves hard-eligible rows for the canonical policy to budget', () => {
    const context = {
      portfolioInput: {
        plannedWithdrawals: [
          {
            amount: 1000,
            date: '2030-01-01',
          },
        ],
      },
      riskProfileResult: {},
    };
    const result = applyCandidateExclusions(
      [
        candidate({
          categoryId: 'EQ_THEME_SAT',
          role: 'satellite',
          membershipRiskLabel: 'medium',
          x: 3,
        }),
        candidate({
          categoryId: 'BD_HIGH_RISK_CORE',
          assetClass: 'bonds',
          k: 'ETF_BD',
          membershipRiskLabel: 'high',
          x: 4,
        }),
        candidate({
          categoryId: 'BD_LOW_CORE',
          assetClass: 'bonds',
          k: 'ETF_BD',
          role: 'core',
          membershipRiskLabel: 'low',
          x: 1,
        }),
      ],
      context
    );
    expect(categoriesOf(result.candidates)).toEqual(['BD_HIGH_RISK_CORE', 'BD_LOW_CORE', 'EQ_THEME_SAT']);
    expect(result.excluded).toEqual([]);
  });
  test('new generic equity category is excluded for capital protection without categoryId hardcoding', () => {
    expect(
      getCandidateExclusionReason(
        candidate({
          categoryId: 'EQ_MIN_VOL_GLOBAL_CORE',
          ac: 'equity',
          k: 'ETF_EQ',
        }),
        {
          portfolioInput: {
            objective: 'protezione capitale',
          },
          riskProfileResult: {},
        }
      )
    ).toBe('capital_protection_excludes_equity');
  });
  test('new generic short defensive bond can stay for very short horizon when metadata/text is clear', () => {
    expect(
      getCandidateExclusionReason(
        candidate({
          categoryId: 'BD_GOV_SUPERSHORT_CORE',
          assetClass: 'bonds',
          k: 'ETF_BD',
          role: 'core',
          membershipRiskLabel: 'low',
          x: 1,
          categoryName: 'Government supershort bond',
          categoryDescription: 'Short government bond exposure for liquidity management',
        }),
        {
          portfolioInput: {
            horizonBucket: 'lt_12m',
            horizonYears: 0.5,
          },
          riskProfileResult: {},
        }
      )
    ).toBeNull();
  });
});
describe('buildCandidateUniverseForPromptV1', () => {
  test.each([null, undefined, Number.NaN, Number.POSITIVE_INFINITY])(
    'orders known ranks before a missing or non-finite rank at equal scores: %s',
    (missingRank) => {
      const candidates = [
        candidate({
          isin: 'Z-RANK-ONE',
          categoryId: 'EQ_THEME_SAT',
          role: 'satellite',
          membershipRank: 1,
          x: 4,
          minimumWeight: 7,
        }),
        candidate({
          isin: 'A-RANK-TWO',
          categoryId: 'EQ_SECTOR_SAT',
          role: 'satellite',
          membershipRank: 2,
          x: 4,
          minimumWeight: 3,
        }),
        candidate({
          isin: 'M-RANK-MISSING',
          categoryId: 'EQ_ALL_WORLD_CORE',
          role: 'core',
          membershipRank: missingRank,
          x: 1,
          minimumWeight: 1,
        }),
      ];
      expect(candidates.map((row) => scoreCandidate(row))).toEqual([50.5, 50.5, 50.5]);

      const orders = [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
      ];
      orders.forEach((order) => {
        const selected = applyCategoryCaps(
          order.map((index) => candidates[index]),
          {}
        );
        expect(selected.map((row) => row.isin)).toEqual(['Z-RANK-ONE', 'A-RANK-TWO', 'M-RANK-MISSING']);
      });
    }
  );

  test('keeps the existing single rank contribution in scoreCandidate', () => {
    const rankOneScore = scoreCandidate(
      candidate({
        membershipRank: 1,
      })
    );
    const rankTwoScore = scoreCandidate(
      candidate({
        membershipRank: 2,
      })
    );
    expect(rankTwoScore - rankOneScore).toBe(2);
  });
  test('keeps a non-empty candidate universe for a standard request', () => {
    const rows = [
      {
        isin: ISINS[0],
        k: 'ETF_MM',
        cat: 'CASH_MMF_CORE',
        ac: 'cash',
        role: 'core',
        risk: 'low',
      },
      {
        isin: ISINS[1],
        k: 'ETF_BD',
        cat: 'BD_GOV_SHORT_CORE',
        ac: 'bonds',
        role: 'core',
        risk: 'low',
      },
      {
        isin: ISINS[2],
        k: 'ETF_EQ',
        cat: 'EQ_ALL_WORLD_CORE',
        ac: 'equity',
        role: 'core',
        risk: 'medium',
      },
    ];
    const result = build({
      universeAssets: rows.map((row) =>
        asset(row.isin, {
          k: row.k,
          x: row.risk === 'low' ? 1 : 3,
        })
      ),
      universeMemberships: rows.map((row, index) =>
        membership(row.isin, row.cat, {
          rank: index + 1,
          riskLabel: row.risk,
        })
      ),
      taxonomy: {
        categories: rows.map((row) =>
          category(row.cat, {
            assetClass: row.ac,
            role: row.role,
          })
        ),
      },
      portfolioInput: {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        instruments: 'dont_know',
      },
      pricesByIsin: pricesFor(rows.map((row) => row.isin)),
    });
    expect(result.candidates.length).toBeGreaterThan(0);
    expect(result.candidates.map((row) => row.cat)).toEqual(expect.arrayContaining(['CASH_MMF_CORE', 'BD_GOV_SHORT_CORE']));
    expect(result.selectionSummary).toContain("L'universo candidato e' stato filtrato e ordinato lato server");
  });
  test('removes third-currency hedges from the generated prompt universe and records the exclusion', () => {
    const isins = ISINS.slice(0, 3);
    const result = build({
      universeAssets: [
        asset(isins[0], { hedged: true, hedgeTo: 'EUR', quoteCurrency: 'EUR' }),
        asset(isins[1], { hedged: true, hedgeTo: 'GBP', quoteCurrency: 'GBP' }),
        asset(isins[2], { hedged: false, hedgeTo: null, quoteCurrency: 'USD' }),
      ],
      universeMemberships: isins.map((isin, index) => membership(isin, 'EQ_ALL_WORLD_CORE', { rank: index + 1 })),
      taxonomy: { categories: [category('EQ_ALL_WORLD_CORE')] },
      portfolioInput: {
        amount: 50000,
        objective: 'growth',
        horizonBucket: 'gt_7y',
        instruments: 'dont_know',
        baseCurrency: 'GBP',
        currencyHedge: 'dont_know',
      },
      pricesByIsin: pricesFor(isins),
    });

    expect(result.candidates.map((row) => row.i)).toEqual([isins[1], isins[2]]);
    expect(result.stats.excludedByReason.third_currency_hedge_incompatible).toBe(1);
    expect(result.filterAudit.stages.hardEligibility.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: isins[0],
          reason: 'third_currency_hedge_incompatible',
        }),
      ])
    );
  });
  test('excludes disabled memberships, missing joins and invalid compact rows', () => {
    const result = build({
      universeAssets: [
        asset(ISINS[0]),
        asset(ISINS[1], {
          k: '',
        }),
        asset(ISINS[2], {
          l: '',
        }),
      ],
      universeMemberships: [
        membership(ISINS[0], 'EQ_ALL_WORLD_CORE', {
          enabled: false,
        }),
        membership(ISINS[1], 'EQ_ALL_WORLD_CORE'),
        membership(ISINS[2], 'EQ_ALL_WORLD_CORE'),
        membership(ISINS[3], 'EQ_ALL_WORLD_CORE'),
        membership(ISINS[0], 'MISSING_CATEGORY'),
      ],
      taxonomy: {
        categories: [category('EQ_ALL_WORLD_CORE')],
      },
      pricesByIsin: pricesFor([ISINS[0], ISINS[1], ISINS[2], ISINS[3]]),
    });
    expect(result.candidates).toHaveLength(0);
    expect(result.stats.excludedByReason.disabledMembership).toBe(1);
    expect(result.stats.excludedByReason.missingKind).toBe(1);
    expect(result.stats.excludedByReason.missingLabel).toBe(1);
    expect(result.stats.excludedByReason.missingAsset).toBe(1);
    expect(result.stats.excludedByReason.missingCategory).toBe(1);
    expect(result.filterAudit.stages.sourceIntegrity.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          stage: 'source_integrity',
          reason: 'disabledMembership',
          isin: ISINS[0],
        }),
        expect.objectContaining({
          stage: 'source_integrity',
          reason: 'missingKind',
          isin: ISINS[1],
        }),
        expect.objectContaining({
          stage: 'source_integrity',
          reason: 'missingLabel',
          isin: ISINS[2],
        }),
        expect.objectContaining({
          stage: 'source_integrity',
          reason: 'missingAsset',
          isin: ISINS[3],
        }),
      ])
    );
  });
  test('applies instrument preference and mw feasibility without adding candidate fields', () => {
    const assets = [
      asset(ISINS[0], {
        k: 'ETF_EQ',
      }),
      asset(ISINS[1], {
        k: 'ETC',
      }),
      asset(ISINS[2], {
        k: 'BOND',
      }),
      asset(ISINS[3], {
        k: 'STOCK',
      }),
      asset(ISINS[4], {
        k: 'ETF_BD',
      }),
    ];
    const categoriesByIsin = {
      [ISINS[0]]: 'EQ_ALL_WORLD_CORE',
      [ISINS[1]]: 'CM_GOLD_OPT',
      [ISINS[2]]: 'BD_SINGLE_CORE',
      [ISINS[3]]: 'EQ_STOCK_OPT',
      [ISINS[4]]: 'BD_GLOBAL_AGG_CORE',
    };
    const result = build({
      universeAssets: assets,
      universeMemberships: assets.map((row, index) =>
        membership(row.isin, categoriesByIsin[row.isin], {
          rank: index + 1,
        })
      ),
      taxonomy: {
        categories: [
          category('EQ_ALL_WORLD_CORE', {
            assetClass: 'equity',
          }),
          category('CM_GOLD_OPT', {
            assetClass: 'commodities',
            role: 'optional',
          }),
          category('BD_SINGLE_CORE', {
            assetClass: 'bonds',
          }),
          category('EQ_STOCK_OPT', {
            assetClass: 'equity',
            role: 'optional',
          }),
          category('BD_GLOBAL_AGG_CORE', {
            assetClass: 'bonds',
          }),
        ],
      },
      portfolioInput: {
        instruments: 'etf_only',
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
      },
      pricesByIsin: new Map([
        [
          ISINS[0],
          {
            p: 100,
            mw: 1,
          },
        ],
        [
          ISINS[1],
          {
            p: 100,
            mw: 1,
          },
        ],
        [
          ISINS[2],
          {
            p: 100,
            mw: 1,
          },
        ],
        [
          ISINS[3],
          {
            p: 100,
            mw: 1,
          },
        ],
        [
          ISINS[4],
          {
            p: 5000,
            mw: 50,
          },
        ],
      ]),
    });
    expect(result.candidates.map((row) => row.k)).toEqual(['ETF_EQ', 'ETC', 'ETF_BD']);
    expect(result.stats.excludedByReason.instrument_not_allowed).toBe(2);
    expect(result.stats.excludedByReason.minimum_whole_share_weight_exceeds_total_capital).toBe(0);
    expect(Object.keys(result.candidates[0]).sort()).toEqual(
      ['ac', 'cat', 'fee', 'h', 'ht', 'i', 'k', 'l', 'mw', 'p', 'qc', 'rank', 'risk', 'role', 'x', 'y'].sort()
    );
  });
  test('returns compact candidate fields and not the full DB universe', () => {
    const result = build();
    expect(result.candidates[0]).toEqual({
      i: ISINS[0],
      k: 'ETF_EQ',
      l: 'Asset Y983',
      ac: 'equity',
      cat: 'EQ_ALL_WORLD_CORE',
      role: 'core',
      rank: 1,
      risk: 'medium',
      x: 3,
      y: 'accumulating',
      qc: 'CHF',
      h: true,
      ht: 'CHF',
      p: 100,
      mw: 1,
      fee: 0.2,
    });
    expect(result.candidates[0]).not.toHaveProperty('description');
    expect(result.candidates[0]).not.toHaveProperty('provider');
  });
  test('keeps hard-eligible broad-core alternatives available before architecture shaping', () => {
    const rows = [
      {
        isin: ISINS[0],
        cat: 'EQ_ALL_WORLD_CORE',
        label: 'ACWI IMI',
        rank: 1,
      },
      {
        isin: ISINS[1],
        cat: 'EQ_ALL_WORLD_CORE',
        label: 'All-World',
        rank: 2,
      },
      {
        isin: ISINS[2],
        cat: 'EQ_DEV_WORLD_CORE',
        label: 'World Dev',
        rank: 1,
      },
      {
        isin: ISINS[3],
        cat: 'EQ_DEV_WORLD_CORE',
        label: 'World Dev Alt',
        rank: 2,
      },
      {
        isin: ISINS[4],
        cat: 'EQ_EM_CORE',
        label: 'EM IMI',
        rank: 1,
      },
    ];
    const result = build({
      universeAssets: rows.map((row) =>
        asset(row.isin, {
          k: 'ETF_EQ',
          l: row.label,
        })
      ),
      universeMemberships: rows.map((row) =>
        membership(row.isin, row.cat, {
          rank: row.rank,
        })
      ),
      taxonomy: {
        categories: [
          category('EQ_ALL_WORLD_CORE'),
          category('EQ_DEV_WORLD_CORE'),
          category('EQ_EM_CORE', {
            riskLabel: 'high',
          }),
        ],
      },
      pricesByIsin: pricesFor(rows.map((row) => row.isin)),
    });
    expect(result.candidates.filter((row) => row.cat === 'EQ_ALL_WORLD_CORE')).toHaveLength(2);
    expect(result.candidates.filter((row) => row.cat === 'EQ_DEV_WORLD_CORE')).toHaveLength(2);
    expect(result.candidates.filter((row) => row.cat === 'EQ_EM_CORE')).toHaveLength(1);
    expect(result.candidates.map((row) => row.l)).toEqual(
      expect.arrayContaining(['ACWI IMI', 'All-World', 'World Dev', 'World Dev Alt', 'EM IMI'])
    );
  });
  test('applies explicit CHF hedge priority without hiding the lower-priority alternative', () => {
    const universeAssets = [
      asset(ISINS[0], {
        l: 'World Dev',
        hedged: false,
        hedgeTo: null,
      }),
      asset(ISINS[1], {
        l: 'World Dev CHF-H',
        hedged: true,
        hedgeTo: 'CHF',
      }),
    ];
    const universeMemberships = [
      membership(ISINS[0], 'EQ_DEV_WORLD_CORE', {
        rank: 1,
      }),
      membership(ISINS[1], 'EQ_DEV_WORLD_CORE', {
        rank: 2,
      }),
    ];
    const common = {
      universeAssets,
      universeMemberships,
      taxonomy: {
        categories: [category('EQ_DEV_WORLD_CORE')],
      },
      pricesByIsin: pricesFor([ISINS[0], ISINS[1]]),
    };
    const hedged = build({
      ...common,
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        currencyHedge: 'all',
      },
    });
    const noHedgePreference = build({
      ...common,
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        currencyHedge: 'none',
      },
    });
    expect(hedged.candidates).toHaveLength(2);
    expect(hedged.candidates[0]).toEqual(
      expect.objectContaining({
        i: ISINS[1],
        rank: 2,
        h: true,
        ht: 'CHF',
      })
    );
    expect(hedged.candidates[1]).toEqual(
      expect.objectContaining({
        i: ISINS[0],
        rank: 1,
        h: false,
      })
    );
    expect(noHedgePreference.candidates).toHaveLength(2);
    expect(noHedgePreference.candidates[0]).toEqual(
      expect.objectContaining({
        i: ISINS[0],
        rank: 1,
        h: false,
      })
    );
    expect(hedged.stats.afterCategoryCapsCount).toBe(noHedgePreference.stats.afterCategoryCapsCount);
    expect(hedged.stats.finalCandidateCount).toBe(noHedgePreference.stats.finalCandidateCount);
  });
  test('caps very-short capital-protection alternatives at two per category', () => {
    const portfolioInput = {
      amount: 18000,
      horizonBucket: 'lt_12m',
      riskUsage: 'capital_protection',
    };
    const rows = ['CASH_MMF_CORE', 'CASH_ULTRASHORT_OPT', 'BD_GOV_SHORT_CORE'].flatMap((categoryId) =>
      [1, 2, 3].map((rank) => ({
        isin: `${categoryId}-${rank}`,
        categoryId,
        membershipRank: rank,
      }))
    );
    const selected = applyCategoryCaps(rows, portfolioInput);
    expect(selected).toHaveLength(6);
    expect(
      selected.reduce((counts, row) => ({ ...counts, [row.categoryId]: (counts[row.categoryId] || 0) + 1 }), {})
    ).toEqual({
      CASH_MMF_CORE: 2,
      CASH_ULTRASHORT_OPT: 2,
      BD_GOV_SHORT_CORE: 2,
    });
    ['CASH_MMF_CORE', 'CASH_ULTRASHORT_OPT', 'BD_GOV_SHORT_CORE'].forEach((categoryId) => {
      expect(selected.filter((row) => row.categoryId === categoryId).map((row) => row.membershipRank)).toEqual([1, 2]);
    });
  });
  test('keeps the existing three-per-category cap outside very-short capital protection', () => {
    const rows = [1, 2, 3].map((rank) => ({
      isin: `BD_GOV_SHORT_CORE-${rank}`,
      categoryId: 'BD_GOV_SHORT_CORE',
      membershipRank: rank,
    }));
    expect(
      applyCategoryCaps(rows, {
        amount: 18000,
        horizonBucket: '1_3y',
        riskUsage: 'capital_protection',
      })
    ).toHaveLength(3);
  });
  test('keeps all three defensive alternatives when the safe universe is already compact', () => {
    const isins = ISINS.slice(0, 3);
    const result = build({
      universeAssets: isins.map((isin, index) =>
        asset(isin, {
          k: 'ETF_BD',
          l: `Short government ${index + 1}`,
          hedged: index === 2,
          hedgeTo: index === 2 ? 'CHF' : null,
        })
      ),
      universeMemberships: isins.map((isin, index) =>
        membership(isin, 'BD_GOV_SHORT_CORE', {
          rank: index + 1,
          riskLabel: 'low',
        })
      ),
      taxonomy: {
        categories: [
          category('BD_GOV_SHORT_CORE', {
            assetClass: 'bonds',
            role: 'core',
            riskLabel: 'low',
          }),
        ],
      },
      pricesByIsin: pricesFor(isins),
      portfolioInput: {
        amount: 18000,
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
        baseCurrency: 'CHF',
        currencyHedge: 'bonds_only',
        instruments: 'etf_plus_bonds',
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            maxCommoditiesPct: 5,
            maxSingleAssetPct: 20,
          },
        },
      },
    });
    expect(result.candidates).toHaveLength(3);
    expect(result.candidates[0]).toEqual(
      expect.objectContaining({
        i: ISINS[2],
        rank: 3,
        h: true,
        ht: 'CHF',
      })
    );
    expect(result.candidates[1]).toEqual(
      expect.objectContaining({
        i: ISINS[0],
        rank: 1,
      })
    );
    expect(result.candidates[2]).toEqual(
      expect.objectContaining({
        i: ISINS[1],
        rank: 2,
      })
    );
  });
  test('publishes the explicit shortest maturity as rank 1 for a certain short-horizon withdrawal', () => {
    const isins = ISINS.slice(0, 2);
    const result = build({
      universeAssets: [
        asset(isins[0], {
          k: 'ETF_BD',
          l: 'Euro Government Bond 1-3 Years Acc',
          quoteCurrency: 'EUR',
          hedged: false,
          hedgeTo: null,
          yield: 'accumulating',
        }),
        asset(isins[1], {
          k: 'ETF_BD',
          l: 'Euro Government Bond 0-1Y Acc',
          quoteCurrency: 'EUR',
          hedged: false,
          hedgeTo: null,
          yield: 'accumulating',
        }),
      ],
      universeMemberships: [
        membership(isins[0], 'BD_GOV_SHORT_CORE', {
          rank: 1,
          riskLabel: 'low',
        }),
        membership(isins[1], 'BD_GOV_SHORT_CORE', {
          rank: 2,
          riskLabel: 'low',
        }),
      ],
      taxonomy: {
        categories: [
          category('BD_GOV_SHORT_CORE', {
            assetClass: 'bonds',
            role: 'core',
            riskLabel: 'low',
          }),
        ],
      },
      pricesByIsin: pricesFor(isins),
      portfolioInput: {
        amount: 12000,
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
        baseCurrency: 'EUR',
        currencyHedge: 'all',
        yieldPreference: 'accumulation',
        plannedWithdrawals: [
          {
            amount: 3000,
            date: '2027-03-15',
            probability: 'certain',
          },
        ],
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 20,
            maxCommoditiesPct: 0,
            maxSingleAssetPct: 70,
          },
        },
      },
    });
    expect(result.candidates.map((resultCandidate) => [resultCandidate.i, resultCandidate.rank])).toEqual([
      [isins[1], 1],
      [isins[0], 2],
    ]);
  });
  test('keeps an ISIN with multiple memberships without assigning an arbitrary category or rank', () => {
    const result = build({
      universeAssets: [
        asset(ISINS[0], {
          hedged: false,
          hedgeTo: null,
        }),
      ],
      universeMemberships: [
        membership(ISINS[0], 'EQ_DEV_WORLD_CORE', {
          rank: 1,
        }),
        membership(ISINS[0], 'EQ_HOME_BIAS_OPT', {
          rank: 2,
        }),
      ],
      taxonomy: {
        categories: [category('EQ_DEV_WORLD_CORE'), category('EQ_HOME_BIAS_OPT')],
      },
      pricesByIsin: pricesFor([ISINS[0]]),
    });
    expect(result.candidates).toHaveLength(1);
    expect(result.candidates[0]).toEqual(
      expect.objectContaining({
        i: ISINS[0],
        h: false,
      })
    );
    expect(result.candidates[0]).not.toHaveProperty('cat');
    expect(result.candidates[0]).not.toHaveProperty('rank');
    expect(result.stats).toEqual(
      expect.objectContaining({
        ambiguousMembershipCount: 1,
        ambiguousMembershipIsins: [ISINS[0]],
      })
    );
  });
  test.each([
    ['gold', 'CM_GOLD_OPT', 'ETC', 'commodities', 'optional'],
    ['thematic', 'EQ_THEME_SAT', 'ETF_EQ', 'equity', 'satellite'],
    ['single stocks', 'STOCK_LARGE_OPT', 'STOCK', 'equity', 'optional'],
  ])(
    'keeps semantically distinct %s candidates for a non-conservative profile',
    (_label, categoryId, kind, assetClass, role) => {
      const ranks = [3, 1, 2];
      const isins = ISINS.slice(0, 3);
      const result = build({
        universeAssets: isins.map((isin, index) =>
          asset(isin, {
            k: kind,
            l: `${_label} ${index + 1}`,
          })
        ),
        universeMemberships: isins.map((isin, index) =>
          membership(isin, categoryId, {
            rank: ranks[index],
          })
        ),
        taxonomy: {
          categories: [
            category(categoryId, {
              assetClass,
              role,
            }),
          ],
        },
        pricesByIsin: pricesFor(isins),
        riskProfileResult: {
          profile: {
            code: 'balanced',
            label: 'balanced',
          },
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 20,
            },
          },
        },
      });
      expect(result.candidates).toHaveLength(3);
      expect(result.candidates.map((resultCandidate) => resultCandidate.rank)).toEqual([1, 2, 3]);
    }
  );
  test('does not compress a compact hard-eligible universe down to the minimum holding count', () => {
    const enrichedCandidates = Array.from(
      {
        length: 8,
      },
      (_unused, index) => ({
        isin: `TEST-DEFENSIVE-${index + 1}`,
        k: index < 2 ? 'ETF_MM' : 'ETF_BD',
        label: `Defensive ${index + 1}`,
        assetClass: index < 2 ? 'cash' : 'bonds',
        categoryId: index < 2 ? 'CASH_MMF_CORE' : `BD_DEFENSIVE_${index + 1}`,
        role: 'core',
        membershipRank: 1,
        membershipRiskLabel: 'low',
        x: 1,
        price: 100,
        minimumWeight: 2,
        groupIds: [],
        blockIds: [],
      })
    );
    const source = {
      candidates: enrichedCandidates.map((row) => ({
        i: row.isin,
        k: row.k,
        l: row.label,
        ac: row.assetClass,
        cat: row.categoryId,
        role: row.role,
        rank: row.membershipRank,
        risk: row.membershipRiskLabel,
        x: row.x,
        p: row.price,
        mw: row.minimumWeight,
      })),
      enrichedCandidates,
      stats: {
        candidateLimit: 35,
      },
      filterAudit: {
        stages: {},
      },
    };
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: source,
      shapingReview: {
        applied: true,
        reason: 'No equity candidates available after production candidate filtering.',
      },
      portfolioInput: {
        amount: 5000,
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        riskUsage: 'auto',
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            maxSingleAssetPct: 15,
          },
        },
      },
    });
    expect(result.candidates).toHaveLength(8);
    expect(result.filterAudit.stages.categoryCompression).toEqual(
      expect.objectContaining({
        applied: false,
        beforeCount: 8,
        afterCount: 8,
        excluded: [],
      })
    );
  });
  test('keeps a product matched by an explicit tag through category compression and the final candidate limit', () => {
    const isins = [...ISINS.slice(0, 5), GAMING_ISIN];
    const portfolioInput = {
      amount: 50000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      instruments: 'etf_only',
      preferenceTags: ['gaming'],
    };
    const source = buildCandidateUniverseForPromptV1({
      universeAssets: isins.map((isin, index) =>
        asset(isin, {
          l: isin === GAMING_ISIN ? 'Video Games & Esports' : `Theme ${index + 1}`,
          d: isin === GAMING_ISIN ? 'Thematic equity: global video gaming and esports companies.' : 'Other theme.',
          preferenceThemeIds: isin === GAMING_ISIN ? ['gaming'] : [],
        })
      ),
      universeMemberships: isins.map((isin, index) =>
        membership(isin, 'EQ_THEME_SAT', {
          rank: isin === GAMING_ISIN ? 12 : index + 1,
        })
      ),
      taxonomy: {
        categories: [
          category('EQ_THEME_SAT', {
            role: 'satellite',
          }),
        ],
      },
      portfolioInput,
      riskProfileResult: {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 100,
            maxSingleAssetPct: 20,
          },
        },
      },
      pricesByIsin: pricesFor(isins),
      amount: portfolioInput.amount,
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: source,
      portfolioInput,
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    expect(result.candidates.find((row) => row.i === GAMING_ISIN)).toEqual(
      expect.objectContaining({
        rank: 1,
      })
    );
    expect(result.filterAudit.stages.preferencePriority).toEqual(
      expect.objectContaining({
        applied: true,
        detectedCount: 1,
        eligibleCount: 1,
        finalCount: 1,
        excluded: [],
      })
    );
    expect(result.filterAudit.stages.preferencePriority.final).toEqual([
      expect.objectContaining({
        isin: GAMING_ISIN,
        rank: 12,
        contextualRank: 1,
        matchedTags: ['gaming'],
      }),
    ]);
  });
  test('uses locale-independent canonical theme ids without exposing them in the prompt', () => {
    const healthcareIsin = 'IE00BYZK4776';
    const otherIsins = ISINS.slice(0, 5);
    const isins = [...otherIsins, healthcareIsin];
    const portfolioInput = {
      amount: 50000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      instruments: 'etf_only',
      preferenceTags: ['healthcare'],
    };
    const source = buildCandidateUniverseForPromptV1({
      universeAssets: isins.map((isin, index) =>
        asset(isin, {
          l: isin === healthcareIsin ? 'Healthcare Innovation' : `Sector ${index + 1}`,
          d: isin === healthcareIsin ? 'Global healthcare innovation companies.' : 'Other sector.',
          ...(isin === healthcareIsin
            ? {
                preferenceThemeIds: ['healthcare'],
              }
            : {}),
        })
      ),
      universeMemberships: isins.map((isin, index) =>
        membership(isin, 'EQ_SECTOR_SAT', {
          rank: isin === healthcareIsin ? 9 : index + 1,
        })
      ),
      taxonomy: {
        categories: [
          category('EQ_SECTOR_SAT', {
            role: 'satellite',
          }),
        ],
      },
      portfolioInput,
      riskProfileResult: {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 100,
            maxSingleAssetPct: 20,
          },
        },
      },
      pricesByIsin: pricesFor(isins),
      amount: portfolioInput.amount,
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: source,
      portfolioInput,
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    expect(result.candidates.find((row) => row.i === healthcareIsin)).toEqual(
      expect.objectContaining({
        rank: 1,
      })
    );
    expect(result.candidates.find((row) => row.i === healthcareIsin)).not.toHaveProperty('preferenceThemeIds');
    expect(result.filterAudit.stages.preferencePriority.final).toEqual([
      expect.objectContaining({
        isin: healthcareIsin,
        contextualRank: 1,
        matchedTags: ['healthcare'],
      }),
    ]);
  });
  test('does not infer a preference from an explicitly named product in a free note', () => {
    const worldIsin = 'IE00B4L5Y983';
    const hedgedIsin = 'IE00B8BVCK12';
    const isins = [worldIsin, hedgedIsin];
    const portfolioInput = {
      amount: 50000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      instruments: 'etf_only',
      note: 'Vorrei includere World Dev CHF-H, se compatibile.',
    };
    const source = buildCandidateUniverseForPromptV1({
      universeAssets: [
        asset(worldIsin, {
          l: 'World Dev',
        }),
        asset(hedgedIsin, {
          l: 'World Dev CHF-H',
          hedged: true,
          hedgeTo: 'CHF',
        }),
      ],
      universeMemberships: [
        membership(worldIsin, 'EQ_DEV_WORLD_CORE', {
          rank: 1,
        }),
        membership(hedgedIsin, 'EQ_DEV_WORLD_CORE', {
          rank: 2,
        }),
      ],
      taxonomy: {
        categories: [category('EQ_DEV_WORLD_CORE')],
      },
      portfolioInput,
      riskProfileResult: {
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 100,
            maxSingleAssetPct: 20,
          },
        },
      },
      pricesByIsin: pricesFor(isins),
      amount: portfolioInput.amount,
      candidateLimits: {
        maxCandidates: 1,
      },
    });
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: source,
      portfolioInput,
      candidateLimits: {
        maxCandidates: 1,
      },
    });
    expect(result.candidates).toEqual([
      expect.objectContaining({
        i: worldIsin,
        rank: 1,
      }),
    ]);
    expect(result.filterAudit.stages.preferencePriority).toEqual(
      expect.objectContaining({
        resolutionMode: null,
        detectedCount: 0,
        finalCount: 0,
      })
    );
  });
  test('preference priority never bypasses a hard equity exclusion', () => {
    const portfolioInput = {
      amount: 50000,
      objective: 'capital_preservation',
      horizonBucket: 'gt_7y',
      instruments: 'etf_only',
      preferenceTags: ['gaming'],
    };
    const result = buildCandidateUniverseForPromptV1({
      universeAssets: [
        asset(GAMING_ISIN, {
          l: 'Video Games & Esports',
          d: 'Thematic equity: global video gaming and esports companies.',
          preferenceThemeIds: ['gaming'],
        }),
      ],
      universeMemberships: [
        membership(GAMING_ISIN, 'EQ_THEME_SAT', {
          rank: 12,
        }),
      ],
      taxonomy: {
        categories: [
          category('EQ_THEME_SAT', {
            role: 'satellite',
          }),
        ],
      },
      portfolioInput,
      riskProfileResult: {
        profile: {
          code: 'very_conservative',
          label: 'very_conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 0,
            maxSingleAssetPct: 10,
          },
        },
      },
      pricesByIsin: pricesFor([GAMING_ISIN]),
      amount: portfolioInput.amount,
    });
    expect(result.candidates).toEqual([]);
    expect(result.filterAudit.stages.preferencePriority).toEqual(
      expect.objectContaining({
        applied: false,
        detectedCount: 1,
        eligibleCount: 0,
      })
    );
    expect(result.filterAudit.stages.preferencePriority.detected[0]).toEqual(
      expect.objectContaining({
        isin: GAMING_ISIN,
        eligible: false,
        exclusionReason: 'risk_profile_excludes_equity',
      })
    );
  });
  test('preserves the selected architecture without deriving an equity count from maxSingleAssetPct', () => {
    const defensive = Array.from(
      {
        length: 4,
      },
      (_unused, index) => ({
        isin: `TEST-BOND-${index + 1}`,
        k: 'ETF_BD',
        label: `Bond ${index + 1}`,
        assetClass: 'bonds',
        categoryId: `BD_${index + 1}`,
        role: 'core',
        membershipRank: 1,
        membershipRiskLabel: 'low',
        x: 1,
        price: 100,
        minimumWeight: 1,
        groupIds: [],
        blockIds: [],
      })
    );
    const equities = [
      ['TEST-EQ-CORE', 'EQ_ALL_WORLD_CORE', 'core'],
      ['TEST-EQ-MINVOL', 'EQ_FACTOR_MINVOL_TILT', 'tilt'],
      ['TEST-EQ-QUALITY', 'EQ_FACTOR_QUALITY_TILT', 'tilt'],
    ].map(([isin, categoryId, role], index) => ({
      isin,
      k: 'ETF_EQ',
      label: `Equity ${index + 1}`,
      assetClass: 'equity',
      categoryId,
      role,
      membershipRank: 1,
      membershipRiskLabel: 'medium',
      x: 3,
      price: 100,
      minimumWeight: 1,
      groupIds: [],
      blockIds: [],
    }));
    const enrichedCandidates = [...defensive, ...equities];
    const compact = enrichedCandidates.map((row) => ({
      i: row.isin,
      k: row.k,
      l: row.label,
      ac: row.assetClass,
      cat: row.categoryId,
      role: row.role,
      rank: row.membershipRank,
      risk: row.membershipRiskLabel,
      x: row.x,
      p: row.price,
      mw: row.minimumWeight,
    }));
    const source = {
      candidates: compact,
      enrichedCandidates,
      stats: {
        candidateLimit: 4,
      },
      filterAudit: {
        stages: {},
      },
    };
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: source,
      shapingReview: {
        applied: true,
        reason: 'global core',
        equityArchitecturePolicyReview: {
          selectedArchitecture: 'global_core',
        },
      },
      portfolioInput: {
        amount: 50000,
        objective: 'moderate_growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'auto',
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxEquityPct: 35,
            maxSingleAssetPct: 15,
          },
        },
      },
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    expect(result.candidates).toHaveLength(4);
    expect(result.candidates.filter((row) => row.ac === 'equity')).toHaveLength(1);
    expect(result.stats).toEqual(
      expect.objectContaining({
        selectedArchitecture: 'global_core',
        architectureFeasibleAfterCompression: true,
      })
    );
    expect(result.filterAudit.stages.architectureBackfill.added).toHaveLength(1);
    expect(result.filterAudit.stages.architectureBackfill.displaced).toHaveLength(1);
  });
  test('restores every modular-core requirement when compression initially removes both components', () => {
    const rows = [
      ['BOND-1', 'ETF_BD', 'bonds', 'BD_GOV_SHORT_CORE'],
      ['BOND-2', 'ETF_BD', 'bonds', 'BD_GLOBAL_AGG_CORE'],
      ['BOND-3', 'ETF_BD', 'bonds', 'BD_CORP_IG_OPT'],
      ['CASH', 'ETF_MM', 'cash', 'CASH_MMF_CORE'],
      ['DEVELOPED', 'ETF_EQ', 'equity', 'EQ_DEV_WORLD_CORE'],
      ['EMERGING', 'ETF_EQ', 'equity', 'EQ_EM_CORE'],
    ];
    const enrichedCandidates = rows.map(([isin, k, assetClass, categoryId]) => ({
      isin,
      k,
      label: isin,
      assetClass,
      categoryId,
      role: 'core',
      membershipRank: 1,
      membershipRiskLabel: assetClass === 'equity' ? 'medium' : 'low',
      x: assetClass === 'equity' ? 3 : 1,
      price: 100,
      minimumWeight: 1,
      groupIds: [],
      blockIds: [],
    }));
    const source = {
      candidates: enrichedCandidates.map((row) => ({
        i: row.isin,
        k: row.k,
        l: row.label,
        ac: row.assetClass,
        cat: row.categoryId,
        role: row.role,
        rank: row.membershipRank,
        risk: row.membershipRiskLabel,
        x: row.x,
        p: row.price,
        mw: row.minimumWeight,
      })),
      enrichedCandidates,
      stats: {
        candidateLimit: 4,
      },
      filterAudit: {
        stages: {},
      },
    };
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: { ...source, architecture: 'modular_core' },
      shapingReview: {
        applied: true,
        concentrationPolicy: {
          architecture: 'modular_core',
        },
        equityArchitecturePolicyReview: {
          selectedArchitecture: 'modular_core',
        },
      },
      portfolioInput: {
        amount: 50000,
      },
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    expect(result.candidates.map((row) => row.cat)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(result.architectureFeasible).toBe(true);
    expect(result.filterAudit.stages.architectureBackfill.added).toHaveLength(2);
    expect(result.filterAudit.stages.architectureBackfill.displaced).toHaveLength(2);
  });
  test('applies architecture before the shortlist and preserves cash plus its required core', () => {
    const rows = [
      ['TEST-BOND-1', 'ETF_BD', 'bonds', 'BD_GOV_SHORT_CORE', 'core'],
      ['TEST-BOND-2', 'ETF_BD', 'bonds', 'BD_GLOBAL_AGG_CORE', 'core'],
      ['TEST-BOND-3', 'ETF_BD', 'bonds', 'BD_CORP_IG_OPT', 'optional'],
      ['TEST-CASH', 'ETF_MM', 'cash', 'CASH_MMF_CORE', 'core'],
      ['TEST-EQ-GLOBAL', 'ETF_EQ', 'equity', 'EQ_ALL_WORLD_CORE', 'core'],
      ['TEST-EQ-DEV', 'ETF_EQ', 'equity', 'EQ_DEV_WORLD_CORE', 'core'],
      ['TEST-EQ-EM', 'ETF_EQ', 'equity', 'EQ_EM_CORE', 'core'],
      ['TEST-EQ-MINVOL', 'ETF_EQ', 'equity', 'EQ_FACTOR_MINVOL_TILT', 'tilt'],
      ['TEST-EQ-QUALITY', 'ETF_EQ', 'equity', 'EQ_FACTOR_QUALITY_TILT', 'tilt'],
    ];
    const enrichedCandidates = rows.map(([isin, k, assetClass, categoryId, role]) => ({
      isin,
      k,
      label: isin,
      assetClass,
      categoryId,
      role,
      membershipRank: 1,
      membershipRiskLabel: assetClass === 'equity' ? 'medium' : 'low',
      x: assetClass === 'equity' ? 3 : 1,
      price: 100,
      minimumWeight: 1,
      groupIds: [],
      blockIds: [],
    }));
    const source = {
      candidates: enrichedCandidates.map((row) => ({
        i: row.isin,
        k: row.k,
        l: row.label,
        ac: row.assetClass,
        cat: row.categoryId,
        role: row.role,
        rank: row.membershipRank,
        risk: row.membershipRiskLabel,
        x: row.x,
        p: row.price,
        mw: row.minimumWeight,
      })),
      enrichedCandidates,
      stats: {
        candidateLimit: 4,
      },
      filterAudit: {
        stages: {},
      },
    };
    const portfolioInput = {
      amount: 50000,
      objective: 'moderate_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'auto',
      baseCurrency: 'EUR',
    };
    const riskProfileResult = {
      profile: {
        code: 'conservative',
        label: 'conservative',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 35,
          maxSingleAssetPct: 15,
          minLiquidityPct: 5,
        },
      },
    };
    const shaping = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse: source,
      portfolioInput,
      riskProfile: riskProfileResult,
      mode: 'enabled',
    });
    expect(shaping.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('global_core');
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: shaping.promptUniverse,
      shapingReview: shaping.review,
      portfolioInput,
      riskProfileResult,
      candidateLimits: {
        maxCandidates: 4,
      },
    });
    expect(result.candidates.map((row) => row.i)).toEqual(['TEST-BOND-1', 'TEST-BOND-2', 'TEST-CASH', 'TEST-EQ-GLOBAL']);
    expect(result.filterAudit.stages.equityArchitecture.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'TEST-EQ-DEV',
          reason: 'removed_by_global_core',
        }),
        expect.objectContaining({
          isin: 'TEST-EQ-EM',
          reason: 'removed_by_global_core',
        }),
      ])
    );
    expect(result.filterAudit.stages.architectureBackfill).toEqual(
      expect.objectContaining({
        architecture: 'global_core',
        feasible: true,
      })
    );
    expect(result.filterAudit.stages.architectureBackfill.displaced).toEqual(
      expect.not.arrayContaining([
        expect.objectContaining({
          isin: 'TEST-CASH',
        }),
      ])
    );
  });
  test('prompt block includes only compact rows and selection summary', () => {
    const result = build();
    const block = buildCandidateUniversePromptBlock(result);
    expect(block).toContain('UNIVERSO CANDIDATO');
    expect(block).toContain('SELEZIONE UNIVERSO');
    expect(block).toContain('strumenti:');
    expect(block).not.toContain('strumenti:\n[]');
    expect(block).not.toContain('candidateUniverse:');
    expect(block).toContain('"cat":"EQ_ALL_WORLD_CORE"');
    expect(block).toContain('"fee":0.2');
    expect(block).toContain('mw = peso percentuale intero minimo');
    expect(block).toContain('fee = costo annuo corrente del prodotto');
    expect(block).not.toContain('aumM');
    expect(block).not.toContain('patrimonio del fondo in milioni');
  });
  test('audit classifies a preference target rejected by a zero concentration budget as a policy exclusion', () => {
    const highYieldIsin = 'IE00BF3N7094';
    const cashIsin = 'LU0290358497';
    const portfolioInput = {
      amount: 50000,
      baseCurrency: 'EUR',
      objective: 'moderate_growth',
      horizonBucket: '1_3y',
      riskUsage: 'auto',
      instruments: 'dont_know',
      preferenceTags: ['gold'],
    };
    const riskProfileResult = {
      profile: {
        code: 'very_conservative',
        label: 'very_conservative',
      },
      constructionPolicy: {
        limits: {
          maxEquityPct: 20,
          maxCommoditiesPct: 0,
          maxSingleAssetPct: 20,
        },
      },
    };
    const source = buildCandidateUniverseForPromptV1({
      universeAssets: [
        asset(highYieldIsin, {
          k: 'ETF_BD',
          l: '€ High Yield Corp',
          preferenceThemeIds: ['gold'],
          x: 2,
          quoteCurrency: 'EUR',
          hedged: false,
          hedgeTo: null,
        }),
        asset(cashIsin, {
          k: 'ETF_MM',
          l: 'EUR Overnight',
          x: 1,
          quoteCurrency: 'EUR',
          hedged: false,
          hedgeTo: null,
        }),
      ],
      universeMemberships: [
        membership(highYieldIsin, 'BD_HIGH_YIELD_SAT', {
          riskLabel: 'medium',
        }),
        membership(cashIsin, 'CASH_MMF_CORE', {
          riskLabel: 'low',
        }),
      ],
      taxonomy: {
        categories: [
          category('BD_HIGH_YIELD_SAT', {
            assetClass: 'bonds',
            role: 'satellite',
          }),
          category('CASH_MMF_CORE', {
            assetClass: 'cash',
            role: 'core',
          }),
        ],
      },
      portfolioInput,
      riskProfileResult,
      pricesByIsin: pricesFor([highYieldIsin, cashIsin]),
      amount: portfolioInput.amount,
    });
    const shaping = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse: source,
      portfolioInput,
      riskProfile: riskProfileResult,
      mode: 'enabled',
    });
    const result = finalizeCandidateUniverseForPromptV1({
      candidateUniverse: source,
      shapedPromptUniverse: shaping.promptUniverse,
      shapingReview: shaping.review,
      portfolioInput,
      candidateLimits: {
        maxCandidates: 35,
      },
    });
    expect(result.filterAudit.version).toBe('candidate_filter_v5');
    expect(result.filterAudit.stages.preferencePriority.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: highYieldIsin,
          finalStage: 'concentration_policy',
          finalReason: 'policy_cap_zero',
        }),
      ])
    );
    expect(result.filterAudit.stages.concentrationPolicy.excluded).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: highYieldIsin,
          reason: 'policy_cap_zero',
        }),
      ])
    );
    expect(result.filterAudit.stages.equityArchitecture.excluded).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: highYieldIsin,
        }),
      ])
    );
  });
});
describe('finalizeCompactCandidateUniverseForPromptV1', () => {
  function interleavedGbpCoreCandidates(order) {
    const candidates = [
      {
        i: 'IE00BYVDRF92',
        k: 'ETF_EQ',
        l: 'UBS MSCI ACWI GBP Hedged',
        cat: 'EQ_ALL_WORLD_CORE',
        rank: 5,
        x: 3,
        qc: 'GBP',
        h: true,
        ht: 'GBP',
      },
      {
        i: 'IE00B579F325',
        k: 'ETC',
        l: 'Gold',
        cat: 'CM_GOLD_OPT',
        rank: 1,
        x: 3,
        qc: 'USD',
        h: false,
      },
      {
        i: 'IE00B3YLTY66',
        k: 'ETF_EQ',
        l: 'ACWI IMI',
        cat: 'EQ_ALL_WORLD_CORE',
        rank: 1,
        x: 3,
        qc: 'USD',
        h: false,
      },
    ];
    return {
      candidates: order.map((index) => candidates[index]),
      architecture: 'global_core',
    };
  }

  const gbpCoreTaxonomy = {
    categories: [category('EQ_ALL_WORLD_CORE'), category('CM_GOLD_OPT', { assetClass: 'commodities', role: 'optional' })],
  };
  const gbpHedgeInput = { amount: 60000, baseCurrency: 'GBP', currencyHedge: 'reduce_fx_risk' };

  test.each([[[0, 1, 2]], [[0, 2, 1]], [[1, 0, 2]], [[1, 2, 0]], [[2, 0, 1]], [[2, 1, 0]]])(
    'retains the GBP-hedged global core under category compression for input order %j',
    (order) => {
      // Real M25-24 regression: the hedge preference and cross-category rank scores
      // formed a comparison cycle, so inserting gold could remove the preferred core.
      const result = finalizeCompactCandidateUniverseForPromptV1({
        promptUniverse: interleavedGbpCoreCandidates(order),
        taxonomy: gbpCoreTaxonomy,
        portfolioInput: gbpHedgeInput,
        candidateLimits: { maxCandidates: 2 },
      });

      expect(result.promptUniverse.candidates.map((row) => row.i)).toEqual(['IE00BYVDRF92', 'IE00B579F325']);
      expect(result.review).toMatchObject({ applied: true, finalCandidateCount: 2, architectureFeasible: true });
    }
  );

  test.each(['none', 'bonds_only', 'dont_know'])(
    'does not force an equity hedge during compression when the mode is %s',
    (currencyHedge) => {
      const result = finalizeCompactCandidateUniverseForPromptV1({
        promptUniverse: interleavedGbpCoreCandidates([0, 1, 2]),
        taxonomy: gbpCoreTaxonomy,
        portfolioInput: { ...gbpHedgeInput, currencyHedge },
        candidateLimits: { maxCandidates: 2 },
      });

      expect(result.promptUniverse.candidates.map((row) => row.i)).toEqual(['IE00B3YLTY66', 'IE00B579F325']);
    }
  );

  test.each([
    { existingHoldings: [{ isin: 'IE00B3YLTY66', weight: 40 }] },
    { requestedChanges: { isinConstraints: [{ action: 'keep', isin: 'IE00B3YLTY66' }] } },
    { requestedChanges: { isinConstraints: [{ action: 'add', isin: 'IE00B3YLTY66' }] } },
  ])('retains a protected holding alongside the preferred hedged alternative: %j', (protection) => {
    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: interleavedGbpCoreCandidates([0, 1, 2]),
      taxonomy: gbpCoreTaxonomy,
      portfolioInput: gbpHedgeInput,
      candidateLimits: { maxCandidates: 2 },
      ...protection,
    });

    expect(result.promptUniverse.candidates.map((row) => row.i)).toEqual(['IE00BYVDRF92', 'IE00B3YLTY66']);
    expect(result.review.protectedCandidateBackfill.unresolved).toEqual([]);
    expect(result.review.architectureFeasible).toBe(true);
  });

  test('orders the preferred core without removing alternatives when compression is unnecessary', () => {
    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: interleavedGbpCoreCandidates([0, 1, 2]),
      taxonomy: gbpCoreTaxonomy,
      portfolioInput: gbpHedgeInput,
      candidateLimits: { maxCandidates: 3 },
    });

    expect(result.promptUniverse.candidates.filter((row) => row.cat === 'EQ_ALL_WORLD_CORE').map((row) => row.i)).toEqual([
      'IE00BYVDRF92',
      'IE00B3YLTY66',
    ]);
    expect(result.promptUniverse.candidates).toHaveLength(3);
    expect(result.review.applied).toBe(false);
  });

  test('limits portfolio-aware flows while preserving architecture, existing holdings and requested additions', () => {
    const categories = Array.from(
      {
        length: 15,
      },
      (_unused, index) => {
        let categoryId = `CATEGORY_${index + 1}`;
        if (index === 0) categoryId = 'EQ_DEV_WORLD_CORE';
        else if (index === 1) categoryId = 'EQ_EM_CORE';
        return category(categoryId, {
          assetClass: index < 2 ? 'equity' : 'bonds',
          role: index < 2 ? 'core' : 'optional',
        });
      }
    );
    const candidates = categories.flatMap((categoryRow, categoryIndex) =>
      Array.from(
        {
          length: 3,
        },
        (_unused, candidateIndex) => ({
          i: `COMPACT-${categoryIndex + 1}-${candidateIndex + 1}`,
          k: categoryIndex < 2 ? 'ETF_EQ' : 'ETF_BD',
          l: `Compact ${categoryIndex + 1}-${candidateIndex + 1}`,
          cat: categoryRow.id,
          rank: candidateIndex + 1,
          x: categoryIndex < 2 ? 3 : 1,
        })
      )
    );
    candidates.architecture = 'modular_core';
    candidates.aggregateBudgets = {
      tilts: 15,
    };
    const existingIsin = candidates[candidates.length - 1].i;
    const requestedAddIsin = candidates[candidates.length - 2].i;
    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: candidates,
      taxonomy: {
        categories,
      },
      portfolioInput: {
        amount: 50000,
      },
      existingHoldings: [
        {
          isin: existingIsin,
          weight: 5,
        },
      ],
      requestedChanges: {
        addIsins: [requestedAddIsin],
      },
    });
    expect(result.promptUniverse).toHaveLength(35);
    expect(result.promptUniverse.map((row) => row.i)).toEqual(
      expect.arrayContaining(['COMPACT-1-1', 'COMPACT-2-1', existingIsin, requestedAddIsin])
    );
    expect(result.promptUniverse.every((row) => row.ac === 'equity' || row.ac === 'bonds')).toBe(true);
    expect(result.promptUniverse.architecture).toBe('modular_core');
    expect(result.promptUniverse.aggregateBudgets).toEqual({
      tilts: 15,
    });
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        candidateLimit: 35,
        beforeCount: 45,
        finalCandidateCount: 35,
        architectureFeasible: true,
      })
    );
    expect(result.review.protectedCandidateBackfill.unresolved).toEqual([]);
  });

  test('keeps one base-currency defensive candidate per available category when FX protection is requested', () => {
    const defensiveCategoryIds = [
      'CASH_MMF_CORE',
      'CASH_ULTRASHORT_OPT',
      'BD_GOV_SHORT_CORE',
      'BD_GLOBAL_AGG_CORE',
      'BD_GOV_GLOBAL_CORE',
      'BD_CORP_IG_OPT',
      'BD_INFLATION_LINKED_TILT',
    ];
    const categories = [
      category('EQ_ALL_WORLD_CORE'),
      ...defensiveCategoryIds.map((categoryId) =>
        category(categoryId, {
          assetClass: categoryId === 'CASH_MMF_CORE' ? 'cash' : 'bonds',
          role: 'core',
        })
      ),
    ];
    const candidates = categories.flatMap((categoryRow, categoryIndex) => {
      if (categoryIndex === 0) {
        return [
          {
            i: 'EQUITY-CORE',
            k: 'ETF_EQ',
            l: 'Equity core',
            ac: 'equity',
            cat: categoryRow.id,
            rank: 1,
            x: 3,
            qc: 'USD',
          },
        ];
      }

      const k = categoryRow.id === 'CASH_MMF_CORE' ? 'ETF_MM' : 'ETF_BD';
      const assetClass = categoryRow.id === 'CASH_MMF_CORE' ? 'cash' : 'bonds';
      return [
        {
          i: `EUR-${categoryIndex}`,
          k,
          l: `EUR defensive ${categoryIndex}`,
          ac: assetClass,
          cat: categoryRow.id,
          rank: 1,
          x: 1,
          qc: 'EUR',
          h: false,
        },
        {
          i: `CHF-${categoryIndex}`,
          k,
          l: `CHF defensive ${categoryIndex}`,
          ac: assetClass,
          cat: categoryRow.id,
          rank: 4,
          x: 1,
          qc: 'CHF',
          h: true,
          ht: 'CHF',
        },
        {
          i: `USD-${categoryIndex}`,
          k,
          l: `USD defensive ${categoryIndex}`,
          ac: assetClass,
          cat: categoryRow.id,
          rank: 2,
          x: 1,
          qc: 'USD',
          h: true,
          ht: 'USD',
        },
        {
          i: `GBP-${categoryIndex}`,
          k,
          l: `GBP defensive ${categoryIndex}`,
          ac: assetClass,
          cat: categoryRow.id,
          rank: 3,
          x: 1,
          qc: 'GBP',
          h: true,
          ht: 'GBP',
        },
      ];
    });

    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: candidates,
      taxonomy: { categories },
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'CHF',
        currencyHedge: 'bonds_only',
      },
      candidateLimits: {
        maxCandidates: 15,
      },
    });

    expect(result.promptUniverse).toHaveLength(15);
    for (let categoryIndex = 1; categoryIndex < categories.length; categoryIndex += 1) {
      expect(result.promptUniverse.map((row) => row.i)).toContain(`CHF-${categoryIndex}`);
    }
    expect(result.review.currencyDefensiveBackfill).toEqual(
      expect.objectContaining({
        applied: true,
        baseCurrency: 'CHF',
        mode: 'bonds_only',
        categoryCount: 7,
        unresolved: [],
      })
    );
    expect(result.review.currencyCompatibility).toEqual(
      expect.objectContaining({
        applied: true,
        baseCurrency: 'CHF',
      })
    );
    expect(result.review.currencyCompatibility.excluded).toHaveLength(14);
    expect(result.promptUniverse.map((row) => row.i)).not.toEqual(expect.arrayContaining(['USD-1', 'GBP-1']));
  });

  test.each([
    ['all', 'CHF-HEDGED'],
    ['none', 'UNHEDGED'],
    ['dont_know', 'CHF-HEDGED'],
  ])('filters an imported third-currency hedge and orders the compatible core for mode %s', (mode, expectedFirst) => {
    const categories = [category('EQ_DEV_WORLD_CORE', { assetClass: 'equity', role: 'core' })];
    const candidates = [
      {
        i: 'GBP-HEDGED-EXISTING',
        k: 'ETF_EQ',
        l: 'World GBP-H',
        ac: 'equity',
        cat: 'EQ_DEV_WORLD_CORE',
        rank: 1,
        x: 3,
        qc: 'GBP',
        h: true,
        ht: 'GBP',
      },
      {
        i: 'CHF-HEDGED',
        k: 'ETF_EQ',
        l: 'World CHF-H',
        ac: 'equity',
        cat: 'EQ_DEV_WORLD_CORE',
        rank: 2,
        x: 3,
        qc: 'CHF',
        h: true,
        ht: 'CHF',
      },
      {
        i: 'UNHEDGED',
        k: 'ETF_EQ',
        l: 'World unhedged',
        ac: 'equity',
        cat: 'EQ_DEV_WORLD_CORE',
        rank: 3,
        x: 3,
        qc: 'USD',
        h: false,
      },
    ];

    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: candidates,
      taxonomy: { categories },
      portfolioInput: { amount: 50000, baseCurrency: 'CHF', currencyHedge: mode },
      existingHoldings: [{ isin: 'GBP-HEDGED-EXISTING', weight: 50 }],
      candidateLimits: { maxCandidates: 2, maxAlternativesPerCategory: 1 },
    });

    expect(result.promptUniverse[0].i).toBe(expectedFirst);
    expect(result.promptUniverse.map((row) => row.i)).not.toContain('GBP-HEDGED-EXISTING');
    expect(result.review.currencyCompatibility.excluded).toEqual([
      expect.objectContaining({
        isin: 'GBP-HEDGED-EXISTING',
        reason: 'third_currency_hedge_incompatible',
      }),
    ]);
  });

  test('does not reserve defensive currency candidates when no hedge preference is requested', () => {
    const categories = Array.from({ length: 12 }, (_unused, index) =>
      category(`BD_DEFENSIVE_${index + 1}`, { assetClass: 'bonds', role: 'core' })
    );
    const candidates = categories.flatMap((categoryRow, categoryIndex) =>
      ['EUR', 'USD', 'GBP', 'CHF'].map((currency, currencyIndex) => ({
        i: `${currency}-${categoryIndex + 1}`,
        k: 'ETF_BD',
        l: `${currency} defensive ${categoryIndex + 1}`,
        ac: 'bonds',
        cat: categoryRow.id,
        rank: currencyIndex + 1,
        x: 1,
        qc: currency,
        h: currency !== 'EUR',
        ...(currency !== 'EUR' ? { ht: currency } : {}),
      }))
    );

    const result = finalizeCompactCandidateUniverseForPromptV1({
      promptUniverse: candidates,
      taxonomy: { categories },
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'CHF',
        currencyHedge: 'none',
      },
    });

    expect(result.review.currencyDefensiveBackfill).toEqual(
      expect.objectContaining({
        applied: false,
        requestedIsins: [],
        restored: [],
      })
    );
  });
});
