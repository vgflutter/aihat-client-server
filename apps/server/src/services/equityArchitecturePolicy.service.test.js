const { applyEquityArchitecturePolicy } = require('./equityArchitecturePolicy.service');

function candidate(isin, cat, overrides = {}) {
  return {
    i: isin,
    k: 'ETF_EQ',
    l: cat,
    ac: 'equity',
    cat,
    role: 'core',
    ...overrides,
  };
}

function categories(result) {
  return result.candidates.map((row) => row.cat);
}

function removedCategories(result) {
  return result.review.removed.map((row) => row.categoryId);
}

function keptNames(result) {
  return result.review.kept.map((row) => row.name);
}

function removedNames(result) {
  return result.review.removed.map((row) => row.name);
}

function apply(
  rows,
  context,
  options = {
    enabled: true,
  }
) {
  return applyEquityArchitecturePolicy(rows, context, options);
}

describe('applyEquityArchitecturePolicy', () => {
  test.each([0, '0'])('respects a valid effective zero-equity limit %j even against forced architecture', (maxEquityPct) => {
    for (const forceArchitecture of [undefined, 'global_core', 'modular_core']) {
      const result = apply(
        [
          candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
          candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
          candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
          candidate('LU0290358497', 'CASH_MMF_CORE', { k: 'ETF_MM', ac: 'cash' }),
        ],
        {
          portfolioInput: {},
          riskProfileResult: { constructionPolicy: { limits: { maxEquityPct } } },
          policyOptions: { forceArchitecture, forceArchitectureReason: 'baseline_existing_holdings' },
        }
      );
      expect(result.review.selectedArchitecture).toBe('none');
      expect(categories(result)).toEqual(['CASH_MMF_CORE']);
    }
  });

  test.each([undefined, null, '', '  ', false, true, [], {}, NaN, Infinity, 0.01])(
    'does not infer a zero-equity architecture from a missing, malformed or nonzero limit %j',
    (maxEquityPct) => {
      const result = apply([candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE')], {
        portfolioInput: {},
        riskProfileResult: { constructionPolicy: { limits: { maxEquityPct } } },
      });
      expect(result.review.selectedArchitecture).toBe('global_core');
      expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    }
  );

  test('preserves an acknowledged all-equity override despite a prior zero-equity profile and forced baseline', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      ],
      {
        portfolioInput: {
          riskUsage: 'all_equity',
          constructionOverride: {
            version: 1,
            type: 'user_directed_all_equity',
            source: 'import',
            acknowledgedAt: '2026-09-21T19:00:00.000Z',
          },
        },
        riskProfileResult: { constructionPolicy: { limits: { maxEquityPct: 0 } } },
        policyOptions: { forceArchitecture: 'none', forceArchitectureReason: 'baseline_existing_holdings' },
      }
    );
    expect(result.review.selectedArchitecture).toBe('modular_core');
    expect(categories(result)).toEqual(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']);
  });

  test('keeps candidates unchanged when disabled', () => {
    const rows = [candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'), candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE')];
    const result = applyEquityArchitecturePolicy(
      rows,
      {},
      {
        enabled: false,
      }
    );
    expect(result.candidates).toBe(rows);
    expect(result.review.enabled).toBe(false);
    expect(result.review.beforeCount).toBe(2);
    expect(result.review.afterCount).toBe(2);
    expect(result.review.removed).toEqual([]);
  });
  test('requires the modular equity core for an all-equity construction', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { role: 'tilt' }),
        candidate('IE00BP3QZB59', 'EQ_FACTOR_VALUE_TILT_OPT', { role: 'tilt' }),
      ],
      {
        portfolioInput: {
          objective: 'long_term_growth',
          horizonBucket: 'gt_7y',
          riskUsage: 'all_equity',
          baseCurrency: 'EUR',
          geos: ['global'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
        policyOptions: {
          forceArchitecture: 'global_core',
          forceArchitectureReason: 'baseline_existing_holdings',
        },
      }
    );

    expect(result.review).toMatchObject({
      selectedArchitecture: 'modular_core',
      codes: ['ALL_EQUITY_MODULAR_CORE_REQUIRED'],
    });
    expect(categories(result)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'EQ_FACTOR_QUALITY_TILT', 'EQ_FACTOR_VALUE_TILT_OPT'])
    );
    expect(categories(result)).not.toContain('EQ_ALL_WORLD_CORE');
  });
  test('global_core keeps Switzerland home bias and removes UK for CHF Switzerland context', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT'),
        candidate('IE00B4L5YX21', 'EQ_JAPAN_BROAD_OPT'),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
          l: 'MSCI Switzerland',
        }),
        candidate('IE00B539F030', 'EQ_HOME_BIAS_OPT', {
          l: 'iShares MSCI UK UCITS ETF',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'CHF',
          geos: ['global', 'switzerland', 'europe'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100, maxSingleAssetPct: 25 } },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
    expect(keptNames(result)).toContain('MSCI Switzerland');
    expect(removedNames(result)).toContain('iShares MSCI UK UCITS ETF');
    expect(result.review.kept.find((row) => row.name === 'MSCI Switzerland')).toMatchObject({
      exposureType: 'country',
      exposureKey: 'switzerland',
    });
    expect(result.review.removed.find((row) => row.name === 'iShares MSCI UK UCITS ETF')).toMatchObject({
      exposureType: 'country',
      exposureKey: 'uk',
    });
    expect(removedCategories(result)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'EQ_EUROPE_BROAD_OPT', 'EQ_JAPAN_BROAD_OPT'])
    );
  });
  test('prefers a base-currency-hedged global core for global reduce-fx-risk context', () => {
    const result = apply(
      [
        candidate('IE00BYM11L64', 'EQ_ALL_WORLD_CORE', {
          l: 'ACWI CHF-H',
          h: true,
          ht: 'CHF',
        }),
        candidate('IE00B8BVCK12', 'EQ_DEV_WORLD_CORE', {
          l: 'World Dev CHF-H',
          h: true,
          ht: 'CHF',
        }),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'EM IMI' }),
        candidate('IE00B5BMR087', 'EQ_US_BROAD_OPT', { l: 'S&P 500' }),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', { l: 'MSCI Switzerland' }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          baseCurrency: 'CHF',
          currencyHedge: 'reduce_fx_risk',
          geos: ['global', 'usa', 'switzerland'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
      }
    );

    expect(result.review).toMatchObject({
      selectedArchitecture: 'global_core',
      codes: ['BASE_CURRENCY_HEDGED_GLOBAL_CORE_PREFERRED'],
      details: { baseCurrency: 'CHF' },
    });
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE', 'EQ_HOME_BIAS_OPT']);
  });
  test('does not use an unhedged global core to override an explicit regional architecture', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI', h: false }),
        candidate('IE00B8BVCK12', 'EQ_DEV_WORLD_CORE', {
          l: 'World Dev CHF-H',
          h: true,
          ht: 'CHF',
        }),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'EM IMI' }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          baseCurrency: 'CHF',
          currencyHedge: 'reduce_fx_risk',
          geos: ['global', 'usa'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
      }
    );

    expect(result.review.selectedArchitecture).toBe('modular_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toEqual(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']);
  });
  test('global_core removes UK when CHF client has no UK geography', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B539F030', 'EQ_HOME_BIAS_OPT', {
          l: 'iShares MSCI UK UCITS ETF',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'CHF',
          geos: ['global', 'switzerland'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100, maxSingleAssetPct: 25 } },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    expect(removedNames(result)).toContain('iShares MSCI UK UCITS ETF');
  });
  test('keeps the global core when a manual equity target can be covered by the all-world core', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
          l: 'MSCI Switzerland',
        }),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT', {
          l: 'Developed Markets Property Yield',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'CHF',
          geos: ['global', 'switzerland'],
          allocation: {
            equities: 80,
            bonds: 10,
            commodities: 5,
            cash: 5,
          },
        },
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 20,
            },
          },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(result.review.details).toBeNull();
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
    expect(categories(result)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
  });
  test('caps an incompatible manual equity target without retaining an unverified note satellite', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00BLR6Q544', 'EQ_THEME_SAT', {
          role: 'satellite',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: 'gt_7y',
          riskUsage: 'auto',
          baseCurrency: 'EUR',
          geos: ['global'],
          allocation: {
            equities: 100,
          },
          preferenceTags: ['gaming'],
        },
        riskProfileResult: {
          profile: {
            code: 'conservative',
            label: 'Prudente',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 35,
              maxSingleAssetPct: 20,
            },
          },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
    expect(categories(result)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
    expect(keptNames(result)).not.toContain('EQ_THEME_SAT');
  });
  test('does not select modular_core when an obligatory modular block is unavailable', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT'),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: 'gt_7y',
          riskUsage: 'more_defensive',
          baseCurrency: 'EUR',
          geos: ['emerging'],
          allocation: {
            equities: 80,
          },
        },
        riskProfileResult: {
          profile: {
            code: 'balanced',
            label: 'balanced',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              maxSingleAssetPct: 20,
            },
          },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
  });
  test('keeps global_core when balanced context has no manual equity target', () => {
    const result = apply([candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'), candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE')], {
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        geos: ['global'],
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 20,
          },
        },
      },
    });
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
  });
  test('keeps global_core when manual equity target fits max single asset capacity', () => {
    const result = apply([candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'), candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE')], {
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        geos: ['global'],
        allocation: {
          equities: 20,
          bonds: 65,
          commodities: 5,
          cash: 10,
        },
      },
      riskProfileResult: {
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 20,
          },
        },
      },
    });
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
  });
  test('keeps a simpler global_core for aggressive profile-consistent context when the all-world cap is sufficient', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', {
          role: 'tilt',
        }),
        candidate('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT', {
          role: 'tilt',
        }),
        candidate('IE00BP3QZB59', 'EQ_FACTOR_VALUE_TILT_OPT', {
          role: 'tilt',
        }),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT', {
          l: 'Developed Markets Property Yield',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'EUR',
          geos: ['global'],
          riskUsage: 'profile_consistent',
        },
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'Aggressivo',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxSingleAssetPct: 20,
            },
          },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(result.review.details).toBeNull();
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
    expect(categories(result)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
    expect(result.candidates.length).toBeGreaterThan(0);
  });
  test('keeps a simpler global_core for aggressive auto context when the all-world cap is sufficient', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', {
          role: 'tilt',
        }),
        candidate('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT', {
          role: 'tilt',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'EUR',
          geos: ['global'],
          riskUsage: 'auto',
        },
        riskProfileResult: {
          profile: {
            code: 'aggressive',
            label: 'Aggressivo',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxSingleAssetPct: 20,
            },
          },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
    expect(categories(result)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
  });
  test('global_core removes unrequested equity tilts instead of using them to fill the equity target', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { role: 'tilt' }),
        candidate('IE00B8FHGS14', 'EQ_FACTOR_MINVOL_TILT', { role: 'tilt' }),
        candidate('IE00BZ56RN96', 'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT', { role: 'tilt' }),
        candidate('IE00B1FZS350', 'EQ_REIT_OPT', { role: 'tilt' }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          baseCurrency: 'USD',
          geos: ['global'],
          allocation: { equities: 85, bonds: 15 },
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
      }
    );

    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    expect(removedCategories(result)).toEqual(
      expect.arrayContaining([
        'EQ_FACTOR_QUALITY_TILT',
        'EQ_FACTOR_MINVOL_TILT',
        'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT',
        'EQ_REIT_OPT',
      ])
    );
  });
  test('global_core removes unrequested thematic and sector satellites instead of inventing a substitute preference', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00BMC38736', 'EQ_SECTOR_SAT', { role: 'satellite', l: 'Semiconductors' }),
        candidate('IE00BDVPNG13', 'EQ_THEME_SAT', { role: 'satellite', l: 'Artificial Intelligence' }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          baseCurrency: 'USD',
          geos: ['global'],
          preferenceTags: ['technology'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
        policyOptions: { explicitPreferencePriorityIsins: [] },
      }
    );

    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    expect(removedCategories(result)).toEqual(expect.arrayContaining(['EQ_SECTOR_SAT', 'EQ_THEME_SAT']));
  });
  test('an explicit preference priority keeps the requested satellite beside the global core', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B53SZB19', 'EQ_THEME_SAT', { role: 'satellite', l: 'Nasdaq 100' }),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { role: 'tilt' }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          baseCurrency: 'USD',
          geos: ['global'],
          preferenceTags: ['technology'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
        policyOptions: { explicitPreferencePriorityIsins: ['IE00B53SZB19'] },
      }
    );

    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_THEME_SAT']));
    expect(categories(result)).not.toContain('EQ_FACTOR_QUALITY_TILT');
    expect(result.review.kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B53SZB19',
          reason: 'kept_by_explicit_preference_priority_against_global_core',
        }),
      ])
    );
  });
  test('keeps a simpler global_core for a balanced baseline that fits the standalone all-world cap', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', {
          role: 'tilt',
        }),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          baseCurrency: 'EUR',
          geos: ['global'],
          riskUsage: 'profile_consistent',
        },
        riskProfileResult: {
          profile: {
            code: 'balanced',
            label: 'Bilanciato',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              maxSingleAssetPct: 20,
            },
          },
        },
        existingHoldings: [
          {
            isin: 'IE00B3YLTY66',
            name: 'ACWI IMI',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            weight: 55,
          },
        ],
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(result.review.details).toBeNull();
    expect(categories(result)).toContain('EQ_ALL_WORLD_CORE');
  });
  test('modular_core removes ACWI and World ex-USA while keeping World Dev plus EM and at most one coherent regional', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE0006WW1TQ4', 'EQ_DEV_EXUS_OPT'),
        candidate('IE00B4L5YX21', 'EQ_JAPAN_BROAD_OPT'),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          horizonYears: 10,
          geos: ['global', 'japan'],
        },
        riskProfileResult: {
          profile: { code: 'aggressive', label: 'Aggressivo' },
          constructionPolicy: { limits: { maxEquityPct: 100, maxSingleAssetPct: 25 } },
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('modular_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'EQ_JAPAN_BROAD_OPT']));
    expect(removedCategories(result)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_DEV_EXUS_OPT']));
  });
  test('modular_core removes Switzerland and UK unless explicitly coherent', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
        candidate('IE0006WW1TQ4', 'EQ_DEV_EXUS_OPT'),
        candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
          l: 'MSCI Switzerland',
        }),
        candidate('IE00B539F030', 'EQ_HOME_BIAS_OPT', {
          l: 'iShares MSCI UK UCITS ETF',
        }),
      ],
      {
        portfolioInput: {
          objective: 'growth',
          horizonBucket: 'gt_7y',
          horizonYears: 10,
          baseCurrency: 'EUR',
          geos: ['global', 'emerging'],
        },
        riskProfileResult: {},
      }
    );
    expect(result.review.selectedArchitecture).toBe('modular_core');
    expect(categories(result)).toEqual(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']);
    expect(removedCategories(result)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_DEV_EXUS_OPT']));
    expect(removedNames(result)).toEqual(expect.arrayContaining(['MSCI Switzerland', 'iShares MSCI UK UCITS ETF']));
  });
  test('a defensive income context uses the global core without mandatory factor or regional tilts', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BZ56RN96', 'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT', {
          role: 'tilt',
        }),
        candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT', {
          role: 'optional',
        }),
      ],
      {
        portfolioInput: {
          objective: 'income',
          horizonBucket: '1_3y',
          riskUsage: 'more_defensive',
          geos: ['global', 'europe'],
        },
        riskProfileResult: {},
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    expect(removedCategories(result)).toContain('EQ_DEV_WORLD_CORE');
  });
  test('a defensive income context still uses a broad global core when only Europe is selected', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BZ56RN96', 'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT', {
          role: 'tilt',
        }),
        candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT', {
          role: 'optional',
        }),
      ],
      {
        portfolioInput: {
          objective: 'income',
          horizonBucket: '1_3y',
          riskUsage: 'more_defensive',
          geos: ['europe'],
        },
        riskProfileResult: {},
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
    expect(removedCategories(result)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT', 'EQ_EUROPE_BROAD_OPT'])
    );
  });
  test('none removes equity only in capital protection or very short horizon context', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        {
          i: 'LU0290358497',
          k: 'ETF_MM',
          l: 'Money Market',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
        },
      ],
      {
        portfolioInput: {
          objective: 'capital_preservation',
          horizonBucket: 'lt_12m',
          geos: ['global'],
        },
        riskProfileResult: {},
      }
    );
    expect(result.review.selectedArchitecture).toBe('none');
    expect(result.review.codes).toEqual([]);
    expect(categories(result)).toEqual(['CASH_MMF_CORE']);
    expect(removedCategories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
  });
  test.each([
    ['cash parking', { objective: 'cash_parking', horizonBucket: '3_7y' }],
    [
      'manual zero-equity allocation',
      {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        allocation: { equities: 0, bonds: 46, commodities: 0, cash: 54 },
      },
    ],
  ])('none removes every equity candidate for %s', (_label, portfolioInput) => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        {
          i: 'LU0290358497',
          k: 'ETF_MM',
          l: 'Money Market',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
        },
      ],
      { portfolioInput, riskProfileResult: {} }
    );

    expect(result.review.selectedArchitecture).toBe('none');
    expect(categories(result)).toEqual(['CASH_MMF_CORE']);
    expect(removedCategories(result)).toEqual(['EQ_ALL_WORLD_CORE']);
  });
  test('an explicit preference priority protects only the requested candidate from architecture pruning', () => {
    const result = apply(
      [
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      ],
      {
        portfolioInput: {
          objective: 'moderate_growth',
          geos: ['global'],
        },
        riskProfileResult: {
          profile: {
            code: 'very_conservative',
            label: 'very_conservative',
          },
        },
        policyOptions: {
          explicitPreferencePriorityIsins: ['IE00B4L5Y983'],
        },
      }
    );
    expect(result.review.selectedArchitecture).toBe('global_core');
    expect(categories(result)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_DEV_WORLD_CORE']));
    expect(categories(result)).not.toContain('EQ_EM_CORE');
    expect(result.review.kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B4L5Y983',
          reason: 'kept_by_explicit_preference_priority_against_global_core',
        }),
      ])
    );
  });
});
