/* eslint-disable security/detect-non-literal-fs-filename */
const fs = require('fs');
const os = require('os');
const path = require('path');

const {
  applyCreateLiquidityPolicyToCandidateUniverse,
  createPortfolioFromWizard,
  normalizeProposalWarningsForClient,
  validateCreatePortfolioProposal,
} = require('./portfolioCreate.service');

const { getPortfolioInputQualityIssue, sanitizePortfolioInput } = require('./portfolioProposalExecution.service');
const {
  generatePortfolioProposalWithWholeShareRetry: generateRealPortfolioProposalWithWholeShareRetry,
} = require('./portfolioProposalExecution.service');

const { universeKindToAllocationBucket } = require('./portfolioProposalValidation.service');

const { resolvePortfolioLiquidityPolicy } = require('./portfolioLiquidityPolicy.service');

const EMAIL = 'user@example.com';
const TRACE_ID = 'pf-test';
const TEST_CANDIDATE_UNIVERSE = [
  {
    i: 'IE00B4L5Y983',
    k: 'ETF_EQ',
    l: 'World ETF',
    ac: 'equity',
    cat: 'EQ_ALL_WORLD_CORE',
    mw: 5,
    cap: 35,
  },
  {
    i: 'IE00B3RBWM25',
    k: 'ETF_EQ',
    l: 'Developed Equity ETF',
    ac: 'equity',
    cat: 'EQ_DEV_CORE',
    mw: 5,
    cap: 35,
  },
  {
    i: 'IE00B5BMR087',
    k: 'ETF_BD',
    l: 'Aggregate Bond ETF',
    ac: 'bond',
    cat: 'BD_AGG_CORE',
    mw: 5,
    cap: 40,
  },
  {
    i: 'IE00B1FZS350',
    k: 'ETF_BD',
    l: 'Government Bond ETF',
    ac: 'bond',
    cat: 'BD_GOV_CORE',
    mw: 5,
    cap: 40,
  },
  {
    i: 'IE00B1XNHC34',
    k: 'ETF_BD',
    l: 'Corporate Bond ETF',
    ac: 'bond',
    cat: 'BD_CORP_CORE',
    mw: 5,
    cap: 30,
  },
  {
    i: 'IE00B0M62Q58',
    k: 'ETF_MM',
    l: 'Money Market ETF',
    ac: 'cash',
    cat: 'CASH_MM_CORE',
    mw: 5,
    cap: 40,
  },
  {
    i: 'XS1111111111',
    k: 'BOND',
    l: 'Single Bond',
    ac: 'bond',
    cat: 'BD_SINGLE',
    mw: 5,
    cap: 20,
  },
];
const TEST_VALID_PROPOSAL = {
  summary_en: 'Sintesi',
  strategy_en: 'Strategia',
  asset_allocation: {
    equities: 35,
    bonds: 65,
    commodities: 0,
    cash: 0,
  },
  holdings: [
    {
      isin: 'IE00B4L5Y983',
      name: 'World ETF',
      weight: 20,
    },
    {
      isin: 'IE00B3RBWM25',
      name: 'Developed Equity ETF',
      weight: 15,
    },
    {
      isin: 'IE00B5BMR087',
      name: 'Aggregate Bond ETF',
      weight: 30,
    },
    {
      isin: 'IE00B1FZS350',
      name: 'Government Bond ETF',
      weight: 30,
    },
    {
      isin: 'IE00B1XNHC34',
      name: 'Corporate Bond ETF',
      weight: 5,
    },
  ],
  strengths: [],
  future_watchouts: [],
  warnings: [],
  error: null,
};
const TEST_PRUDENT_AGGRESSIVE_PROFILE_PROPOSAL = {
  ...TEST_VALID_PROPOSAL,
  asset_allocation: {
    equities: 20,
    bonds: 80,
    commodities: 0,
    cash: 0,
  },
  holdings: [
    {
      isin: 'IE00B4L5Y983',
      name: 'World ETF',
      weight: 10,
    },
    {
      isin: 'IE00B3RBWM25',
      name: 'Developed Equity ETF',
      weight: 10,
    },
    {
      isin: 'IE00B5BMR087',
      name: 'Aggregate Bond ETF',
      weight: 30,
    },
    {
      isin: 'IE00B1FZS350',
      name: 'Government Bond ETF',
      weight: 20,
    },
    {
      isin: 'IE00B1XNHC34',
      name: 'Corporate Bond ETF',
      weight: 15,
    },
    {
      isin: 'XS1111111111',
      name: 'Single Bond',
      weight: 15,
    },
  ],
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function buildCandidateSourceData(candidates = TEST_CANDIDATE_UNIVERSE) {
  return {
    universeAssets: candidates.map((candidate) => ({
      _id: candidate.i,
      isin: candidate.i,
      k: candidate.k,
      l: candidate.l,
      x: candidate.x || 3,
      mw: candidate.mw,
      p: candidate.p || 100,
    })),
    universeMemberships: candidates.map((candidate, index) => ({
      isin: candidate.i,
      categoryId: candidate.cat || `CAT_${index}`,
      rank: index + 1,
      riskLabel: candidate.risk || 'medium',
      enabled: true,
    })),
    taxonomy: {
      categories: candidates.map((candidate, index) => ({
        id: candidate.cat || `CAT_${index}`,
        assetClass: candidate.ac || 'mixed',
        role: candidate.role || 'core',
        name: candidate.l,
      })),
    },
  };
}

function buildRiskProfileResult(overrides = {}) {
  return {
    profile: {
      code: overrides.profile?.code ?? 'conservative',
      label: overrides.profile?.label ?? 'Prudente',
    },
    constructionPolicy: {
      limits: {
        maxEquityPct: 35,
        maxCommoditiesPct: 5,
        minLiquidityPct: 5,
        maxSingleAssetPct: 20,
        ...(overrides.constructionPolicy?.limits ?? {}),
      },
      ...(overrides.constructionPolicy?.guardrail ? { guardrail: overrides.constructionPolicy.guardrail } : {}),
    },
  };
}

function createDb() {
  return {
    collection: jest.fn((name) => {
      if (name !== 'macro_reports') throw new Error(`Unexpected collection ${name}`);
      return {
        findOne: jest.fn(async () => ({
          macroInjection: 'macro context',
        })),
      };
    }),
  };
}

function createDependencies(overrides = {}) {
  const proposal = clone(overrides.proposal || TEST_VALID_PROPOSAL);
  const candidateUniverse = clone(overrides.candidateUniverse || TEST_CANDIDATE_UNIVERSE);
  return {
    logger: null,
    loadInvestorDefaults: jest.fn(async () => ({
      result: buildRiskProfileResult({
        constructionPolicy: {
          limits: {
            minLiquidityPct: 0,
          },
        },
      }),
    })),
    loadUserContentLocale: jest.fn(async () => 'it'),
    sanitizePortfolioInput,
    getPortfolioInputQualityIssue,
    getPortfolioLimitStatus: jest.fn(async () => ({
      portfolioLimitReached: false,
      portfolioCount: 0,
      portfolioLimit: 3,
    })),
    portfolioLimitPayload: jest.fn(() => ({
      error: 'PORTFOLIO_LIMIT_REACHED',
    })),
    getUniverseForLLM: jest.fn(async () => clone(candidateUniverse)),
    getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
      universe,
    })),
    loadCandidateUniverseSourceData: jest.fn(async () => buildCandidateSourceData(candidateUniverse)),
    buildCandidateUniverseForPromptV1: jest.fn(() => ({
      candidates: clone(candidateUniverse),
      selectionSummary: 'SELEZIONE UNIVERSO\nSummary.',
      stats: {
        finalCandidateCount: candidateUniverse.length,
      },
    })),
    finalizeCandidateUniverseForPromptV1: jest.fn(({ candidateUniverse: source, shapedPromptUniverse }) => ({
      ...(shapedPromptUniverse || source),
      stats: {
        ...(source?.stats || {}),
        ...((shapedPromptUniverse || source)?.stats || {}),
        finalCandidateCount: Array.isArray((shapedPromptUniverse || source)?.candidates)
          ? (shapedPromptUniverse || source).candidates.length
          : 0,
      },
    })),
    logCandidateUniverseV1: jest.fn(),
    toInvestorDefaultsForLLM: jest.fn((investorDefaults) => ({
      riskProfile: investorDefaults.result,
    })),
    portfolioGeneratePrompt: jest.fn(() => 'prompt'),
    mergeE2ERequestContext: jest.fn(async (_context, callback) => callback()),
    resolvePortfolioOperationalAssetMap: jest.fn(async () => new Map()),
    getEodFxRate: jest.fn(async () => ({
      pair: 'CHF_CHF',
      rate: 1,
      asOf: null,
    })),
    generatePortfolioProposalWithWholeShareRetry: jest.fn(async (options = {}) => {
      const rawProposal = clone(proposal);

      if (typeof options.normalizeProposal === 'function') {
        options.normalizeProposal(rawProposal);
      }

      return {
        proposal: rawProposal,
        enrichedProposal: rawProposal,
        wholeShareIssues: [],
      };
    }),
    enrichProposalHoldings: jest.fn(async (raw) => raw),
    getWholeShareAmountIssueHoldings: jest.fn(() => []),
    buildWholeShareAmountIssuePayload: jest.fn(() => ({
      error: 'WHOLE_SHARE_AMOUNT_ISSUE',
    })),
    getIncompleteEnrichedHoldings: jest.fn(() => []),
    insertPortfolio: jest.fn(async () => ({
      ok: true,
      insertedId: 'portfolio-1',
      status: {
        portfolioCount: 1,
        portfolioLimit: 3,
        portfolioLimitReached: false,
      },
    })),
    deleteStalePortfolioAiSnapshots: jest.fn(async () => ({
      deletedCount: 0,
    })),
    isAiProviderError: jest.fn(() => false),
    isAiProviderTimeoutError: jest.fn(() => false),
    normalizeRiskProfileValue: jest.fn((value) => value),
    createPortfolioAiTimeoutMs: 1000,
    portfolioEquityArchitecturePolicyMode: 'disabled',
    ...overrides,
  };
}

describe('applyCreateLiquidityPolicyToCandidateUniverse', () => {
  test('removes only money-market candidates when a new proposal has no explicit liquidity need', () => {
    const universe = {
      candidates: clone(TEST_CANDIDATE_UNIVERSE),
      stats: {
        finalCandidateCount: TEST_CANDIDATE_UNIVERSE.length,
      },
    };
    const filtered = applyCreateLiquidityPolicyToCandidateUniverse(universe, {
      objective: 'moderate_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'profile_consistent',
    });
    expect(filtered.candidates.some((candidate) => candidate.k === 'ETF_MM')).toBe(false);
    expect(filtered.candidates).toHaveLength(TEST_CANDIDATE_UNIVERSE.length - 1);
    expect(filtered.stats.liquidityPolicy).toEqual({
      reason: 'none',
      strategicCashAllowed: false,
      removedCashCandidateCount: 1,
    });
    expect(universe.candidates).toHaveLength(TEST_CANDIDATE_UNIVERSE.length);
  });
  test.each([
    [
      {
        objective: 'cash_parking',
      },
      'cash_parking',
    ],
    [
      {
        riskUsage: 'capital_protection',
      },
      'capital_protection',
    ],
    [
      {
        horizonBucket: 'lt_12m',
      },
      'short_horizon',
    ],
    [
      {
        allocation: {
          equities: 50,
          bonds: 40,
          commodities: 0,
          cash: 10,
        },
      },
      'manual_allocation',
    ],
  ])('preserves money-market candidates for an explicit liquidity case %#', (portfolioInput, expectedReason) => {
    const universe = {
      candidates: clone(TEST_CANDIDATE_UNIVERSE),
    };
    expect(applyCreateLiquidityPolicyToCandidateUniverse(universe, portfolioInput)).toBe(universe);
    expect(universe.candidates.some((candidate) => candidate.k === 'ETF_MM')).toBe(true);
    expect(resolvePortfolioLiquidityPolicy(portfolioInput).reason).toBe(expectedReason);
  });
});
describe('createPortfolioFromWizard', () => {
  let consoleSpy;
  beforeEach(() => {
    consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    consoleSpy.mockRestore();
  });
  test('rejects an unacknowledged all-equity decision before loading the universe', async () => {
    const dependencies = createDependencies();
    const result = await createPortfolioFromWizard({
      app: {},
      db: createDb(),
      emailNorm: EMAIL,
      portfolioInput: {
        objective: 'growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'auto',
        incomeNeed: 'none',
        amount: 10000,
        baseCurrency: 'EUR',
      },
      portfolioConstructionDirective: {
        type: 'user_directed_all_equity',
        acknowledged: false,
      },
      traceId: TRACE_ID,
      ...dependencies,
    });

    expect(result).toEqual(
      expect.objectContaining({
        status: 400,
        body: expect.objectContaining({ error: 'PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED' }),
      })
    );
    expect(dependencies.getExecutableUniverseForPrompt).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('passes the normalized new portfolioInput fields to the prompt and storage', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      proposal: {
        ...TEST_VALID_PROPOSAL,
        asset_allocation: {
          equities: 0,
          bonds: 85,
          commodities: 0,
          cash: 15,
        },
        holdings: [
          {
            isin: 'IE00B5BMR087',
            name: 'Aggregate Bond ETF',
            weight: 30,
          },
          {
            isin: 'IE00B1FZS350',
            name: 'Government Bond ETF',
            weight: 30,
          },
          {
            isin: 'IE00B1XNHC34',
            name: 'Corporate Bond ETF',
            weight: 10,
          },
          {
            isin: 'XS1111111111',
            name: 'Single Bond',
            weight: 15,
          },
          {
            isin: 'IE00B0M62Q58',
            name: 'Money Market ETF',
            weight: 15,
          },
        ],
      },
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        objective: 'capital_preservation',
        horizonBucket: 'lt_12m',
        plannedWithdrawals: [
          {
            amount: 1500,
            date: '2027-01-15',
            probability: 'certain',
          },
        ],
        riskUsage: 'capital_protection',
        incomeNeed: 'none',
        yieldPreference: 'accumulation',
        risk: 'conservative',
        amount: 10000,
        periodicFrequency: 'monthly',
        periodicAmount: 250,
        baseCurrency: 'chf',
        currencyHedge: 'bonds_only',
        geos: ['global'],
        instruments: 'etf_plus_bonds',
        allocation: {
          equities: 35,
          bonds: 60,
          commodities: 0,
          cash: 5,
        },
        note: '  Preferenza esplicita  ',
        horizonYears: 1,
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.portfolioGeneratePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          objective: 'capital_preservation',
          horizonBucket: 'lt_12m',
          plannedWithdrawals: [
            {
              amount: 1500,
              date: '2027-01-15',
              probability: 'certain',
            },
          ],
          riskUsage: 'capital_protection',
          incomeNeed: 'none',
          yieldPreference: 'accumulation',
          risk: 'conservative',
          amount: 10000,
          periodicFrequency: 'monthly',
          periodicAmount: 250,
          baseCurrency: 'CHF',
          currencyHedge: 'bonds_only',
          geos: ['global'],
          instruments: 'etf_plus_bonds',
          allocation: {
            equities: 35,
            bonds: 60,
            commodities: 0,
            cash: 5,
          },
          note: 'Preferenza esplicita',
        }),
      })
    );
    expect(dependencies.toInvestorDefaultsForLLM).toHaveBeenCalled();
    expect(dependencies.insertPortfolio).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          objective: 'capital_preservation',
          horizonBucket: 'lt_12m',
          plannedWithdrawals: [
            {
              amount: 1500,
              date: '2027-01-15',
              probability: 'certain',
            },
          ],
          riskUsage: 'capital_protection',
          incomeNeed: 'none',
          periodicFrequency: 'monthly',
          periodicAmount: 250,
          currencyHedge: 'bonds_only',
          allocation: {
            equities: 35,
            bonds: 60,
            commodities: 0,
            cash: 5,
          },
          note: 'Preferenza esplicita',
        }),
      })
    );
    expect(dependencies.insertPortfolio.mock.calls[0][1].portfolioInput).not.toHaveProperty('horizonYears');
    const generateOptions = dependencies.generatePortfolioProposalWithWholeShareRetry.mock.calls[0][0];
    expect(typeof generateOptions.buildValidationRetryPrompt).toBe('function');
    expect(generateOptions.enrichmentOptions).toEqual({
      resolvePortfolioAssetMap: dependencies.resolvePortfolioOperationalAssetMap,
      symbolToSnapshot: expect.any(Function),
      getFxRate: dependencies.getEodFxRate,
    });
    await expect(generateOptions.enrichmentOptions.symbolToSnapshot('IGNORED.US')).resolves.toBeNull();
    const retryPrompt = generateOptions.buildValidationRetryPrompt('PROMPT', {
      code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
      details: {
        isin: 'IE00BDBRDM35',
        weight: 20,
        cap: 15,
      },
    });
    expect(retryPrompt).toContain('IE00BDBRDM35');
    expect(retryPrompt).toContain('Candidate cap: 15%');
  });
  test('propagates a controlled market-data outage before calling the AI or persisting', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      getExecutableUniverseForPrompt: jest.fn(async () => ({
        universe: [],
        stats: {
          originalCount: 5,
          pricedCount: 0,
          executableCount: 0,
        },
        error: {
          status: 503,
          payload: {
            error: 'PORTFOLIO_MARKET_DATA_UNAVAILABLE',
            message: 'Market data is temporarily unavailable for the investable universe.',
            pricedCount: 0,
          },
        },
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'auto',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual({
      status: 503,
      body: expect.objectContaining({
        error: 'PORTFOLIO_MARKET_DATA_UNAVAILABLE',
        pricedCount: 0,
      }),
    });
    expect(dependencies.buildCandidateUniverseForPromptV1).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('uses risk_profile result only for candidate universe filtering without saving derived risk', async () => {
    const db = createDb();
    const dependencies = createDependencies();
    await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'auto',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(dependencies.loadCandidateUniverseSourceData).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        setId: 'universe_set_default_v1',
      })
    );
    expect(dependencies.getExecutableUniverseForPrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioInput: expect.not.objectContaining({
          risk: 'conservative',
        }),
      })
    );
    expect(dependencies.buildCandidateUniverseForPromptV1).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioInput: expect.not.objectContaining({
          risk: 'conservative',
        }),
        riskProfileResult: expect.objectContaining({
          profile: expect.objectContaining({
            code: 'conservative',
          }),
        }),
      })
    );
    expect(dependencies.portfolioGeneratePrompt.mock.calls[0][0].universe).toEqual(
      expect.objectContaining({
        candidates: expect.arrayContaining([
          expect.objectContaining({
            cat: 'EQ_ALL_WORLD_CORE',
          }),
        ]),
        selectionSummary: expect.stringContaining('SELEZIONE UNIVERSO'),
      })
    );
    expect(dependencies.portfolioGeneratePrompt.mock.calls[0][0].portfolioInput).not.toHaveProperty('risk');
    expect(dependencies.insertPortfolio.mock.calls[0][1].portfolioInput).not.toHaveProperty('risk');
  });
  test('does not invent preferences when a non-wizard caller omits them', async () => {
    const db = createDb();
    const dependencies = createDependencies();
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.portfolioGeneratePrompt.mock.calls[0][0].portfolioInput).toEqual({
      amount: 10000,
      baseCurrency: 'EUR',
    });
    expect(dependencies.insertPortfolio.mock.calls[0][1].portfolioInput).toEqual({
      amount: 10000,
      baseCurrency: 'EUR',
    });
  });
  test('passes the create candidate universe through the construction universe shaper when enabled', async () => {
    const db = createDb();
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse: {
        ...promptUniverse,
        candidates: promptUniverse.candidates.filter((candidate) => candidate.i !== 'XS1111111111'),
      },
      review: {
        applied: true,
        mode: 'enabled',
        flow: 'create',
        equityArchitecturePolicyReview: {
          selectedArchitecture: 'global_core',
        },
        beforeCount: 7,
        afterCount: 6,
      },
    }));
    const dependencies = createDependencies({
      shapePromptUniverseForPortfolioConstruction,
      portfolioEquityArchitecturePolicyMode: 'enabled',
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'auto',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'create',
        promptUniverse: expect.objectContaining({
          candidates: expect.arrayContaining([
            expect.objectContaining({
              i: 'XS1111111111',
            }),
          ]),
        }),
        portfolioInput: expect.objectContaining({
          amount: 10000,
          baseCurrency: 'EUR',
        }),
        riskProfile: expect.objectContaining({
          profile: expect.objectContaining({
            code: 'conservative',
          }),
        }),
        existingHoldings: null,
        mode: 'enabled',
      })
    );
    expect(dependencies.portfolioGeneratePrompt.mock.calls[0][0].universe).toEqual(
      expect.objectContaining({
        candidates: expect.not.arrayContaining([
          expect.objectContaining({
            i: 'XS1111111111',
          }),
        ]),
        stats: expect.objectContaining({
          finalCandidateCount: 5,
          liquidityPolicy: expect.objectContaining({
            reason: 'none',
            strategicCashAllowed: false,
            removedCashCandidateCount: 1,
          }),
          portfolioConstructionUniverseShaper: expect.objectContaining({
            applied: true,
            mode: 'enabled',
            flow: 'create',
          }),
        }),
      })
    );
  });
  test('keeps the original create candidate universe when the construction universe shaper is disabled', async () => {
    const db = createDb();
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse: {
        ...promptUniverse,
        candidates: promptUniverse.candidates.filter((candidate) => candidate.i !== 'XS1111111111'),
      },
      review: {
        applied: false,
        mode: 'disabled',
        flow: 'create',
        reason: 'MODE_DISABLED',
        equityArchitecturePolicyReview: null,
        beforeCount: 7,
        afterCount: 7,
      },
    }));
    const dependencies = createDependencies({
      shapePromptUniverseForPortfolioConstruction,
      portfolioEquityArchitecturePolicyMode: 'disabled',
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        riskUsage: 'auto',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'create',
        mode: 'disabled',
      })
    );
    expect(dependencies.portfolioGeneratePrompt.mock.calls[0][0].universe).toEqual(
      expect.objectContaining({
        candidates: expect.arrayContaining([
          expect.objectContaining({
            i: 'XS1111111111',
          }),
        ]),
        stats: expect.not.objectContaining({
          portfolioConstructionUniverseShaper: expect.anything(),
        }),
      })
    );
  });
  test('reads the runtime equity architecture policy mode from env when no explicit mode is provided', async () => {
    const previousMode = process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
    process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE = 'enabled';
    const db = createDb();
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse,
      review: {
        applied: false,
        mode: 'enabled',
        flow: 'create',
        reason: 'TEST_NO_SHAPE',
        equityArchitecturePolicyReview: null,
        beforeCount: 7,
        afterCount: 7,
      },
    }));
    const dependencies = createDependencies({
      shapePromptUniverseForPortfolioConstruction,
      portfolioEquityArchitecturePolicyMode: undefined,
    });

    try {
      const result = await createPortfolioFromWizard({
        app: {},
        db,
        emailNorm: EMAIL,
        portfolioInput: {
          amount: 10000,
          baseCurrency: 'EUR',
          riskUsage: 'auto',
        },
        traceId: TRACE_ID,
        ...dependencies,
      });
      expect(result.status).toBe(200);
      expect(shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
        expect.objectContaining({
          flow: 'create',
          mode: 'enabled',
        })
      );
    } finally {
      if (previousMode === undefined) {
        delete process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
      } else {
        process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE = previousMode;
      }
    }
  });
  test('stops before prompt generation when the candidate universe is empty', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      buildCandidateUniverseForPromptV1: jest.fn(() => ({
        candidates: [],
        selectionSummary: 'SELEZIONE UNIVERSO\nSummary.',
        stats: {
          finalCandidateCount: 0,
        },
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'CANDIDATE_UNIVERSE_EMPTY',
      })
    );
    expect(dependencies.logCandidateUniverseV1).toHaveBeenCalledWith(
      null,
      TRACE_ID,
      expect.objectContaining({
        finalCandidateCount: 0,
      })
    );
    expect(dependencies.portfolioGeneratePrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('stops before prompt generation when the candidate universe is mathematically infeasible', async () => {
    const db = createDb();
    const candidateUniverse = [TEST_CANDIDATE_UNIVERSE[4], TEST_CANDIDATE_UNIVERSE[6]];
    const dependencies = createDependencies({
      candidateUniverse,
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 15,
              minLiquidityPct: 0,
            },
          },
        }),
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_CONSTRAINTS_NOT_FEASIBLE',
        details: expect.objectContaining({
          reason: 'no_integer_allocation_within_desired_holding_range',
          maxHoldings: 5,
        }),
      })
    );
    expect(dependencies.portfolioGeneratePrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('returns a technical 503 when the feasibility search is indeterminate', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      findPortfolioFeasibility: jest.fn(() => ({
        feasible: false,
        indeterminate: true,
        desiredRange: {
          min: 1,
          max: 10,
        },
        iterations: 2000001,
        reason: 'feasibility_search_limit_reached',
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 100000,
        baseCurrency: 'USD',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(503);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_FEASIBILITY_CHECK_UNAVAILABLE',
        details: expect.objectContaining({
          reason: 'feasibility_search_limit_reached',
          indeterminate: true,
        }),
      })
    );
    expect(dependencies.portfolioGeneratePrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('stops before prompt generation when an explicit cash allocation has no cash-like candidate', async () => {
    const db = createDb();
    const candidateUniverse = TEST_CANDIDATE_UNIVERSE.filter((candidate) => candidate.k !== 'ETF_MM');
    const dependencies = createDependencies({
      candidateUniverse,
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          constructionPolicy: {
            limits: {
              minLiquidityPct: 5,
              maxSingleAssetPct: 20,
            },
          },
        }),
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        allocation: {
          equities: 35,
          bonds: 60,
          commodities: 0,
          cash: 5,
        },
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_CASH_CANDIDATE_REQUIRED',
        details: expect.objectContaining({
          minLiquidityPct: 5,
        }),
      })
    );
    expect(dependencies.portfolioGeneratePrompt).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('returns a controlled error without fallback when profile consistency still fails after retry', async () => {
    const db = createDb();
    const retryPrompts = [];
    const aggressiveCandidate = {
      i: 'IE00B3YLTY66',
      k: 'ETF_EQ',
      l: 'Third Equity ETF',
      ac: 'equity',
      cat: 'EQ_DEV_WORLD_CORE',
      mw: 5,
      cap: 35,
    };
    const aggressiveProposal = {
      ...clone(TEST_VALID_PROPOSAL),
      asset_allocation: { equities: 80, bonds: 20, commodities: 0, cash: 0 },
      holdings: [
        { isin: 'IE00B4L5Y983', name: 'World ETF', weight: 30 },
        { isin: 'IE00B3RBWM25', name: 'Developed Equity ETF', weight: 30 },
        { isin: aggressiveCandidate.i, name: aggressiveCandidate.l, weight: 20 },
        { isin: 'IE00B5BMR087', name: 'Aggregate Bond ETF', weight: 20 },
      ],
    };
    const dependencies = createDependencies({
      candidateUniverse: [...TEST_CANDIDATE_UNIVERSE, aggressiveCandidate],
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          profile: {
            code: 'conservative',
            label: 'conservative',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 90,
              minLiquidityPct: 0,
            },
          },
        }),
      })),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async (options) => {
        let lastError = null;

        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            options.normalizeProposal(clone(aggressiveProposal));
          } catch (error) {
            lastError = error;

            if (attempt === 0) {
              retryPrompts.push(options.buildValidationRetryPrompt('prompt', error.validationIssue));
            }
          }
        }

        throw lastError;
      }),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        instruments: 'etf_plus_bonds',
        riskUsage: 'profile_consistent',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 422,
        body: expect.objectContaining({
          error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
          code: 'PORTFOLIO_PROFILE_CONSISTENT_RISK_MISMATCH',
        }),
      })
    );
    expect(retryPrompts).toHaveLength(1);
    expect(retryPrompts[0]).toContain('riskUsage=profile_consistent');
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('exports both validation failures and retry metadata when proposal generation throws after retry', async () => {
    const auditRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-create-validation-audit-'));
    const previousAuditExports = process.env.PORTFOLIO_AUDIT_EXPORTS;
    const previousAuditDir = process.env.PORTFOLIO_AUDIT_DIR;
    process.env.PORTFOLIO_AUDIT_EXPORTS = 'true';
    process.env.PORTFOLIO_AUDIT_DIR = auditRoot;
    const firstProposal = clone(TEST_VALID_PROPOSAL);
    firstProposal.holdings[0].weight -= 10;
    const secondProposal = clone(TEST_VALID_PROPOSAL);
    secondProposal.holdings[0].isin = 'IE00BK5BQT80';
    const aiService = {
      invokeAI: jest
        .fn()
        .mockResolvedValueOnce(JSON.stringify(firstProposal))
        .mockResolvedValueOnce(JSON.stringify(secondProposal)),
    };
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn((options) =>
        generateRealPortfolioProposalWithWholeShareRetry({ ...options, aiService, safeJsonParse: JSON.parse })
      ),
    });
    try {
      const result = await createPortfolioFromWizard({
        app: {},
        db: createDb(),
        emailNorm: EMAIL,
        portfolioInput: { amount: 10000, baseCurrency: 'EUR', instruments: 'etf_only' },
        traceId: TRACE_ID,
        ...dependencies,
      });
      expect(result).toMatchObject({
        status: 422,
        body: {
          error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
          code: 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
        },
      });
      expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
      expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
      const date = new Date().toISOString().slice(0, 10);
      const auditDirectory = path.join(auditRoot, date, `${TRACE_ID}--portfolio_create`);
      const validation = JSON.parse(fs.readFileSync(path.join(auditDirectory, 'validation.json'), 'utf8'));
      expect(validation).toMatchObject({
        proposalValidationIssue: { code: 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE' },
        retryUsed: true,
        retryReason: 'validation',
      });
      expect(validation.attempts.map((attempt) => attempt.validationIssue.code)).toEqual([
        'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID',
        'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
      ]);
      expect(validation.attempts.map((attempt) => attempt.proposal)).toEqual([firstProposal, secondProposal]);
      expect(fs.existsSync(path.join(auditDirectory, 'persisted-portfolio.json'))).toBe(false);
    } finally {
      if (previousAuditExports === undefined) delete process.env.PORTFOLIO_AUDIT_EXPORTS;
      else process.env.PORTFOLIO_AUDIT_EXPORTS = previousAuditExports;
      if (previousAuditDir === undefined) delete process.env.PORTFOLIO_AUDIT_DIR;
      else process.env.PORTFOLIO_AUDIT_DIR = previousAuditDir;
      fs.rmSync(auditRoot, { recursive: true, force: true });
    }
  });
  test('retries a 90% holding sum and persists the corrected prudent proposal instead of fallback', async () => {
    const db = createDb();
    const invalidProposal = clone(TEST_PRUDENT_AGGRESSIVE_PROFILE_PROPOSAL);
    invalidProposal.holdings[2].weight = 20;
    const validProposal = clone(TEST_PRUDENT_AGGRESSIVE_PROFILE_PROPOSAL);
    const retryPrompts = [];
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxCommoditiesPct: 10,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        }),
      })),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async (options) => {
        try {
          options.normalizeProposal(invalidProposal);
        } catch (error) {
          retryPrompts.push(options.buildValidationRetryPrompt('prompt', error.validationIssue));
        }

        options.normalizeProposal(validProposal);
        return {
          proposal: validProposal,
          enrichedProposal: validProposal,
          wholeShareIssues: [],
          retryUsed: true,
        };
      }),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 226000,
        baseCurrency: 'CHF',
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'more_defensive',
        incomeNeed: 'important',
        plannedWithdrawals: [
          {
            amount: 19500,
            date: '2030-09',
            probability: 'probable',
          },
        ],
        currencyHedge: 'all',
        yieldPreference: 'distribution',
        instruments: 'etf_plus_bonds',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.result.asset_allocation).toEqual({
      equities: 20,
      bonds: 80,
      commodities: 0,
      cash: 0,
    });
    expect(retryPrompts).toHaveLength(1);
    expect(retryPrompts[0]).toContain('Holdings weight sum: 90%');
    expect(dependencies.insertPortfolio).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        result: expect.objectContaining({
          asset_allocation: {
            equities: 20,
            bonds: 80,
            commodities: 0,
            cash: 0,
          },
        }),
      })
    );
  });
  test.each([
    [
      'holding weights still do not sum to 100',
      'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID',
      () => {
        const proposal = clone(TEST_PRUDENT_AGGRESSIVE_PROFILE_PROPOSAL);
        proposal.holdings[2].weight = 20;
        return proposal;
      },
    ],
    [
      'asset allocation is still incoherent',
      'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
      () => ({
        ...clone(TEST_PRUDENT_AGGRESSIVE_PROFILE_PROPOSAL),
        asset_allocation: {
          equities: 20,
          bonds: 60,
          commodities: 0,
          cash: 20,
        },
      }),
    ],
  ])('returns 422 without fallback when %s after retry', async (_label, expectedCode, buildInvalidProposal) => {
    const db = createDb();
    const retryPrompts = [];
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxCommoditiesPct: 10,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        }),
      })),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async (options) => {
        let lastError = null;

        for (let attempt = 0; attempt < 2; attempt += 1) {
          try {
            options.normalizeProposal(buildInvalidProposal());
          } catch (error) {
            lastError = error;

            if (attempt === 0) {
              retryPrompts.push(options.buildValidationRetryPrompt('prompt', error.validationIssue));
            }
          }
        }

        throw lastError;
      }),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 226000,
        baseCurrency: 'CHF',
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'more_defensive',
        incomeNeed: 'important',
        plannedWithdrawals: [
          {
            amount: 19500,
            date: '2030-09',
            probability: 'probable',
          },
        ],
        currencyHedge: 'all',
        yieldPreference: 'distribution',
        instruments: 'etf_plus_bonds',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 422,
        body: expect.objectContaining({
          error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
          code: expectedCode,
        }),
      })
    );
    expect(retryPrompts).toHaveLength(1);
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('returns 422 without persistence for more_defensive when the model returns NO_VALID_ISINS', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      proposal: {
        summary_en: '',
        strategy_en: '',
        asset_allocation: {
          equities: 0,
          bonds: 0,
          commodities: 0,
          cash: 0,
        },
        holdings: [],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: {
          code: 'NO_VALID_ISINS',
          message: 'Cannot construct a portfolio with checksum-valid ISINs under the given constraints.',
        },
      },
      loadInvestorDefaults: jest.fn(async () => ({
        result: buildRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 95,
              maxCommoditiesPct: 10,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        }),
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 226000,
        baseCurrency: 'CHF',
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'more_defensive',
        incomeNeed: 'important',
        plannedWithdrawals: [
          {
            amount: 19500,
            date: '2030-09',
            probability: 'probable',
          },
        ],
        currencyHedge: 'all',
        yieldPreference: 'distribution',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 422,
        body: expect.objectContaining({
          error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
          code: 'PORTFOLIO_PROPOSAL_MODEL_ERROR',
          details: expect.objectContaining({
            modelError: expect.objectContaining({
              code: 'NO_VALID_ISINS',
            }),
          }),
        }),
      })
    );
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
  });
  test('returns 503 without persistence for more_defensive when the provider remains unavailable', async () => {
    const db = createDb();
    const providerError = Object.assign(new Error('Provider unavailable'), {
      provider: 'openai',
      providerCode: 'service_unavailable',
      status: 503,
      aiProviderRetryCount: 1,
    });
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => {
        throw providerError;
      }),
      isAiProviderError: jest.fn((error) => error?.provider === 'openai'),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 226000,
        baseCurrency: 'CHF',
        objective: 'income',
        horizonBucket: '3_7y',
        riskUsage: 'more_defensive',
        incomeNeed: 'important',
        plannedWithdrawals: [
          {
            amount: 19500,
            date: '2030-09',
            probability: 'probable',
          },
        ],
        currencyHedge: 'all',
        yieldPreference: 'distribution',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 503,
        body: expect.objectContaining({
          error: 'AI_PROVIDER_UNAVAILABLE',
          details: expect.objectContaining({
            aiProviderRetryCount: 1,
          }),
        }),
      })
    );
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
  });
  test('returns a controlled 422 without persistence for an invalid non-provider AI response', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => {
        throw new Error('AI response is not a valid JSON.');
      }),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 422,
        body: expect.objectContaining({
          error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
          code: 'PORTFOLIO_PROPOSAL_INVALID',
        }),
      })
    );
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('returns the existing whole-share 422 without persistence after retry exhaustion', async () => {
    const db = createDb();
    const wholeShareIssue = {
      isin: 'IE00B4L5Y983',
      requiredBaseAmount: 20000,
    };
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: clone(TEST_VALID_PROPOSAL),
        enrichedProposal: clone(TEST_VALID_PROPOSAL),
        wholeShareIssues: [wholeShareIssue],
        retryUsed: true,
      })),
      buildWholeShareAmountIssuePayload: jest.fn(() => ({
        error: 'PORTFOLIO_AMOUNT_TOO_LOW_FOR_WHOLE_SHARES',
      })),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual({
      status: 422,
      body: {
        error: 'PORTFOLIO_AMOUNT_TOO_LOW_FOR_WHOLE_SHARES',
      },
    });
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('returns 422 without persistence when no execution attempt was accepted', async () => {
    const requestedCertificationRoot = String(process.env.PORTFOLIO_P0_CERTIFICATION_AUDIT_DIR || '').trim();
    const auditRoot = requestedCertificationRoot || fs.mkdtempSync(path.join(os.tmpdir(), 'portfolio-p0-audit-'));
    const previousAuditExports = process.env.PORTFOLIO_AUDIT_EXPORTS;
    const previousAuditDir = process.env.PORTFOLIO_AUDIT_DIR;
    process.env.PORTFOLIO_AUDIT_EXPORTS = 'true';
    process.env.PORTFOLIO_AUDIT_DIR = auditRoot;

    const db = createDb();
    const deterministicAiResponses = [JSON.stringify(TEST_VALID_PROPOSAL), JSON.stringify(TEST_VALID_PROPOSAL)];
    const dependencies = createDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async (options) =>
        generateRealPortfolioProposalWithWholeShareRetry({
          ...options,
          aiService: {
            invokeAI: jest.fn(async () => deterministicAiResponses.shift()),
          },
          safeJsonParse: JSON.parse,
          buildWholeShareRetryPrompt: jest.fn(() => 'EXECUTION_RETRY'),
          normalizeProposal: null,
          enrichProposalHoldings: jest.fn(async (proposal) => ({
            ...proposal,
            holdings: proposal.holdings.map((holding) => ({
              ...holding,
              qty: 11,
              calc: { targetBase: holding.weight * 100, price: 1000, fxRate: 1, priceCcy: 'EUR' },
            })),
          })),
          getWholeShareAmountIssueHoldings: jest.fn(() => []),
          executionQualityMode: 'retry',
        })
      ),
    });

    try {
      const result = await createPortfolioFromWizard({
        app: {},
        db,
        emailNorm: EMAIL,
        portfolioInput: { amount: 10000, baseCurrency: 'EUR' },
        traceId: TRACE_ID,
        ...dependencies,
      });

      expect(result).toEqual(
        expect.objectContaining({
          status: 422,
          body: expect.objectContaining({
            error: 'PORTFOLIO_EXECUTION_INVALID',
            resultCode: 'PORTFOLIO_EXECUTION_QUALITY_UNRESOLVED',
            details: expect.objectContaining({
              executionAttemptCount: 2,
              executionRetryRejected: true,
              executionRetryRejection: expect.objectContaining({ code: 'PORTFOLIO_EXECUTION_RETRY_EXHAUSTED' }),
            }),
          }),
        })
      );
      expect(dependencies.insertPortfolio).not.toHaveBeenCalled();

      const date = new Date().toISOString().slice(0, 10);
      const auditDirectory = path.join(auditRoot, date, `${TRACE_ID}--portfolio_create`);
      const auditStatus = JSON.parse(fs.readFileSync(path.join(auditDirectory, 'status.json'), 'utf8'));
      const auditRejection = JSON.parse(fs.readFileSync(path.join(auditDirectory, 'rejection.json'), 'utf8'));
      expect(auditRejection).toMatchObject({
        error: 'PORTFOLIO_EXECUTION_INVALID',
        resultCode: 'PORTFOLIO_EXECUTION_QUALITY_UNRESOLVED',
        details: {
          retryUsed: true,
          executionAttemptCount: 2,
          executionRetryRejected: true,
          executionRetryRejection: expect.objectContaining({ code: 'PORTFOLIO_EXECUTION_RETRY_EXHAUSTED' }),
        },
      });
      expect(auditStatus).toMatchObject({
        traceId: TRACE_ID,
        flow: 'portfolio_create',
        status: 'rejected',
        httpStatus: 422,
        portfolioId: null,
        details: {
          resultCode: 'PORTFOLIO_EXECUTION_QUALITY_UNRESOLVED',
          retryUsed: true,
          executionRetryRejected: true,
          executionRetryRejection: expect.objectContaining({ code: 'PORTFOLIO_EXECUTION_RETRY_EXHAUSTED' }),
        },
      });
      expect(fs.existsSync(path.join(auditDirectory, 'final-proposal.json'))).toBe(false);
      expect(fs.existsSync(path.join(auditDirectory, 'persisted-portfolio.json'))).toBe(false);
    } finally {
      if (previousAuditExports === undefined) delete process.env.PORTFOLIO_AUDIT_EXPORTS;
      else process.env.PORTFOLIO_AUDIT_EXPORTS = previousAuditExports;
      if (previousAuditDir === undefined) delete process.env.PORTFOLIO_AUDIT_DIR;
      else process.env.PORTFOLIO_AUDIT_DIR = previousAuditDir;
      if (!requestedCertificationRoot) fs.rmSync(auditRoot, { recursive: true, force: true });
    }
  });
  test('returns the existing enrichment 422 without persistence', async () => {
    const db = createDb();
    const incomplete = [
      {
        isin: 'IE00B4L5Y983',
        missing: ['price'],
      },
    ];
    const dependencies = createDependencies({
      getIncompleteEnrichedHoldings: jest.fn(() => incomplete),
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result).toEqual(
      expect.objectContaining({
        status: 422,
        body: expect.objectContaining({
          error: 'PORTFOLIO_ENRICHMENT_INCOMPLETE',
          holdings: incomplete,
        }),
      })
    );
    expect(dependencies.insertPortfolio).not.toHaveBeenCalled();
  });
  test('keeps AI strategy unchanged and returns client-facing warnings separately', async () => {
    const db = createDb();
    const dependencies = createDependencies({
      proposal: {
        ...TEST_VALID_PROPOSAL,
        strategy_en: 'Strategia iniziale.',
        warnings: ['Rischio cambio residuo rilevante.'],
      },
    });
    const result = await createPortfolioFromWizard({
      app: {},
      db,
      emailNorm: EMAIL,
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
      },
      traceId: TRACE_ID,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.result.strategy_en).toBe('Strategia iniziale.');
    expect(result.body.result.warnings).toEqual(['Rischio cambio residuo rilevante.']);
    expect(result.body.result.strategy_en).not.toContain('Nota operativa');
  });
});
describe('normalizeProposalWarningsForClient', () => {
  test('keeps strategy unchanged when warnings are empty', () => {
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: [],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal);
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual([]);
  });
  test('removes unspecified yield-preference warnings when yieldPreference is auto', () => {
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: ['Preferenza distribuzione/accumulazione non specificata.'],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'auto',
      },
    });
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual([]);
  });
  test('filters unspecified yield-preference warning but preserves FX warning when yieldPreference is dont_know', () => {
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: [
        'Preferenza tra distribuzione o accumulazione non indicata.',
        'Valuta base CHF: restano esposizioni in USD/EUR.',
      ],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'dont_know',
      },
    });
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual(['Valuta base CHF: restano esposizioni in USD/EUR.']);
  });
  test('preserves distribution warning when distribution is explicitly preferred', () => {
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: [
        "E' stata indicata una preferenza per strumenti a distribuzione, ma non tutti gli strumenti disponibili permettono di soddisfarla integralmente.",
      ],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'distribution',
      },
    });
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual(proposal.warnings);
  });
  test('preserves an explicit partially unmet yield preference even when the same text is already in the narrative', () => {
    const warning =
      'È stata indicata una preferenza per strumenti a distribuzione, ma non tutti gli strumenti disponibili permettono di soddisfarla integralmente.';
    const proposal = {
      strategy_en: `Strategia prudente. ${warning}`,
      warnings: [warning],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'distributing',
      },
    });
    expect(updated.strategy_en).toBe(proposal.strategy_en);
    expect(updated.warnings).toEqual([warning]);
  });
  test('prioritizes an explicit partially unmet yield preference within the two client warnings', () => {
    const yieldWarning =
      'La preferenza per strumenti ad accumulazione non è pienamente rispettabile per tutte le componenti.';
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: ['Rischio cambio residuo.', 'Preferenza tematica non applicabile.', yieldWarning],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'accumulation',
      },
    });
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual([yieldWarning, 'Rischio cambio residuo.']);
  });
  test('keeps at most two useful warnings without modifying strategy', () => {
    const proposal = {
      strategy_en: 'Strategia.',
      warnings: ['Warning uno.', 'Warning due.', 'Warning tre.'],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal, {
      portfolioInput: {
        yieldPreference: 'distribution',
      },
    });
    expect(updated.strategy_en).toBe('Strategia.');
    expect(updated.warnings).toEqual(['Warning uno.', 'Warning due.']);
  });
  test('leaves a NO_VALID_ISINS model error unchanged', () => {
    const proposal = {
      strategy_en: '',
      warnings: ['Warning da non mostrare.'],
      error: {
        code: 'NO_VALID_ISINS',
        message: 'Cannot construct a portfolio.',
      },
    };
    const updated = normalizeProposalWarningsForClient(proposal);
    expect(updated.strategy_en).toBe('');
    expect(updated.warnings).toEqual(['Warning da non mostrare.']);
  });
  test('removes an exact warning already present in strategy_en', () => {
    const proposal = {
      strategy_en: 'Strategia. Rischio cambio residuo rilevante.',
      warnings: ['Rischio cambio residuo rilevante.'],
      error: null,
    };
    const updated = normalizeProposalWarningsForClient(proposal);
    expect(updated.strategy_en).toBe('Strategia. Rischio cambio residuo rilevante.');
    expect(updated.warnings).toEqual([]);
  });
});
describe('validateCreatePortfolioProposal', () => {
  const candidateUniverse = TEST_CANDIDATE_UNIVERSE;
  const riskProfileResult = buildRiskProfileResult();
  const portfolioInput = {
    amount: 10000,
    instruments: 'etf_plus_bonds',
  };
  const validProposal = TEST_VALID_PROPOSAL;
  const validSevenHoldingProposal = {
    ...TEST_VALID_PROPOSAL,
    asset_allocation: {
      equities: 30,
      bonds: 60,
      commodities: 0,
      cash: 10,
    },
    holdings: [
      {
        isin: 'IE00B4L5Y983',
        name: 'World ETF',
        weight: 15,
      },
      {
        isin: 'IE00B3RBWM25',
        name: 'Developed Equity ETF',
        weight: 15,
      },
      {
        isin: 'IE00B5BMR087',
        name: 'Aggregate Bond ETF',
        weight: 15,
      },
      {
        isin: 'IE00B1FZS350',
        name: 'Government Bond ETF',
        weight: 15,
      },
      {
        isin: 'IE00B1XNHC34',
        name: 'Corporate Bond ETF',
        weight: 15,
      },
      {
        isin: 'XS1111111111',
        name: 'Single Bond',
        weight: 15,
      },
      {
        isin: 'IE00B0M62Q58',
        name: 'Money Market ETF',
        weight: 10,
      },
    ],
  };

  function validate(proposal, overrides = {}) {
    return validateCreatePortfolioProposal(proposal, {
      executableUniverse: candidateUniverse,
      riskProfileResult,
      portfolioInput,
      ...overrides,
    });
  }

  test('accepts a valid proposal', () => {
    expect(validate(clone(validProposal))).toBeNull();
  });
  test('rejects equity when the manual allocation explicitly requests zero equity', () => {
    expect(
      validate(clone(validProposal), {
        portfolioInput: {
          ...portfolioInput,
          allocation: { equities: 0, bonds: 46, commodities: 0, cash: 54 },
        },
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
        details: expect.objectContaining({ maxEquityPct: 0 }),
      })
    );
  });
  test('accepts seven holdings for capital at or above 15000 independently of the legacy max single asset', () => {
    expect(
      validate(clone(validSevenHoldingProposal), {
        portfolioInput: { ...portfolioInput, amount: 15000 },
        riskProfileResult: buildRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 15,
            },
          },
        }),
      })
    ).toBeNull();
  });
  test('rejects six holdings when the amount-based desired maximum is five', () => {
    const sixHoldings = clone(validProposal);
    sixHoldings.holdings.push({
      isin: 'IE00B1XNHC34',
      name: 'Corporate Bond ETF',
      weight: 1,
    });
    expect(
      validate(sixHoldings, {
        riskProfileResult: buildRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 15,
            },
          },
        }),
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_COUNT_OUT_OF_RANGE',
        details: expect.objectContaining({
          min: 1,
          max: 5,
        }),
      })
    );
  });
  test('does not let an extra requested holdingCount override the amount-based range', () => {
    const sixHoldings = clone(validProposal);
    sixHoldings.holdings.push({
      isin: 'IE00B1XNHC34',
      name: 'Corporate Bond ETF',
      weight: 1,
    });
    expect(
      validate(sixHoldings, {
        portfolioInput: {
          amount: 10000,
          instruments: 'etf_plus_bonds',
          holdingCount: 5,
        },
        riskProfileResult: buildRiskProfileResult({
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 15,
            },
          },
        }),
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_COUNT_OUT_OF_RANGE',
        details: expect.objectContaining({
          min: 1,
          max: 5,
        }),
      })
    );
  });
  test('rejects proposals missing required schema keys', () => {
    const proposal = clone(validProposal);
    delete proposal.summary_en;
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
      })
    );
  });
  test('rejects proposals missing narrative schema keys beyond summary', () => {
    for (const key of ['strategy_en', 'strengths', 'future_watchouts']) {
      const proposal = clone(validProposal);
      delete proposal[key];
      expect(validate(proposal)).toEqual(
        expect.objectContaining({
          code: 'PORTFOLIO_PROPOSAL_SCHEMA_INVALID',
          details: expect.objectContaining({
            missingKeys: [key],
          }),
        })
      );
    }
  });
  test('rejects raw holdings with extra keys', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].ticker = 'WRLD';
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_SCHEMA_INVALID',
      })
    );
  });
  test('rejects holdings outside the candidate universe', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0] = {
      isin: 'US0378331005',
      name: 'Apple',
      weight: 20,
    };
    const issue = validate(proposal);
    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
      })
    );
  });
  test('rejects a defensive holding that conflicts with explicit base-currency protection', () => {
    const proposal = clone(validProposal);
    const issue = validate(proposal, {
      portfolioInput: {
        ...portfolioInput,
        baseCurrency: 'CHF',
        currencyHedge: 'bonds_only',
      },
      executableUniverse: candidateUniverse.map((candidate) => {
        if (candidate.i === 'IE00B5BMR087') return { ...candidate, qc: 'EUR', h: true, ht: 'EUR' };
        if (candidate.k === 'ETF_BD' || candidate.k === 'BOND') return { ...candidate, qc: 'CHF', h: false };
        return candidate;
      }),
    });

    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_DEFENSIVE_CURRENCY_INCOMPATIBLE',
        details: expect.objectContaining({
          isin: 'IE00B5BMR087',
          baseCurrency: 'CHF',
          hedgeTo: 'EUR',
        }),
      })
    );
  });
  test('rejects an equity wrapper hedged to a third currency when the user made an explicit FX choice', () => {
    const issue = validate(clone(validProposal), {
      portfolioInput: {
        ...portfolioInput,
        baseCurrency: 'CHF',
        currencyHedge: 'all',
      },
      executableUniverse: candidateUniverse.map((candidate) =>
        candidate.i === 'IE00B4L5Y983' ? { ...candidate, h: true, ht: 'GBP', qc: 'GBP' } : candidate
      ),
    });

    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_THIRD_CURRENCY_HEDGE_INCOMPATIBLE',
        details: expect.objectContaining({
          isin: 'IE00B4L5Y983',
          baseCurrency: 'CHF',
          currencyHedge: 'reduce_fx_risk',
          hedgeTo: 'GBP',
        }),
      })
    );
  });
  test('rejects an equity wrapper hedged to a third currency when FX preference is unspecified', () => {
    const issue = validate(clone(validProposal), {
      portfolioInput: {
        ...portfolioInput,
        baseCurrency: 'EUR',
        currencyHedge: 'dont_know',
      },
      executableUniverse: candidateUniverse.map((candidate) =>
        candidate.i === 'IE00B4L5Y983' ? { ...candidate, h: true, ht: 'GBP', qc: 'GBP' } : candidate
      ),
    });

    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_THIRD_CURRENCY_HEDGE_INCOMPATIBLE',
        details: expect.objectContaining({
          isin: 'IE00B4L5Y983',
          baseCurrency: 'EUR',
          currencyHedge: 'dont_know',
          hedgeTo: 'GBP',
        }),
      })
    );
  });
  test('accepts defensive holdings explicitly hedged to the requested base currency', () => {
    expect(
      validate(clone(validProposal), {
        portfolioInput: {
          ...portfolioInput,
          baseCurrency: 'CHF',
          currencyHedge: 'bonds_only',
        },
        executableUniverse: candidateUniverse.map((candidate) =>
          candidate.k === 'ETF_BD' || candidate.k === 'BOND' ? { ...candidate, qc: 'CHF', h: true, ht: 'CHF' } : candidate
        ),
      })
    ).toBeNull();
  });
  test('rejects duplicate ISINs', () => {
    const proposal = clone(validProposal);
    proposal.holdings[1] = { ...proposal.holdings[1], isin: proposal.holdings[0].isin };
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_DUPLICATE_ISIN',
        details: expect.objectContaining({
          isin: 'IE00B4L5Y983',
          conflictingRows: expect.arrayContaining([
            expect.objectContaining({
              requestedName: 'World ETF',
              matchingCandidateIsin: 'IE00B4L5Y983',
            }),
            expect.objectContaining({
              requestedName: 'Developed Equity ETF',
              matchingCandidateIsin: 'IE00B3RBWM25',
            }),
          ]),
        }),
      })
    );
  });
  test('rejects holding weights that do not sum to 100', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].weight = 19;
    const issue = validate(proposal);
    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID',
      })
    );
  });
  test('rejects non-integer holding weights', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].weight = 19.5;
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_HOLDING_WEIGHT_INVALID',
      })
    );
  });
  test('does not use the legacy max single asset when candidate-specific caps are present', () => {
    const issue = validate(clone(validProposal), {
      riskProfileResult: buildRiskProfileResult({
        constructionPolicy: {
          limits: {
            maxSingleAssetPct: 18,
          },
        },
      }),
    });
    expect(issue).toBeNull();
  });
  test('rejects proposals that exceed the candidate-specific cap', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].weight = 36;
    proposal.holdings[0].name = 'Developed Equity ETF';
    proposal.holdings[2].weight = 14;
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
        details: expect.objectContaining({
          isin: 'IE00B4L5Y983',
          cap: 35,
          candidateName: 'World ETF',
          requestedName: 'Developed Equity ETF',
          matchingCandidateIsin: 'IE00B3RBWM25',
        }),
      })
    );
  });
  test('rejects a proposal that omits the selected equity architecture core', () => {
    const proposal = clone(validProposal);
    proposal.asset_allocation = {
      equities: 15,
      bonds: 80,
      commodities: 0,
      cash: 5,
    };
    proposal.holdings = [
      {
        isin: 'IE00B3RBWM25',
        name: 'Developed Equity ETF',
        weight: 15,
      },
      {
        isin: 'IE00B5BMR087',
        name: 'Aggregate Bond ETF',
        weight: 30,
      },
      {
        isin: 'IE00B1FZS350',
        name: 'Government Bond ETF',
        weight: 30,
      },
      {
        isin: 'IE00B1XNHC34',
        name: 'Corporate Bond ETF',
        weight: 20,
      },
      {
        isin: 'IE00B0M62Q58',
        name: 'Money Market ETF',
        weight: 5,
      },
    ];
    expect(
      validate(proposal, {
        executableUniverse: {
          candidates: candidateUniverse,
          architecture: 'global_core',
        },
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_EQUITY_ARCHITECTURE_NOT_RESPECTED',
        details: expect.objectContaining({
          architecture: 'global_core',
          missingRequirements: [['EQ_ALL_WORLD_CORE']],
        }),
      })
    );
  });
  test('rejects holdings below candidate mw rounded up', () => {
    const proposal = clone(validProposal);
    proposal.holdings[1].weight = 12;
    const issue = validate(proposal, {
      executableUniverse: candidateUniverse.map((candidate) =>
        candidate.i === 'IE00B3RBWM25' ? { ...candidate, mw: 12.4 } : candidate
      ),
    });
    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_MINIMUM_WEIGHT_NOT_RESPECTED',
      })
    );
  });
  test('rejects incoherent asset allocation', () => {
    const proposal = clone(validProposal);
    proposal.asset_allocation = {
      equities: 30,
      bonds: 65,
      commodities: 0,
      cash: 5,
    };
    const issue = validate(proposal);
    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
      })
    );
  });
  test('rejects proposals that exceed max equity', () => {
    const proposal = clone(validProposal);
    proposal.holdings[1].weight = 20;
    proposal.holdings[2].weight = 25;
    proposal.asset_allocation = {
      equities: 40,
      bonds: 60,
      commodities: 0,
      cash: 0,
    };
    expect(validate(proposal)).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
      })
    );
  });
  test('accepts zero strategic cash when no liquidity need is declared', () => {
    const proposal = clone(validProposal);
    proposal.holdings[4] = {
      isin: 'XS1111111111',
      name: 'Single Bond',
      weight: 5,
    };
    proposal.asset_allocation = {
      equities: 35,
      bonds: 65,
      commodities: 0,
      cash: 0,
    };
    expect(validate(proposal)).toBeNull();
  });
  test('keeps an otherwise valid existing cash sleeve compatible during transition', () => {
    expect(validate(clone(validProposal))).toBeNull();
  });
  test('accepts the exact strategic cash explicitly requested in a manual allocation', () => {
    const proposal = clone(validProposal);
    proposal.holdings[4] = {
      isin: 'IE00B0M62Q58',
      name: 'Money Market ETF',
      weight: 5,
    };
    proposal.asset_allocation = {
      equities: 35,
      bonds: 60,
      commodities: 0,
      cash: 5,
    };
    expect(
      validate(proposal, {
        portfolioInput: {
          ...portfolioInput,
          allocation: {
            equities: 35,
            bonds: 60,
            commodities: 0,
            cash: 5,
          },
        },
      })
    ).toBeNull();
  });
  test('rejects instruments outside portfolioInput.instruments', () => {
    const proposal = clone(validProposal);
    proposal.holdings[4] = {
      isin: 'XS1111111111',
      name: 'Single Bond',
      weight: 5,
    };
    proposal.asset_allocation = {
      equities: 35,
      bonds: 65,
      commodities: 0,
      cash: 0,
    };
    expect(
      validate(proposal, {
        portfolioInput: {
          amount: 10000,
          instruments: 'etf_only',
        },
        riskProfileResult: {
          constructionPolicy: {
            limits: {
              maxEquityPct: 35,
              maxCommoditiesPct: 5,
              minLiquidityPct: 0,
              maxSingleAssetPct: 20,
            },
          },
        },
      })
    ).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_INSTRUMENT_NOT_ALLOWED',
      })
    );
  });
  test('normalizes holding names from candidate universe when ISIN is valid', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].name = 'Wrong Name';
    expect(validate(proposal)).toBeNull();
    expect(proposal.holdings[0].name).toBe('World ETF');
  });
  test('allows enriched holdings during post-enrichment validation', () => {
    const proposal = clone(validProposal);
    proposal.holdings[0].ticker = 'WRLD';
    expect(
      validate(proposal, {
        allowEnrichedHoldings: true,
      })
    ).toBeNull();
  });
  test('accepts a two-rank downward risk gap because the profile is a ceiling', () => {
    const issue = validate(clone(validProposal), {
      portfolioInput: {
        amount: 10000,
        instruments: 'etf_plus_bonds',
        riskUsage: 'profile_consistent',
      },
      riskProfileResult: buildRiskProfileResult({
        profile: {
          code: 'aggressive',
          label: 'aggressive',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 90,
            minLiquidityPct: 0,
          },
        },
      }),
    });
    expect(issue).toBeNull();
  });
  test('accepts a one-rank risk gap for profile_consistent', () => {
    const proposal = clone(validProposal);
    proposal.holdings = [
      { ...proposal.holdings[0], weight: 25 },
      { ...proposal.holdings[1], weight: 25 },
      { ...proposal.holdings[2], weight: 20 },
      { ...proposal.holdings[3], weight: 25 },
      { ...proposal.holdings[4], weight: 5 },
    ];
    proposal.asset_allocation = {
      equities: 50,
      bonds: 50,
      commodities: 0,
      cash: 0,
    };
    expect(
      validate(proposal, {
        portfolioInput: {
          amount: 10000,
          instruments: 'etf_plus_bonds',
          riskUsage: 'profile_consistent',
        },
        riskProfileResult: buildRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 90,
              maxSingleAssetPct: 30,
              minLiquidityPct: 0,
            },
          },
        }),
      })
    ).toBeNull();
  });
  test('rejects the opposite two-rank risk gap for profile_consistent', () => {
    const aggressiveUniverse = [
      candidateUniverse[0],
      candidateUniverse[1],
      {
        i: 'IE00B3YLTY66',
        k: 'ETF_EQ',
        l: 'Third Equity ETF',
        ac: 'equity',
        mw: 5,
      },
      {
        i: 'IE00BK5BQT80',
        k: 'ETF_EQ',
        l: 'Fourth Equity ETF',
        ac: 'equity',
        mw: 5,
      },
      candidateUniverse[2],
      {
        i: 'IE00B579F325',
        k: 'ETF_CM',
        l: 'Commodity ETF',
        ac: 'commodities',
        mw: 5,
      },
    ];
    const proposal = {
      ...clone(validProposal),
      asset_allocation: {
        equities: 75,
        bonds: 15,
        commodities: 10,
        cash: 0,
      },
      holdings: [
        {
          isin: aggressiveUniverse[0].i,
          name: aggressiveUniverse[0].l,
          weight: 20,
        },
        {
          isin: aggressiveUniverse[1].i,
          name: aggressiveUniverse[1].l,
          weight: 15,
        },
        {
          isin: aggressiveUniverse[2].i,
          name: aggressiveUniverse[2].l,
          weight: 20,
        },
        {
          isin: aggressiveUniverse[3].i,
          name: aggressiveUniverse[3].l,
          weight: 20,
        },
        {
          isin: aggressiveUniverse[4].i,
          name: aggressiveUniverse[4].l,
          weight: 15,
        },
        {
          isin: aggressiveUniverse[5].i,
          name: aggressiveUniverse[5].l,
          weight: 10,
        },
      ],
    };
    const issue = validate(proposal, {
      executableUniverse: aggressiveUniverse,
      portfolioInput: {
        amount: 15000,
        instruments: 'etf_plus_bonds',
        riskUsage: 'profile_consistent',
      },
      riskProfileResult: buildRiskProfileResult({
        profile: {
          code: 'conservative',
          label: 'conservative',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 90,
            maxCommoditiesPct: 20,
            minLiquidityPct: 0,
          },
        },
      }),
    });
    expect(issue).toEqual(
      expect.objectContaining({
        code: 'PORTFOLIO_PROFILE_CONSISTENT_RISK_MISMATCH',
        details: expect.objectContaining({
          investorRisk: 'conservative',
          portfolioRisk: 'aggressive',
          riskDistance: 2,
        }),
      })
    );
  });
  test.each(['auto', 'more_defensive'])('does not apply profile consistency validation to riskUsage=%s', (riskUsage) => {
    expect(
      validate(clone(validProposal), {
        portfolioInput: {
          amount: 10000,
          instruments: 'etf_plus_bonds',
          riskUsage,
        },
        riskProfileResult: buildRiskProfileResult({
          profile: {
            code: 'aggressive',
            label: 'aggressive',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 90,
              minLiquidityPct: 0,
            },
          },
        }),
      })
    ).toBeNull();
  });
  test('does not apply profile consistency validation to a capital-protection allocation that respects its zero-equity cap', () => {
    const proposal = {
      ...clone(validProposal),
      asset_allocation: { equities: 0, bonds: 75, commodities: 0, cash: 25 },
      holdings: [
        { isin: 'IE00B5BMR087', name: 'Aggregate Bond ETF', weight: 25 },
        { isin: 'IE00B1FZS350', name: 'Government Bond ETF', weight: 25 },
        { isin: 'IE00B1XNHC34', name: 'Corporate Bond ETF', weight: 25 },
        { isin: 'IE00B0M62Q58', name: 'Money Market ETF', weight: 25 },
      ],
    };
    expect(
      validate(proposal, {
        portfolioInput: {
          amount: 10000,
          instruments: 'etf_plus_bonds',
          riskUsage: 'capital_protection',
        },
        riskProfileResult: buildRiskProfileResult({
          profile: { code: 'aggressive', label: 'aggressive' },
          constructionPolicy: { limits: { maxEquityPct: 90, minLiquidityPct: 0 } },
        }),
      })
    ).toBeNull();
  });
});
describe('create allocation mapping', () => {
  test.each([
    ['ETF_EQ', 'equities'],
    ['STOCK', 'equities'],
    ['ETF_BD', 'bonds'],
    ['ETF_CM', 'commodities'],
    ['ETC', 'commodities'],
    ['ETF_MM', 'cash'],
  ])('maps production universe kind %s to %s', (kind, bucket) => {
    expect(universeKindToAllocationBucket(kind)).toBe(bucket);
  });
});
