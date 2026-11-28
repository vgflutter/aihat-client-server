const {
  normalizePolicyMode,
  resolvePolicyMode,
  shapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');
const { evaluatePortfolioArchitecture, findPortfolioFeasibility } = require('./portfolioFeasibility.service');
const { evaluatePortfolioConcentrationConstraints } = require('./portfolioConcentrationPolicy.service');
const { validateGeneratedPortfolioProposal } = require('./portfolioProposalValidation.service');
const {
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
} = require('./portfolioAllEquityPolicy.service');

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

function categoryIds(promptUniverse) {
  return promptUniverse.candidates.map((row) => row.cat);
}

function isins(promptUniverse) {
  return promptUniverse.candidates.map((row) => row.i);
}

function compactCandidate(isin, label, overrides = {}) {
  return {
    i: isin,
    k: 'ETF_EQ',
    l: label,
    ac: 'equity',
    ...overrides,
  };
}

function buildPromptUniverse(candidates) {
  return {
    candidates,
    selectionSummary: 'SELEZIONE UNIVERSO',
    stats: {
      finalCandidateCount: candidates.length,
    },
  };
}

describe('shapePromptUniverseForPortfolioConstruction', () => {
  test.each(['import_improved', 'rebalance_suggest', 'rebalance_adapt'])(
    '%s excludes removed holdings from overlap pruning when replacing World with an EM addition',
    (flow) => {
      const portfolioInput = { amount: 50000, baseCurrency: 'EUR' };
      const riskProfile = { constructionPolicy: { limits: { maxEquityPct: 20 } } };
      const result = shapePromptUniverseForPortfolioConstruction({
        flow,
        promptUniverse: buildPromptUniverse([
          candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
          candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
          candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
          candidate('IE00B1FZS681', 'BD_GOV_INTERMEDIATE_OPT', { k: 'ETF_BD', ac: 'bonds' }),
          candidate('IE00BDBRDM35', 'BD_GLOBAL_AGG_CORE', { k: 'ETF_BD', ac: 'bonds' }),
        ]),
        portfolioInput,
        riskProfile,
        existingHoldings: [
          { isin: 'IE00B4L5Y983', weight: 20 },
          { isin: 'IE00B1FZS681', weight: 40 },
          { isin: 'IE00BDBRDM35', weight: 40 },
        ],
        requestedChanges: { excludeIsins: ['IE00B4L5Y983'], addIsins: ['IE00BKM4GZ66'] },
        mode: 'enabled',
        policyOptions: { portfolioAware: true },
      });
      expect(result.review.existingHoldingsExposureSummary.holdings).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ isin: 'IE00B4L5Y983', requestedExclude: true }),
          expect.objectContaining({ isin: 'IE00BKM4GZ66', requestedAdd: true }),
        ])
      );
      expect(isins(result.promptUniverse)).not.toContain('IE00B4L5Y983');
      expect(isins(result.promptUniverse)).toEqual(expect.arrayContaining(['IE00B3YLTY66', 'IE00BKM4GZ66']));
      expect(result.promptUniverse).toMatchObject({ architecture: 'global_core', architectureFeasible: true });
      expect(
        validateGeneratedPortfolioProposal(
          {
            summary_en: 'Respect the exclusion and preserve the imported equity ceiling.',
            strategy_en: 'Use a broad global core and the requested emerging-markets holding.',
            asset_allocation: { equities: 20, bonds: 80, commodities: 0, cash: 0 },
            holdings: [
              { isin: 'IE00B3YLTY66', name: 'Global core', weight: 15 },
              { isin: 'IE00BKM4GZ66', name: 'Emerging markets', weight: 5 },
              { isin: 'IE00B1FZS681', name: 'Government bonds', weight: 40 },
              { isin: 'IE00BDBRDM35', name: 'Aggregate bonds', weight: 40 },
            ],
            strengths: [],
            future_watchouts: [],
            warnings: [],
            error: null,
          },
          {
            executableUniverse: result.promptUniverse,
            riskProfileResult: riskProfile,
            portfolioInput,
            enforceHoldingCount: false,
          }
        )
      ).toBeNull();
    }
  );

  test.each(['create', 'import_improved', 'rebalance_suggest'])(
    '%s keeps a valid zero-equity portfolio executable without requiring an equity core',
    (flow) => {
      const holdings = [
        { isin: 'IE00B1FZS681', name: 'Government bonds', weight: 40 },
        { isin: 'IE00BDBRDM35', name: 'Aggregate bonds', weight: 40 },
        { isin: 'LU0290358497', name: 'Money market', weight: 20 },
      ];
      const riskProfile = { constructionPolicy: { limits: { maxEquityPct: 0 } } };
      const portfolioInput = { baseCurrency: 'EUR', amount: 50000 };
      const result = shapePromptUniverseForPortfolioConstruction({
        flow,
        promptUniverse: buildPromptUniverse([
          candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
          candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
          candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
          candidate('IE00B1FZS681', 'BD_GOV_INTERMEDIATE_OPT', { k: 'ETF_BD', ac: 'bonds' }),
          candidate('IE00BDBRDM35', 'BD_GLOBAL_AGG_CORE', { k: 'ETF_BD', ac: 'bonds' }),
          candidate('LU0290358497', 'CASH_MMF_CORE', { k: 'ETF_MM', ac: 'cash' }),
        ]),
        portfolioInput,
        riskProfile,
        existingHoldings: holdings,
        mode: 'enabled',
        policyOptions: { portfolioAware: true },
      });
      expect(result.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('none');
      expect(result.promptUniverse).toMatchObject({
        architecture: 'none',
        architectureRequirements: [],
        architectureFeasible: true,
      });
      expect(isins(result.promptUniverse)).toEqual(holdings.map((holding) => holding.isin));
      expect(
        validateGeneratedPortfolioProposal(
          {
            summary_en: 'Preserve the imported defensive allocation.',
            strategy_en: 'Maintain bonds and money-market funds.',
            asset_allocation: { equities: 0, bonds: 80, commodities: 0, cash: 20 },
            holdings,
            strengths: [],
            future_watchouts: [],
            warnings: [],
            error: null,
          },
          {
            executableUniverse: result.promptUniverse,
            riskProfileResult: riskProfile,
            portfolioInput,
            enforceHoldingCount: false,
          }
        )
      ).toBeNull();
    }
  );

  test.each([
    {
      label: 'one requested theme at 10%',
      preferenceTags: ['defense_aerospace'],
      selectedThemeIsins: ['IE000U9ODG19'],
      holdings: [
        { isin: 'IE00B4X9L533', weight: 50 },
        { isin: 'IE00BKM4GZ66', weight: 25 },
        { isin: 'IE000U9ODG19', weight: 10 },
        { isin: 'IE00B4K48X80', weight: 15 },
      ],
    },
    {
      label: 'two requested themes at 20%',
      preferenceTags: ['defense_aerospace', 'cybersecurity'],
      selectedThemeIsins: ['IE000U9ODG19', 'IE00BG0J4C88'],
      holdings: [
        { isin: 'IE00B4X9L533', weight: 50 },
        { isin: 'IE00BKM4GZ66', weight: 25 },
        { isin: 'IE000U9ODG19', weight: 10 },
        { isin: 'IE00BG0J4C88', weight: 10 },
        { isin: 'IE00B4K48X80', weight: 5 },
      ],
    },
    {
      label: 'three requested themes at 30%',
      preferenceTags: ['defense_aerospace', 'cybersecurity', 'artificial_intelligence'],
      selectedThemeIsins: ['IE000U9ODG19', 'IE00BG0J4C88', 'THEME_AI'],
      holdings: [
        { isin: 'IE00B4X9L533', weight: 45 },
        { isin: 'IE00BKM4GZ66', weight: 25 },
        { isin: 'IE000U9ODG19', weight: 10 },
        { isin: 'IE00BG0J4C88', weight: 10 },
        { isin: 'THEME_AI', weight: 10 },
      ],
    },
  ])('keeps and validates $label in the all-equity pipeline', ({ preferenceTags, selectedThemeIsins, holdings }) => {
    const { portfolioInput } = applyUserDirectedAllEquityDirective(
      {
        amount: 40000,
        objective: 'long_term_growth',
        horizonBucket: '3_7y',
        incomeNeed: 'nice_to_have',
        preferenceTags,
      },
      { type: 'user_directed_all_equity', acknowledged: true },
      { source: 'create', now: new Date('2026-08-31T12:00:00.000Z') }
    );
    const effectiveRiskProfile = applyUserDirectedAllEquityToRiskProfile(
      {
        profile: { code: 'aggressive', label: 'Aggressivo' },
        constructionPolicy: {
          limits: { maxEquityPct: 100, maxCommoditiesPct: 0, minLiquidityPct: 0 },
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
    const shaped = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse: buildPromptUniverse([
        candidate('IE00B4X9L533', 'EQ_DEV_WORLD_CORE', { l: 'HSBC MSCI World', mw: 1 }),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'Emerging Markets', mw: 1 }),
        candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT', { l: 'Europe', role: 'optional', mw: 1 }),
        candidate('IE000U9ODG19', 'EQ_SECTOR_SAT', {
          l: 'iShares Global Aerospace & Defence',
          role: 'satellite',
          mw: 1,
          preferenceThemeIds: ['defense_aerospace'],
        }),
        candidate('IE00BG0J4C88', 'EQ_THEME_SAT', {
          l: 'Digital Security',
          role: 'satellite',
          mw: 1,
          preferenceThemeIds: ['cybersecurity'],
        }),
        candidate('THEME_AI', 'EQ_THEME_SAT', {
          l: 'Artificial Intelligence',
          role: 'satellite',
          mw: 1,
          preferenceThemeIds: ['artificial_intelligence'],
        }),
      ]),
      portfolioInput,
      riskProfile: effectiveRiskProfile,
      mode: 'enabled',
    });
    const shapedIsins = isins(shaped.promptUniverse);

    expect(shaped.promptUniverse.aggregateBudgets.satellites).toBe(30);
    expect(selectedThemeIsins.every((isin) => shapedIsins.includes(isin))).toBe(true);
    expect(shaped.promptUniverse.explicitPreferenceExclusions || []).toEqual([]);
    expect(selectedThemeIsins.map((isin) => shaped.promptUniverse.candidates.find((row) => row.i === isin)?.cap)).toEqual(
      selectedThemeIsins.map(() => 10)
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings,
        candidateUniverse: shaped.promptUniverse,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioArchitecture({
        holdings,
        candidateUniverse: shaped.promptUniverse,
      })
    ).toEqual(expect.objectContaining({ respected: true, architecture: 'modular_core' }));
    expect(
      findPortfolioFeasibility({
        candidateUniverse: shaped.promptUniverse,
        portfolioInput,
        riskProfileResult: effectiveRiskProfile,
      })
    ).toEqual(expect.objectContaining({ feasible: true }));
  });

  test('makes a 20k all-equity construction feasible with four modular holdings instead of one global ETF', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI', mw: 1 }),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev', mw: 1 }),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'Emerging Markets', mw: 1 }),
      candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { l: 'World Quality', role: 'tilt', mw: 1 }),
      candidate('IE00BP3QZB59', 'EQ_FACTOR_VALUE_TILT_OPT', { l: 'World Value', role: 'tilt', mw: 1 }),
    ]);
    const portfolioInput = {
      amount: 20000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'all_equity',
      incomeNeed: 'none',
      allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
    };
    const riskProfile = {
      profile: { code: 'aggressive', label: 'Aggressivo' },
      constructionPolicy: {
        limits: { maxEquityPct: 100, maxCommoditiesPct: 0, minLiquidityPct: 0 },
        budgets: { singleStocks: 0, satellites: 0, tilts: 25, highRiskBonds: 0 },
      },
    };

    const shaped = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput,
      riskProfile,
      mode: 'enabled',
    });
    const feasibility = findPortfolioFeasibility({
      candidateUniverse: shaped.promptUniverse,
      portfolioInput,
      riskProfileResult: riskProfile,
    });

    expect(shaped.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'modular_core',
        architectureFeasible: true,
      })
    );
    expect(categoryIds(shaped.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
    expect(feasibility).toEqual(
      expect.objectContaining({
        feasible: true,
        minHoldings: 4,
      })
    );
  });
  test('does not fall back to one global ETF when an all-equity modular block is unavailable', () => {
    const portfolioInput = {
      amount: 20000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'all_equity',
      incomeNeed: 'none',
      allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
    };
    const riskProfile = {
      profile: { code: 'aggressive', label: 'Aggressivo' },
      constructionPolicy: {
        limits: { maxEquityPct: 100, maxCommoditiesPct: 0, minLiquidityPct: 0 },
        budgets: { singleStocks: 0, satellites: 0, tilts: 25, highRiskBonds: 0 },
      },
    };
    const shaped = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse: buildPromptUniverse([
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI', mw: 1 }),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev', mw: 1 }),
        candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { l: 'World Quality', role: 'tilt', mw: 1 }),
      ]),
      portfolioInput,
      riskProfile,
      mode: 'enabled',
    });
    const feasibility = findPortfolioFeasibility({
      candidateUniverse: shaped.promptUniverse,
      portfolioInput,
      riskProfileResult: riskProfile,
    });

    expect(shaped.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'modular_core',
        architectureFeasible: false,
      })
    );
    expect(categoryIds(shaped.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
    expect(feasibility).toEqual(
      expect.objectContaining({
        feasible: false,
        reason: 'selected_equity_architecture_not_executable',
      })
    );
  });
  test('does not preserve an imported single-global architecture in a new all-equity version', () => {
    const candidates = [
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI', mw: 1 }),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', { l: 'World Dev', mw: 1 }),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE', { l: 'Emerging Markets', mw: 1 }),
      candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', { l: 'World Quality', role: 'tilt', mw: 1 }),
      candidate('IE00BP3QZB59', 'EQ_FACTOR_VALUE_TILT_OPT', { l: 'World Value', role: 'tilt', mw: 1 }),
    ];
    const portfolioInput = {
      amount: 20000,
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'all_equity',
      incomeNeed: 'none',
      allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
    };
    const riskProfile = {
      profile: { code: 'aggressive', label: 'Aggressivo' },
      constructionPolicy: {
        limits: { maxEquityPct: 100, maxCommoditiesPct: 0, minLiquidityPct: 0 },
        budgets: { singleStocks: 0, satellites: 0, tilts: 25, highRiskBonds: 0 },
      },
    };
    const shaped = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse: buildPromptUniverse(candidates),
      classificationUniverse: buildPromptUniverse(candidates),
      portfolioInput,
      riskProfile,
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          assetClass: 'equity',
          weightPct: 100,
        },
      ],
      policyOptions: { portfolioAware: true, protectExistingHoldings: true, pruneNewCandidatesOnly: true },
      mode: 'enabled',
    });
    const feasibility = findPortfolioFeasibility({
      candidateUniverse: shaped.promptUniverse,
      portfolioInput,
      riskProfileResult: riskProfile,
    });

    expect(shaped.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'modular_core',
        architectureFeasible: true,
      })
    );
    expect(categoryIds(shaped.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
    expect(feasibility).toEqual(expect.objectContaining({ feasible: true, minHoldings: 4 }));
  });
  test('reports why an explicitly requested satellite is not executable at the current capital', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', { l: 'ACWI IMI', mw: 1 }),
      candidate('IE00B53SZB19', 'EQ_THEME_SAT', {
        l: 'Nasdaq 100',
        preferenceThemeIds: ['technology'],
        role: 'satellite',
        risk: 'high',
        x: 4,
        mw: 35,
      }),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
        geos: ['global'],
        preferenceTags: ['technology'],
      },
      riskProfile: {
        profile: { code: 'aggressive', label: 'Aggressivo' },
        constructionPolicy: {
          limits: { maxEquityPct: 100, maxCommoditiesPct: 15 },
          budgets: { satellites: 20 },
        },
      },
      mode: 'enabled',
    });

    expect(isins(result.promptUniverse)).toEqual(['IE00B3YLTY66']);
    expect(result.promptUniverse.explicitPreferenceExclusions).toEqual([
      {
        isin: 'IE00B53SZB19',
        label: 'Nasdaq 100',
        reason: 'whole_share_minimum_exceeds_candidate_cap',
        minimumWeightPct: 35,
        capPct: 10,
      },
    ]);
  });

  test.each([
    ['very_conservative', 0],
    ['conservative', 0],
    ['balanced', 0],
    ['dynamic', 3],
    ['aggressive', 5],
  ])('puts crypto in the prompt only for authorized %s profiles', (profileCode, expectedCap) => {
    const promptUniverse = buildPromptUniverse([
      candidate('BTC_ETP', 'ALT_CRYPTO_ETP_SAT', {
        k: 'ETC',
        ac: 'alternatives',
        role: 'satellite',
        risk: 'high',
        x: 5,
        rank: 1,
        mw: 1,
      }),
      candidate('ETH_ETP', 'ALT_CRYPTO_ETP_SAT', {
        k: 'ETC',
        ac: 'alternatives',
        role: 'satellite',
        risk: 'high',
        x: 5,
        rank: 2,
        mw: 1,
      }),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
      riskProfile: {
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
      mode: 'disabled',
    });
    expect(result.promptUniverse.candidates).toHaveLength(expectedCap > 0 ? 2 : 0);
    result.promptUniverse.candidates.forEach((row) => {
      expect(row).toEqual(
        expect.objectContaining({
          cap: expectedCap,
          budgetGroup: 'crypto',
        })
      );
    });
  });
  test('normalizes policy mode with enabled as default and disabled as explicit escape hatch', () => {
    expect(normalizePolicyMode()).toBe('enabled');
    expect(normalizePolicyMode(undefined)).toBe('enabled');
    expect(normalizePolicyMode(null)).toBe('enabled');
    expect(normalizePolicyMode('enabled')).toBe('enabled');
    expect(normalizePolicyMode(' ENABLED ')).toBe('enabled');
    expect(normalizePolicyMode('disabled')).toBe('disabled');
    expect(normalizePolicyMode('')).toBe('disabled');
    expect(normalizePolicyMode('unexpected')).toBe('disabled');
  });
  test('resolves the runtime policy mode from the central environment variable', () => {
    const previousMode = process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
    const cases = [
      [undefined, 'enabled'],
      ['enabled', 'enabled'],
      ['disabled', 'disabled'],
      ['', 'disabled'],
      ['unexpected', 'disabled'],
    ];

    try {
      cases.forEach(([mode, expected]) => {
        if (mode === undefined) {
          delete process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
        } else {
          process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE = mode;
        }

        expect(resolvePolicyMode()).toBe(expected);
      });
    } finally {
      if (previousMode === undefined) {
        delete process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
      } else {
        process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE = previousMode;
      }
    }
  });
  test('keeps concentration policy active when equity architecture mode is disabled', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        objective: 'moderate_growth',
      },
      riskProfile: {},
      mode: 'disabled',
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.promptUniverse.candidates).toEqual([
      expect.objectContaining({
        i: 'IE00B3YLTY66',
        cap: 100,
      }),
      expect.objectContaining({
        i: 'IE00B4L5Y983',
        cap: 50,
      }),
    ]);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        mode: 'disabled',
        flow: 'create',
        reason: 'MODE_DISABLED',
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('defaults to enabled mode when mode is omitted', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        objective: 'moderate_growth',
      },
      riskProfile: {},
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        mode: 'enabled',
        flow: 'create',
        beforeCount: 2,
        afterCount: 1,
      })
    );
    expect(categoryIds(result.promptUniverse)).toEqual(['EQ_ALL_WORLD_CORE']);
  });
  test('reselects modular core when the selected global core fails its whole-share cap', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('GLOBAL', 'EQ_ALL_WORLD_CORE', {
        mw: 36,
      }),
      candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE', {
        mw: 1,
      }),
      candidate('EMERGING', 'EQ_EM_CORE', {
        mw: 1,
      }),
      {
        i: 'CASH',
        k: 'ETF_MM',
        l: 'Cash',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
        mw: 1,
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        amount: 5000,
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
      },
      riskProfile: {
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
      mode: 'enabled',
    });
    expect(result.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'modular_core',
        architectureFeasible: true,
        architectureReselected: true,
      })
    );
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
  });
  test('marks global core infeasible when the broad global core is unavailable', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('DEVELOPED', 'EQ_DEV_WORLD_CORE', {
        mw: 1,
      }),
      {
        i: 'CASH',
        k: 'ETF_MM',
        l: 'Cash',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
        mw: 1,
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        amount: 5000,
        objective: 'growth',
        horizonBucket: 'gt_7y',
      },
      riskProfile: {
        profile: {
          code: 'dynamic',
          label: 'dynamic',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 80,
            maxCommoditiesPct: 10,
            minLiquidityPct: 5,
          },
        },
      },
      mode: 'enabled',
    });
    expect(result.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'global_core',
        architectureFeasible: false,
      })
    );
    expect(result.promptUniverse.architectureFeasible).toBe(false);
  });
  test('does not promote MinVol to a low-equity core when a broad global core is unavailable', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('MINVOL', 'EQ_FACTOR_MINVOL_TILT', {
        role: 'tilt',
        mw: 21,
      }),
      {
        i: 'BOND',
        k: 'ETF_BD',
        l: 'Bond',
        ac: 'bonds',
        cat: 'BD_GOV_SHORT_CORE',
        role: 'core',
        mw: 1,
      },
      {
        i: 'CASH',
        k: 'ETF_MM',
        l: 'Cash',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
        mw: 1,
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        amount: 5000,
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'more_defensive',
      },
      riskProfile: {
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
      mode: 'enabled',
    });
    expect(result.review.concentrationPolicy).toEqual(
      expect.objectContaining({
        architecture: 'global_core',
        architectureFeasible: false,
      })
    );
    expect(isins(result.promptUniverse)).not.toContain('MINVOL');
  });
  test('returns the original universe when the flow is not enabled', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance',
      promptUniverse,
      portfolioInput: {
        objective: 'growth',
      },
      riskProfile: {},
      mode: 'enabled',
    });
    expect(result.promptUniverse).toBe(promptUniverse);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: false,
        mode: 'enabled',
        flow: 'rebalance',
        reason: 'FLOW_NOT_ENABLED',
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('uses the candidate-specific broad-core cap when selecting the create architecture', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B4K48X80', 'EQ_EUROPE_BROAD_OPT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        geos: ['global'],
      },
      riskProfile: {},
      mode: 'enabled',
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.review.applied).toBe(true);
    expect(result.review.beforeCount).toBe(5);
    expect(result.review.afterCount).toBeLessThan(5);
    expect(result.review.equityArchitecturePolicyReview).toEqual(
      expect.objectContaining({
        enabled: true,
        selectedArchitecture: 'global_core',
      })
    );
    expect(categoryIds(result.promptUniverse)).toEqual(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']);
  });
  test('does not infer a Switzerland home bias from CHF when only global geography is requested', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
        l: 'MSCI Switzerland',
        role: 'optional',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'profile_consistent',
        baseCurrency: 'CHF',
        currencyHedge: 'bonds_only',
        geos: ['global'],
      },
      riskProfile: {
        profile: {
          code: 'conservative',
          label: 'Prudente',
        },
      },
      mode: 'enabled',
    });
    expect(result.review.equityArchitecturePolicyReview).toEqual(
      expect.objectContaining({
        selectedArchitecture: 'global_core',
      })
    );
    expect(categoryIds(result.promptUniverse)).toContain('EQ_ALL_WORLD_CORE');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_HOME_BIAS_OPT');
    expect(
      categoryIds(result.promptUniverse).filter((categoryId) =>
        ['EQ_ALL_WORLD_CORE', 'EQ_DEV_WORLD_CORE'].includes(categoryId)
      )
    ).toHaveLength(1);
  });
  test('applies the selected global architecture when an imported baseline has no recognizable equity core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE0006WW1TQ4', 'EQ_DEV_EXUS_OPT'),
      candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
        l: 'MSCI Switzerland',
        role: 'optional',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'CHF',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'LU0290358497',
          categoryId: 'CASH_MMF_CORE',
          assetClass: 'cash',
          weightPct: 100,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });

    expect(result.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('global_core');
    expect(categoryIds(result.promptUniverse)).toEqual(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']);
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categoryId: 'EQ_DEV_WORLD_CORE',
          reason: 'removed_by_import_global_core',
        }),
        expect.objectContaining({
          categoryId: 'EQ_EM_CORE',
          reason: 'removed_by_import_global_core',
        }),
        expect.objectContaining({
          categoryId: 'EQ_DEV_EXUS_OPT',
          reason: 'removed_by_import_global_core',
        }),
        expect.objectContaining({
          categoryId: 'EQ_HOME_BIAS_OPT',
          reason: 'removed_by_import_global_core',
        }),
      ])
    );
  });
  test('preserves a compatible developed equity core in an improved import', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {
        profile: {
          code: 'balanced',
          label: 'Bilanciato',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
            maxSingleAssetPct: 60,
          },
        },
      },
      existingHoldings: [
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          assetClass: 'equity',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });

    expect(result.review.equityArchitecturePolicyReview).toEqual(
      expect.objectContaining({
        selectedArchitecture: 'none',
        codes: expect.arrayContaining(['BASELINE_ARCHITECTURE_PRESERVED']),
      })
    );
    expect(isins(result.promptUniverse)).toContain('IE00B4L5Y983');
    expect(result.review.removedCandidates).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ isin: 'IE00B4L5Y983' })])
    );
  });
  test('reports global core capacity shortfall and selects modular core when manual equity target exceeds max single asset', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('LU1681044993', 'EQ_HOME_BIAS_OPT', {
        l: 'MSCI Switzerland',
      }),
      candidate('IE00B1FZS350', 'EQ_REIT_OPT', {
        l: 'Developed Markets Property Yield',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        baseCurrency: 'CHF',
        geos: ['global', 'switzerland'],
        allocation: {
          equities: 45,
          bonds: 40,
          commodities: 5,
          cash: 10,
        },
      },
      riskProfile: {
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 20,
          },
        },
      },
      mode: 'enabled',
    });
    expect(result.review.equityArchitecturePolicyReview).toEqual(
      expect.objectContaining({
        selectedArchitecture: 'global_core',
      })
    );
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_HOME_BIAS_OPT', 'CASH_MMF_CORE'])
    );
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_WORLD_CORE');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_EM_CORE');
  });
  test('applies strict concentration to import improved when equity architecture mode is disabled', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
        },
      ],
      mode: 'disabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.promptUniverse.candidates.every((row) => Number.isFinite(row.cap))).toBe(true);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        mode: 'disabled',
        flow: 'import_improved',
        reason: 'MODE_DISABLED',
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('keeps import improved concentration strict when existing holdings are missing', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      existingHoldings: [],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.promptUniverse.candidates.every((row) => Number.isFinite(row.cap))).toBe(true);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        reason: 'MISSING_EXISTING_HOLDINGS',
        portfolioAware: true,
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('does not force an imported equity baseline architecture after hard eligibility removed every equity candidate', () => {
    const defensiveCandidates = [
      {
        i: 'IE00B3VTMJ91',
        k: 'ETF_BD',
        l: 'Euro Government 1-3',
        ac: 'bonds',
        cat: 'BD_GOV_SHORT_CORE',
      },
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
      },
    ];
    const promptUniverse = buildPromptUniverse(defensiveCandidates);
    const classificationUniverse = buildPromptUniverse([
      ...defensiveCandidates,
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      classificationUniverse,
      portfolioInput: {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        riskUsage: 'capital_protection',
      },
      riskProfile: {
        profile: {
          code: 'very_conservative',
          label: 'very_conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 20,
            maxCommoditiesPct: 0,
            minLiquidityPct: 10,
          },
        },
      },
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.existingHoldingsExposureSummary.equityExposure.hasGlobalCore).toBe(true);
    expect(result.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('none');
    expect(result.promptUniverse).toEqual(
      expect.objectContaining({
        architecture: 'none',
        architectureRequirements: [],
        architectureFeasible: true,
      })
    );
    expect(categoryIds(result.promptUniverse)).toEqual(['BD_GOV_SHORT_CORE', 'CASH_MMF_CORE']);
  });
  test('prunes new modular overlap candidates when imported baseline already has ACWI global core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT'),
      candidate('IE00B53QG562', 'EQ_EUROPE_BROAD_OPT'),
      candidate('IE00B3RBWM25', 'EQ_FACTOR_MINVOL_TILT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.applied).toBe(true);
    expect(result.review.existingHoldingsExposureSummary.equityExposure.hasGlobalCore).toBe(true);
    expect(categoryIds(result.promptUniverse)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']));
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_FACTOR_MINVOL_TILT');
    expect(categoryIds(result.promptUniverse)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_EXUS_OPT');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_EUROPE_BROAD_OPT');
    expect(result.promptUniverse).toEqual(
      expect.objectContaining({
        architecture: 'global_core',
        architectureFeasible: true,
      })
    );
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categoryId: 'EQ_DEV_WORLD_CORE',
        }),
        expect.objectContaining({
          categoryId: 'EQ_EM_CORE',
        }),
        expect.objectContaining({
          categoryId: 'EQ_DEV_EXUS_OPT',
        }),
        expect.objectContaining({
          categoryId: 'EQ_EUROPE_BROAD_OPT',
        }),
      ])
    );
  });
  test('retains a baseline EM holding but constrains it to the shared 5% global-core tilt budget', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5YC18', 'EQ_EM_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {
        profile: { code: 'aggressive', label: 'aggressive' },
        constructionPolicy: { limits: { maxEquityPct: 100 } },
      },
      existingHoldings: [
        { isin: 'IE00B3YLTY66', categoryId: 'EQ_ALL_WORLD_CORE', weightPct: 50 },
        { isin: 'IE00B4L5YC18', categoryId: 'EQ_EM_CORE', weightPct: 25 },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });

    expect(result.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('global_core');
    expect(isins(result.promptUniverse)).toContain('IE00B4L5YC18');
    expect(isins(result.promptUniverse)).not.toContain('IE00BKM4GZ66');
    expect(result.promptUniverse.aggregateBudgets.globalCoreEmergingTilt).toBe(5);
    expect(result.promptUniverse.candidates.find((row) => row.i === 'IE00B4L5YC18')).toEqual(
      expect.objectContaining({ cap: 5, budgetGroup: 'globalCoreEmergingTilt' })
    );
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'IE00B3YLTY66', weight: 50 },
          { isin: 'IE00B4L5YC18', weight: 5 },
          { isin: 'LU0290358497', weight: 45 },
        ],
        candidateUniverse: result.promptUniverse,
      })
    ).toBeNull();
    expect(
      evaluatePortfolioConcentrationConstraints({
        holdings: [
          { isin: 'IE00B3YLTY66', weight: 50 },
          { isin: 'IE00B4L5YC18', weight: 6 },
          { isin: 'LU0290358497', weight: 44 },
        ],
        candidateUniverse: result.promptUniverse,
      })
    ).toEqual(expect.objectContaining({ code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED' }));
  });
  test('prunes new global core candidates when imported baseline already has developed plus emerging core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          weightPct: 45,
        },
        {
          isin: 'IE00BKM4GZ66',
          categoryId: 'EQ_EM_CORE',
          weightPct: 15,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.existingHoldingsExposureSummary.equityExposure.hasDevelopedPlusEmergingCore).toBe(true);
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_EXUS_OPT');
    expect(result.promptUniverse).toEqual(
      expect.objectContaining({
        architecture: 'modular_core',
        architectureFeasible: true,
      })
    );
  });
  test('marks out-of-universe imported baseline without removing existing holdings', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'US0378331005',
          name: 'Apple',
          type: 'STOCK',
          assetClass: 'equity',
          weightPct: 40,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.existingHoldingsExposureSummary.holdings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'US0378331005',
          outOfUniverse: true,
          source: 'baseline',
        }),
      ])
    );
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_OUT_OF_UNIVERSE_HOLDING',
        }),
      ])
    );
    expect(categoryIds(result.promptUniverse)).toEqual(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']);
  });
  test('warns on developed core with world ex-US baseline and suppresses only additional world ex-US candidates', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT'),
      candidate('IE0000000001', 'EQ_DEV_EXUS_OPT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          weightPct: 45,
        },
        {
          isin: 'IE00B6R52259',
          categoryId: 'EQ_DEV_EXUS_OPT',
          weightPct: 15,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse.candidates || result.promptUniverse).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          i: 'IE00B4L5Y983',
        }),
        expect.objectContaining({
          i: 'IE00B6R52259',
        }),
      ])
    );
    expect((result.promptUniverse.candidates || result.promptUniverse).map((row) => row.i)).not.toContain('IE0000000001');
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_DEVELOPED_WITH_WORLD_EX_US',
        }),
      ])
    );
  });
  test('does not prune requested keep holdings even when they participate in overlap', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 40,
        },
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          weightPct: 30,
        },
      ],
      requestedChanges: {
        keepIsins: ['IE00B4L5Y983'],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_DEV_WORLD_CORE', 'CASH_MMF_CORE'])
    );
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_USER_KEEP_OVERLAP',
        }),
      ])
    );
  });
  test('does not prune provider-resolved requested additions automatically', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE', {
        providerResolved: true,
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'import_improved',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      requestedChanges: {
        isinConstraints: [
          {
            action: 'add',
            isin: 'IE00BKM4GZ66',
            providerResolved: true,
          },
        ],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_USER_ADD_OVERLAP',
        }),
      ])
    );
  });
  test('applies rebalance concentration when equity architecture mode is disabled', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
        },
      ],
      mode: 'disabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.promptUniverse.candidates.every((row) => Number.isFinite(row.cap))).toBe(true);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        mode: 'disabled',
        flow: 'rebalance_suggest',
        reason: 'MODE_DISABLED',
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('keeps rebalance concentration strict when existing holdings are missing', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      existingHoldings: [],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(result.promptUniverse.candidates.every((row) => Number.isFinite(row.cap))).toBe(true);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        flow: 'rebalance_suggest',
        reason: 'MISSING_EXISTING_HOLDINGS',
        portfolioAware: true,
        beforeCount: 2,
        afterCount: 2,
      })
    );
  });
  test('prunes new modular overlap candidates for rebalance suggest when baseline already has ACWI global core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT'),
      candidate('IE00B53QG562', 'EQ_EUROPE_BROAD_OPT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.applied).toBe(true);
    expect(result.review.flow).toBe('rebalance_suggest');
    expect(result.review.existingHoldingsExposureSummary.equityExposure.hasGlobalCore).toBe(true);
    expect(categoryIds(result.promptUniverse)).toEqual(expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']));
    expect(categoryIds(result.promptUniverse)).not.toEqual(expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE']));
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_EXUS_OPT');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_EUROPE_BROAD_OPT');
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          categoryId: 'EQ_DEV_WORLD_CORE',
        }),
        expect.objectContaining({
          categoryId: 'EQ_EM_CORE',
        }),
        expect.objectContaining({
          categoryId: 'EQ_DEV_EXUS_OPT',
        }),
        expect.objectContaining({
          categoryId: 'EQ_EUROPE_BROAD_OPT',
        }),
      ])
    );
  });
  test('preserves global architecture when requestedKeep protects the ACWI core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B53QG562', 'EQ_EUROPE_BROAD_OPT'),
      candidate('IE00BP3QZ601', 'EQ_FACTOR_QUALITY_TILT', {
        role: 'tilt',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_adapt',
      promptUniverse,
      portfolioInput: {
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        riskUsage: 'profile_consistent',
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {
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
          weightPct: 55,
        },
        {
          isin: 'IE00B53QG562',
          name: 'Europe',
          categoryId: 'EQ_EUROPE_BROAD_OPT',
          assetClass: 'equity',
          weightPct: 5,
        },
      ],
      requestedChanges: {
        isinConstraints: [
          {
            action: 'keep',
            isin: 'IE00B3YLTY66',
          },
          {
            action: 'exclude',
            isin: 'IE00B53QG562',
          },
        ],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.applied).toBe(true);
    expect(result.review.equityArchitecturePolicyReview).toEqual(
      expect.objectContaining({
        selectedArchitecture: 'global_core',
        codes: expect.arrayContaining(['BASELINE_ARCHITECTURE_PRESERVED']),
      })
    );
    expect(isins(result.promptUniverse)).toContain('IE00B3YLTY66');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_WORLD_CORE');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_EM_CORE');
    expect(isins(result.promptUniverse)).not.toContain('IE00B53QG562');
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B53QG562',
          reason: 'removed_by_rebalance_adapt_requested_exclude',
        }),
      ])
    );
  });
  test('classifies compact rebalance candidates through a separate classification universe', () => {
    const promptUniverse = buildPromptUniverse([
      compactCandidate('IE00B3YLTY66', 'ACWI IMI'),
      compactCandidate('IE00B4L5Y983', 'World Dev'),
      compactCandidate('IE00BKM4GZ66', 'Emerging Markets'),
      compactCandidate('IE00B6R52259', 'World ex-US'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
      },
    ]);
    const classificationUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', {
        l: 'ACWI IMI',
      }),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', {
        l: 'World Dev',
      }),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE', {
        l: 'Emerging Markets',
      }),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT', {
        l: 'World ex-US',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      classificationUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.applied).toBe(true);
    expect(result.review.beforeCount).toBe(5);
    expect(result.review.afterCount).toBeLessThan(5);
    expect(isins(result.promptUniverse)).toEqual(['IE00B3YLTY66', 'LU0290358497']);
    expect(result.promptUniverse.candidates[0]).not.toHaveProperty('cat');
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
        }),
        expect.objectContaining({
          isin: 'IE00BKM4GZ66',
          categoryId: 'EQ_EM_CORE',
        }),
        expect.objectContaining({
          isin: 'IE00B6R52259',
          categoryId: 'EQ_DEV_EXUS_OPT',
        }),
      ])
    );
  });
  test('warns but does not crash when compact portfolio-aware candidates lack classification metadata', () => {
    const promptUniverse = buildPromptUniverse([
      compactCandidate('IE00B3YLTY66', 'ACWI IMI'),
      compactCandidate('IE00B4L5Y983', 'World Dev'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.promptUniverse).not.toBe(promptUniverse);
    expect(isins(result.promptUniverse)).toEqual(['IE00B3YLTY66', 'IE00B4L5Y983', 'LU0290358497']);
    expect(result.review.afterCount).toBe(result.review.beforeCount);
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CANDIDATE_CLASSIFICATION_METADATA_MISSING',
          count: 2,
        }),
      ])
    );
  });
  test('does not choose an arbitrary category when classification memberships are ambiguous', () => {
    const promptUniverse = buildPromptUniverse([
      compactCandidate('IE00B4L5Y983', 'World Dev'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
      },
    ]);
    const classificationUniverse = buildPromptUniverse([
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', {
        rank: 1,
        l: 'World Dev',
      }),
      candidate('IE00B4L5Y983', 'EQ_HOME_BIAS_OPT', {
        rank: 2,
        l: 'World Dev',
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        rank: 1,
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      classificationUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B4L5Y983',
          name: 'World Dev',
          weightPct: 90,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(isins(result.promptUniverse)).toContain('IE00B4L5Y983');
    expect(result.promptUniverse.candidates.find((row) => row.i === 'IE00B4L5Y983')).not.toHaveProperty('cat');
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'CANDIDATE_CLASSIFICATION_METADATA_MISSING',
          count: 1,
          isins: ['IE00B4L5Y983'],
        }),
      ])
    );
  });
  test('prunes new global core candidates for rebalance suggest when baseline already has developed plus emerging core', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      candidate('IE00B6R52259', 'EQ_DEV_EXUS_OPT'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_suggest',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          weightPct: 45,
        },
        {
          isin: 'IE00BKM4GZ66',
          categoryId: 'EQ_EM_CORE',
          weightPct: 15,
        },
      ],
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(result.review.existingHoldingsExposureSummary.equityExposure.hasDevelopedPlusEmergingCore).toBe(true);
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_ALL_WORLD_CORE');
    expect(categoryIds(result.promptUniverse)).not.toContain('EQ_DEV_EXUS_OPT');
  });
  test('does not prune rebalance adapt requested keep holdings', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_adapt',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 40,
        },
        {
          isin: 'IE00B4L5Y983',
          categoryId: 'EQ_DEV_WORLD_CORE',
          weightPct: 30,
        },
      ],
      requestedChanges: {
        isinConstraints: [
          {
            action: 'keep',
            isin: 'IE00B4L5Y983',
          },
        ],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_DEV_WORLD_CORE', 'CASH_MMF_CORE'])
    );
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_USER_KEEP_OVERLAP',
        }),
      ])
    );
  });
  test('does not prune rebalance adapt provider-resolved requested additions', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00BKM4GZ66', 'EQ_EM_CORE', {
        providerResolved: true,
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_adapt',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      requestedChanges: {
        isinConstraints: [
          {
            action: 'add',
            isin: 'IE00BKM4GZ66',
            providerResolved: true,
          },
        ],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
      },
    });
    expect(categoryIds(result.promptUniverse)).toEqual(
      expect.arrayContaining(['EQ_ALL_WORLD_CORE', 'EQ_EM_CORE', 'CASH_MMF_CORE'])
    );
    expect(result.review.warnings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          code: 'BASELINE_USER_ADD_OVERLAP',
        }),
      ])
    );
  });
  test('removes rebalance adapt requested excludes that remain in the prompt universe', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'rebalance_adapt',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        geos: ['global'],
      },
      riskProfile: {},
      existingHoldings: [
        {
          isin: 'IE00B3YLTY66',
          categoryId: 'EQ_ALL_WORLD_CORE',
          weightPct: 60,
        },
      ],
      requestedChanges: {
        isinConstraints: [
          {
            action: 'exclude',
            isin: 'IE00B4L5Y983',
          },
        ],
      },
      mode: 'enabled',
      policyOptions: {
        portfolioAware: true,
        respectUserExcludes: true,
      },
    });
    expect(categoryIds(result.promptUniverse)).toEqual(['EQ_ALL_WORLD_CORE', 'CASH_MMF_CORE']);
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B4L5Y983',
          reason: 'removed_by_rebalance_adapt_requested_exclude',
        }),
      ])
    );
  });
  test('keeps an explicit hard-eligible preference available even when the selected architecture would prune it', () => {
    const promptUniverse = buildPromptUniverse([
      candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', {
        l: 'ACWI IMI',
      }),
      candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', {
        l: 'World Dev',
        preferenceThemeIds: ['technology'],
      }),
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        objective: 'moderate_growth',
        preferenceTags: ['technology'],
      },
      riskProfile: {
        profile: {
          code: 'very_conservative',
          label: 'very_conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 20,
            maxCommoditiesPct: 0,
          },
        },
      },
      mode: 'enabled',
    });
    expect(result.review.equityArchitecturePolicyReview.selectedArchitecture).toBe('global_core');
    expect(isins(result.promptUniverse)).toEqual(expect.arrayContaining(['IE00B3YLTY66', 'IE00B4L5Y983', 'LU0290358497']));
    expect(result.review.equityArchitecturePolicyReview.kept).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00B4L5Y983',
          reason: 'kept_by_explicit_preference_priority_against_global_core',
        }),
      ])
    );
  });
  test('still removes an explicit preference target when concentration policy gives its risk group zero budget', () => {
    const promptUniverse = buildPromptUniverse([
      {
        i: 'IE00BF3N7094',
        k: 'ETF_BD',
        l: '€ High Yield Corp',
        ac: 'bonds',
        cat: 'BD_HIGH_YIELD_SAT',
        role: 'satellite',
        risk: 'medium',
        x: 2,
        mw: 1,
        preferenceThemeIds: ['gold'],
      },
      {
        i: 'LU0290358497',
        k: 'ETF_MM',
        l: 'Money Market',
        ac: 'cash',
        cat: 'CASH_MMF_CORE',
        role: 'core',
      },
    ]);
    const result = shapePromptUniverseForPortfolioConstruction({
      flow: 'create',
      promptUniverse,
      portfolioInput: {
        baseCurrency: 'EUR',
        objective: 'moderate_growth',
        preferenceTags: ['gold'],
      },
      riskProfile: {
        profile: {
          code: 'very_conservative',
          label: 'very_conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 20,
            maxCommoditiesPct: 0,
          },
        },
      },
      mode: 'enabled',
    });
    expect(isins(result.promptUniverse)).not.toContain('IE00BF3N7094');
    expect(result.review.removedCandidates).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'IE00BF3N7094',
          reason: 'policy_cap_zero',
        }),
      ])
    );
  });
  test.each(['import_improved', 'rebalance_suggest', 'rebalance_adapt'])(
    '%s preserves an explicit preference target that baseline overlap shaping would otherwise prune',
    (flow) => {
      const promptUniverse = buildPromptUniverse([
        candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE', {
          l: 'ACWI IMI',
        }),
        candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE', {
          l: 'World Dev',
        }),
        candidate('IE00BKM4GZ66', 'EQ_EM_CORE', {
          l: 'EM IMI',
          preferenceThemeIds: ['infrastructure'],
        }),
        {
          i: 'LU0290358497',
          k: 'ETF_MM',
          l: 'Money Market',
          ac: 'cash',
          cat: 'CASH_MMF_CORE',
          role: 'core',
        },
      ]);
      const result = shapePromptUniverseForPortfolioConstruction({
        flow,
        promptUniverse,
        classificationUniverse: promptUniverse,
        portfolioInput: {
          baseCurrency: 'EUR',
          objective: 'moderate_growth',
          preferenceTags: ['infrastructure'],
        },
        riskProfile: {
          profile: {
            code: 'balanced',
            label: 'balanced',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              maxCommoditiesPct: 8,
            },
          },
        },
        existingHoldings: [
          {
            isin: 'IE00B3YLTY66',
            categoryId: 'EQ_ALL_WORLD_CORE',
            weightPct: 60,
          },
        ],
        policyOptions: {
          portfolioAware: true,
        },
        mode: 'enabled',
      });
      expect(isins(result.promptUniverse)).toContain('IE00BKM4GZ66');
    }
  );
});
