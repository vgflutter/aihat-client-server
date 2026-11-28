const fs = require('fs');

const { CATEGORY_CONSTRUCTION_META } = require('./categoryConstructionMeta.service');

const {
  buildConstructionQualityRetryIssues,
  buildConstructionQualityRetryPrompt,
  compareEquityConstructionQuality,
  reviewEquityConstructionQuality,
} = require('./constructionQualityReview.service');

function candidate(isin, categoryId, overrides = {}) {
  return {
    i: isin,
    k: 'ETF_EQ',
    l: categoryId,
    ac: 'equity',
    cat: categoryId,
    role: CATEGORY_CONSTRUCTION_META[categoryId]?.constructionRole || 'optional',
    ...overrides,
  };
}

function holding(isin, weight, name = isin) {
  return {
    isin,
    name,
    weight,
  };
}

function review(rows) {
  return reviewEquityConstructionQuality(
    {
      holdings: rows.map((row) => holding(row.isin, row.weight, row.name || row.categoryId)),
    },
    rows.map((row) => candidate(row.isin, row.categoryId, row.candidate || {}))
  );
}

function warningCodes(result) {
  return result.overlapWarnings.map((warning) => warning.code);
}

function tiltWarningCodes(result) {
  return result.equityTiltBudgetReview.warnings.map((warning) => warning.code);
}

describe('CATEGORY_CONSTRUCTION_META', () => {
  test('covers all equity categories in the real universe export when available', () => {
    const universePath =
      process.env.PORTFOLIO_UNIVERSE_REVIEW_PATH ||
      '/Users/vincenzo/Downloads/universe-llm-review-universe_set_default_v1-2026-07-07-20-47-46.json';
    if (!fs.existsSync(universePath)) return;
    let serializedUniverse;

    try {
      serializedUniverse = fs.readFileSync(universePath, 'utf8');
    } catch (error) {
      if (error?.code === 'EACCES' || error?.code === 'EPERM') return;
      throw error;
    }

    const universe = JSON.parse(serializedUniverse);
    const equityCategoryIds = (universe.taxonomy?.categories || [])
      .filter((category) => category.assetClass === 'equity')
      .map((category) => category.id);
    const missing = equityCategoryIds.filter((categoryId) => !CATEGORY_CONSTRUCTION_META[categoryId]);
    expect(missing).toEqual([]);
  });
});
describe('reviewEquityConstructionQuality', () => {
  test('detects ACWI plus World Dev overlap', () => {
    const result = review([
      {
        isin: 'IE00B3YLTY66',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 30,
      },
      {
        isin: 'IE00B4L5Y983',
        categoryId: 'EQ_DEV_WORLD_CORE',
        weight: 20,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('mixed_overlap');
    expect(warningCodes(result)).toContain('GLOBAL_CORE_WITH_DEVELOPED_CORE');
  });
  test('detects ACWI plus large EM tilt', () => {
    const result = review([
      {
        isin: 'IE00B3YLTY66',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 35,
      },
      {
        isin: 'IE00BKM4GZ66',
        categoryId: 'EQ_EM_CORE',
        weight: 15,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('global_core');
    expect(warningCodes(result)).toContain('GLOBAL_CORE_WITH_EM_TILT_TOO_LARGE');
  });
  test('detects ACWI plus oversized regional tilts', () => {
    const result = review([
      {
        isin: 'IE00B3YLTY66',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 35,
      },
      {
        isin: 'IE00B4K48X80',
        categoryId: 'EQ_EUROPE_BROAD_OPT',
        weight: 5,
      },
      {
        isin: 'IE00B4L5YX21',
        categoryId: 'EQ_JAPAN_BROAD_OPT',
        weight: 5,
      },
      {
        isin: 'LU1681044993',
        categoryId: 'EQ_HOME_BIAS_OPT',
        weight: 5,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('mixed_overlap');
    expect(warningCodes(result)).toContain('GLOBAL_CORE_WITH_REGIONAL_TILTS_TOO_LARGE');
    expect(warningCodes(result)).toContain('TOO_MANY_REGIONAL_EQUITY_BLOCKS');
  });
  test('detects World Dev plus World ex-USA overlap', () => {
    const result = review([
      {
        isin: 'IE00B4L5Y983',
        categoryId: 'EQ_DEV_WORLD_CORE',
        weight: 30,
      },
      {
        isin: 'IE0006WW1TQ4',
        categoryId: 'EQ_DEV_EXUS_OPT',
        weight: 15,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('mixed_overlap');
    expect(warningCodes(result)).toContain('DEVELOPED_WITH_WORLD_EX_US_OVERLAP');
  });
  test('accepts World Dev plus EM as modular core without warning severity warnings', () => {
    const result = review([
      {
        isin: 'IE00B4L5Y983',
        categoryId: 'EQ_DEV_WORLD_CORE',
        weight: 45,
      },
      {
        isin: 'IE00BKM4GZ66',
        categoryId: 'EQ_EM_CORE',
        weight: 10,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('modular_core');
    expect(result.overlapWarnings.filter((warning) => warning.severity === 'warning')).toEqual([]);
  });
  test('returns none without warnings when there is no equity', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [holding('LU0290358497', 50), holding('IE00B3VTMJ91', 50)],
      },
      [
        {
          i: 'LU0290358497',
          k: 'ETF_MM',
          l: 'Cash',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
        },
        {
          i: 'IE00B3VTMJ91',
          k: 'ETF_BD',
          l: 'Bond',
          ac: 'bonds',
          cat: 'BD_GOV_SHORT_CORE',
          role: 'core',
        },
      ]
    );
    expect(result.equityArchitectureDetected).toBe('none');
    expect(result.equityHoldings).toEqual([]);
    expect(result.overlapWarnings).toEqual([]);
  });
  test('detects single stock, sector and thematic equity as info only', () => {
    const result = review([
      {
        isin: 'US02079K3059',
        categoryId: 'STOCK_LARGE_OPT',
        weight: 3,
        candidate: {
          k: 'STOCK',
        },
      },
      {
        isin: 'IE00BMC38736',
        categoryId: 'EQ_SECTOR_SAT',
        weight: 4,
      },
      {
        isin: 'IE00BDVPNG13',
        categoryId: 'EQ_THEME_SAT',
        weight: 5,
      },
    ]);
    expect(warningCodes(result)).toEqual(['SINGLE_STOCK_OR_SATELLITE_EQUITY_PRESENT']);
    expect(result.overlapWarnings[0].severity).toBe('info');
  });
  test('keeps MinVol classified as a tilt instead of promoting it to a separate architecture', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [holding('IE00B8FHGS14', 15, 'World MinVol')],
      },
      [candidate('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT')],
      {
        selectedArchitecture: 'global_core',
        policiesByIsin: {
          IE00B8FHGS14: {
            constructionClass: 'equity_minvol_tilt',
            budgetGroup: 'tilts',
          },
        },
      }
    );
    expect(result.equityArchitectureDetected).toBe('unclassified');
    expect(result.equityHoldings[0]).toMatchObject({
      categoryId: 'EQ_FACTOR_MINVOL_TILT',
      equityArchitectureRole: 'factor_tilt',
      effectiveConstructionClass: 'equity_minvol_tilt',
    });
    expect(result.staticCategoryMetrics).toMatchObject({
      semantics: 'static_category',
      equityCorePct: 0,
      equityTiltPct: 15,
    });
    expect(result.effectiveConstructionMetrics).toMatchObject({
      semantics: 'effective_construction',
      equityCorePct: 0,
      equityTiltPct: 15,
      policyClassificationCoveragePct: 100,
    });
    expect(result.equityTiltBudgetReview.semantics).toBe('static_taxonomy');
  });
  test('reports thematic equity as an effective satellite without changing its static category role', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [holding('IE00BLR6Q544', 7, 'Video Games & Esports')],
      },
      [candidate('IE00BLR6Q544', 'EQ_THEME_SAT')],
      {
        policiesByIsin: {
          IE00BLR6Q544: {
            constructionClass: 'equity_thematic',
            budgetGroup: 'satellites',
          },
        },
      }
    );
    expect(result.staticCategoryMetrics).toMatchObject({
      equityCorePct: 0,
      equityTiltPct: 7,
    });
    expect(result.effectiveConstructionMetrics).toMatchObject({
      equityCorePct: 0,
      equityTiltPct: 0,
      equitySatellitePct: 7,
    });
  });
  test('does not report an optional US regional sleeve as effective core in a modular architecture', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [
          holding('DEVELOPED', 45, 'Developed World'),
          holding('EMERGING', 10, 'Emerging Markets'),
          holding('USA', 15, 'S&P 500'),
        ],
      },
      [
        candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE'),
        candidate('EMERGING', 'EQ_EM_CORE'),
        candidate('USA', 'EQ_US_BROAD_OPT'),
      ],
      {
        selectedArchitecture: 'modular_core',
        policiesByIsin: {
          DEVELOPED: {
            constructionClass: 'developed_equity_core',
            budgetGroup: null,
          },
          EMERGING: {
            constructionClass: 'emerging_markets_core',
            budgetGroup: null,
          },
          USA: {
            constructionClass: 'regional_optional_tilt',
            budgetGroup: 'tilts',
          },
        },
      }
    );
    expect(result.effectiveConstructionMetrics).toMatchObject({
      equityCorePct: 55,
      equityTiltPct: 15,
      equitySatellitePct: 0,
    });
    expect(result.equityHoldings.find((row) => row.isin === 'USA')).toMatchObject({
      effectiveConstructionClass: 'regional_optional_tilt',
    });
  });
  test('uses unclassified instead of regional_modular when no regional architecture is present', () => {
    const result = review([
      {
        isin: 'IE00BDVPNG13',
        categoryId: 'EQ_THEME_SAT',
        weight: 5,
      },
    ]);
    expect(result.equityArchitectureDetected).toBe('unclassified');
    expect(result.equityHoldings[0].equityArchitectureRole).toBe('thematic_tilt');
  });
  test('flags a global-core tilt budget caused by manual equity target above max single asset', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [
          holding('IE00B3YLTY66', 20, 'ACWI IMI'),
          holding('LU1681044993', 15, 'MSCI Switzerland'),
          holding('IE00B1FZS350', 10, 'Dev REIT'),
        ],
      },
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT'),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT'),
      ],
      {
        selectedArchitecture: 'global_core',
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 20,
            },
          },
        },
        portfolioInput: {
          allocation: {
            equities: 45,
          },
        },
      }
    );
    expect(result.equityTiltBudgetReview).toMatchObject({
      equityTotalPct: 45,
      equityCorePct: 20,
      homeBiasPct: 15,
      reitPct: 10,
      coreShareOfEquityPct: 44.44,
    });
    expect(tiltWarningCodes(result)).toEqual(
      expect.arrayContaining(['GLOBAL_CORE_HOME_BIAS_ABOVE_10', 'GLOBAL_CORE_LOW_CORE_SHARE'])
    );
    expect(tiltWarningCodes(result)).not.toContain('EQUITY_TARGET_FORCES_TILT_USAGE');
  });
  test('does not flag severe tilt budget warnings for a healthy global-core mix', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [
          holding('IE00B3YLTY66', 30, 'ACWI IMI'),
          holding('LU1681044993', 5, 'MSCI Switzerland'),
          holding('IE00B1FZS350', 5, 'Dev REIT'),
        ],
      },
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT'),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT'),
      ],
      {
        selectedArchitecture: 'global_core',
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 30,
            },
          },
        },
        portfolioInput: {
          allocation: {
            equities: 40,
          },
        },
      }
    );
    expect(result.equityTiltBudgetReview.coreShareOfEquityPct).toBe(75);
    expect(result.equityTiltBudgetReview.warnings.filter((warning) => warning.severity === 'warning')).toEqual([]);
  });
  test('flags modular-core regional and REIT tilt budget above 10%', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [
          holding('IE00B4L5Y983', 20, 'World Dev'),
          holding('IE00BKM4GZ66', 20, 'EM IMI'),
          holding('IE00B4K48X80', 15, 'Europe'),
          holding('IE00B1FZS350', 15, 'Dev REIT'),
        ],
      },
      [
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT'),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT'),
      ],
      {
        selectedArchitecture: 'modular_core',
      }
    );
    expect(tiltWarningCodes(result)).toEqual(
      expect.arrayContaining(['MODULAR_CORE_REGIONAL_TILT_ABOVE_10', 'MODULAR_CORE_REIT_TILT_ABOVE_10'])
    );
  });
  test('returns an empty tilt budget review when there is no equity', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [holding('LU0290358497', 100, 'Cash')],
      },
      [
        {
          i: 'LU0290358497',
          k: 'ETF_MM',
          l: 'Cash',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
        },
      ],
      {
        selectedArchitecture: 'none',
      }
    );
    expect(result.equityTiltBudgetReview).toMatchObject({
      equityTotalPct: 0,
      equityCorePct: 0,
      equityTiltPct: 0,
      warnings: [],
    });
    expect(result.equityTiltBudgetReview.notes).toContain('No equity holdings selected.');
  });
  test('classifies imported holdings from their persisted category even when shaping removed them from candidates', () => {
    const result = reviewEquityConstructionQuality(
      {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            weightPct: 35,
          },
          {
            isin: 'IE00B4K48X80',
            categoryId: 'EQ_EUROPE_BROAD_OPT',
            assetClass: 'equity',
            weightPct: 15,
          },
        ],
      },
      [candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE')]
    );
    expect(result.classificationCoverage).toMatchObject({
      equityHoldingsCount: 2,
      classifiedEquityHoldingsCount: 2,
      architectureCoveragePct: 100,
    });
    expect(result.staticCategoryMetrics).toMatchObject({
      globalCorePct: 35,
      regionalPct: 15,
    });
  });
});
describe('compareEquityConstructionQuality', () => {
  test('detects a real improvement when a persistent EM warning has lower overlap magnitude', () => {
    const baseline = review([
      {
        isin: 'GLOBAL_BASE',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 40,
      },
      {
        isin: 'EM_BASE',
        categoryId: 'EQ_EM_CORE',
        weight: 30,
      },
    ]);
    const final = review([
      {
        isin: 'GLOBAL_FINAL',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 55,
      },
      {
        isin: 'EM_FINAL',
        categoryId: 'EQ_EM_CORE',
        weight: 20,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(comparison.constructionSignalVerdict).toBe('improved');
    expect(comparison.warningCountChange).toMatchObject({
      baseline: 1,
      final: 1,
      delta: 0,
    });
    expect(comparison.metricDeltas.emergingOverlapExcessPct).toEqual({
      before: 25,
      after: 15,
      delta: -10,
    });
  });
  test('reports a trade-off instead of calling warning count growth an overall worsening', () => {
    const baseline = review([
      {
        isin: 'GLOBAL_BASE',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 25,
      },
      {
        isin: 'EM_BASE',
        categoryId: 'EQ_EM_CORE',
        weight: 25,
      },
    ]);
    const final = review([
      {
        isin: 'GLOBAL_FINAL',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 20,
      },
      {
        isin: 'EM_FINAL',
        categoryId: 'EQ_EM_CORE',
        weight: 15,
      },
      {
        isin: 'QUALITY',
        categoryId: 'EQ_FACTOR_QUALITY_TILT',
        weight: 15,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(comparison.constructionSignalVerdict).toBe('trade_off');
    expect(comparison.favorableSignals).toContain('emerging_overlap_excess');
    expect(comparison.adverseSignals).toContain('global_core_deficit_below_50');
  });
  test('uses exposure magnitude instead of a new binary mixed-architecture warning', () => {
    const baseline = review([
      {
        isin: 'GLOBAL_BASE',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 34.2,
      },
      {
        isin: 'EUROPE_BASE',
        categoryId: 'EQ_EUROPE_BROAD_OPT',
        weight: 16.8,
      },
    ]);
    const final = review([
      {
        isin: 'GLOBAL_FINAL',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 55,
      },
      {
        isin: 'EUROPE_FINAL',
        categoryId: 'EQ_EUROPE_BROAD_OPT',
        weight: 5,
      },
      {
        isin: 'SWISS_FINAL',
        categoryId: 'EQ_HOME_BIAS_OPT',
        weight: 10,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(comparison.warningCountChange.addedCodes).toContain('EQUITY_ARCHITECTURE_MIXED');
    expect(comparison.metricDeltas.regionalOverlapExcessPct).toEqual({
      before: 6.8,
      after: 5,
      delta: -1.8,
    });
    expect(comparison.constructionSignalVerdict).toBe('improved');
  });
  test('reports additional equivalent All-World products as an adverse construction signal', () => {
    const baseline = review([
      {
        isin: 'GLOBAL_BASE',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 50,
      },
    ]);
    const final = review([
      {
        isin: 'GLOBAL_A',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 30,
      },
      {
        isin: 'GLOBAL_B',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 30,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(comparison.constructionSignalVerdict).toBe('worsened');
    expect(comparison.metricDeltas.duplicateAllWorldAlternativeCount).toEqual({
      before: 0,
      after: 1,
      delta: 1,
    });
  });
  test('ignores sub-one-point exposure noise in the directional verdict while preserving the exact delta', () => {
    const baseline = review([
      {
        isin: 'GLOBAL_BASE',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 55.21,
      },
      {
        isin: 'EM_BASE',
        categoryId: 'EQ_EM_CORE',
        weight: 9.79,
      },
    ]);
    const final = review([
      {
        isin: 'GLOBAL_FINAL',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 55,
      },
      {
        isin: 'EM_FINAL',
        categoryId: 'EQ_EM_CORE',
        weight: 10,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(comparison.metricDeltas.emergingOverlapExcessPct.delta).toBe(0.21);
    expect(comparison.adverseSignals).not.toContain('emerging_overlap_excess');
    expect(comparison.constructionSignalVerdict).toBe('unchanged');
  });
  test('marks the transition inconclusive when imported equity architecture coverage is incomplete', () => {
    const baseline = reviewEquityConstructionQuality(
      {
        holdings: [
          {
            isin: 'KNOWN',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            weightPct: 40,
          },
          {
            isin: 'EXTERNAL',
            categoryId: 'PROVIDER_FALLBACK_EQUITY',
            assetClass: 'equity',
            weightPct: 60,
          },
        ],
      },
      [candidate('KNOWN', 'EQ_ALL_WORLD_CORE')]
    );
    const final = review([
      {
        isin: 'GLOBAL_FINAL',
        categoryId: 'EQ_ALL_WORLD_CORE',
        weight: 100,
      },
    ]);
    const comparison = compareEquityConstructionQuality(baseline, final);
    expect(baseline.classificationCoverage.architectureCoveragePct).toBe(40);
    expect(comparison).toMatchObject({
      comparable: false,
      constructionSignalVerdict: 'inconclusive',
    });
  });

  test('requests one retry when an adaptation increases measurable emerging overlap', () => {
    const candidateUniverse = [candidate('GLOBAL', 'EQ_ALL_WORLD_CORE'), candidate('EM', 'EQ_EM_CORE')];
    const baselineReview = reviewEquityConstructionQuality(
      {
        holdings: [
          { isin: 'GLOBAL', categoryId: 'EQ_ALL_WORLD_CORE', assetClass: 'equity', weight: 75 },
          { isin: 'EM', categoryId: 'EQ_EM_CORE', assetClass: 'equity', weight: 5 },
        ],
      },
      candidateUniverse
    );
    const proposal = {
      asset_allocation: { equities: 80, bonds: 20, commodities: 0, cash: 0 },
      holdings: [
        { isin: 'GLOBAL', weight: 65 },
        { isin: 'EM', weight: 15 },
      ],
    };

    const issues = buildConstructionQualityRetryIssues({ baselineReview, proposal, candidateUniverse });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'PORTFOLIO_CONSTRUCTION_QUALITY_WORSENED',
        severity: 'hard',
        retryKind: 'construction_quality',
        adverseSignals: ['emerging_overlap_excess'],
      }),
    ]);
    expect(buildConstructionQualityRetryPrompt('ORIGINAL', issues, { proposal })).toContain(
      'ONE-TIME CONSTRUCTION QUALITY RETRY'
    );
  });
  test('requests the same retry when an adaptation trades one overlap for a larger new overlap', () => {
    const candidateUniverse = [
      candidate('GLOBAL', 'EQ_ALL_WORLD_CORE'),
      candidate('EUROPE', 'EQ_EUROPE_BROAD_OPT'),
      candidate('EM', 'EQ_EM_CORE'),
    ];
    const baselineReview = reviewEquityConstructionQuality(
      {
        holdings: [
          { isin: 'GLOBAL', categoryId: 'EQ_ALL_WORLD_CORE', assetClass: 'equity', weight: 35 },
          { isin: 'EUROPE', categoryId: 'EQ_EUROPE_BROAD_OPT', assetClass: 'equity', weight: 15 },
        ],
      },
      candidateUniverse
    );
    const proposal = {
      asset_allocation: { equities: 50, bonds: 50, commodities: 0, cash: 0 },
      holdings: [
        { isin: 'GLOBAL', weight: 35 },
        { isin: 'EM', weight: 15 },
      ],
    };

    const issues = buildConstructionQualityRetryIssues({ baselineReview, proposal, candidateUniverse });
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'PORTFOLIO_CONSTRUCTION_QUALITY_WORSENED',
        constructionSignalVerdict: 'trade_off',
        adverseSignals: ['emerging_overlap_excess'],
      }),
    ]);
  });
});
