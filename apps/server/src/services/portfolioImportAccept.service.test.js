const { withCalculatedProfileEvidence } = require('./portfolioAiReallocationPolicy.testFixtures');

jest.mock('./portfolioImport.service', () => ({
  ...jest.requireActual('./portfolioImport.service'),
  getRequiredImportedBaseCurrency: jest.fn((payload) => payload?.baseCurrency || 'EUR'),
}));
jest.mock('./portfolioStore.service', () => ({
  getPortfolioLimitStatus: jest.fn(),
  insertPortfolio: jest.fn(),
  portfolioLimitPayload: jest.fn((portfolioCount) => ({
    error: 'PORTFOLIO_LIMIT_REACHED',
    portfolioCount,
  })),
}));
jest.mock('./portfolioAiSnapshot.service', () => ({
  ...jest.requireActual('./portfolioAiSnapshot.service'),
  deleteStalePortfolioAiSnapshots: jest.fn(),
}));

const portfolioImportAcceptService = require('./portfolioImportAccept.service');
const portfolioImportAsIsService = require('./portfolioImportAsIs.service');
const portfolioImportProposalPresentationService = require('./portfolioImportProposalPresentation.service');

const {
  acceptImportedPortfolio,
  applyImportBaselineEquityGuardrail,
  buildImportedAsIsProposalFromReview,
  enforceImportedProposalCashFloor,
  generateImportedProposalFromReview,
  normalizeImportedAllocationForResult,
  validateAndNormalizeImportedAsIsHoldings,
} = portfolioImportAcceptService;

const {
  sanitizePortfolioInput,
  enrichProposalHoldings: realEnrichProposalHoldings,
  getWholeShareAmountIssueHoldings: realGetWholeShareAmountIssueHoldings,
  buildWholeShareAmountIssuePayload: realBuildWholeShareAmountIssuePayload,
  getIncompleteEnrichedHoldings: realGetIncompleteEnrichedHoldings,
} = require('./portfolioProposalExecution.service');

const { buildImportedPortfolioDiagnostics } = require('./portfolioImport.service');

const { getPortfolioLimitStatus, insertPortfolio } = require('./portfolioStore.service');

const { deleteStalePortfolioAiSnapshots } = require('./portfolioAiSnapshot.service');

const {
  shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
} = require('./portfolioConstructionUniverseShaper.service');

const EMAIL = 'client@example.com';
const TRACE_ID = 'trace-import-test';

describe('import baseline equity guardrail', () => {
  const aggressiveRiskProfile = {
    profile: { code: 'aggressive', label: 'Aggressivo' },
    constructionPolicy: {
      limits: { maxEquityPct: 100, maxCommoditiesPct: 15 },
      budgets: {},
    },
  };
  const diagnostics = {
    metrics: {
      assetAllocation: { equities: 50, bonds: 40, commodities: 0, cash: 10 },
    },
  };

  test.each([undefined, null, '', '  ', false, true])(
    'reconstructs the baseline from original imported amounts when diagnostics equities is %j',
    (equities) => {
      const result = applyImportBaselineEquityGuardrail({
        riskProfileResult: null,
        portfolioInput: {},
        diagnostics: { metrics: { assetAllocation: { equities } } },
        importedTotal: 10000,
        importedHoldings: [
          { assetClass: 'equity', amount: 2000, weight: 20 },
          { assetClass: 'bond', amount: 4000, weight: 40 },
          { assetClass: 'cash', amount: 4000, weight: 40 },
        ],
      });
      expect(result.error).toBeUndefined();
      expect(result.review).toMatchObject({ applied: true, baselineEquityPct: 20, maxEquityPct: 20 });
      expect(result.riskProfileResult).not.toHaveProperty('profile');
    }
  );

  test.each([1, 100])('reconstructs a complete weight-only baseline with scale %s', (scale) => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: null,
      portfolioInput: {},
      importedHoldings: [
        { assetClass: 'equity', weight: 0.2 * scale },
        { assetClass: 'bond', weight: 0.4 * scale },
        { assetClass: 'cash', weight: 0.4 * scale },
      ],
    });
    expect(result.review).toMatchObject({ applied: true, baselineEquityPct: 20, maxEquityPct: 20 });
  });

  test('preserves zero equity from diagnostics and from classified non-equity holdings', () => {
    for (const baseline of [
      { diagnostics: { metrics: { assetAllocation: { equities: 0 } } } },
      { importedHoldings: [{ assetClass: 'bond', amount: 10000 }] },
    ]) {
      const result = applyImportBaselineEquityGuardrail({ riskProfileResult: null, portfolioInput: {}, ...baseline });
      expect(result.review).toMatchObject({ applied: true, baselineEquityPct: 0, maxEquityPct: 0 });
    }
  });

  test.each([
    [],
    [{ assetClass: 'unknown', weight: 100 }],
    [{ assetClass: 'equity', weight: true }],
    [{ assetClass: 'equity', weight: null }],
    [{ assetClass: 'equity', weight: 0.5 }],
    [{ assetClass: 'equity', amount: 5000, weight: 100 }],
  ])('rejects an unavailable or partial original baseline: %j', (...rows) => {
    const importedHoldings = rows;
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: null,
      portfolioInput: {},
      diagnostics: { metrics: { assetAllocation: { equities: null } } },
      importedHoldings,
      importedTotal: 10000,
    });
    expect(result.review).toEqual({ applied: false, reason: 'baseline_equity_unavailable' });
    expect(result.error).toMatchObject({ statusCode: 400, code: 'PORTFOLIO_IMPORT_BASELINE_UNAVAILABLE' });
    expect(result.riskProfileResult).toBeNull();
  });

  test.each([null, {}, { constructionPolicy: { limits: {} } }])(
    'enforces the imported baseline without a stored profile or equity limit: %j',
    (riskProfileResult) => {
      const result = applyImportBaselineEquityGuardrail({
        riskProfileResult,
        portfolioInput: { amount: 50000, baseCurrency: 'EUR' },
        diagnostics,
      });
      expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(50);
      expect(result.riskProfileResult).not.toHaveProperty('profile');
      expect(result.review).toMatchObject({ applied: true, profileMaxEquityPct: null, allowedIncreasePct: 0 });
    }
  );

  test('retains the ten-point baseline ceiling with complete context and no stored profile', () => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: null,
      portfolioInput: { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'profile_consistent' },
      diagnostics,
    });
    expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(60);
    expect(result.riskProfileResult).not.toHaveProperty('profile');
  });

  test('preserves investor profile identity but caps equity at the imported baseline when construction context is incomplete', () => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: aggressiveRiskProfile,
      portfolioInput: { amount: 50000, baseCurrency: 'EUR' },
      diagnostics,
    });

    expect(result.riskProfileResult.profile.code).toBe('aggressive');
    expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(50);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        binding: true,
        baselineEquityPct: 50,
        profileMaxEquityPct: 100,
        maxEquityPct: 50,
        missingFields: ['objective', 'horizonBucket', 'riskUsage'],
      })
    );
  });

  test('allows at most ten additional equity points with complete context but no explicit growth request', () => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: aggressiveRiskProfile,
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'EUR',
        objective: 'growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
      diagnostics,
    });

    expect(result.riskProfileResult.profile.code).toBe('aggressive');
    expect(result.riskProfileResult.constructionPolicy.limits.maxEquityPct).toBe(60);
    expect(result.review).toEqual(
      expect.objectContaining({
        applied: true,
        binding: true,
        reason: 'no_explicit_growth_request',
        baselineEquityPct: 50,
        allowedIncreasePct: 10,
        maxEquityPct: 60,
      })
    );
  });

  test('does not cap a complete import with an explicit growth request', () => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: aggressiveRiskProfile,
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'EUR',
        objective: 'growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
      requestedChanges: { objectives: ['more_growth'] },
      diagnostics: null,
    });

    expect(result.riskProfileResult).toBe(aggressiveRiskProfile);
    expect(result.review).toEqual({ applied: false, reason: 'explicit_growth_request' });
  });

  test('does not cap a server-recorded user-directed all-equity import', () => {
    const result = applyImportBaselineEquityGuardrail({
      riskProfileResult: aggressiveRiskProfile,
      portfolioInput: {
        amount: 50000,
        baseCurrency: 'EUR',
        riskUsage: 'all_equity',
        constructionOverride: {
          version: 1,
          type: 'user_directed_all_equity',
          source: 'import',
          acknowledgedAt: '2026-08-25T12:00:00.000Z',
        },
      },
      diagnostics: null,
    });

    expect(result.riskProfileResult).toBe(aggressiveRiskProfile);
    expect(result.review).toEqual({ applied: false, reason: 'user_directed_all_equity' });
  });
});
test('classifies crypto ETC as a crypto satellite without describing it as gold', () => {
  const diagnostics = buildImportedPortfolioDiagnostics({
    baseCurrency: 'EUR',
    invalidRows: [],
    macro: null,
    enrichedHoldings: [
      {
        isin: 'CRYPTO_ETP',
        name: 'Bitcoin ETP',
        symbol: 'BTCW.SW',
        weight: 0.05,
        priceCcy: 'EUR',
        assetClass: 'alternatives',
        categoryId: 'ALT_CRYPTO_ETP_SAT',
        classificationSource: 'taxonomy',
      },
      {
        isin: 'BOND_ETF',
        name: 'Bond ETF',
        symbol: 'BOND.SW',
        weight: 0.95,
        priceCcy: 'EUR',
        assetClass: 'bonds',
        categoryId: 'BD_GLOBAL_AGG_CORE',
        classificationSource: 'taxonomy',
      },
    ],
  });
  expect(diagnostics.metrics.assetAllocation.commodities).toBe(5);
  expect(diagnostics.strengths.join(' ')).not.toMatch(/presenza di oro/i);
  expect(diagnostics.weaknesses.join(' ')).toMatch(/componente crypto pesa 5%/i);
});

function createDb() {
  return {
    collection: jest.fn(() => ({
      findOne: jest.fn().mockResolvedValue({
        macroInjection: 'Macro neutral.',
      }),
    })),
  };
}

function candidate(isin, cat, overrides = {}) {
  return {
    i: isin,
    k: 'ETF_EQ',
    l: cat,
    ac: 'equity',
    cat,
    ...overrides,
  };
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

function compactExecutableUniverse() {
  return [
    compactCandidate('IE00B3YLTY66', 'ACWI IMI'),
    compactCandidate('IE00B4L5Y983', 'World Dev'),
    compactCandidate('IE00BKM4GZ66', 'Emerging Markets'),
    {
      i: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
    },
  ];
}

function classificationExecutableUniverse() {
  return [
    {
      ...compactExecutableUniverse()[0],
      categoryId: 'EQ_ALL_WORLD_CORE',
      rank: 10,
      y: 'accumulating',
      qc: 'EUR',
      h: false,
      ht: null,
    },
    {
      ...compactExecutableUniverse()[1],
      categoryId: 'EQ_DEV_WORLD_CORE',
      rank: 20,
      y: 'accumulating',
      qc: 'CHF',
      h: true,
      ht: 'CHF',
    },
    { ...compactExecutableUniverse()[2], categoryId: 'EQ_EM_CORE', rank: 30, h: false },
    { ...compactExecutableUniverse()[3], categoryId: 'CASH_MMF_CORE', rank: 10, h: false },
  ];
}

function createReview() {
  return {
    request: {
      portfolioInput: { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' },
      baseCurrency: 'EUR',
    },
    response: {
      importedPortfolio: {
        totalAmount: 50000,
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            name: 'ACWI IMI',
            amount: 25000,
            weight: 0.5,
            assetClass: 'equity',
            categoryId: 'EQ_ALL_WORLD_CORE',
          },
        ],
      },
      diagnostics: {
        metrics: {
          assetAllocation: {
            equities: 50,
            bonds: 45,
            commodities: 0,
            cash: 5,
          },
        },
      },
    },
  };
}

function validProposal() {
  return {
    summary_en: 'Sintesi.',
    strategy_en: 'Strategia.',
    asset_allocation: {
      equities: 50,
      bonds: 45,
      commodities: 0,
      cash: 5,
    },
    holdings: [
      {
        isin: 'IE00B3YLTY66',
        name: 'ACWI IMI',
        weight: 100,
      },
    ],
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
}

function balancedUniverseForValidation() {
  return [
    candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
    candidate('IE00BKM4GZ66', 'EQ_EM_CORE'),
    candidate('IE00BDBRDM35', 'BD_GOV_SHORT_CORE', {
      k: 'ETF_BD',
      ac: 'bond',
    }),
    candidate('IE00B4L5Y983', 'BD_CORP_IG_OPT', {
      k: 'ETF_BD',
      ac: 'bond',
    }),
    {
      i: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
      cat: 'CASH_MMF_CORE',
    },
  ];
}

function validationProposal(weightOverrides = {}) {
  const weights = {
    IE00B3YLTY66: 20,
    IE00BKM4GZ66: 20,
    IE00BDBRDM35: 20,
    IE00B4L5Y983: 20,
    LU0290358497: 20,
    ...weightOverrides,
  };
  const holdings = [
    {
      isin: 'IE00B3YLTY66',
      name: 'Global equity',
      weight: weights.IE00B3YLTY66,
    },
    {
      isin: 'IE00BKM4GZ66',
      name: 'Emerging equity',
      weight: weights.IE00BKM4GZ66,
    },
    {
      isin: 'IE00BDBRDM35',
      name: 'Short gov bond',
      weight: weights.IE00BDBRDM35,
    },
    {
      isin: 'IE00B4L5Y983',
      name: 'Corporate bond',
      weight: weights.IE00B4L5Y983,
    },
    {
      isin: 'LU0290358497',
      name: 'Money Market',
      weight: weights.LU0290358497,
    },
  ];
  return {
    summary_en: 'Sintesi.',
    strategy_en: 'Strategia.',
    asset_allocation: {
      equities: Number(weights.IE00B3YLTY66 || 0) + Number(weights.IE00BKM4GZ66 || 0),
      bonds: Number(weights.IE00BDBRDM35 || 0) + Number(weights.IE00B4L5Y983 || 0),
      commodities: 0,
      cash: Number(weights.LU0290358497 || 0),
    },
    holdings,
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
}

function createDependencies(overrides = {}) {
  const executableUniverse = [
    candidate('IE00B3YLTY66', 'EQ_ALL_WORLD_CORE'),
    candidate('IE00B4L5Y983', 'EQ_DEV_WORLD_CORE'),
    {
      i: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
      cat: 'CASH_MMF_CORE',
    },
  ];
  const generatePortfolioProposalWithWholeShareRetry = jest.fn(async ({ prompt }) => ({
    proposal: validProposal(),
    retryUsed: false,
    wholeShareIssues: [],
    prompt,
  }));
  return {
    loadInvestorDefaults: jest.fn().mockResolvedValue(
      withCalculatedProfileEvidence({
        result: {
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              maxCommoditiesPct: 10,
              minLiquidityPct: 5,
              maxSingleAssetPct: 20,
            },
          },
        },
      })
    ),
    loadUserContentLocale: jest.fn().mockResolvedValue('it'),
    inferImportedRiskFromAllocation: jest.fn(() => 'balanced'),
    sanitizePortfolioInput: jest.fn(sanitizePortfolioInput),
    getPortfolioInputQualityIssue: jest.fn(() => null),
    getUniverseForLLM: jest.fn().mockResolvedValue(executableUniverse),
    getExecutableUniverseForPrompt: jest.fn().mockResolvedValue({
      universe: executableUniverse,
    }),
    toInvestorDefaultsForLLM: jest.fn((defaults) => ({
      riskProfile: defaults.result,
    })),
    mergeE2ERequestContext: jest.fn((context, fn) => fn()),
    generatePortfolioProposalWithWholeShareRetry,
    shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
      promptUniverse,
      review: {
        applied: false,
        mode: 'disabled',
        flow: 'import_improved',
        reason: 'MODE_DISABLED',
        beforeCount: promptUniverse.length,
        afterCount: promptUniverse.length,
      },
    })),
    logger: {
      info: jest.fn(),
    },
    enrichProposalHoldings: jest.fn(async (proposal) => proposal),
    getWholeShareAmountIssueHoldings: jest.fn(() => []),
    buildWholeShareAmountIssuePayload: jest.fn(() => ({
      error: 'WHOLE_SHARE_AMOUNT_ISSUE',
    })),
    getIncompleteEnrichedHoldings: jest.fn(() => []),
    ...overrides,
  };
}

describe('generateImportedProposalFromReview', () => {
  let consoleLogSpy;
  beforeEach(() => {
    consoleLogSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    consoleLogSpy.mockRestore();
  });
  test('rejects an unavailable original baseline before loading prices or requesting AI', async () => {
    const dependencies = createDependencies();
    const review = createReview();
    delete review.response.diagnostics;
    delete review.response.importedPortfolio.holdings[0].assetClass;
    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(proposal).toEqual({
      error: expect.objectContaining({ statusCode: 400, code: 'PORTFOLIO_IMPORT_BASELINE_UNAVAILABLE' }),
    });
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
    expect(dependencies.getExecutableUniverseForPrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
  test('rejects an unacknowledged all-equity decision before loading the universe', async () => {
    const dependencies = createDependencies();
    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      portfolioConstructionDirective: {
        type: 'user_directed_all_equity',
        acknowledged: false,
      },
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });

    expect(proposal).toEqual({
      error: expect.objectContaining({
        statusCode: 400,
        code: 'PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED',
      }),
    });
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
  });
  test('keeps the original import improved universe when the construction shaper is disabled', async () => {
    const dependencies = createDependencies();
    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });
    expect(proposal.error).toBeNull();
    expect(dependencies.shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'import_improved',
        mode: 'disabled',
        existingHoldings: expect.arrayContaining([
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
          }),
        ]),
        policyOptions: expect.objectContaining({
          portfolioAware: true,
          protectExistingHoldings: true,
          pruneNewCandidatesOnly: true,
        }),
      })
    );
    const [{ prompt }] = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0];
    expect(prompt).toContain('IE00B3YLTY66');
    expect(prompt).toContain('IE00B4L5Y983');
  });
  test('passes the shaped import improved universe to the prompt when enabled', async () => {
    const onPortfolioShortlistReview = jest.fn();
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse: promptUniverse.filter((row) => row.i !== 'IE00B4L5Y983'),
      review: {
        applied: true,
        mode: 'enabled',
        flow: 'import_improved',
        portfolioAware: true,
        reason: 'IMPORT_IMPROVED_PORTFOLIO_AWARE_SHAPED',
        beforeCount: 3,
        afterCount: 2,
        existingHoldingsExposureSummary: {
          equityExposure: {
            hasGlobalCore: true,
          },
        },
        removedCandidates: [
          {
            isin: 'IE00B4L5Y983',
            reason: 'removed_by_import_baseline_global_core_overlap',
          },
        ],
        warnings: [],
      },
    }));
    const dependencies = createDependencies({
      shapePromptUniverseForPortfolioConstruction,
    });
    await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'enabled',
      onPortfolioShortlistReview,
      ...dependencies,
    });
    const [{ prompt }] = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0];
    expect(prompt).toContain('IE00B3YLTY66');
    expect(prompt).not.toContain('IE00B4L5Y983');
    expect(dependencies.logger.info).toHaveBeenCalledWith(
      '[%s] import/construction-universe-shaper=%s',
      TRACE_ID,
      expect.stringContaining('IMPORT_IMPROVED_PORTFOLIO_AWARE_SHAPED')
    );
    expect(onPortfolioShortlistReview).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        flow: 'portfolio_import',
        stage: 'prompt',
      })
    );
  });
  test('uses classification universe to shape compact import improved candidates without expanding the prompt', async () => {
    const getUniverseForLLM = jest
      .fn()
      .mockResolvedValueOnce(compactExecutableUniverse())
      .mockResolvedValueOnce(classificationExecutableUniverse());
    const dependencies = createDependencies({
      getUniverseForLLM,
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            constructionPolicy: {
              limits: {
                maxEquityPct: 60,
                maxCommoditiesPct: 10,
                minLiquidityPct: 5,
                maxSingleAssetPct: 60,
              },
            },
          },
        })
      ),
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
    });
    await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'enabled',
      ...dependencies,
    });
    expect(getUniverseForLLM).toHaveBeenNthCalledWith(
      2,
      {},
      expect.any(Object),
      expect.objectContaining({
        compact: true,
        includeMembershipMeta: true,
      }),
      expect.any(Object)
    );
    const [{ prompt }] = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0];
    expect(prompt).toContain('IE00B3YLTY66');
    expect(prompt).toContain('LU0290358497');
    expect(prompt).not.toContain('IE00B4L5Y983');
    expect(prompt).not.toContain('IE00BKM4GZ66');
    expect(prompt).toContain('"cat":"EQ_ALL_WORLD_CORE"');
    expect(prompt).toContain('"rank":10');
    expect(prompt).toContain('"y":"accumulating"');
    expect(prompt).toContain('"qc":"EUR"');
    expect(prompt).toContain('"h":false');
  });
  test('keeps imported portfolioInput objective, horizon and risk usage in the improved prompt', async () => {
    const review = createReview();
    review.request.portfolioInput = {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      horizonYears: 5,
      riskUsage: 'profile_consistent',
      incomeNeed: 'important',
      yieldPreference: 'distribution',
      periodicFrequency: 'quarterly',
      periodicAmount: 500,
      currencyHedge: 'bonds_only',
      geos: ['global', 'europe'],
      instruments: 'etf_plus_bonds',
      allocation: {
        equities: 40,
        bonds: 50,
        commodities: 5,
        cash: 5,
      },
      note: 'Preferenza import esplicita',
      risk: 'aggressive',
      amount: 123,
      baseCurrency: 'USD',
    };
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'Aggressivo',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 25,
              },
            },
          },
        })
      ),
    });
    await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });
    expect(dependencies.sanitizePortfolioInput).toHaveBeenCalledWith(
      expect.objectContaining({
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        horizonYears: 5,
        riskUsage: 'profile_consistent',
        baseCurrency: 'EUR',
        amount: 50000,
      })
    );
    expect(dependencies.sanitizePortfolioInput.mock.results[0].value).toEqual(
      expect.objectContaining({
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        riskUsage: 'profile_consistent',
        incomeNeed: 'important',
        yieldPreference: 'distribution',
        periodicFrequency: 'quarterly',
        periodicAmount: 500,
        currencyHedge: 'bonds_only',
        geos: ['global', 'europe'],
        instruments: 'etf_plus_bonds',
        allocation: {
          equities: 40,
          bonds: 50,
          commodities: 5,
          cash: 5,
        },
        note: 'Preferenza import esplicita',
        baseCurrency: 'EUR',
        amount: 50000,
      })
    );
    expect(dependencies.sanitizePortfolioInput.mock.results[0].value).not.toHaveProperty('horizonYears');
    expect(dependencies.sanitizePortfolioInput.mock.calls[0][0]).not.toHaveProperty('risk');
    expect(dependencies.sanitizePortfolioInput.mock.results[0].value).not.toHaveProperty('risk');
    expect(dependencies.inferImportedRiskFromAllocation).not.toHaveBeenCalled();
    const [{ prompt }] = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0];
    expect(prompt).toContain('profile_consistent');
    expect(prompt).not.toMatch(/(?:65-70|75-85|80-90)%/);
    expect(prompt).toContain('"periodicFrequency":"quarterly"');
    expect(prompt).toContain('"periodicAmount":500');
    expect(prompt).toContain('"currencyHedge":"bonds_only"');
    expect(prompt).toContain('"allocation":{"equities":40,"bonds":50,"commodities":5,"cash":5}');
    expect(prompt).toContain('"note":"Preferenza import esplicita"');
    expect(prompt).not.toContain('"horizonYears"');
  });
  test('requires explicit planning context instead of generic guidance when portfolioInput is absent', async () => {
    const dependencies = createDependencies();
    const review = createReview();
    delete review.request.portfolioInput;
    const result = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toMatchObject({
      error: {
        statusCode: 409,
        code: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED',
        details: { missingFields: ['objective', 'horizonBucket', 'riskUsage'] },
      },
    });
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
  test('keeps auto guidance free from profile-specific allocation targets', async () => {
    const review = createReview();
    review.request.portfolioInput = {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      horizonYears: 5,
      riskUsage: 'auto',
    };
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'Aggressivo',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 95,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 25,
              },
            },
          },
        })
      ),
    });
    await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });
    const [{ prompt }] = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0];
    expect(prompt).not.toMatch(/(?:65-70|75-85|80-90)%/);
  });
  test('retries import improved when the first AI proposal exceeds a candidate cap and accepts the valid retry', async () => {
    const executableUniverse = balancedUniverseForValidation();
    const retryPrompts = [];
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = validationProposal({
        IE00B3YLTY66: 10,
        IE00BKM4GZ66: 35,
        IE00BDBRDM35: 20,
        IE00B4L5Y983: 20,
        LU0290358497: 15,
      });

      try {
        options.normalizeProposal(invalid);
      } catch (error) {
        retryPrompts.push(options.buildValidationRetryPrompt(options.prompt, error.validationIssue));
      }

      const proposal = validationProposal();
      options.normalizeProposal(proposal);
      return {
        proposal,
        enrichedProposal: proposal,
        retryUsed: true,
        wholeShareIssues: [],
      };
    });
    const dependencies = createDependencies({
      getUniverseForLLM: jest.fn().mockResolvedValue(executableUniverse),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
      generatePortfolioProposalWithWholeShareRetry,
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
    });
    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });
    expect(generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(retryPrompts[0]).toContain('Your previous proposal exceeded a candidate-specific concentration cap.');
    expect(retryPrompts[0]).toContain('Candidate cap: 25%');
    expect(retryPrompts[0]).toContain('IE00BKM4GZ66');
    expect(retryPrompts[0]).toContain('35%');
    expect(proposal.error).toBeNull();
    expect(proposal.holdings.find((holding) => holding.isin === 'IE00B3YLTY66').weight).toBe(20);
  });
  test('enforces the 5% global-core EM budget on an imported baseline through the existing validation retry', async () => {
    const review = createReview();
    review.request.portfolioInput = {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      riskUsage: 'profile_consistent',
      geos: ['global'],
    };
    review.response.importedPortfolio.holdings.push({
      isin: 'IE00BKM4GZ66',
      name: 'Emerging equity',
      amount: 12500,
      weight: 0.25,
      assetClass: 'equity',
      categoryId: 'EQ_EM_CORE',
    });
    review.response.diagnostics.metrics.assetAllocation = {
      equities: 75,
      bonds: 20,
      commodities: 0,
      cash: 5,
    };
    const retryPrompts = [];
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = validationProposal();
      try {
        options.normalizeProposal(invalid);
      } catch (error) {
        retryPrompts.push(options.buildValidationRetryPrompt(options.prompt, error.validationIssue));
      }

      const repaired = validationProposal({
        IE00B3YLTY66: 35,
        IE00BKM4GZ66: 5,
      });
      options.normalizeProposal(repaired);
      return {
        proposal: repaired,
        enrichedProposal: repaired,
        retryUsed: true,
        wholeShareIssues: [],
      };
    });
    const dependencies = createDependencies({
      getUniverseForLLM: jest.fn().mockResolvedValue(balancedUniverseForValidation()),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({ universe })),
      generatePortfolioProposalWithWholeShareRetry,
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
    });

    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'enabled',
      ...dependencies,
    });

    expect(retryPrompts).toHaveLength(1);
    expect(retryPrompts[0]).toContain('Candidate cap: 5%');
    expect(retryPrompts[0]).toContain('IE00BKM4GZ66');
    expect(proposal.error).toBeNull();
    expect(proposal.holdings.find((holding) => holding.isin === 'IE00BKM4GZ66').weight).toBe(5);
  });
  test('returns a controlled validation error when import improved retry still violates a candidate cap', async () => {
    const executableUniverse = balancedUniverseForValidation();
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = validationProposal({
        IE00B3YLTY66: 10,
        IE00BKM4GZ66: 35,
        IE00BDBRDM35: 20,
        IE00B4L5Y983: 20,
        LU0290358497: 15,
      });

      try {
        options.normalizeProposal(invalid);
      } catch (error) {
        options.buildValidationRetryPrompt(options.prompt, error.validationIssue);
      }

      options.normalizeProposal(invalid);
      return {
        proposal: invalid,
        enrichedProposal: invalid,
        retryUsed: true,
        wholeShareIssues: [],
      };
    });
    const dependencies = createDependencies({
      getUniverseForLLM: jest.fn().mockResolvedValue(executableUniverse),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
      generatePortfolioProposalWithWholeShareRetry,
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
    });
    const proposal = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: createReview(),
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      portfolioEquityArchitecturePolicyMode: 'disabled',
      ...dependencies,
    });
    expect(proposal.error).toEqual(
      expect.objectContaining({
        statusCode: 422,
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
      })
    );
    expect(proposal.error.details).toEqual(
      expect.objectContaining({
        isin: 'IE00BKM4GZ66',
        weight: 35,
        cap: 25,
      })
    );
  });
});
describe('enforceImportedProposalCashFloor legacy compatibility', () => {
  const universe = [
    {
      i: 'IE00B3YLTY66',
      k: 'ETF_EQ',
      l: 'ACWI IMI',
      x: 4,
      mw: 1,
    },
    {
      i: 'IE00BDBRDM35',
      k: 'ETF_BD',
      l: 'Global Aggregate',
      x: 2,
      mw: 1,
    },
    {
      i: 'IE00B4ND3602',
      k: 'ETF_CM',
      l: 'Gold',
      x: 3,
      mw: 1,
    },
    {
      i: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      x: 1,
      mw: 1,
    },
  ];
  test('does not inject strategic cash into an imported proposal without a specific liquidity need', () => {
    const proposal = {
      summary_en:
        "L'allocazione finale è 80% azioni, 15% obbligazioni, 5% materie prime e 0% liquidità, con approccio macro-neutrale.",
      strategy_en: 'La strategia usa otto strumenti per mantenere una struttura diversificata.',
      asset_allocation: {
        equities: 80,
        bonds: 15,
        commodities: 5,
        cash: 0,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          weight: 80,
        },
        {
          isin: 'IE00BDBRDM35',
          name: 'Global Aggregate',
          weight: 15,
        },
        {
          isin: 'IE00B4ND3602',
          name: 'Gold',
          weight: 5,
        },
      ],
      strengths: ["L'80% azionario copre mercati globali e sviluppati."],
      future_watchouts: ['Il portafoglio importato aveva 80% azioni prima della proposta.'],
      warnings: [],
    };
    const before = JSON.parse(JSON.stringify(proposal));
    expect(enforceImportedProposalCashFloor(proposal, universe, 'it')).toBe(proposal);
    expect(proposal).toEqual(before);
  });
});
describe('portfolio import as-is compatibility exports', () => {
  test.each([
    'buildImportedAsIsProposalFromReview',
    'normalizeImportedAllocationForResult',
    'validateAndNormalizeImportedAsIsHoldings',
  ])('keeps %s on the historical accept facade', (exportName) => {
    expect(portfolioImportAcceptService[exportName]).toBe(portfolioImportAsIsService[exportName]);
  });
});

describe('portfolio import proposal presentation compatibility exports', () => {
  test.each([
    'importedKindToAssetBucket',
    'normalizeImportProposalNarrative',
    'rebuildImportedProposalAllocation',
    'refreshImportedProposalSummaryAllocation',
  ])('keeps %s on the historical accept facade', (exportName) => {
    expect(portfolioImportAcceptService[exportName]).toBe(portfolioImportProposalPresentationService[exportName]);
  });
});

describe('validateAndNormalizeImportedAsIsHoldings', () => {
  const holding = (isin, weight, overrides = {}) => ({
    isin,
    weight,
    ...overrides,
  });

  test('rejects an empty holdings array', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([]);
    expect(result.error).toEqual(
      expect.objectContaining({
        statusCode: 422,
        code: 'IMPORT_AS_IMPORTED_HOLDINGS_INVALID',
        details: {
          reason: 'holdings_empty',
        },
      })
    );
  });
  test('normalizes ISINs and preserves holdings order', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([holding(' us0378331005 ', 60), holding('ie00b4l5y983', 40)]);
    expect(result.error).toBeUndefined();
    expect(result.holdings.map((row) => row.isin)).toEqual(['US0378331005', 'IE00B4L5Y983']);
  });
  test.each([
    ['empty ISIN', '', 'isin_missing'],
    ['invalid ISIN shape', 'INVALID', 'isin_invalid'],
    ['invalid ISIN check digit', 'US0378331004', 'isin_invalid'],
  ])('rejects %s with a controlled structural error', (_label, isin, reason) => {
    const result = validateAndNormalizeImportedAsIsHoldings([holding(isin, 100)]);
    expect(result.error).toEqual(
      expect.objectContaining({
        statusCode: 422,
        code: 'IMPORT_AS_IMPORTED_HOLDINGS_INVALID',
        details: {
          reason,
        },
      })
    );
  });
  test('rejects residual duplicate ISINs without dropping rows', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([holding('IE00B3YLTY66', 50), holding(' ie00b3ylty66 ', 50)]);
    expect(result.error.details.reason).toBe('duplicate_isin');
  });
  test('normalizes 33.33 three-way rounding deterministically to exactly 100', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([
      holding('IE00B3YLTY66', 33.33),
      holding('IE00B4L5Y983', 33.33),
      holding('IE00BKM4GZ66', 33.33),
    ]);
    expect(result.holdings.map((row) => row.weight)).toEqual([33.34, 33.33, 33.33]);
    expect(result.holdings.reduce((sum, row) => sum + row.weight, 0)).toBe(100);
  });
  test.each([
    [
      [50.01, 50],
      [50, 50],
    ],
    [
      [49.99, 50],
      [49.99, 50.01],
    ],
  ])('normalizes a one-cent rounding deviation to exactly 100', (weights, expected) => {
    const result = validateAndNormalizeImportedAsIsHoldings([
      holding('IE00B3YLTY66', weights[0]),
      holding('IE00B4L5Y983', weights[1]),
    ]);
    expect(result.holdings.map((row) => row.weight)).toEqual(expected);
    expect(result.holdings.reduce((sum, row) => sum + row.weight, 0)).toBe(100);
  });
  test('rejects a substantively incorrect weight sum', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([holding('IE00B3YLTY66', 45), holding('IE00B4L5Y983', 45)]);
    expect(result.error.details.reason).toBe('weight_sum_invalid');
  });
  test.each([0, -1, Number.NaN, Number.POSITIVE_INFINITY])('rejects invalid weight %s', (weight) => {
    const result = validateAndNormalizeImportedAsIsHoldings([holding('IE00B3YLTY66', weight)]);
    expect(result.error.code).toBe('IMPORT_AS_IMPORTED_HOLDINGS_INVALID');
    expect(['weight_invalid', 'numeric_value_not_finite']).toContain(result.error.details.reason);
  });
  test.each([
    ['amount', -1],
    ['amount', Number.NaN],
    ['quantity', -1],
    ['quantity', Number.POSITIVE_INFINITY],
    ['qty', '2'],
  ])('rejects invalid optional numeric field %s=%s', (field, value) => {
    const result = validateAndNormalizeImportedAsIsHoldings([
      holding('IE00B3YLTY66', 100, {
        [field]: value,
      }),
    ]);
    expect(result.error.code).toBe('IMPORT_AS_IMPORTED_HOLDINGS_INVALID');
  });
  test('accepts zero amount and quantity because optional notionals are non-negative', () => {
    const result = validateAndNormalizeImportedAsIsHoldings([
      holding('IE00B3YLTY66', 100, {
        amount: 0,
        quantity: 0,
      }),
    ]);
    expect(result.error).toBeUndefined();
  });
});

describe('normalizeImportedAllocationForResult', () => {
  test('normalizes supported positive buckets and ignores invalid or unknown values', () => {
    expect(
      normalizeImportedAllocationForResult({
        assetAllocation: {
          equities: '30',
          bonds: 10,
          commodities: -5,
          cash: Number.NaN,
          structured_products: 10,
          real_estate: 50,
        },
      })
    ).toEqual({
      equities: 60,
      bonds: 20,
      commodities: 0,
      cash: 0,
      structured_products: 20,
    });
  });

  test('returns the complete zero allocation shape when no supported value is positive', () => {
    expect(normalizeImportedAllocationForResult({ assetAllocation: { equities: 0, bonds: null } })).toEqual({
      equities: 0,
      bonds: 0,
      commodities: 0,
      cash: 0,
      structured_products: 0,
    });
  });
});

describe('buildImportedAsIsProposalFromReview exclusions', () => {
  test('preserves normalized execution metadata and the English deterministic narrative', () => {
    const review = createReview();
    review.response.importedPortfolio.holdings = [
      {
        isin: ' ie00b3ylty66 ',
        symbol: ' ACWI ',
        sourceName: ' Imported ACWI ',
        amount: 50000,
        amountOriginal: 51000,
        currency: 'eur',
        weight: 1,
        providerPrice: 123.45,
        priceCcy: 'usd',
        minimumWholeShareAmount: 123.45,
        wholeShareEligible: true,
        marketData: { providerStatus: 'verified' },
        verification: { providerSymbolResolved: true },
      },
    ];
    review.response.diagnostics = {
      summary: 'Sintesi diagnostica italiana.',
      strengths: ['one', 'two', 'three', 'four', 'five'],
      weaknesses: ['watch one', 'watch two'],
      metrics: {
        assetAllocation: { equities: 75, cash: 25 },
      },
    };

    const result = buildImportedAsIsProposalFromReview({ review, contentLocale: 'en' });

    expect(result).toEqual(
      expect.objectContaining({
        summary_en: 'Imported portfolio saved without changes to the submitted weights.',
        strategy_en:
          'The portfolio was saved as imported after checking the available market data. No rebalancing was applied.',
        asset_allocation: {
          equities: 75,
          bonds: 0,
          commodities: 0,
          cash: 25,
          structured_products: 0,
        },
        strengths: ['one', 'two', 'three', 'four'],
        future_watchouts: ['watch one', 'watch two'],
        warnings: [],
        error: null,
      })
    );
    expect(result.holdings).toEqual([
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        symbol: 'ACWI',
        name: 'Imported ACWI',
        amount: 50000,
        amountOriginal: 51000,
        currency: 'EUR',
        weight: 100,
        price: 123.45,
        providerPrice: 123.45,
        priceCcy: 'USD',
        minimumWholeShareAmount: 123.45,
        wholeShareEligible: true,
        marketData: { providerStatus: 'verified' },
        verification: { providerSymbolResolved: true },
      }),
    ]);
  });

  test('returns the historical incomplete error when no positive imported total is available', () => {
    const review = createReview();
    review.response.importedPortfolio.totalAmount = 0;
    review.response.importedPortfolio.holdings = [];

    expect(buildImportedAsIsProposalFromReview({ review })).toEqual({
      error: {
        code: 'IMPORT_PORTFOLIO_INCOMPLETE',
        message: 'Imported portfolio cannot be saved without amount and holdings.',
      },
    });
  });

  test('ignores explicitly unresolved positions and recalculates remaining weights', () => {
    const review = createReview();
    review.response.importedPortfolio.totalAmount = 50000;
    review.response.importedPortfolio.holdings = [
      {
        isin: 'IE00B3YLTY66',
        name: 'Resolved ETF',
        amount: 40000,
        weight: 80,
        verification: {
          providerStatus: 'verified',
          providerSymbolResolved: true,
        },
      },
      {
        isin: 'IE00BFWVDX39',
        name: 'Unresolved ETF',
        amount: 10000,
        weight: 20,
        verification: {
          providerStatus: 'unresolved',
          inUniverse: false,
          providerSymbolResolved: false,
          historicalAvailable: false,
        },
      },
    ];

    const result = buildImportedAsIsProposalFromReview({ review, contentLocale: 'it' });

    expect(result.error).toBeNull();
    expect(result.holdings).toEqual([expect.objectContaining({ isin: 'IE00B3YLTY66', amount: 40000, weight: 100 })]);
  });

  test('consolidates duplicate ISINs from an existing review before structural validation', () => {
    const review = createReview();
    review.response.importedPortfolio.totalAmount = 53698.42;
    review.response.importedPortfolio.holdings = [
      {
        isin: 'IE00B3WJKG14',
        name: 'Technology sector ETF',
        amount: 22632.5,
        amountOriginal: 22632.5,
        currency: 'EUR',
        weight: 42.15,
      },
      {
        isin: 'US67066G1040',
        name: 'NVIDIA Corporation',
        amount: 3904,
        amountOriginal: 3904,
        currency: 'EUR',
        weight: 7.27,
      },
      {
        isin: 'IE00B3WJKG14',
        name: 'Technology sector ETF',
        amount: 15842.75,
        amountOriginal: 15842.75,
        currency: 'EUR',
        weight: 29.5,
      },
      {
        isin: 'US67066G1040',
        name: 'NVIDIA Corporation',
        amount: 11319.17,
        amountOriginal: 13110,
        currency: 'USD',
        weight: 21.08,
      },
    ];

    const result = buildImportedAsIsProposalFromReview({ review, contentLocale: 'it' });

    expect(result.error).toBeNull();
    expect(result.holdings).toHaveLength(2);
    expect(result.holdings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ isin: 'IE00B3WJKG14', amount: 38475.25, amountOriginal: 38475.25 }),
        expect.objectContaining({ isin: 'US67066G1040', amount: 15223.17, amountOriginal: null, currency: 'EUR' }),
      ])
    );
    expect(result.holdings.reduce((sum, holding) => sum + holding.weight, 0)).toBe(100);
  });
});
describe('acceptImportedPortfolio final validation', () => {
  beforeEach(() => {
    getPortfolioLimitStatus.mockResolvedValue({
      portfolioCount: 0,
      portfolioLimit: 10,
      portfolioLimitReached: false,
    });
    insertPortfolio.mockResolvedValue({
      ok: true,
      insertedId: 'portfolio-id',
      status: {
        portfolioCount: 1,
        portfolioLimit: 10,
        portfolioLimitReached: false,
      },
    });
    deleteStalePortfolioAiSnapshots.mockResolvedValue({
      deletedCount: 0,
    });
  });
  afterEach(() => {
    jest.clearAllMocks();
  });

  function acceptReview(proposal = validationProposal()) {
    const review = createReview();
    review.response.importedPortfolio.holdings[0].amount = 50000;
    review.response.importedPortfolio.holdings[0].weight = 1;
    review.request.portfolioInput = {
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      horizonYears: 5,
      riskUsage: 'profile_consistent',
      incomeNeed: 'important',
      yieldPreference: 'distribution',
      periodicFrequency: 'quarterly',
      periodicAmount: 500,
      currencyHedge: 'bonds_only',
      geos: ['global', 'europe'],
      instruments: 'etf_plus_bonds',
      allocation: {
        equities: 40,
        bonds: 50,
        commodities: 5,
        cash: 5,
      },
      note: 'Preferenza import esplicita',
      amount: 123,
      baseCurrency: 'USD',
    };
    review.response.proposal = proposal;
    return review;
  }

  async function acceptWithProposal(proposal, dependencyOverrides = {}) {
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: JSON.parse(JSON.stringify(proposal)),
        accepted: true,
      })),
      getUniverseForLLM: jest.fn().mockResolvedValue(balancedUniverseForValidation()),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
      ...dependencyOverrides,
    });
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: acceptReview(proposal),
      portfolioMeta: {
        importMethod: 'manual_isin',
      },
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });
    return {
      result,
      dependencies,
    };
  }

  async function acceptAsImported(review = acceptReview(), dependencyOverrides = {}) {
    const dependencies = createDependencies(dependencyOverrides);
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      portfolioMeta: {
        importMethod: 'manual_isin',
      },
      acceptMode: 'as_imported',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });
    return {
      result,
      dependencies,
    };
  }

  function enrichWithCompleteExecution(proposal) {
    return {
      ...proposal,
      holdings: proposal.holdings.map((holding) => {
        const weight = Number(holding.weight);
        return {
          ...holding,
          qty: weight,
          calc: {
            targetBase: weight * 500,
            qty: weight,
            price: 500,
            fxRate: 1,
            priceCcy: 'EUR',
          },
        };
      }),
    };
  }

  function operationalEnrichmentDependencies(assets) {
    return {
      resolvePortfolioOperationalAssetMap: jest.fn(
        async (isins) => new Map(isins.map((isin) => [isin, assets.find((asset) => asset.isin === isin) || null]))
      ),
      getEodFxRate: jest.fn(async (base, quote) => {
        if (base !== quote) throw new Error(`Unexpected fixture FX ${base}_${quote}`);
        return { pair: `${base}_${quote}`, rate: 1, asOf: '2026-09-20' };
      }),
      enrichProposalHoldings: jest.fn((proposal, options) =>
        realEnrichProposalHoldings(proposal, { ...options, symbolToSnapshot: async () => null })
      ),
      getWholeShareAmountIssueHoldings: realGetWholeShareAmountIssueHoldings,
      buildWholeShareAmountIssuePayload: realBuildWholeShareAmountIssuePayload,
      getIncompleteEnrichedHoldings: realGetIncompleteEnrichedHoldings,
    };
  }

  test.each([undefined, null])('accepts a valid improved proposal with diagnostics %j', async (diagnostics) => {
    const proposal = validationProposal();
    const universe = balancedUniverseForValidation();
    const review = acceptReview(proposal);
    review.response.diagnostics = diagnostics;
    review.request.portfolioInput = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };
    review.response.importedPortfolio.holdings = proposal.holdings.map((holding, index) => ({
      ...holding,
      amount: 10000,
      assetClass: universe[index].ac,
      categoryId: universe[index].cat,
    }));
    const originalReview = JSON.parse(JSON.stringify(review));
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: validationProposal(),
        accepted: true,
      })),
      loadInvestorDefaults: jest.fn().mockResolvedValue(withCalculatedProfileEvidence({})),
      getUniverseForLLM: jest.fn().mockResolvedValue(universe),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe: candidates }) => ({ universe: candidates })),
    });
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(JSON.parse(JSON.stringify(review))).toEqual(originalReview);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(insertPortfolio).toHaveBeenCalledTimes(1);
  });

  test('rejects increased equity using the original holdings when diagnostics is missing', async () => {
    const review = acceptReview(validationProposal());
    delete review.response.diagnostics;
    review.request.portfolioInput = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };
    review.response.importedPortfolio.holdings = [
      { isin: 'IE00B3YLTY66', assetClass: 'equity', amount: 10000, weight: 20 },
      { isin: 'IE00BDBRDM35', assetClass: 'bond', amount: 20000, weight: 40 },
      { isin: 'LU0290358497', assetClass: 'cash', amount: 20000, weight: 40 },
    ];
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: validationProposal(),
        accepted: true,
      })),
      loadInvestorDefaults: jest.fn().mockResolvedValue(withCalculatedProfileEvidence({})),
      getUniverseForLLM: jest.fn().mockResolvedValue(balancedUniverseForValidation()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({ universe })),
    });
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(dependencies.shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        riskProfile: expect.objectContaining({
          constructionPolicy: expect.objectContaining({ limits: expect.objectContaining({ maxEquityPct: 30 }) }),
        }),
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(insertPortfolio).not.toHaveBeenCalled();
  });

  test('rejects an unclassifiable original baseline before enrichment or saving a supplied proposal', async () => {
    const review = acceptReview();
    delete review.response.diagnostics;
    delete review.response.importedPortfolio.holdings[0].assetClass;
    const dependencies = createDependencies();
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toMatchObject({ status: 400, body: { error: 'PORTFOLIO_IMPORT_BASELINE_UNAVAILABLE' } });
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio).not.toHaveBeenCalled();
  });

  test.each(['as_imported', 'unmatt_improved'])(
    'refreshes every client pricing alias and preserves composition and the original review for %s',
    async (acceptMode) => {
      const proposal = validationProposal();
      const universe = balancedUniverseForValidation();
      const aliases = {
        symbol: 'CLIENT.BAD',
        ticker: 'CLIENT-ALIAS.BAD',
        price: 3,
        providerPrice: 4,
        priceCcy: 'USD',
        m: { px: 1, ccy: 'USD' },
        calc: { price: 2, baseCcy: 'EUR', priceCcy: 'USD', fxRate: 99, fxPair: 'EUR_USD' },
        qty: 999999,
        minimumWholeShareAmount: 0.01,
        wholeShareEligible: true,
        marketData: { providerStatus: 'verified', historicalAvailable: true, priceSource: 'client_claim' },
        verification: { providerSymbolResolved: true, inUniverse: true },
      };
      proposal.holdings = proposal.holdings.map((holding, index) => ({
        ...holding,
        ...aliases,
        amount: 10000,
        amountOriginal: 11000,
        currency: 'USD',
        assetClass: universe[index].ac,
        categoryId: universe[index].cat,
        sourceName: `Original document row ${index}`,
        productType: 'ETF',
        securityType: 'Fund',
        documentSection: 'Imported securities',
      }));
      const review = acceptReview(proposal);
      review.response.importedPortfolio.holdings = JSON.parse(JSON.stringify(proposal.holdings));
      review.response.diagnostics.metrics.assetAllocation = { ...proposal.asset_allocation };
      const originalReview = JSON.parse(JSON.stringify(review));
      const assets = proposal.holdings.map((holding, index) => ({
        isin: holding.isin,
        symbol: `OPERATIONAL${index}.TEST`,
        name: holding.name,
        price: 100,
        currency: 'EUR',
        assetClass: universe[index].ac,
        categoryId: universe[index].cat,
        providerStatus: 'verified',
        historicalAvailable: true,
        priceSource: 'operational_fixture',
      }));
      const dependencies = createDependencies({
        generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
          proposal: JSON.parse(JSON.stringify(proposal)),
          accepted: true,
        })),
        getUniverseForLLM: jest.fn().mockResolvedValue(universe),
        getExecutableUniverseForPrompt: jest.fn(async ({ universe: candidates }) => ({ universe: candidates })),
        ...operationalEnrichmentDependencies(assets),
      });
      const result = await acceptImportedPortfolio({
        app: {},
        db: createDb(),
        emailNorm: EMAIL,
        review,
        portfolioMeta: { importMethod: 'csv' },
        acceptMode,
        traceId: TRACE_ID,
        ...dependencies,
      });
      expect(result.status).toBe(200);
      expect(review).toEqual(originalReview);
      expect(dependencies.resolvePortfolioOperationalAssetMap).toHaveBeenCalledWith(
        proposal.holdings.map((holding) => holding.isin),
        expect.any(Object)
      );
      const [enrichmentInput, enrichmentOptions] = dependencies.enrichProposalHoldings.mock.calls[0];
      expect(enrichmentOptions.useFallbackSymbol).toBe(false);
      enrichmentInput.holdings.forEach((holding) => {
        Object.keys(aliases).forEach((key) => expect(holding).not.toHaveProperty(key));
      });
      expect(result.body.result.holdings.map((holding) => holding.weight)).toEqual([20, 20, 20, 20, 20]);
      expect(result.body.result.asset_allocation).toMatchObject({ equities: 40, bonds: 40, cash: 20 });
      result.body.result.holdings.forEach((holding, index) => {
        expect(holding).toMatchObject({
          isin: proposal.holdings[index].isin,
          qty: 100,
          symbol: `OPERATIONAL${index}.TEST`,
          calc: { price: 100, fxRate: 1, priceCcy: 'EUR', targetBase: 10000 },
          amount: 10000,
          amountOriginal: 11000,
          currency: 'USD',
          sourceName: `Original document row ${index}`,
          productType: 'ETF',
          securityType: 'Fund',
          documentSection: 'Imported securities',
        });
      });
      expect(result.body.result.execution.cashExecution.realizedWeightPct).toBe(20);
      expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(
        acceptMode === 'as_imported' ? 0 : 1
      );
      expect(insertPortfolio).toHaveBeenCalledTimes(1);
    }
  );

  test('preserves structured-product document metadata while obtaining authoritative execution data', async () => {
    const review = acceptReview();
    const importedHolding = {
      isin: 'US0378331005',
      name: 'Synthetic structured certificate',
      amount: 50000,
      amountOriginal: 55000,
      currency: 'USD',
      weight: 1,
      assetClass: 'structured_products',
      sourceName: 'Certificate from original PDF',
      productType: 'structured_product',
      securityType: 'Certificate',
      documentSection: 'Certificates',
      symbol: 'CLIENT.BAD',
      price: 1,
      priceCcy: 'USD',
    };
    review.response.importedPortfolio.holdings = [importedHolding];
    review.response.diagnostics.metrics.assetAllocation = {
      equities: 0,
      bonds: 0,
      commodities: 0,
      cash: 0,
      structured_products: 100,
    };
    const originalReview = JSON.parse(JSON.stringify(review));
    const { result } = await acceptAsImported(
      review,
      operationalEnrichmentDependencies([
        {
          isin: importedHolding.isin,
          symbol: 'CERTIFICATE.TEST',
          name: importedHolding.name,
          price: 125,
          currency: 'EUR',
          assetClass: 'structured_products',
          historicalAvailable: true,
        },
      ])
    );
    expect(result.status).toBe(200);
    expect(result.body.result.holdings[0]).toMatchObject({
      isin: importedHolding.isin,
      amount: 50000,
      amountOriginal: 55000,
      currency: 'USD',
      assetClass: 'structured_products',
      sourceName: importedHolding.sourceName,
      productType: 'structured_product',
      securityType: 'Certificate',
      documentSection: 'Certificates',
      weight: 100,
      qty: 400,
      calc: { price: 125, priceCcy: 'EUR' },
    });
    expect(result.body.result.asset_allocation.structured_products).toBe(100);
    expect(review).toEqual(originalReview);
  });

  test('keeps analyzed certificate classification when operational pricing only infers a single stock', async () => {
    const review = acceptReview();
    const importedHoldings = [
      {
        isin: 'US86311R3012',
        name: 'STRATS Certificates, Series 2006-2',
        amount: 20000,
        weight: 40,
        assetClass: 'structured_products',
        categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
        classificationSource: 'document_section',
        classificationConfidence: 'high',
        productType: 'certificate',
        securityType: 'certificate',
        documentSection: 'Certificates',
        symbol: 'CLIENT.BAD',
        price: 1,
        priceCcy: 'EUR',
      },
      { isin: 'IE00B4L5Y983', name: 'World', amount: 15000, weight: 30, assetClass: 'equity' },
      { isin: 'IE00B1FZS681', name: 'Government bonds', amount: 15000, weight: 30, assetClass: 'bonds' },
    ];
    review.response.importedPortfolio.holdings = importedHoldings;
    review.response.diagnostics.metrics.assetAllocation = {
      equities: 30,
      bonds: 30,
      commodities: 0,
      cash: 0,
      structured_products: 40,
    };
    const dependencies = operationalEnrichmentDependencies([
      {
        isin: 'US86311R3012',
        symbol: 'GJS.US',
        name: importedHoldings[0].name,
        price: 25,
        currency: 'USD',
        assetClass: 'equity',
        categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
        classificationSource: 'provider_inferred',
        classificationConfidence: 'high',
        historicalAvailable: true,
        inUniverse: false,
      },
      {
        isin: 'IE00B4L5Y983',
        symbol: 'IWDA.LSE',
        name: 'World',
        price: 150,
        currency: 'EUR',
        assetClass: 'equity',
        historicalAvailable: true,
      },
      {
        isin: 'IE00B1FZS681',
        symbol: 'IBCN.XETRA',
        name: 'Government bonds',
        price: 150,
        currency: 'EUR',
        assetClass: 'bonds',
        historicalAvailable: true,
      },
    ]);
    dependencies.getEodFxRate = jest.fn(async (base, quote) => ({
      pair: `${base}_${quote}`,
      rate: base === quote ? 1 : 1.25,
      asOf: '2026-09-21',
    }));
    const { result } = await acceptAsImported(review, dependencies);
    expect(result.status).toBe(200);
    expect(result.body.result.holdings[0]).toMatchObject({
      isin: 'US86311R3012',
      symbol: 'GJS.US',
      assetClass: 'structured_products',
      categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
      classificationSource: 'document_section',
      classificationConfidence: 'high',
      productType: 'certificate',
      weight: 40,
      qty: 1000,
      calc: { price: 25, priceCcy: 'USD', fxRate: 1.25, targetBase: 20000 },
    });
    expect(result.body.result.asset_allocation).toMatchObject({ equities: 30, bonds: 30, structured_products: 40 });
    expect(result.body.result.execution.holdings[0]).toMatchObject({
      isin: 'US86311R3012',
      allocationBucket: 'structured_products',
      targetWeightPct: 40,
      realizedWeightPct: 40,
    });
    expect(result.body.result.policyAlignmentReview.violations).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ budgetGroup: 'singleStocks' })])
    );
    expect(insertPortfolio).toHaveBeenCalledTimes(1);
  });

  test.each(['as_imported', 'unmatt_improved'])(
    'does not persist client data when authoritative provider resolution fails for %s',
    async (acceptMode) => {
      const providerError = new Error('Operational provider unavailable');
      const operationalDependencies = operationalEnrichmentDependencies([]);
      operationalDependencies.resolvePortfolioOperationalAssetMap.mockRejectedValue(providerError);
      const review = acceptReview();
      review.response.importedPortfolio.holdings[0] = {
        ...review.response.importedPortfolio.holdings[0],
        symbol: 'CLIENT.BAD',
        price: 1,
        priceCcy: 'EUR',
      };
      const dependencies = createDependencies(operationalDependencies);
      await expect(
        acceptImportedPortfolio({
          app: {},
          db: createDb(),
          emailNorm: EMAIL,
          review,
          acceptMode,
          traceId: TRACE_ID,
          ...dependencies,
        })
      ).rejects.toBe(providerError);
      expect(insertPortfolio).not.toHaveBeenCalled();
      expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(
        acceptMode === 'as_imported' ? 0 : 1
      );
    }
  );

  test('rejects a newly generated import improved proposal before save when a candidate cap is exceeded', async () => {
    const invalid = validationProposal({
      IE00B3YLTY66: 10,
      IE00BKM4GZ66: 35,
      IE00BDBRDM35: 20,
      IE00B4L5Y983: 20,
      LU0290358497: 15,
    });
    const { result } = await acceptWithProposal(invalid, {
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
      resolvePolicyMode: jest.fn(() => 'disabled'),
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
      })
    );
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('rejects a newly generated import improved proposal before save when max equity is exceeded', async () => {
    const invalid = validationProposal({
      IE00B3YLTY66: 20,
      IE00BKM4GZ66: 20,
      IE00BDBRDM35: 20,
      IE00B4L5Y983: 20,
      LU0290358497: 20,
    });
    const { result } = await acceptWithProposal(invalid, {
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            constructionPolicy: {
              limits: {
                maxEquityPct: 30,
                maxCommoditiesPct: 5,
                minLiquidityPct: 5,
                maxSingleAssetPct: 20,
              },
            },
          },
        })
      ),
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
      })
    );
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('rejects an import proposal above the baseline-plus-ten ceiling with complete context', async () => {
    const review = createReview();
    review.response.proposal = {
      summary_en: 'Sintesi.',
      strategy_en: 'Strategia.',
      asset_allocation: { equities: 70, bonds: 25, commodities: 0, cash: 5 },
      holdings: [
        { isin: 'IE00B3YLTY66', name: 'Global equity', weight: 70 },
        { isin: 'IE00BDBRDM35', name: 'Short gov bond', weight: 25 },
        { isin: 'LU0290358497', name: 'Money Market', weight: 5 },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: JSON.parse(JSON.stringify(review.response.proposal)),
        accepted: true,
      })),
      getUniverseForLLM: jest.fn().mockResolvedValue(balancedUniverseForValidation()),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({ universe })),
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            profile: { code: 'aggressive', label: 'Aggressivo' },
            constructionPolicy: {
              limits: { maxEquityPct: 100, maxCommoditiesPct: 15 },
              budgets: {},
            },
          },
        })
      ),
    });

    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      portfolioMeta: { importMethod: 'manual_isin' },
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });

    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
        details: expect.objectContaining({ equities: 70, maxEquityPct: 60 }),
      })
    );
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('rejects a newly generated import improved proposal before save when asset allocation is incoherent', async () => {
    const invalid = {
      ...validationProposal(),
      asset_allocation: {
        equities: 60,
        bonds: 20,
        commodities: 0,
        cash: 20,
      },
    };
    const { result } = await acceptWithProposal(invalid);
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
      })
    );
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('saves a valid import improved proposal and preserves portfolioInput while overriding imported amount and currency', async () => {
    const { result, dependencies } = await acceptWithProposal(validationProposal());
    expect(result.status).toBe(200);
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          riskUsage: 'profile_consistent',
          incomeNeed: 'important',
          yieldPreference: 'distribution',
          periodicFrequency: 'quarterly',
          periodicAmount: 500,
          currencyHedge: 'bonds_only',
          geos: ['global', 'europe'],
          instruments: 'etf_plus_bonds',
          allocation: {
            equities: 40,
            bonds: 50,
            commodities: 5,
            cash: 5,
          },
          note: 'Preferenza import esplicita',
          baseCurrency: 'EUR',
          amount: 50000,
        }),
      })
    );
    expect(dependencies.inferImportedRiskFromAllocation).not.toHaveBeenCalled();
  });
  test('persists the shared execution summary for an improved import', async () => {
    const { result } = await acceptWithProposal(validationProposal(), {
      enrichProposalHoldings: jest.fn(async (proposal) => enrichWithCompleteExecution(proposal)),
    });

    expect(result.status).toBe(200);
    expect(result.body.result.execution).toEqual(
      expect.objectContaining({
        version: 1,
        complete: true,
        baseCurrency: 'EUR',
        capitalBase: 50000,
        targetAmountBase: 50000,
        investedAmountBase: 50000,
        executionResidualCashBase: 0,
        executionResidualCashPct: 0,
      })
    );
    expect(insertPortfolio.mock.calls[0][1].result.execution).toEqual(result.body.result.execution);
  });
  test('discards a client-cached proposal and regenerates using the current review context and profile', async () => {
    const stale = validationProposal();
    stale.summary_en = 'STALE CLIENT PROPOSAL';
    stale.aiReallocationContext = { version: 'client_claim', fingerprint: 'forged' };
    const fresh = validationProposal();
    fresh.summary_en = 'Freshly generated proposal';
    const generator = jest.fn(async () => ({ proposal: fresh, accepted: true }));
    const { result } = await acceptWithProposal(stale, { generatePortfolioProposalWithWholeShareRetry: generator });
    expect(result.status).toBe(200);
    expect(generator).toHaveBeenCalledTimes(1);
    expect(generator.mock.calls[0][0].prompt).toContain('moderate_growth');
    expect(generator.mock.calls[0][0].prompt).toContain('3_7y');
    expect(generator.mock.calls[0][0].prompt).not.toContain('STALE CLIENT PROPOSAL');
    expect(result.body.result.summary_en).not.toContain('STALE CLIENT PROPOSAL');
    expect(result.body.result.aiReallocationContext).toBeUndefined();
  });
  test('does not save an improved import when the questionnaire changes during generation at unchanged equity limits', async () => {
    const oldProfile = withCalculatedProfileEvidence();
    const newProfile = JSON.parse(JSON.stringify(oldProfile));
    newProfile.result.profile.score += 1;
    const loadInvestorDefaults = jest.fn().mockResolvedValueOnce(oldProfile).mockResolvedValue(newProfile);
    const { result } = await acceptWithProposal(validationProposal(), { loadInvestorDefaults });
    expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' } });
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('rebuilds final import improved validation with the same membership metadata and concentration caps', async () => {
    const treasuryIsin = 'IE00BK7XZ629';
    const cashIsin = 'LU0290358497';
    const compactUniverse = [
      {
        i: treasuryIsin,
        k: 'ETF_BD',
        l: '$ Tsy 1-3 CHF-H',
        ac: 'bonds',
      },
      {
        i: cashIsin,
        k: 'ETF_MM',
        l: 'EUR Overnight',
        ac: 'cash',
      },
    ];
    const classificationUniverse = [
      { ...compactUniverse[0], categoryId: 'BD_GOV_SHORT_CORE', rank: 3 },
      { ...compactUniverse[1], categoryId: 'CASH_MMF_CORE', rank: 1 },
    ];
    const proposal = {
      summary_en: 'Defensive allocation.',
      strategy_en: 'Short government bonds and invested money market.',
      asset_allocation: {
        equities: 0,
        bonds: 60,
        commodities: 0,
        cash: 40,
      },
      holdings: [
        {
          isin: treasuryIsin,
          name: '$ Tsy 1-3 CHF-H',
          weight: 60,
        },
        {
          isin: cashIsin,
          name: 'EUR Overnight',
          weight: 40,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const review = acceptReview(proposal);
    review.request.portfolioInput = {
      objective: 'capital_preservation',
      horizonBucket: '1_3y',
      riskUsage: 'more_defensive',
      incomeNeed: 'none',
      yieldPreference: 'accumulation',
      baseCurrency: 'EUR',
      amount: 50000,
    };
    review.response.importedPortfolio.holdings = [
      {
        isin: treasuryIsin,
        name: '$ Tsy 1-3 CHF-H',
        amount: 30000,
        weight: 0.6,
        assetClass: 'bond',
      },
      {
        isin: cashIsin,
        name: 'EUR Overnight',
        amount: 20000,
        weight: 0.4,
        assetClass: 'cash',
      },
    ];
    const getUniverseForLLM = jest.fn().mockResolvedValueOnce(compactUniverse).mockResolvedValue(classificationUniverse);
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: JSON.parse(JSON.stringify(proposal)),
        accepted: true,
      })),
      getUniverseForLLM,
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'conservative',
              label: 'Prudente',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 35,
                maxCommoditiesPct: 5,
                minLiquidityPct: 5,
                maxSingleAssetPct: 20,
              },
            },
          },
        })
      ),
      shapePromptUniverseForPortfolioConstruction: actualShapePromptUniverseForPortfolioConstruction,
      resolvePolicyMode: jest.fn(() => 'enabled'),
    });
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      portfolioMeta: {
        importMethod: 'manual_isin',
      },
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });
    expect(result).toEqual(expect.objectContaining({ status: 200 }));
    expect(getUniverseForLLM).toHaveBeenNthCalledWith(
      2,
      {},
      expect.any(Object),
      expect.objectContaining({
        compact: true,
        includeMembershipMeta: true,
      }),
      expect.any(Object)
    );
    expect(insertPortfolio).toHaveBeenCalledTimes(1);
  });
  test('requires context before accepting a pre-existing improved proposal', async () => {
    const dependencies = createDependencies({
      getUniverseForLLM: jest.fn().mockResolvedValue(balancedUniverseForValidation()),
      getExecutableUniverseForPrompt: jest.fn().mockImplementation(async ({ universe }) => ({
        universe,
      })),
    });
    const review = createReview();
    review.response.proposal = validationProposal();
    delete review.request.portfolioInput;
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      portfolioMeta: {
        importMethod: 'manual_isin',
      },
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });
    expect(result.status).toBe(409);
    expect(result.body.missingFields).toEqual(['objective', 'horizonBucket', 'riskUsage']);
    expect(insertPortfolio).not.toHaveBeenCalled();
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
  });
  test('keeps as-imported deterministic and preserves active portfolioInput fields', async () => {
    const dependencies = createDependencies();
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review: acceptReview(),
      portfolioMeta: {
        importMethod: 'manual_isin',
      },
      acceptMode: 'as_imported',
      traceId: TRACE_ID,
      taxonomyId: 'universe_taxonomy_v2_1',
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          periodicFrequency: 'quarterly',
          periodicAmount: 500,
          currencyHedge: 'bonds_only',
          allocation: {
            equities: 40,
            bonds: 50,
            commodities: 5,
            cash: 5,
          },
          note: 'Preferenza import esplicita',
          baseCurrency: 'EUR',
          amount: 50000,
        }),
        result: expect.objectContaining({
          holdings: expect.arrayContaining([
            expect.objectContaining({
              isin: 'IE00B3YLTY66',
            }),
          ]),
        }),
      })
    );
  });
  test('persists the shared execution summary for an as-imported portfolio', async () => {
    const { result } = await acceptAsImported(acceptReview(), {
      enrichProposalHoldings: jest.fn(async (proposal) => enrichWithCompleteExecution(proposal)),
    });

    expect(result.status).toBe(200);
    expect(result.body.result.execution).toEqual(
      expect.objectContaining({
        version: 1,
        complete: true,
        baseCurrency: 'EUR',
        capitalBase: 50000,
        targetAmountBase: 50000,
        investedAmountBase: 50000,
        executionResidualCashBase: 0,
        executionResidualCashPct: 0,
      })
    );
    expect(insertPortfolio.mock.calls[0][1].result.execution).toEqual(result.body.result.execution);
  });
  test('persists a disclosure-only policy review without changing an as-imported portfolio', async () => {
    const review = acceptReview();
    review.response.diagnostics.metrics.assetAllocation = {
      equities: 30,
      bonds: 40,
      commodities: 20,
      cash: 10,
    };
    review.request.portfolioInput.riskUsage = 'auto';
    const { result, dependencies } = await acceptAsImported(review, {
      loadInvestorDefaults: jest.fn().mockResolvedValue(
        withCalculatedProfileEvidence({
          result: {
            constructionPolicy: {
              limits: { maxEquityPct: 60, maxCommoditiesPct: 8 },
            },
          },
        })
      ),
    });

    expect(result.status).toBe(200);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        result: expect.objectContaining({
          policyAlignmentReview: {
            version: 1,
            status: 'outside_policy',
            assessmentMode: 'disclosure_only',
            holdingsModified: false,
            violations: [{ code: 'COMMODITIES_LIMIT_EXCEEDED', actualPct: 20, allowedPct: 8 }],
            preferenceDeviations: [],
          },
          holdings: expect.arrayContaining([expect.objectContaining({ isin: 'IE00B3YLTY66', weight: 100 })]),
        }),
      })
    );
  });
  test('keeps import improved free from the as-imported policy review', async () => {
    const { result } = await acceptWithProposal(validationProposal());
    expect(result.status).toBe(200);
    expect(insertPortfolio.mock.calls[0][1].result.policyAlignmentReview).toBeUndefined();
  });
  test('normalizes as-imported ISINs before persisting and never calls AI', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings[0].isin = ' ie00b3ylty66 ';
    const { result, dependencies } = await acceptAsImported(review);
    expect(result.status).toBe(200);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        result: expect.objectContaining({
          holdings: expect.arrayContaining([
            expect.objectContaining({
              isin: 'IE00B3YLTY66',
              weight: 100,
            }),
          ]),
        }),
      })
    );
  });
  test('consolidates duplicate imported ISINs before persisting', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings = [
      {
        isin: 'IE00B3YLTY66',
        amount: 20000,
        amountOriginal: 20000,
        currency: 'EUR',
        weight: 0.4,
      },
      {
        isin: 'IE00B3YLTY66',
        amount: 30000,
        amountOriginal: 30000,
        currency: 'EUR',
        weight: 0.6,
      },
    ];

    const { result, dependencies } = await acceptAsImported(review);

    expect(result.status).toBe(200);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio.mock.calls[0][1].result.holdings).toEqual([
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        amount: 50000,
        amountOriginal: 50000,
        weight: 100,
      }),
    ]);
  });
  test('preserves a one-percent holding when the review uses percentage weights', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings = [
      {
        isin: 'IE00B3YLTY66',
        amount: 500,
        weight: 1,
      },
      {
        isin: 'IE00B4L5Y983',
        amount: 24500,
        weight: 49,
      },
      {
        isin: 'IE00BKM4GZ66',
        amount: 25000,
        weight: 50,
      },
    ];
    const { result } = await acceptAsImported(review);
    expect(result.status).toBe(200);
    const savedHoldings = insertPortfolio.mock.calls[0][1].result.holdings;
    expect(savedHoldings.map((holding) => holding.weight)).toEqual([1, 49, 50]);
  });
  test('keeps the existing amount-over-total weight fallback', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings = [
      {
        isin: 'IE00B3YLTY66',
        amount: 20000,
      },
      {
        isin: 'IE00B4L5Y983',
        amount: 30000,
      },
    ];
    const { result } = await acceptAsImported(review);
    expect(result.status).toBe(200);
    const savedHoldings = insertPortfolio.mock.calls[0][1].result.holdings;
    expect(savedHoldings.map((holding) => holding.weight)).toEqual([40, 60]);
  });
  test.each([
    ['empty holdings', []],
    [
      'missing ISIN',
      [
        {
          isin: '',
          amount: 50000,
          weight: 1,
        },
      ],
    ],
    [
      'invalid ISIN',
      [
        {
          isin: 'INVALID',
          amount: 50000,
          weight: 1,
        },
      ],
    ],
    [
      'substantive weight mismatch',
      [
        {
          isin: 'IE00B3YLTY66',
          amount: 25000,
          weight: 0.45,
        },
        {
          isin: 'IE00B4L5Y983',
          amount: 25000,
          weight: 0.45,
        },
      ],
    ],
    [
      'invalid quantity',
      [
        {
          isin: 'IE00B3YLTY66',
          amount: 50000,
          quantity: -1,
          weight: 1,
        },
      ],
    ],
  ])('returns controlled 422 and creates no document for %s', async (_label, holdings) => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings = holdings;
    const { result, dependencies } = await acceptAsImported(review);
    expect(result.status).toBe(422);
    expect(result.body.error).toBe('IMPORT_AS_IMPORTED_HOLDINGS_INVALID');
    expect(insertPortfolio).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
  test('protects the final write boundary from invalid numeric enrichment output', async () => {
    const { result } = await acceptAsImported(acceptReview(), {
      enrichProposalHoldings: jest.fn(async (proposal) => ({
        ...proposal,
        holdings: proposal.holdings.map((holding) => ({ ...holding, qty: Number.POSITIVE_INFINITY })),
      })),
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'IMPORT_AS_IMPORTED_HOLDINGS_INVALID',
        details: {
          reason: 'numeric_value_not_finite',
        },
      })
    );
    expect(insertPortfolio).not.toHaveBeenCalled();
  });
  test('uses Mongo plus EOD operational pricing for final import enrichment when provided', async () => {
    const resolvePortfolioOperationalAssetMap = jest.fn(async () => new Map());
    const getEodFxRate = jest.fn(async () => ({ pair: 'CHF_CHF', rate: 1, asOf: null }));
    const enrichProposalHoldings = jest.fn(async (proposal) => proposal);

    const { result } = await acceptAsImported(acceptReview(), {
      resolvePortfolioOperationalAssetMap,
      getEodFxRate,
      enrichProposalHoldings,
    });

    expect(result.status).toBe(200);
    expect(enrichProposalHoldings).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        resolvePortfolioAssetMap: resolvePortfolioOperationalAssetMap,
        getFxRate: getEodFxRate,
      })
    );
  });
  test('accepts a provider-valid holding outside the candidate universe without invoking universe or AI', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings = [
      {
        isin: 'US0378331005',
        name: 'Provider-recognized instrument',
        amount: 50000,
        weight: 1,
        assetClass: 'equity',
        marketData: {
          provider: 'eodhd',
          providerStatus: 'verified',
          priceSource: 'eodhd_eod_fallback',
          priceAsOf: '2026-08-10',
          priceFallbackUsed: true,
          inUniverse: false,
          historicalAvailable: true,
        },
        verification: {
          providerStatus: 'verified',
          inUniverse: false,
          providerSymbolResolved: true,
        },
      },
    ];
    const { result, dependencies } = await acceptAsImported(
      review,
      operationalEnrichmentDependencies([
        {
          isin: 'US0378331005',
          symbol: 'PROVIDER.TEST',
          name: 'Provider-recognized instrument',
          price: 100,
          currency: 'EUR',
          assetClass: 'equity',
          provider: 'eodhd',
          providerStatus: 'verified',
          priceSource: 'eodhd_eod_fallback',
          priceAsOf: '2026-08-10',
          priceFallbackUsed: true,
          inUniverse: false,
          historicalAvailable: true,
        },
      ])
    );
    expect(result.status).toBe(200);
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
    expect(dependencies.getExecutableUniverseForPrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        result: expect.objectContaining({
          holdings: expect.arrayContaining([
            expect.objectContaining({
              isin: 'US0378331005',
              marketData: expect.objectContaining({
                providerStatus: 'verified',
                priceSource: 'eodhd_eod_fallback',
                priceAsOf: '2026-08-10',
                priceFallbackUsed: true,
                inUniverse: false,
              }),
            }),
          ]),
        }),
      })
    );
  });
  test('keeps the existing controlled enrichment error for a provider-unknown holding', async () => {
    const { result, dependencies } = await acceptAsImported(acceptReview(), {
      getIncompleteEnrichedHoldings: jest.fn(() => [
        {
          isin: 'IE00B3YLTY66',
          name: 'Unknown instrument',
          missing: ['symbol', 'price'],
        },
      ]),
    });
    expect(result.status).toBe(422);
    expect(result.body.error).toBe('PORTFOLIO_ENRICHMENT_INCOMPLETE');
    expect(insertPortfolio).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
  test('preserves faithful import without a questionnaire or planning context', async () => {
    const review = acceptReview();
    delete review.request.portfolioInput;
    const { result, dependencies } = await acceptAsImported(review, {
      loadInvestorDefaults: jest.fn(async () => null),
    });
    expect(result.status).toBe(200);
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        portfolioInput: { amount: 50000, baseCurrency: 'EUR' },
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
  });
  test('keeps imported amount, base currency, portfolioInput and enrichment inputs unchanged', async () => {
    const review = acceptReview();
    review.response.importedPortfolio.holdings[0].amountOriginal = 51000;
    review.response.importedPortfolio.holdings[0].currency = 'USD';
    review.response.importedPortfolio.holdings[0].marketData = {
      provider: 'eodhd',
      inUniverse: false,
    };
    const { result, dependencies } = await acceptAsImported(review);
    expect(result.status).toBe(200);
    expect(dependencies.enrichProposalHoldings).toHaveBeenCalledWith(
      expect.objectContaining({
        holdings: expect.arrayContaining([
          expect.objectContaining({
            amount: 50000,
            amountOriginal: 51000,
            currency: 'USD',
          }),
        ]),
      }),
      expect.objectContaining({
        baseCurrency: 'EUR',
        budgetBase: 50000,
      })
    );
    expect(insertPortfolio).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          objective: 'moderate_growth',
          baseCurrency: 'EUR',
          amount: 50000,
        }),
        portfolioMeta: expect.objectContaining({
          importMode: 'as_imported',
        }),
      })
    );
  });
});

describe('AI improved import context prerequisites', () => {
  beforeEach(() => {
    getPortfolioLimitStatus.mockResolvedValue({ portfolioLimitReached: false });
    jest.clearAllMocks();
  });
  test('rejects improved generation without a calculated profile before universe or AI', async () => {
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
    const review = createReview();
    review.request.portfolioInput = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };
    const result = await generateImportedProposalFromReview({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toMatchObject({
      error: {
        statusCode: 409,
        code: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED',
        details: { missingFields: ['riskProfile'] },
      },
    });
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });

  test('rejects a pre-existing improved proposal without a profile before enrichment or saving', async () => {
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
    const review = createReview();
    review.response.proposal = validProposal();
    review.request.portfolioInput = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };
    const result = await acceptImportedPortfolio({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      review,
      acceptMode: 'unmatt_improved',
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toMatchObject({
      status: 409,
      body: { error: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED', missingFields: ['riskProfile'] },
    });
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
});
