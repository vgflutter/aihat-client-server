const { buildExistingHoldingsExposureSummary } = require('./portfolioConstructionExposureSummary.service');

function equity(isin, cat, overrides = {}) {
  return {
    i: isin,
    isin,
    k: 'ETF_EQ',
    l: cat,
    ac: 'equity',
    cat,
    ...overrides,
  };
}

function bond(isin, cat = 'BD_GOV_SHORT_CORE', overrides = {}) {
  return {
    i: isin,
    isin,
    k: 'ETF_BD',
    l: cat,
    ac: 'bond',
    cat,
    ...overrides,
  };
}

function warningCodes(summary) {
  return summary.warnings.map((warning) => warning.code);
}

describe('buildExistingHoldingsExposureSummary', () => {
  test('classifies a baseline ACWI holding as global_core', () => {
    const promptUniverse = [equity('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI' })];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [{ isin: 'IE00B3YLTY66', weight: 0.4 }],
      promptUniverse,
    });

    expect(summary.totalHoldings).toBe(1);
    expect(summary.matchedHoldings).toBe(1);
    expect(summary.equityExposure.hasGlobalCore).toBe(true);
    expect(summary.equityExposure.architectureGuess).toBe('global_core');
    expect(summary.holdings[0]).toEqual(
      expect.objectContaining({
        exposureType: 'global',
        exposureKey: 'global_all_world',
        equityArchitectureRole: 'global_core',
        constructionRole: 'core',
      })
    );
  });

  test('classifies World Dev plus EM as modular_core', () => {
    const promptUniverse = [
      equity('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev' }),
      equity('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'EM IMI' }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [
        { isin: 'IE00B4L5Y983', weightPct: 35 },
        { isin: 'IE00BKM4GZ66', weightPct: 10 },
      ],
      promptUniverse,
    });

    expect(summary.equityExposure.hasDevelopedPlusEmergingCore).toBe(true);
    expect(summary.equityExposure.architectureGuess).toBe('modular_core');
    expect(summary.equityExposure.roles).toEqual(['developed_core', 'emerging_core']);
  });

  test('keeps small weights as percentages when the complete baseline vector sums to 100', () => {
    const existingHoldings = [
      { isin: 'CORE', name: 'Core', assetClass: 'equity', type: 'STOCK', weight: 98.7 },
      { isin: 'LUXURY', name: 'Luxury', assetClass: 'equity', type: 'STOCK', weight: 0.56 },
      { isin: 'PRIVATE_EQUITY', name: 'Private equity', assetClass: 'equity', type: 'STOCK', weight: 0.74 },
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings,
      promptUniverse: [],
    });

    expect(summary.holdings.map((holding) => holding.weightPct)).toEqual([98.7, 0.56, 0.74]);
  });

  test('warns when ACWI overlaps with World Dev plus EM', () => {
    const promptUniverse = [
      equity('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI' }),
      equity('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev' }),
      equity('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'EM IMI' }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [
        { isin: 'IE00B3YLTY66', weightPct: 40 },
        { isin: 'IE00B4L5Y983', weightPct: 20 },
        { isin: 'IE00BKM4GZ66', weightPct: 10 },
      ],
      promptUniverse,
    });

    expect(summary.equityExposure.architectureGuess).toBe('mixed_overlap');
    expect(warningCodes(summary)).toContain('BASELINE_GLOBAL_CORE_WITH_MODULAR_EXPOSURE');
  });

  test('warns when World Dev is held with World ex-USA', () => {
    const promptUniverse = [
      equity('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev' }),
      equity('IE0006WW1TQ4', 'EQ_DEV_EXUS_OPT', { l: 'World ex-USA' }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [
        { isin: 'IE00B4L5Y983', weightPct: 35 },
        { isin: 'IE0006WW1TQ4', weightPct: 15 },
      ],
      promptUniverse,
    });

    expect(warningCodes(summary)).toContain('BASELINE_DEVELOPED_WITH_WORLD_EX_US');
  });

  test('marks holdings outside the prompt universe without filtering them', () => {
    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [{ isin: 'US0378331005', name: 'Apple', assetClass: 'equity', type: 'STOCK', weightPct: 12 }],
      promptUniverse: [],
    });

    expect(summary.unmatchedHoldings).toBe(1);
    expect(summary.holdings[0]).toEqual(
      expect.objectContaining({
        isin: 'US0378331005',
        outOfUniverse: true,
        inPromptUniverse: false,
        source: 'baseline',
        equityArchitectureRole: 'single_stock',
      })
    );
    expect(warningCodes(summary)).toEqual(expect.arrayContaining(['BASELINE_OUT_OF_UNIVERSE_HOLDING']));
  });

  test('marks requested keep overlap as advisory only', () => {
    const promptUniverse = [
      equity('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI' }),
      equity('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev' }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [
        { isin: 'IE00B3YLTY66', weightPct: 45 },
        { isin: 'IE00B4L5Y983', weightPct: 20 },
      ],
      promptUniverse,
      requestedChanges: {
        keepIsins: ['IE00B3YLTY66'],
      },
    });

    expect(summary.holdings.find((holding) => holding.isin === 'IE00B3YLTY66')).toEqual(
      expect.objectContaining({
        requestedKeep: true,
      })
    );
    expect(summary.totalHoldings).toBe(2);
    expect(warningCodes(summary)).toContain('BASELINE_USER_KEEP_OVERLAP');
  });

  test('adds provider-resolved user additions to the summary without pruning them', () => {
    const promptUniverse = [
      equity('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev' }),
      equity('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'EM IMI', providerResolved: true }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [{ isin: 'IE00B4L5Y983', weightPct: 35 }],
      promptUniverse,
      requestedChanges: {
        isinConstraints: [{ action: 'add', isin: 'IE00BKM4GZ66', name: 'EM IMI', providerResolved: true }],
      },
    });

    const added = summary.holdings.find((holding) => holding.isin === 'IE00BKM4GZ66');
    expect(added).toEqual(
      expect.objectContaining({
        requestedAdd: true,
        providerResolved: true,
        source: 'provider_resolved',
        equityArchitectureRole: 'emerging_core',
      })
    );
    expect(summary.totalHoldings).toBe(2);
  });

  test('ignores non-equity holdings for architecture guess', () => {
    const promptUniverse = [
      bond('IE00B1FZS350'),
      { i: 'LU0290358497', k: 'ETF_MM', l: 'Money Market', ac: 'cash', cat: 'CASH_MMF_CORE' },
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: [
        { isin: 'IE00B1FZS350', weightPct: 70 },
        { isin: 'LU0290358497', weightPct: 30 },
      ],
      promptUniverse,
    });

    expect(summary.equityHoldings).toBe(0);
    expect(summary.nonEquityHoldings).toBe(2);
    expect(summary.equityExposure.architectureGuess).toBe('none');
  });

  test('recognizes regional, home bias, REIT and factor classifications', () => {
    const promptUniverse = [
      equity('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT', { l: 'Europe' }),
      equity('LU1681044993', 'EQ_HOME_BIAS_OPT', { l: 'MSCI Switzerland' }),
      equity('IE00B1FZS350', 'EQ_REIT_OPT', { l: 'Dev REIT' }),
      equity('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT', { l: 'World MinVol' }),
    ];

    const summary = buildExistingHoldingsExposureSummary({
      existingHoldings: promptUniverse.map((row) => ({ isin: row.i, weightPct: 10 })),
      promptUniverse,
    });

    expect(summary.equityExposure).toEqual(
      expect.objectContaining({
        hasRegionalTilt: true,
        hasHomeBias: true,
        hasReit: true,
        hasFactorTilt: true,
        architectureGuess: 'regional_only',
      })
    );
    expect(summary.equityExposure.exposureKeys).toEqual(
      expect.arrayContaining(['europe', 'switzerland', 'global_reit', 'factor_minvol'])
    );
  });
});
