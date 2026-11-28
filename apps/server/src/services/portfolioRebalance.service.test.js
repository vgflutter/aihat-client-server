/* eslint-disable security/detect-non-literal-fs-filename */
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const request = require('supertest');
const { ObjectId } = require('mongodb');
const { withCalculatedProfileEvidence } = require('./portfolioAiReallocationPolicy.testFixtures');
const { buildAiReallocationContextEvidence } = require('./portfolioAiReallocationPolicy.service');
const portfolioRebalanceService = require('./portfolioRebalance.service');
const portfolioRebalanceAdjustmentService = require('./portfolioRebalanceAdjustment.service');
const { createPortfolioRebalanceRouter } = require('../routes/v1/portfolio/rebalance.route');
const { findRequestedPortfolio } = require('./portfolioStore.service');

const {
  addRequestedAddDisclosureWarnings,
  applyRebalanceDraft,
  buildStructuredProductsExecutionGuard,
  buildDirectAdaptationProposal,
  buildDirectRebalanceSuggestion,
  buildGuidedRebalanceSuggestion,
  buildRequestedAddRetryIssues,
  buildRequestedAddRetryPrompt,
  isExecutablePortfolioUnchanged,
  normalizeAdjustmentRequest,
  readSavedPortfolioWeight,
} = portfolioRebalanceService;

const { sanitizePortfolioInput } = require('./portfolioProposalExecution.service');
const proposalExecution = require('./portfolioProposalExecution.service');
const portfolioAiSnapshots = require('./portfolioAiSnapshot.service');

const EMAIL = 'user@example.com';
const TOKEN = 'apply-token';
const TOKEN_HASH = 'token-hash';
const TRACE_ID = 'trace-test';

describe('rebalance adjustment compatibility exports', () => {
  test.each([
    'annotateAdjustmentRequestWithUniverse',
    'filterUniverseForAdjustmentConstraints',
    'getAdjustmentExcludedIsins',
    'getIsinFromUniverseRow',
    'getProposalExcludedHoldings',
    'normalizeAdjustmentConstraintAmounts',
    'normalizeAdjustmentRequest',
  ])('keeps %s on the historical rebalance facade', (exportName) => {
    expect(portfolioRebalanceService[exportName]).toBe(portfolioRebalanceAdjustmentService[exportName]);
  });
});

describe('rebalance input integrity guards', () => {
  test('uses the shared one-time review only for an eligible requested add missing from the proposal', () => {
    const adjustmentRequest = {
      isinConstraints: [{ action: 'add', isin: 'LU0290358497', amountBase: 1000 }],
    };
    const candidateUniverse = [{ i: 'LU0290358497', l: 'Money Market EUR', ac: 'cash', cat: 'CASH_MMF_CORE' }];
    const issues = buildRequestedAddRetryIssues({
      proposal: { holdings: [{ isin: 'IE00B3YLTY66', weight: 100 }] },
      adjustmentRequest,
      candidateUniverse,
    });

    expect(issues).toEqual([
      expect.objectContaining({
        code: 'EXPLICIT_ADD_NOT_REPRESENTED',
        retryKind: 'request_alignment',
        allowAssetAllocationChange: true,
        isin: 'LU0290358497',
        assetClass: 'cash',
        amountBase: 1000,
      }),
    ]);
    expect(
      buildRequestedAddRetryPrompt('ORIGINAL', issues, {
        proposal: { asset_allocation: { equities: 60, bonds: 40, commodities: 0, cash: 0 } },
      })
    ).toContain('ONE-TIME EXPLICIT ADD ALIGNMENT RETRY');
    expect(
      buildRequestedAddRetryIssues({
        proposal: { holdings: [{ isin: 'LU0290358497', weight: 10 }] },
        adjustmentRequest,
        candidateUniverse,
      })
    ).toEqual([]);
    expect(
      buildRequestedAddRetryIssues({
        proposal: { holdings: [] },
        adjustmentRequest,
        candidateUniverse: [],
      })
    ).toEqual([]);
  });

  test('adds a deterministic disclosure if the single requested-add retry remains unresolved', () => {
    expect(
      addRequestedAddDisclosureWarnings(
        { warnings: [] },
        {
          issues: [{ code: 'EXPLICIT_ADD_NOT_REPRESENTED', isin: 'LU0290358497' }],
          contentLocale: 'it',
        }
      ).warnings
    ).toEqual([
      'Lo strumento richiesto LU0290358497 non è stato inserito perché hanno prevalso gli altri vincoli di costruzione.',
    ]);
  });

  test('distinguishes an explicitly cleared preference list from an omitted list', () => {
    expect(normalizeAdjustmentRequest({ preferenceTags: [] })).toEqual(
      expect.objectContaining({ preferenceTags: [], preferenceTagsProvided: true })
    );
    expect(normalizeAdjustmentRequest({})).toEqual(
      expect.objectContaining({ preferenceTags: [], preferenceTagsProvided: false })
    );
  });

  test('keeps sub-one percentage weights on the same scale as the full vector', () => {
    expect(readSavedPortfolioWeight(20.02)).toBe(20.02);
    expect(readSavedPortfolioWeight(0.65)).toBe(0.65);
  });
  test('blocks execution when structured-product terms are incomplete', () => {
    expect(
      buildStructuredProductsExecutionGuard([
        {
          isin: 'CH0000000001',
          productType: 'certificate',
          documentSection: 'Certificati',
        },
      ])
    ).toEqual(
      expect.objectContaining({
        active: true,
        reason: 'STRUCTURED_PRODUCT_DETAILS_REQUIRED',
        structuredHoldings: 1,
      })
    );
  });
  test('recognizes an executable portfolio as unchanged regardless of holding order', () => {
    expect(
      isExecutablePortfolioUnchanged({
        currentHoldings: [
          {
            isin: 'IE00B3YLTY66',
            qty: 40,
            calc: {
              targetBase: 600,
            },
          },
          {
            isin: 'LU0290358497',
            qty: 20,
            calc: {
              targetBase: 400,
            },
          },
        ],
        proposedHoldings: [
          {
            isin: 'LU0290358497',
            qty: 20,
            calc: {
              targetBase: 400,
            },
          },
          {
            isin: 'IE00B3YLTY66',
            qty: 40,
            calc: {
              targetBase: 600,
            },
          },
        ],
        currentTotalAmount: 1000,
        proposedTotalAmount: 1000,
      })
    ).toBe(true);
  });
  test('does not confuse equal allocation with an unchanged executable portfolio', () => {
    expect(
      isExecutablePortfolioUnchanged({
        currentHoldings: [
          {
            isin: 'IE00B3YLTY66',
            weight: 100,
          },
        ],
        proposedHoldings: [
          {
            isin: 'IE00B4L5Y983',
            weight: 100,
          },
        ],
        currentTotalAmount: 1000,
        proposedTotalAmount: 1000,
      })
    ).toBe(false);
  });
  test('requires quantities and monetary targets to remain unchanged', () => {
    expect(
      isExecutablePortfolioUnchanged({
        currentHoldings: [
          {
            isin: 'IE00B3YLTY66',
            qty: 10,
            calc: {
              targetBase: 1000,
            },
          },
        ],
        proposedHoldings: [
          {
            isin: 'IE00B3YLTY66',
            qty: 11,
            calc: {
              targetBase: 1000,
            },
          },
        ],
        currentTotalAmount: 1000,
        proposedTotalAmount: 1000,
      })
    ).toBe(false);
    expect(
      isExecutablePortfolioUnchanged({
        currentHoldings: [
          {
            isin: 'IE00B3YLTY66',
            calc: {
              targetBase: 1000,
            },
          },
        ],
        proposedHoldings: [
          {
            isin: 'IE00B3YLTY66',
            calc: {
              targetBase: 999.99,
            },
          },
        ],
        currentTotalAmount: 1000,
        proposedTotalAmount: 1000,
      })
    ).toBe(false);
  });
});

function createDoc({ expiresAt = new Date(Date.now() + 60_000) } = {}) {
  return {
    _id: 'portfolio-1',
    userEmail: EMAIL,
    portfolioInput: {
      objective: 'growth',
      amount: 1000,
      baseCurrency: 'EUR',
      risk: 'balanced',
      horizonBucket: '3_7y',
      horizonYears: 5,
      riskUsage: 'auto',
      periodicFrequency: 'monthly',
      periodicAmount: 100,
      currencyHedge: 'bonds_only',
      geos: ['global'],
      allocation: {
        equities: 60,
        bonds: 35,
        commodities: 5,
        cash: 0,
      },
      note: 'Preferenza salvata',
    },
    portfolioMeta: {
      name: 'Main portfolio',
    },
    result: {
      holdings: [
        {
          isin: 'IE00B4L5Y983',
          weight: 100,
          calc: {
            targetBase: 1000,
          },
        },
      ],
    },
    rebalanceDraft: {
      tokenHash: TOKEN_HASH,
      expiresAt,
      proposal: {
        summary_en: 'Review',
        strategy_en: 'Strategy',
        asset_allocation: {
          equities: 100,
          bonds: 0,
          commodities: 0,
          cash: 0,
        },
        holdings: [
          {
            isin: 'IE00B4L5Y983',
            name: 'World Dev',
            weight: 100,
          },
        ],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      },
    },
  };
}

function clonePortfolioState(doc) {
  return {
    ...doc,
    portfolioInput: { ...doc.portfolioInput },
    portfolioMeta: { ...doc.portfolioMeta },
    result: { ...doc.result, holdings: [...doc.result.holdings] },
    rebalanceDraft: doc.rebalanceDraft ? { ...doc.rebalanceDraft } : undefined,
  };
}

function createDb(doc) {
  const state = {
    portfolio: clonePortfolioState(doc),
    updateCalls: [],
  };
  return {
    state,

    collection(name) {
      if (name !== 'portfolios') {
        throw new Error(`Unexpected collection ${name}`);
      }

      return {
        findOne: jest.fn(async (filter) =>
          String(filter._id) === String(state.portfolio?._id) && filter.userEmail === state.portfolio?.userEmail
            ? state.portfolio
            : null
        ),
        updateOne: jest.fn(async (filter, update) => {
          state.updateCalls.push({
            filter,
            update,
          });
          const { portfolio } = state;
          const baseMatches = portfolio && filter._id === portfolio._id && filter.userEmail === portfolio.userEmail;
          const tokenMatches =
            !filter['rebalanceDraft.tokenHash'] ||
            portfolio?.rebalanceDraft?.tokenHash === filter['rebalanceDraft.tokenHash'];
          const expiresFilter = filter['rebalanceDraft.expiresAt'];
          const draftExpiresAt = portfolio?.rebalanceDraft?.expiresAt;
          const expiresMatches =
            !expiresFilter ||
            ((!(expiresFilter.$gt instanceof Date) ||
              (draftExpiresAt instanceof Date && draftExpiresAt.getTime() > expiresFilter.$gt.getTime())) &&
              (!(expiresFilter.$lte instanceof Date) ||
                (draftExpiresAt instanceof Date && draftExpiresAt.getTime() <= expiresFilter.$lte.getTime())));
          const stateMatches = ['portfolioInput', 'updatedAt', 'contextRevision'].every((field) => {
            if (!Object.prototype.hasOwnProperty.call(filter, field)) return true;
            if (filter[field]?.$exists === false) return portfolio[field] === undefined;
            return JSON.stringify(filter[field]) === JSON.stringify(portfolio[field]);
          });
          const matched = Boolean(baseMatches && tokenMatches && expiresMatches && stateMatches);

          if (!matched) {
            return {
              matchedCount: 0,
              modifiedCount: 0,
            };
          }

          if (update.$set) {
            Object.assign(portfolio, update.$set);
          }

          if (update.$unset?.rebalanceDraft !== undefined) {
            delete portfolio.rebalanceDraft;
          }

          return {
            matchedCount: 1,
            modifiedCount: 1,
          };
        }),
      };
    },
  };
}

function createDependencies(overrides = {}) {
  const parsed = {
    summary_en: 'Review',
    strategy_en: 'Strategy',
    asset_allocation: {
      equities: 100,
      bonds: 0,
      commodities: 0,
      cash: 0,
    },
    holdings: [
      {
        isin: 'IE00B4L5Y983',
        name: 'World Dev',
        weight: 100,
        assetClass: 'equity',
      },
    ],
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
  return {
    hashRebalanceApplyToken: jest.fn(() => TOKEN_HASH),
    loadInvestorDefaults: jest.fn(async () =>
      withCalculatedProfileEvidence({
        result: {
          profile: {
            code: 'balanced',
            label: 'balanced',
          },
          // These workflow fixtures test tokens/persistence; suitability cases provide their own limits.
          constructionPolicy: { limits: { maxEquityPct: 100 } },
        },
      })
    ),
    getRequiredPortfolioBaseCurrencyFromDoc: jest.fn(() => 'EUR'),
    normalizeRiskProfileValue: jest.fn((value) => (value ? 'balanced' : null)),
    inferImportedRiskFromAllocation: jest.fn(() => 'balanced'),
    sanitizePortfolioInput: jest.fn(sanitizePortfolioInput),
    getPortfolioInputQualityIssue: jest.fn(() => null),
    enrichProposalHoldings: jest.fn(async () => parsed),
    getWholeShareAmountIssueHoldings: jest.fn(() => []),
    buildWholeShareAmountIssuePayload: jest.fn(() => ({
      error: 'WHOLE_SHARE_AMOUNT_ISSUE',
    })),
    getIncompleteEnrichedHoldings: jest.fn(() => []),
    deleteStalePortfolioAiSnapshots: jest.fn(async () => ({
      deletedCount: 0,
    })),
    ...overrides,
  };
}

function executableUniverseRows() {
  return [
    {
      i: 'IE00B3YLTY66',
      isin: 'IE00B3YLTY66',
      k: 'ETF_EQ',
      l: 'ACWI IMI',
      ac: 'equity',
      cat: 'EQ_ALL_WORLD_CORE',
      p: true,
    },
    {
      i: 'IE00B4L5Y983',
      isin: 'IE00B4L5Y983',
      k: 'ETF_EQ',
      l: 'World Dev',
      ac: 'equity',
      cat: 'EQ_DEV_WORLD_CORE',
      p: true,
    },
    {
      i: 'LU0290358497',
      isin: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
      cat: 'CASH_MMF_CORE',
      p: true,
    },
  ];
}

function balancedRebalanceUniverseRows() {
  return [
    {
      i: 'IE00B3YLTY66',
      isin: 'IE00B3YLTY66',
      k: 'ETF_EQ',
      l: 'ACWI IMI',
      ac: 'equity',
      cat: 'EQ_ALL_WORLD_CORE',
      p: true,
    },
    {
      i: 'IE00BKM4GZ66',
      isin: 'IE00BKM4GZ66',
      k: 'ETF_EQ',
      l: 'Emerging Markets',
      ac: 'equity',
      cat: 'EQ_EM_CORE',
      p: true,
    },
    {
      i: 'IE00BDBRDM35',
      isin: 'IE00BDBRDM35',
      k: 'ETF_BD',
      l: 'Short Gov Bond',
      ac: 'bond',
      cat: 'BD_GOV_SHORT_CORE',
      p: true,
    },
    {
      i: 'IE00B4L5Y983',
      isin: 'IE00B4L5Y983',
      k: 'ETF_BD',
      l: 'Corporate Bond',
      ac: 'bond',
      cat: 'BD_CORP_IG_OPT',
      p: true,
    },
    {
      i: 'LU0290358497',
      isin: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
      cat: 'CASH_MMF_CORE',
      p: true,
    },
  ];
}

function rebalanceValidationProposal(weightOverrides = {}) {
  const weights = {
    IE00B3YLTY66: 20,
    IE00BKM4GZ66: 20,
    IE00BDBRDM35: 20,
    IE00B4L5Y983: 20,
    LU0290358497: 20,
    ...weightOverrides,
  };
  return {
    summary_en: 'Review',
    strategy_en: 'Strategy',
    asset_allocation: {
      equities: Number(weights.IE00B3YLTY66 || 0) + Number(weights.IE00BKM4GZ66 || 0),
      bonds: Number(weights.IE00BDBRDM35 || 0) + Number(weights.IE00B4L5Y983 || 0),
      commodities: 0,
      cash: Number(weights.LU0290358497 || 0),
    },
    holdings: [
      {
        isin: 'IE00B3YLTY66',
        name: 'ACWI IMI',
        weight: weights.IE00B3YLTY66,
      },
      {
        isin: 'IE00BKM4GZ66',
        name: 'Emerging Markets',
        weight: weights.IE00BKM4GZ66,
      },
      {
        isin: 'IE00BDBRDM35',
        name: 'Short Gov Bond',
        weight: weights.IE00BDBRDM35,
      },
      {
        isin: 'IE00B4L5Y983',
        name: 'Corporate Bond',
        weight: weights.IE00B4L5Y983,
      },
      {
        isin: 'LU0290358497',
        name: 'Money Market',
        weight: weights.LU0290358497,
      },
    ],
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
}

function withRebalanceValidationAssetClasses(proposal) {
  const assetClassByIsin = {
    IE00B3YLTY66: 'equity',
    IE00BKM4GZ66: 'equity',
    IE00BDBRDM35: 'bond',
    IE00B4L5Y983: 'bond',
    LU0290358497: 'cash',
  };
  return {
    ...proposal,
    holdings: (Array.isArray(proposal?.holdings) ? proposal.holdings : []).map((holding) => ({
      ...holding,
      assetClass: assetClassByIsin[holding.isin] || holding.assetClass || null,
    })),
  };
}

function compactExecutableUniverseRows() {
  return [
    {
      i: 'IE00B3YLTY66',
      isin: 'IE00B3YLTY66',
      k: 'ETF_EQ',
      l: 'ACWI IMI',
      ac: 'equity',
      p: true,
    },
    {
      i: 'IE00B4L5Y983',
      isin: 'IE00B4L5Y983',
      k: 'ETF_EQ',
      l: 'World Dev',
      ac: 'equity',
      p: true,
    },
    {
      i: 'IE00BKM4GZ66',
      isin: 'IE00BKM4GZ66',
      k: 'ETF_EQ',
      l: 'Emerging Markets',
      ac: 'equity',
      p: true,
    },
    {
      i: 'IE00B6R52259',
      isin: 'IE00B6R52259',
      k: 'ETF_EQ',
      l: 'World ex-US',
      ac: 'equity',
      p: true,
    },
    {
      i: 'LU0290358497',
      isin: 'LU0290358497',
      k: 'ETF_MM',
      l: 'Money Market',
      ac: 'cash',
      p: true,
    },
  ];
}

function classificationExecutableUniverseRows() {
  return [
    {
      ...compactExecutableUniverseRows()[0],
      categoryId: 'EQ_ALL_WORLD_CORE',
      rank: 10,
      y: 'accumulating',
      qc: 'EUR',
      h: false,
      ht: null,
    },
    {
      ...compactExecutableUniverseRows()[1],
      categoryId: 'EQ_DEV_WORLD_CORE',
      rank: 20,
      y: 'accumulating',
      qc: 'CHF',
      h: true,
      ht: 'CHF',
    },
    { ...compactExecutableUniverseRows()[2], categoryId: 'EQ_EM_CORE', rank: 30, h: false },
    { ...compactExecutableUniverseRows()[3], categoryId: 'EQ_DEV_EXUS_OPT', rank: 40, h: false },
    { ...compactExecutableUniverseRows()[4], categoryId: 'CASH_MMF_CORE', rank: 10, h: false },
  ];
}

function createGuidedDoc(overrides = {}) {
  const portfolioInput = {
    objective: 'growth',
    horizonBucket: 'gt_7y',
    riskUsage: 'auto',
    amount: 1000,
    baseCurrency: 'EUR',
    risk: 'balanced',
    ...(overrides.portfolioInput || {}),
  };
  const totalAmount = Number(portfolioInput.amount);
  return {
    _id: 'portfolio-guided-1',
    userEmail: EMAIL,
    createdAt: new Date('2026-07-01T00:00:00.000Z'),
    updatedAt: new Date('2026-07-02T00:00:00.000Z'),
    portfolioMeta: {
      name: 'Guided portfolio',
    },
    result: {
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          weight: 100,
          priceCcy: 'EUR',
          categoryId: 'EQ_ALL_WORLD_CORE',
          assetClass: 'equity',
          calc: {
            targetBase: Number.isFinite(totalAmount) ? totalAmount : 1000,
          },
        },
      ],
    },
    ...overrides,
    portfolioInput,
  };
}

function createGuidedDb() {
  const state = {
    updateCalls: [],
    snapshotCalls: [],
  };
  return {
    state,

    collection(name) {
      if (name === 'macro_reports') {
        return {
          findOne: jest.fn(async () => ({
            macroInjection: {
              status: 'neutral',
            },
          })),
        };
      }

      if (name === 'universe_memberships') {
        return {
          find: jest.fn(() => ({
            toArray: jest.fn(async () => [
              {
                isin: 'IE00B3YLTY66',
                categoryId: 'EQ_ALL_WORLD_CORE',
              },
            ]),
          })),
        };
      }

      if (name === 'universe_sets') {
        return {
          findOne: jest.fn(async () => ({
            categories: [
              {
                id: 'EQ_ALL_WORLD_CORE',
                name: 'All World',
                assetClass: 'equity',
                role: 'core',
              },
              {
                id: 'EQ_DEV_WORLD_CORE',
                name: 'World Dev',
                assetClass: 'equity',
                role: 'core',
              },
              {
                id: 'CASH_MMF_CORE',
                name: 'Money Market',
                assetClass: 'cash',
                role: 'core',
              },
            ],
          })),
        };
      }

      if (name === 'portfolios') {
        return {
          updateOne: jest.fn(async (filter, update) => {
            state.updateCalls.push({
              filter,
              update,
            });
            return {
              matchedCount: 1,
              modifiedCount: 1,
            };
          }),
        };
      }

      throw new Error(`Unexpected collection ${name}`);
    },
  };
}

function createGuidedDependencies(overrides = {}) {
  const proposal = {
    summary_en: 'Review',
    strategy_en: 'Strategy',
    asset_allocation: {
      equities: 80,
      bonds: 0,
      commodities: 0,
      cash: 20,
    },
    holdings: [
      {
        isin: 'IE00B3YLTY66',
        symbol: 'ACWI',
        name: 'ACWI IMI',
        weight: 80,
      },
      {
        isin: 'LU0290358497',
        symbol: 'MMF',
        name: 'Money Market',
        weight: 20,
      },
    ],
    strengths: [],
    future_watchouts: [],
    warnings: [],
    error: null,
  };
  return {
    loadInvestorDefaults: jest.fn(async () =>
      withCalculatedProfileEvidence({
        result: {
          profile: {
            code: 'balanced',
            label: 'Bilanciato',
          },
          constructionPolicy: {
            limits: {
              maxSingleAssetPct: 50,
            },
          },
        },
      })
    ),
    loadUserContentLocale: jest.fn(async () => 'it'),
    getRequiredPortfolioBaseCurrencyFromDoc: jest.fn(() => 'EUR'),
    getRequiredHoldingPriceCurrency: jest.fn(() => 'EUR'),
    daysSinceDate: jest.fn(() => 10),
    hoursSinceDate: jest.fn(() => 48),
    normalizeRiskProfileValue: jest.fn(() => 'balanced'),
    sanitizePortfolioInput: jest.fn(sanitizePortfolioInput),
    toInvestorDefaultsForLLM: jest.fn((input) => input),
    isFxRelatedWeakness: jest.fn(() => false),
    isAiProviderError: jest.fn(() => false),
    isAiProviderTimeoutError: jest.fn(() => false),
    mergeE2ERequestContext: jest.fn(async (_context, fn) => fn()),
    getUniverseForLLM: jest.fn(async () => executableUniverseRows()),
    getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
      universe,
    })),
    getMinExecutableRowsForInput: jest.fn(() => 1),
    portfolioRebalancePrompt: jest.fn(() => 'rebalance prompt'),
    generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
      proposal,
      enrichedProposal: proposal,
      wholeShareIssues: [],
      retryUsed: false,
    })),
    enrichProposalHoldings: jest.fn(async (input) => input),
    getWholeShareAmountIssueHoldings: jest.fn(() => []),
    buildWholeShareAmountIssuePayload: jest.fn(() => ({
      error: 'WHOLE_SHARE_AMOUNT_ISSUE',
    })),
    getIncompleteEnrichedHoldings: jest.fn(() => []),
    buildPortfolioAiFingerprint: jest.fn(() => 'fingerprint'),
    findFreshAiSnapshot: jest.fn(async () => null),
    getAdaptationAiUsageStatus: jest.fn(async () => ({
      isAvailable: true,
      used: 0,
      limit: 2,
      remaining: 2,
      nextAvailableAt: null,
      daysRemaining: 0,
    })),
    serializeAiSnapshotMeta: jest.fn(() => ({
      source: 'generated',
    })),
    withAiSnapshotMeta: jest.fn((value, meta) => ({ ...value, aiSnapshot: meta })),
    createRebalanceApplyTokenPayload: jest.fn(() => ({
      applyToken: TOKEN,
      applyTokenHash: TOKEN_HASH,
      applyTokenExpiresAt: new Date(Date.now() + 60_000),
    })),
    saveAiSnapshot: jest.fn(async () => ({
      _id: 'snapshot-1',
    })),
    resolvePortfolioAssetMap: jest.fn(
      async () =>
        new Map([
          [
            'IE00B3YLTY66',
            {
              symbol: 'ACWI',
              name: 'ACWI IMI',
              categoryId: 'EQ_ALL_WORLD_CORE',
              assetClass: 'equity',
            },
          ],
        ])
    ),
    resolveClassicUniverseMembershipFilter: jest.fn(async () => ({})),
    getFxRate: jest.fn(async () => 1),
    universeSetId: 'universe_set_default_v1',
    universeTaxonomyId: 'universe_taxonomy_v2_1',
    guidedAdaptAiTimeoutMs: 1000,
    rebalanceAiTimeoutMs: 1000,
    ...overrides,
  };
}

async function applyDraft({ db, doc, applyToken = TOKEN, dependencies = createDependencies() }) {
  // Prepare a newly issued fixture draft. Legacy/stale tests supply their own
  // aiReallocationContext (including null) so this helper cannot refresh it.
  const draft = doc.rebalanceDraft;
  if (draft && !Object.prototype.hasOwnProperty.call(draft, 'aiReallocationContext')) {
    const profileFixture = await dependencies.loadInvestorDefaults.getMockImplementation()(db, EMAIL);
    draft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults: profileFixture,
      portfolioInput: doc.portfolioInput,
    });
  }
  return applyRebalanceDraft({
    db,
    emailNorm: EMAIL,
    doc,
    applyToken,
    traceId: TRACE_ID,
    startedAtMs: Date.now(),
    logger: null,
    ...dependencies,
  });
}

describe('buildDirectAdaptationProposal', () => {
  test('returns the complete proposal schema required by apply validation', () => {
    const proposal = buildDirectAdaptationProposal({
      contentLocale: 'it',
      assetAllocation: {
        equities: 60,
        bonds: 40,
        commodities: 0,
        cash: 0,
      },
      rows: [
        {
          isin: 'IE00B3YLTY66',
          name: 'Global equity',
          amountBase: 600,
          assetClass: 'equity',
        },
        {
          isin: 'IE00B14X4S71',
          name: 'Short bond',
          amountBase: 400,
          assetClass: 'bonds',
        },
      ],
    });
    expect(proposal).toEqual(
      expect.objectContaining({
        manual_changes_pending_review: true,
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      })
    );
    expect(proposal.holdings).toEqual([
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        weight: 60,
      }),
      expect.objectContaining({
        isin: 'IE00B14X4S71',
        weight: 40,
      }),
    ]);
  });
  test('replaces the existing portfolio explanation after direct instrument edits', () => {
    const proposal = buildDirectAdaptationProposal({
      contentLocale: 'it',
      previousSummary: 'Sintesi originaria.',
      previousStrategy: 'Motivazione originaria del portafoglio.',
      rows: [
        {
          isin: 'IE00B3YLTY66',
          name: 'Global equity',
          amountBase: 1000,
          assetClass: 'equity',
        },
      ],
    });
    expect(proposal.summary_en).toBe(
      'La composizione mostrata riflette le modifiche dirette applicate a strumenti e importi.'
    );
    expect(proposal.strategy_en).toContain('Hai modificato direttamente strumenti o importi.');
    expect(proposal.strategy_en).not.toContain('Motivazione originaria');
    expect(proposal.manual_changes_pending_review).toBe(true);
  });
  test('uses deterministic English narrative after direct instrument edits', () => {
    const proposal = buildDirectAdaptationProposal({
      contentLocale: 'en',
      previousSummary: 'Original summary.',
      previousStrategy: 'Original rationale.',
      rows: [
        {
          isin: 'IE00B3YLTY66',
          name: 'Global equity',
          amountBase: 1000,
          assetClass: 'equity',
        },
      ],
    });
    expect(proposal.summary_en).toBe(
      'The displayed composition reflects the direct changes applied to instruments and amounts.'
    );
    expect(proposal.strategy_en).toContain('You directly changed instruments or amounts.');
    expect(proposal.strategy_en).not.toContain('Original rationale');
  });
  test('derives precise weights from direct amounts without redistributing the requested budgets', () => {
    const proposal = buildDirectAdaptationProposal({
      contentLocale: 'en',
      assetAllocation: {
        equities: 45,
        bonds: 36,
        commodities: 0,
        cash: 18,
      },
      rows: [
        {
          isin: 'US1912161007',
          name: 'Coca-Cola',
          amountBase: 1000,
          assetClass: 'equity',
        },
        {
          isin: 'IE00B14X4S71',
          name: 'Short bond',
          amountBase: 800,
          assetClass: 'bonds',
        },
        {
          isin: 'LU0290358497',
          name: 'Cash',
          amountBase: 400,
          assetClass: 'cash',
        },
      ],
    });
    expect(
      proposal.holdings.map(({ isin, weight }) => ({
        isin,
        weight,
      }))
    ).toEqual([
      {
        isin: 'US1912161007',
        weight: 45.45454545,
      },
      {
        isin: 'IE00B14X4S71',
        weight: 36.36363636,
      },
      {
        isin: 'LU0290358497',
        weight: 18.18181818,
      },
    ]);
    expect(proposal.holdings.map(({ amountBase }) => amountBase)).toEqual([1000, 800, 400]);
    expect(proposal.asset_allocation).toEqual({
      equities: 45.45454545,
      bonds: 36.36363636,
      commodities: 0,
      cash: 18.18181818,
    });
  });
  test('keeps a taxonomy crypto ETC in the technical commodities allocation', () => {
    const proposal = buildDirectAdaptationProposal({
      contentLocale: 'en',
      rows: [
        {
          isin: 'CRYPTO_ETP',
          name: 'Bitcoin ETP',
          amountBase: 5,
          assetClass: 'alternatives',
          categoryId: 'ALT_CRYPTO_ETP_SAT',
        },
        {
          isin: 'IE00B14X4S71',
          name: 'Short bond',
          amountBase: 95,
          assetClass: 'bonds',
        },
      ],
    });
    expect(proposal.asset_allocation).toEqual({
      equities: 0,
      bonds: 95,
      commodities: 5,
      cash: 0,
    });
  });
});
describe('certificate draft execution through the apply route', () => {
  let auditRoot;
  let previousAuditDir;
  let previousAuditExports;

  beforeEach(() => {
    auditRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'aihat-certificate-apply-'));
    previousAuditDir = process.env.PORTFOLIO_AUDIT_DIR;
    previousAuditExports = process.env.PORTFOLIO_AUDIT_EXPORTS;
    process.env.PORTFOLIO_AUDIT_DIR = auditRoot;
    process.env.PORTFOLIO_AUDIT_EXPORTS = 'true';
  });

  afterEach(() => {
    if (previousAuditDir === undefined) delete process.env.PORTFOLIO_AUDIT_DIR;
    else process.env.PORTFOLIO_AUDIT_DIR = previousAuditDir;
    if (previousAuditExports === undefined) delete process.env.PORTFOLIO_AUDIT_EXPORTS;
    else process.env.PORTFOLIO_AUDIT_EXPORTS = previousAuditExports;
    fs.rmSync(auditRoot, { recursive: true, force: true });
  });

  function readAudit(name) {
    const dates = fs.readdirSync(auditRoot);
    expect(dates).toHaveLength(1);
    const dated = path.join(auditRoot, dates[0]);
    const cases = fs.readdirSync(dated);
    expect(cases).toHaveLength(1);
    return JSON.parse(fs.readFileSync(path.join(dated, cases[0], name), 'utf8'));
  }

  function setup(source, assetClass = 'structured_products') {
    const doc = createDoc();
    doc._id = new ObjectId();
    doc.rebalanceDraft.source = source;
    doc.rebalanceDraft.mode = source === 'adaptation' ? 'adaptation' : 'review';
    doc.result.holdings = [
      { isin: 'US86311R3012', assetClass, productType: 'certificate', weight: 40 },
      { isin: 'IE00B4L5Y983', assetClass: 'equity', weight: 60 },
    ];
    const db = createDb(doc);
    const dependencies = createDependencies({
      hashRebalanceApplyToken: jest.fn((token) => (token === TOKEN ? TOKEN_HASH : 'invalid-hash')),
    });
    const app = express();
    app.use(express.json());
    app.locals.db = db;
    // Route, document selection, apply service, guard and proposal validator are real.
    // Authentication, storage and market data are isolated unit-test boundaries.
    app.use(
      createPortfolioRebalanceRouter({
        requireInternalJwt: (_req, _res, next) => next(),
        normalizeEmail: () => EMAIL,
        getPortfolioSelectionFromRequest: (req) => ({ portfolioId: req.body.portfolioId }),
        handleApiError: (res, error) => res.status(500).json({ error: error.message }),
        logger: { info: jest.fn(), error: jest.fn() },
        findRequestedPortfolio,
        applyRebalanceDraft,
        ...dependencies,
      })
    );
    return { app, doc, db, dependencies };
  }

  test.each([
    ['rebalance', 'structured_products'],
    ['ai_snapshot', 'structured_products'],
    ['adaptation', 'structured_products'],
    [undefined, 'structured_products'],
    [undefined, 'equity'],
    ['legacy_unknown', 'equity'],
  ])('rejects a previously issued %s token with saved class %s before pricing or writes', async (source, assetClass) => {
    const { app, doc, db, dependencies } = setup(source, assetClass);
    const savedResult = JSON.parse(JSON.stringify(doc.result));
    const response = await request(app)
      .post('/rebalance/apply')
      .send({
        portfolioId: String(doc._id),
        applyToken: TOKEN,
        // Request fields cannot turn a saved AI draft into a manual direct instruction.
        source: 'adaptation_direct',
      });

    expect(response.status).toBe(422);
    expect(response.body).toMatchObject({
      error: 'STRUCTURED_PRODUCT_DETAILS_REQUIRED',
      structuredProductsGuard: {
        active: true,
        incompleteHoldings: [
          { isin: 'US86311R3012', missingFields: ['issuer', 'maturity', 'payoff', 'barrier', 'exit_conditions'] },
        ],
      },
    });
    expect(dependencies.hashRebalanceApplyToken).toHaveBeenCalledWith(TOKEN);
    expect(dependencies.loadInvestorDefaults).not.toHaveBeenCalled();
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
    expect(db.state.portfolio.result).toEqual(savedResult);
    expect(readAudit('validation.json')).toMatchObject({ valid: false, reason: 'STRUCTURED_PRODUCT_DETAILS_REQUIRED' });
    expect(readAudit('status.json')).toMatchObject({ status: 'rejected', httpStatus: 422, aiCallCount: 0 });
    expect(readAudit('persisted-portfolio.json').result).toEqual(savedResult);
  });

  test('authenticates a stored token before disclosing certificate details', async () => {
    const { app, doc, db, dependencies } = setup('adaptation');
    const response = await request(app)
      .post('/rebalance/apply')
      .send({ portfolioId: String(doc._id), applyToken: 'wrong-token' });
    expect(response.status).toBe(403);
    expect(response.body.structuredProductsGuard).toBeUndefined();
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });

  test('preserves the explicit manual direct-adaptation contract', async () => {
    const { app, doc, db, dependencies } = setup('adaptation_direct');
    const response = await request(app)
      .post('/rebalance/apply')
      .send({ portfolioId: String(doc._id), applyToken: TOKEN });
    expect(response.status).toBe(200);
    expect(dependencies.enrichProposalHoldings).toHaveBeenCalledTimes(1);
    expect(db.state.updateCalls).toHaveLength(1);
    expect(db.state.portfolio.rebalanceDraft).toBeUndefined();
    expect(readAudit('status.json')).toMatchObject({ status: 'applied', httpStatus: 200 });
  });

  test('allows an AI draft when the saved certificate terms satisfy the existing guard', async () => {
    const { app, doc, db, dependencies } = setup('adaptation');
    Object.assign(db.state.portfolio.result.holdings[0], {
      issuer: 'Unit fixture issuer',
      maturityDate: '2030-01-01',
      payoffDescription: 'Unit fixture payoff',
      barrierConditions: 'Unit fixture barrier terms',
      redemptionTerms: 'Unit fixture redemption terms',
    });
    db.state.portfolio.rebalanceDraft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults: await dependencies.loadInvestorDefaults.getMockImplementation()(db, EMAIL),
      portfolioInput: doc.portfolioInput,
    });
    const response = await request(app)
      .post('/rebalance/apply')
      .send({ portfolioId: String(doc._id), applyToken: TOKEN });
    expect(response.status).toBe(200);
    expect(dependencies.enrichProposalHoldings).toHaveBeenCalledTimes(1);
    expect(db.state.updateCalls).toHaveLength(1);
  });
});

describe('applyRebalanceDraft atomic update', () => {
  test('persists all-equity risk usage only after the protected draft is applied', async () => {
    const doc = createDoc();
    doc.portfolioInput = {
      amount: 1000,
      baseCurrency: 'EUR',
      objective: 'long_term_growth',
      horizonBucket: 'gt_7y',
      riskUsage: 'profile_consistent',
    };
    doc.rebalanceDraft.portfolioInputOverride = {
      riskUsage: 'all_equity',
    };
    const db = createDb(doc);
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 100,
              },
            },
          },
        })
      ),
      normalizeRiskProfileValue: jest.fn((value) => (value ? 'aggressive' : null)),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(200);
    expect(db.state.updateCalls[0].update.$set.portfolioInput).toEqual(
      expect.objectContaining({
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'all_equity',
      })
    );
  });
  test('valid apply succeeds and uses draft token/expiry in the update filter', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const dependencies = createDependencies();
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      traceId: TRACE_ID,
      mode: 'rebalance',
      result: {
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'IE00B4L5Y983', name: 'World Dev', weight: 100, assetClass: 'equity' }],
        error: null,
        narrativeFacts: {
          version: 'rebalance_narrative_facts_v4',
          profile: { available: true, code: 'balanced' },
          allocation: { target: { equities: 100, bonds: 0, commodities: 0, cash: 0 } },
        },
      },
    });
    expect(result.body.result.summary_en).toContain('100% azioni');
    expect(result.body.result.strategy_en).not.toMatch(/Profilo investitore registrato|^Strategy$/);
    expect(db.state.portfolio.result).toEqual(result.body.result);
    expect(db.state.updateCalls).toHaveLength(1);
    expect(db.state.updateCalls[0].filter).toEqual(
      expect.objectContaining({
        _id: doc._id,
        userEmail: EMAIL,
        'rebalanceDraft.tokenHash': TOKEN_HASH,
        'rebalanceDraft.expiresAt': {
          $gt: expect.any(Date),
        },
      })
    );
    expect(db.state.portfolio.portfolioInput).toEqual({
      objective: 'growth',
      horizonBucket: '3_7y',
      riskUsage: 'auto',
      amount: 1000,
      periodicFrequency: 'monthly',
      periodicAmount: 100,
      baseCurrency: 'EUR',
      currencyHedge: 'bonds_only',
      geos: ['global'],
      allocation: {
        equities: 60,
        bonds: 35,
        commodities: 5,
        cash: 0,
      },
      note: 'Preferenza salvata',
      risk: 'balanced',
    });
    expect(dependencies.deleteStalePortfolioAiSnapshots).toHaveBeenCalledTimes(1);
  });
  test('persists a compact adaptation history without turning the note into a permanent preference', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation';
    doc.rebalanceDraft.adjustmentRequest = {
      objectives: ['less_concentration'],
      preferenceTags: ['defense_aerospace'],
      note: 'Riduci le sovrapposizioni mantenendo il tema come satellite.',
      isinConstraints: [{ action: 'keep', isin: 'IE00B4L5Y983' }],
    };
    const db = createDb(doc);

    const result = await applyDraft({ db, doc });

    expect(result.status).toBe(200);
    expect(db.state.portfolio.portfolioMeta.lastAdaptation).toEqual(
      expect.objectContaining({
        appliedAt: expect.any(Date),
        objectives: ['less_concentration'],
        preferenceTags: ['defense_aerospace'],
        note: 'Riduci le sovrapposizioni mantenendo il tema come satellite.',
        isinConstraints: [{ action: 'keep', isin: 'IE00B4L5Y983' }],
      })
    );
    expect(db.state.portfolio.portfolioMeta.adaptationHistory).toHaveLength(1);
    expect(db.state.portfolio.portfolioInput.note).toBe('Preferenza salvata');
  });
  test('direct apply persists the exact user allocation without construction or profile caps', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation_direct';
    const db = createDb(doc);
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'balanced',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 60,
                maxSingleAssetPct: 20,
                maxCommoditiesPct: 8,
                minLiquidityPct: 5,
              },
            },
          },
        })
      ),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(200);
    expect(db.state.portfolio.result).toEqual(
      expect.objectContaining({
        asset_allocation: {
          equities: 100,
          bonds: 0,
          commodities: 0,
          cash: 0,
        },
        holdings: [
          expect.objectContaining({
            isin: 'IE00B4L5Y983',
            weight: 100,
          }),
        ],
      })
    );
  });
  test('refreshes direct draft pricing without losing the exact user amount or changing the saved preview', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation_direct';
    Object.assign(doc.rebalanceDraft.proposal.holdings[0], {
      amountBase: 999.99,
      assetClass: 'equity',
      categoryId: 'EQ_ALL_WORLD_CORE',
      symbol: 'STALE.QUOTE',
      m: { px: 1, ccy: 'EUR' },
      calc: { targetBase: 999.99, baseCcy: 'EUR', priceCcy: 'EUR', fxRate: 2, qty: 1999 },
    });
    const previewBefore = JSON.parse(JSON.stringify(doc.rebalanceDraft.proposal));
    const resolvePortfolioAssetMap = jest.fn(
      async () =>
        new Map([
          [
            'IE00B4L5Y983',
            {
              symbol: 'CURRENT.QUOTE',
              price: 20,
              currency: 'EUR',
              assetClass: 'equity',
              categoryId: 'EQ_ALL_WORLD_CORE',
            },
          ],
        ])
    );
    const getFxRate = jest.fn(async () => ({ rate: 1, pair: 'EUREUR', asOf: '2026-09-20' }));
    const db = createDb(doc);
    const dependencies = createDependencies({
      enrichProposalHoldings: jest.fn((value, options) =>
        proposalExecution.enrichProposalHoldings(value, {
          ...options,
          resolvePortfolioAssetMap,
          getFxRate,
        })
      ),
      getWholeShareAmountIssueHoldings: proposalExecution.getWholeShareAmountIssueHoldings,
      getIncompleteEnrichedHoldings: proposalExecution.getIncompleteEnrichedHoldings,
    });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(200);
    expect(resolvePortfolioAssetMap).toHaveBeenCalledTimes(1);
    expect(getFxRate).toHaveBeenCalledTimes(1);
    expect(result.body.result.holdings[0]).toMatchObject({
      symbol: 'CURRENT.QUOTE',
      weight: 100,
      amountBase: 999.99,
      qty: 49,
      calc: { targetBase: 999.99, fxRate: 1, price: 20 },
    });
    expect(doc.rebalanceDraft.proposal).toEqual(previewBefore);
    expect(db.state.portfolio.result).toEqual(result.body.result);
  });
  test('does not misclassify unexpected enrichment failures as unavailable FX', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const error = new Error('Unexpected malformed resolver response');
    const dependencies = createDependencies({
      enrichProposalHoldings: jest.fn(async () => {
        throw error;
      }),
    });

    await expect(applyDraft({ db, doc, dependencies })).rejects.toBe(error);
    expect(db.state.updateCalls).toHaveLength(0);
    expect(db.state.portfolio.result).toEqual(doc.result);
  });
  test('invalid token fails before updating the portfolio', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const dependencies = createDependencies({
      hashRebalanceApplyToken: jest.fn(() => 'wrong-token-hash'),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(403);
    expect(result.body).toEqual({
      error: 'Invalid apply token.',
      traceId: TRACE_ID,
    });
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('expired draft fails and clears the stale draft', async () => {
    const doc = createDoc({
      expiresAt: new Date(Date.now() - 60_000),
    });
    const db = createDb(doc);
    const result = await applyDraft({
      db,
      doc,
    });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({
      error: 'Rebalance suggestion expired. Generate a new one.',
      traceId: TRACE_ID,
    });
    expect(db.state.updateCalls).toHaveLength(1);
    expect(db.state.updateCalls[0].filter).toEqual(
      expect.objectContaining({
        _id: doc._id,
        userEmail: EMAIL,
        'rebalanceDraft.tokenHash': TOKEN_HASH,
        'rebalanceDraft.expiresAt': {
          $lte: expect.any(Date),
        },
      })
    );
    expect(db.state.portfolio.rebalanceDraft).toBeUndefined();
  });
  test('expired draft cleanup does not remove a newer draft', async () => {
    const doc = createDoc({
      expiresAt: new Date(Date.now() - 60_000),
    });
    const db = createDb(doc);
    const freshDraft = {
      tokenHash: 'fresh-token-hash',
      expiresAt: new Date(Date.now() + 60_000),
      proposal: {
        asset_allocation: {
          equity: 80,
          bonds: 20,
        },
        holdings: [
          {
            isin: 'IE00B4L5Y983',
            weight: 80,
          },
        ],
      },
    };
    db.state.portfolio.rebalanceDraft = freshDraft;
    const result = await applyDraft({
      db,
      doc,
    });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({
      error: 'Rebalance suggestion expired. Generate a new one.',
      traceId: TRACE_ID,
    });
    expect(db.state.updateCalls).toHaveLength(1);
    expect(db.state.updateCalls[0].filter).toEqual(
      expect.objectContaining({
        _id: doc._id,
        userEmail: EMAIL,
        'rebalanceDraft.tokenHash': TOKEN_HASH,
        'rebalanceDraft.expiresAt': {
          $lte: expect.any(Date),
        },
      })
    );
    expect(db.state.portfolio.rebalanceDraft).toBe(freshDraft);
  });
  test('double-submit with the same token succeeds once and then returns 409', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const dependencies = createDependencies();
    const first = await applyDraft({
      db,
      doc,
      dependencies,
    });
    const second = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
    expect(second.body).toEqual({
      error: 'Rebalance draft already applied, expired, or no longer valid.',
      traceId: TRACE_ID,
    });
    expect(db.state.updateCalls).toHaveLength(2);
    expect(db.state.portfolio.rebalanceDraft).toBeUndefined();
    expect(dependencies.deleteStalePortfolioAiSnapshots).toHaveBeenCalledTimes(1);
  });
  test('uses draft candidate caps instead of a removed uniform max single asset limit', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation';
    doc.rebalanceDraft.adjustmentRequest = {
      isinConstraints: [
        {
          action: 'keep',
          isin: 'IE00B3YLTY66',
        },
      ],
    };
    doc.rebalanceDraft.validationUniverse = {
      candidates: [
        { i: 'IE00B3YLTY66', k: 'ETF_EQ', ac: 'equity', cap: 20 },
        { i: 'IE00BKM4GZ66', k: 'ETF_EQ', ac: 'equity', cap: 20 },
        { i: 'IE00BDBRDM35', k: 'ETF_BD', ac: 'bonds', cap: 20 },
        { i: 'IE00B4L5Y983', k: 'ETF_BD', ac: 'bonds', cap: 20 },
        { i: 'LU0290358497', k: 'ETF_MM', ac: 'cash', cap: 20 },
      ],
      aggregateBudgets: {},
      architecture: 'none',
      architectureRequirements: [],
      architectureFeasible: true,
    };
    const db = createDb(doc);
    const invalidProposal = withRebalanceValidationAssetClasses(
      rebalanceValidationProposal({
        IE00B3YLTY66: 25,
        IE00BKM4GZ66: 15,
        IE00BDBRDM35: 20,
        IE00B4L5Y983: 20,
        LU0290358497: 20,
      })
    );
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'balanced',
            },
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
      enrichProposalHoldings: jest.fn(async () => invalidProposal),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        traceId: TRACE_ID,
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
      })
    );
    expect(result.body.details).toEqual(
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        weight: 25,
        cap: 20,
      })
    );
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('rejects a rebalance draft before apply when max equity is exceeded', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const invalidProposal = withRebalanceValidationAssetClasses(rebalanceValidationProposal());
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'balanced',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 30,
                maxCommoditiesPct: 10,
                minLiquidityPct: 5,
                maxSingleAssetPct: 20,
              },
            },
          },
        })
      ),
      enrichProposalHoldings: jest.fn(async () => invalidProposal),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
      })
    );
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('rejects an adaptation draft that increases equity without a growth request', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.adaptationMaxEquityPct = 30;
    const db = createDb(doc);
    const invalidProposal = withRebalanceValidationAssetClasses(rebalanceValidationProposal());
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'balanced',
            },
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
      enrichProposalHoldings: jest.fn(async () => invalidProposal),
    });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED',
        details: expect.objectContaining({ equities: 40, maxEquityPct: 30 }),
      })
    );
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('rechecks the baseline equity ceiling before applying a standard rebalance draft', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.baselineMaxEquityPct = 30;
    const db = createDb(doc);
    const invalidProposal = withRebalanceValidationAssetClasses(rebalanceValidationProposal());
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: { code: 'balanced', label: 'balanced' },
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
      enrichProposalHoldings: jest.fn(async () => invalidProposal),
    });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_BASELINE_EQUITY_INCREASE_EXCEEDED',
        details: expect.objectContaining({ equities: 40, maxEquityPct: 30 }),
      })
    );
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test.each([undefined, null, NaN])(
    'rejects legacy standard drafts without a profile limit or baseline ceiling (%p)',
    async (ceiling) => {
      const doc = createDoc();
      doc.rebalanceDraft.baselineMaxEquityPct = ceiling;
      const db = createDb(doc);
      const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });

      const result = await applyDraft({ db, doc, dependencies });

      expect(result.status).toBe(409);
      expect(result.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
      expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
      expect(db.state.updateCalls).toHaveLength(0);
    }
  );
  test.each([0, 30])('rejects an AI draft without a profile despite a baseline ceiling of %p', async (ceiling) => {
    const doc = createDoc();
    doc.rebalanceDraft.baselineMaxEquityPct = ceiling;
    const db = createDb(doc);
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(409);
    expect(result.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test.each([
    ['adaptation', 409, 0],
    ['adaptation_direct', 200, 1],
  ])('distinguishes AI from manual %s without a profile', async (source, expectedStatus, expectedUpdates) => {
    const doc = createDoc();
    doc.rebalanceDraft.source = source;
    const db = createDb(doc);
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(expectedStatus);
    expect(db.state.updateCalls).toHaveLength(expectedUpdates);
  });
  test('requires a profile even for a trusted all-equity AI draft', async () => {
    const doc = createDoc();
    doc.portfolioInput.riskUsage = 'all_equity';
    doc.portfolioInput.constructionOverride = {
      version: 1,
      type: 'user_directed_all_equity',
      source: 'import',
      acknowledgedAt: '2026-09-22T12:00:00.000Z',
    };
    const db = createDb(doc);
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(409);
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('does not exempt a legacy draft merely because inactive all-equity metadata remains', async () => {
    const doc = createDoc();
    doc.portfolioInput.riskUsage = 'auto';
    doc.portfolioInput.constructionOverride = {
      version: 1,
      type: 'user_directed_all_equity',
      source: 'import',
      acknowledgedAt: '2026-09-22T12:00:00.000Z',
    };
    const db = createDb(doc);
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });

    const result = await applyDraft({ db, doc, dependencies });

    expect(result.status).toBe(409);
    expect(result.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('rejects a rebalance draft before apply when asset allocation is incoherent', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const invalidProposal = withRebalanceValidationAssetClasses({
      ...rebalanceValidationProposal(),
      asset_allocation: {
        equities: 50,
        bonds: 30,
        commodities: 0,
        cash: 20,
      },
    });
    const dependencies = createDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'balanced',
            },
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
      enrichProposalHoldings: jest.fn(async () => invalidProposal),
    });
    const result = await applyDraft({
      db,
      doc,
      dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
      })
    );
    expect(db.state.updateCalls).toHaveLength(0);
  });
});
describe('buildGuidedRebalanceSuggestion construction universe shaper', () => {
  test.each(['it', 'en'])('localizes the initial diagnosis and its cache identity in %s', async (locale) => {
    const doc = createGuidedDoc();
    const dependencies = createGuidedDependencies({ loadUserContentLocale: jest.fn(async () => locale) });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db: createGuidedDb(),
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.diagnostics.locale).toBe(locale);
    expect(result.body.diagnostics.summary).toContain(
      locale === 'en' ? 'The portfolio contains a single position.' : 'Il portafoglio contiene una sola posizione.'
    );
    expect(dependencies.buildPortfolioAiFingerprint).toHaveBeenCalledWith(
      doc,
      expect.objectContaining({ contentLocale: locale })
    );
  });
  test.each([null, '', ' \t '])(
    'uses the saved amount fallback when amountBase is %j before building the rebalance',
    async (amountBase) => {
      const doc = createGuidedDoc();
      doc.result.holdings[0].amountBase = amountBase;
      doc.result.holdings[0].amount = 1000;
      const db = createGuidedDb();
      const dependencies = createGuidedDependencies();
      const result = await buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc,
        adjustmentRequest: null,
        isAdaptationRequest: false,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        ...dependencies,
      });

      expect(result.status).toBe(200);
      expect(dependencies.resolvePortfolioAssetMap).toHaveBeenCalledWith(
        ['IE00B3YLTY66'],
        expect.objectContaining({
          holdings: [expect.objectContaining({ isin: 'IE00B3YLTY66', amountBase: 1000 })],
        })
      );
      expect(doc.result.holdings[0].amountBase).toBe(amountBase);
    }
  );

  test('rejects a saved explicit zero inconsistent with its weight without calling AI', async () => {
    const doc = createGuidedDoc();
    doc.result.holdings[0].amountBase = 0;
    doc.result.holdings[0].amount = 1000;
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies();
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    });

    expect(result).toMatchObject({ status: 422, body: { error: 'PORTFOLIO_WEIGHT_AMOUNT_MISMATCH' } });
    expect(dependencies.resolvePortfolioAssetMap).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });

  test('carries the protected all-equity mode through prompt validation and draft persistence', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 100000,
        baseCurrency: 'EUR',
        objective: 'long_term_growth',
        horizonBucket: 'gt_7y',
        riskUsage: 'profile_consistent',
      },
    });
    const db = createGuidedDb();
    const allEquityProposal = {
      summary_en: 'All equity',
      strategy_en: 'Diversified equity strategy',
      asset_allocation: {
        equities: 100,
        bonds: 0,
        commodities: 0,
        cash: 0,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          weight: 50,
        },
        {
          isin: 'IE00B4L5Y983',
          name: 'World Dev',
          weight: 50,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 50,
              },
            },
          },
        })
      ),
      normalizeRiskProfileValue: jest.fn(() => 'aggressive'),
      shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
        promptUniverse,
        review: {
          applied: false,
          mode: 'enabled',
          flow: 'rebalance_adapt',
        },
      })),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async ({ normalizeProposal }) => {
        normalizeProposal(allEquityProposal);
        return {
          proposal: allEquityProposal,
          enrichedProposal: allEquityProposal,
          wholeShareIssues: [],
          retryUsed: false,
        };
      }),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: normalizeAdjustmentRequest({
        objectives: ['all_equity'],
      }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          riskUsage: 'all_equity',
        }),
      })
    );
    expect(dependencies.portfolioRebalancePrompt.mock.calls[0][0].rebalanceContext).not.toHaveProperty(
      'adaptationMaxEquityPct'
    );
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.portfolioInputOverride).toEqual({
      riskUsage: 'all_equity',
    });
  });
  test('rejects an incompatible all-equity adaptation before loading the candidate universe or calling AI', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 100000,
        baseCurrency: 'EUR',
        objective: 'long_term_growth',
        horizonBucket: '3_7y',
        riskUsage: 'profile_consistent',
      },
    });
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxCommoditiesPct: 15,
                minLiquidityPct: 0,
                maxSingleAssetPct: 50,
              },
            },
          },
        })
      ),
      normalizeRiskProfileValue: jest.fn(() => 'aggressive'),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: normalizeAdjustmentRequest({
        objectives: ['all_equity'],
      }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result).toEqual({
      status: 422,
      body: expect.objectContaining({
        traceId: TRACE_ID,
        error: 'PORTFOLIO_ALL_EQUITY_HORIZON_INCOMPATIBLE',
        code: 'PORTFOLIO_ALL_EQUITY_HORIZON_INCOMPATIBLE',
      }),
    });
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
  });
  test('uses enabled for both shaping and fingerprinting when the policy env is absent', async () => {
    const previousMode = process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
    delete process.env.PORTFOLIO_EQUITY_ARCHITECTURE_POLICY_MODE;
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse,
      review: {
        applied: false,
        mode: 'enabled',
        flow: 'rebalance_suggest',
      },
    }));
    const buildPortfolioAiFingerprint = jest.fn(() => 'fingerprint');
    const dependencies = createGuidedDependencies({
      portfolioEquityArchitecturePolicyMode: undefined,
      shapePromptUniverseForPortfolioConstruction,
      buildPortfolioAiFingerprint,
    });

    try {
      const result = await buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc,
        adjustmentRequest: null,
        isAdaptationRequest: false,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        logger: null,
        ...dependencies,
      });
      expect(result.status).toBe(200);
      expect(shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'enabled',
        })
      );
      expect(buildPortfolioAiFingerprint).toHaveBeenCalledWith(
        doc,
        expect.objectContaining({
          flow: 'rebalance_suggest',
          policyMode: 'enabled',
          constructionPolicy: expect.objectContaining({
            limits: expect.any(Object),
          }),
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
  test('passes the saved portfolioInput through to the rebalance prompt', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        risk: 'aggressive',
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        horizonYears: 5,
        riskUsage: 'profile_consistent',
        periodicFrequency: 'monthly',
        periodicAmount: 250,
        currencyHedge: 'bonds_only',
        geos: ['global'],
        allocation: {
          equities: 60,
          bonds: 35,
          commodities: 5,
          cash: 0,
        },
        note: 'Preferenza rebalance',
      },
    });
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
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
      normalizeRiskProfileValue: jest.fn(() => 'aggressive'),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        portfolioInput: expect.objectContaining({
          objective: 'moderate_growth',
          horizonBucket: '3_7y',
          riskUsage: 'profile_consistent',
          risk: 'aggressive',
          periodicFrequency: 'monthly',
          periodicAmount: 250,
          currencyHedge: 'bonds_only',
          geos: ['global'],
          allocation: {
            equities: 60,
            bonds: 35,
            commodities: 5,
            cash: 0,
          },
          note: 'Preferenza rebalance',
          amount: 10000,
          baseCurrency: 'EUR',
        }),
      })
    );
    expect(dependencies.portfolioRebalancePrompt.mock.calls[0][0].portfolioInput).not.toHaveProperty('horizonYears');
  });
  test('keeps the rebalance prompt universe unchanged when the runtime mode is disabled', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      portfolioEquityArchitecturePolicyMode: 'disabled',
      shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
        promptUniverse,
        review: {
          applied: false,
          mode: 'disabled',
          flow: 'rebalance_suggest',
          reason: 'MODE_DISABLED',
          beforeCount: promptUniverse.length,
          afterCount: promptUniverse.length,
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'rebalance_suggest',
        mode: 'disabled',
        existingHoldings: expect.arrayContaining([
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
          }),
        ]),
      })
    );
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        universe: expect.arrayContaining([
          expect.objectContaining({
            i: 'IE00B3YLTY66',
          }),
          expect.objectContaining({
            i: 'IE00B4L5Y983',
          }),
          expect.objectContaining({
            i: 'LU0290358497',
          }),
        ]),
      })
    );
  });
  test('regenerates when a cached proposal is invalid for the current universe', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      findFreshAiSnapshot: jest.fn(async () => ({
        _id: 'snapshot-invalid',
        value: {
          diagnostics: {
            mode: 'review',
          },
          proposal: {
            summary_en: 'Stale',
            strategy_en: 'Stale',
            asset_allocation: {
              equities: 100,
              bonds: 0,
              commodities: 0,
              cash: 0,
            },
            holdings: [
              {
                isin: 'US0378331005',
                name: 'Outside universe',
                weight: 100,
              },
            ],
            strengths: [],
            future_watchouts: [],
            warnings: [],
            error: null,
          },
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.proposal).toEqual(
      expect.objectContaining({
        holdings: expect.any(Array),
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.proposal).toEqual(result.body.proposal);
  });
  test.each([
    ['rebalance', 'structured_products'],
    ['rebalance', 'equity'],
    ['adaptation', 'structured_products'],
    ['adaptation', 'equity'],
  ])('keeps an incomplete certificate blocked on %s cache replay with saved class %s', async (mode, assetClass) => {
    // Unit regression: provider/AI transport is isolated, but generation-to-cache flow,
    // fingerprinting, structured guard and the cached-proposal validator are real.
    const proposal = {
      summary_en: 'Reduce equity while reviewing the incomplete certificate.',
      strategy_en: 'Allocate 30% to global equities and 70% to monetary instruments.',
      asset_allocation: { equities: 30, bonds: 0, commodities: 0, cash: 70 },
      holdings: [
        { isin: 'IE00B3YLTY66', name: 'ACWI IMI', weight: 30 },
        { isin: 'LU0290358497', name: 'Money Market', weight: 70 },
      ],
      strengths: [],
      future_watchouts: ['Certificate contract terms remain incomplete.'],
      warnings: [],
      error: null,
    };
    const doc = createGuidedDoc();
    // A 5% certificate leaves standard classification coverage above its 90% guard.
    // Guided adaptation also reaches the cache with the real campaign's 40% certificate.
    const certificateWeight = mode === 'rebalance' ? 5 : 40;
    doc.result.holdings[0].weight = 100 - certificateWeight;
    doc.result.holdings[0].calc.targetBase = (100 - certificateWeight) * 10;
    doc.result.holdings.push({
      isin: 'US86311R3012',
      symbol: 'GJS.US',
      name: 'STRATS Certificates, Series 2006-2',
      weight: certificateWeight,
      amountBase: certificateWeight * 10,
      priceCcy: 'USD',
      assetClass,
      categoryId: assetClass === 'equity' ? 'PROVIDER_FALLBACK_SINGLE_STOCK' : 'DOCUMENT_STRUCTURED_CERTIFICATE',
      productType: 'certificate',
      classificationSource: 'document_section',
      classificationConfidence: 'high',
    });
    const originalResult = JSON.parse(JSON.stringify(doc.result));
    const db = createGuidedDb();
    let snapshot = null;
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: { code: 'conservative', label: 'Prudente' },
            constructionPolicy: { limits: { maxEquityPct: 35, maxCommoditiesPct: 10 } },
          },
        })
      ),
      buildPortfolioAiFingerprint: portfolioAiSnapshots.buildPortfolioAiFingerprint,
      serializeAiSnapshotMeta: portfolioAiSnapshots.serializeAiSnapshotMeta,
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal,
        enrichedProposal: proposal,
        wholeShareIssues: [],
        retryUsed: false,
      })),
      findFreshAiSnapshot: jest.fn(async (_db, query) =>
        snapshot?.portfolioFingerprint === query.portfolioFingerprint ? snapshot : null
      ),
      saveAiSnapshot: jest.fn(async (_db, value) => {
        snapshot = {
          ...value,
          _id: 'authentic-flow-unit-snapshot',
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 86400000),
        };
        return snapshot;
      }),
    });
    const options = {
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: mode === 'adaptation' ? normalizeAdjustmentRequest({ objectives: ['more_prudent'] }) : null,
      isAdaptationRequest: mode === 'adaptation',
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    };
    const generated = await buildGuidedRebalanceSuggestion(options);
    expect(generated.status).toBe(200);
    expect(generated.body.proposal).not.toBeNull();
    expect(generated.body.diagnostics.executionBlocked).toBe(true);
    expect(generated.body.applyToken).toBeNull();
    expect(dependencies.createRebalanceApplyTokenPayload).not.toHaveBeenCalled();

    const replay = await buildGuidedRebalanceSuggestion(options);
    expect(replay.status).toBe(200);
    expect(replay.body.aiSnapshot.source).toBe('cache');
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(replay.body.proposal.asset_allocation.equities).toBe(30);
    expect(replay.body.diagnostics.executionBlocked).toBe(true);
    expect(replay.body.diagnostics.structuredProductsGuard.active).toBe(true);
    expect(replay.body.applyToken).toBeNull();
    expect(dependencies.createRebalanceApplyTokenPayload).not.toHaveBeenCalled();
    expect(db.state.updateCalls.every((call) => call.update?.$unset?.rebalanceDraft === '')).toBe(true);
    expect(doc.result).toEqual(originalResult);
  });
  test('reuses a matching cached proposal only after current validation passes', async () => {
    const cachedProposal = {
      summary_en: 'Cached review',
      strategy_en: 'Cached strategy',
      asset_allocation: {
        equities: 80,
        bonds: 0,
        commodities: 0,
        cash: 20,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          weight: 80,
        },
        {
          isin: 'LU0290358497',
          symbol: 'MMF',
          name: 'Money Market',
          weight: 20,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxSingleAssetPct: 100,
              },
            },
          },
        })
      ),
      findFreshAiSnapshot: jest.fn(async () => ({
        _id: 'snapshot-valid',
        snapshotSchemaVersion: 2,
        value: {
          diagnostics: {
            mode: 'review',
          },
          proposal: cachedProposal,
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc: createGuidedDoc(),
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.proposal.holdings).toEqual(cachedProposal.holdings);
    expect(result.body.proposal.asset_allocation).toEqual(cachedProposal.asset_allocation);
    expect(result.body.proposal.narrativeNormalization.version).toBe('rebalance_narrative_facts_v4');
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.source).toBe('ai_snapshot');
  });
  test('returns no_action when a standard rebalance would broadly change a partially classified portfolio', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 50,
            priceCcy: 'EUR',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 500,
            },
          },
          {
            isin: 'IE00B4L5Y983',
            symbol: 'LEGACY',
            name: 'Unclassified legacy instrument',
            weight: 50,
            priceCcy: 'EUR',
            calc: {
              targetBase: 500,
            },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies();
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual(
      expect.objectContaining({
        applyToken: null,
        proposal: null,
        diagnostics: expect.objectContaining({
          mode: 'no_action',
          noAction: true,
          reason: 'classification_evidence_incomplete',
          classificationEvidence: expect.objectContaining({
            policyVersion: 'classification_guard_v1',
            active: true,
            classificationCoveragePct: 50,
            requiredCoveragePct: 90,
            allocationDelta: 50,
            maxAllocationDelta: 15,
          }),
        }),
      })
    );
    expect(dependencies.buildPortfolioAiFingerprint).toHaveBeenCalledWith(
      doc,
      expect.objectContaining({
        flow: 'rebalance_suggest',
        rebalanceDecisionPolicy: 'classification_guard_v1',
      })
    );
    expect(db.state.updateCalls).toEqual([
      expect.objectContaining({
        update: {
          $unset: {
            rebalanceDraft: '',
          },
        },
      }),
    ]);
    expect(dependencies.saveAiSnapshot).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        value: expect.objectContaining({
          applyToken: null,
          proposal: null,
          diagnostics: expect.objectContaining({
            mode: 'no_action',
            reason: 'classification_evidence_incomplete',
          }),
        }),
      })
    );
  });
  test('allows an explicit guided adaptation even when classification evidence is incomplete', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 50,
            priceCcy: 'EUR',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 500,
            },
          },
          {
            isin: 'IE00B4L5Y983',
            symbol: 'LEGACY',
            name: 'Unclassified legacy instrument',
            weight: 50,
            priceCcy: 'EUR',
            calc: {
              targetBase: 500,
            },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies();
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: normalizeAdjustmentRequest({
        kind: 'proposal_adaptation',
        objectives: ['more_growth'],
      }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body.proposal).toEqual(
      expect.objectContaining({
        holdings: expect.any(Array),
      })
    );
    expect(result.body.diagnostics).toEqual(
      expect.objectContaining({
        mode: 'adaptation',
        noAction: false,
      })
    );
    expect(result.body.diagnostics).not.toHaveProperty('reason', 'classification_evidence_incomplete');
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.source).toBe('adaptation');
  });
  test('returns no_action and creates no draft when a guided adaptation changes nothing executable', async () => {
    const unchangedProposal = {
      summary_en: 'No effective change',
      strategy_en: 'The portfolio remains unchanged.',
      asset_allocation: {
        equities: 100,
        bonds: 0,
        commodities: 0,
        cash: 0,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          weight: 100,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxSingleAssetPct: 100,
              },
            },
          },
        })
      ),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: unchangedProposal,
        enrichedProposal: unchangedProposal,
        wholeShareIssues: [],
        retryUsed: false,
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc: createGuidedDoc(),
      adjustmentRequest: normalizeAdjustmentRequest({
        kind: 'proposal_adaptation',
        objectives: ['more_growth'],
      }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual(
      expect.objectContaining({
        applyToken: null,
        proposal: null,
        diagnostics: expect.objectContaining({
          mode: 'no_action',
          noAction: true,
          reason: 'executable_portfolio_unchanged',
        }),
      })
    );
    expect(db.state.updateCalls[0].update).toEqual({
      $unset: {
        rebalanceDraft: '',
      },
    });
  });
  test('reuses a cached classification-evidence no_action without calling AI or creating a draft', async () => {
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      findFreshAiSnapshot: jest.fn(async () => ({
        _id: 'snapshot-no-action',
        snapshotSchemaVersion: 2,
        value: {
          diagnostics: {
            mode: 'no_action',
            noAction: true,
            reason: 'classification_evidence_incomplete',
            classificationEvidence: {
              policyVersion: 'classification_guard_v1',
              active: true,
            },
          },
          proposal: null,
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc: createGuidedDoc(),
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(result.body).toEqual(
      expect.objectContaining({
        applyToken: null,
        proposal: null,
        diagnostics: expect.objectContaining({
          mode: 'no_action',
          reason: 'classification_evidence_incomplete',
        }),
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.saveAiSnapshot).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toEqual([
      expect.objectContaining({
        update: {
          $unset: {
            rebalanceDraft: '',
          },
        },
      }),
    ]);
  });
  test('passes the shaped universe to the rebalance prompt when the runtime mode is enabled', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const onPortfolioShortlistReview = jest.fn();
    const shapedUniverse = executableUniverseRows().filter((row) => row.i !== 'IE00B4L5Y983');
    const dependencies = createGuidedDependencies({
      portfolioEquityArchitecturePolicyMode: 'enabled',
      shapePromptUniverseForPortfolioConstruction: jest.fn(() => ({
        promptUniverse: shapedUniverse,
        review: {
          applied: true,
          mode: 'enabled',
          flow: 'rebalance_suggest',
          reason: 'REBALANCE_SUGGEST_PORTFOLIO_AWARE_SHAPED',
          beforeCount: 3,
          afterCount: 2,
          portfolioAware: true,
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      onPortfolioShortlistReview,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'rebalance_suggest',
        mode: 'enabled',
        policyOptions: expect.objectContaining({
          portfolioAware: true,
          protectExistingHoldings: true,
          pruneNewCandidatesOnly: true,
          protectUserDirectedAdds: true,
          respectUserExcludes: true,
        }),
      })
    );
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        universe: shapedUniverse.map((row) => expect.objectContaining(row)),
      })
    );
    expect(onPortfolioShortlistReview).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        flow: 'portfolio_rebalance_suggest',
        stage: 'prompt',
      })
    );
  });
  test('uses classification universe to shape a compact rebalance_suggest prompt when enabled', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const getUniverseForLLM = jest
      .fn()
      .mockResolvedValueOnce(compactExecutableUniverseRows())
      .mockResolvedValueOnce(classificationExecutableUniverseRows());
    const dependencies = createGuidedDependencies({
      portfolioEquityArchitecturePolicyMode: 'enabled',
      getUniverseForLLM,
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(getUniverseForLLM).toHaveBeenNthCalledWith(
      2,
      {},
      db,
      expect.objectContaining({
        compact: true,
        includeMembershipMeta: true,
      }),
      expect.any(Object)
    );
    const promptUniverse = dependencies.portfolioRebalancePrompt.mock.calls[0][0].universe;
    expect(promptUniverse.map((row) => row.i)).toEqual(['IE00B3YLTY66', 'LU0290358497']);
    expect(promptUniverse[0]).not.toHaveProperty('categoryId');
    expect(promptUniverse[0]).toEqual(
      expect.objectContaining({
        cat: 'EQ_ALL_WORLD_CORE',
        rank: 10,
        y: 'accumulating',
        qc: 'EUR',
        h: false,
      })
    );
  });
  test('uses rebalance_adapt flow and annotated adjustment request for guided adaptations', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const getAdaptationAiUsageStatus = jest
      .fn()
      .mockResolvedValueOnce({
        isAvailable: true,
        used: 0,
        limit: 2,
        remaining: 2,
        nextAvailableAt: null,
        daysRemaining: 0,
      })
      .mockResolvedValueOnce({
        isAvailable: true,
        used: 1,
        limit: 2,
        remaining: 1,
        nextAvailableAt: null,
        daysRemaining: 0,
      });
    const dependencies = createGuidedDependencies({
      getAdaptationAiUsageStatus,
      portfolioEquityArchitecturePolicyMode: 'enabled',
      shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
        promptUniverse,
        review: {
          applied: true,
          mode: 'enabled',
          flow: 'rebalance_adapt',
          reason: 'NO_REBALANCE_ADAPT_SHAPING_NEEDED',
          beforeCount: promptUniverse.length,
          afterCount: promptUniverse.length,
          portfolioAware: true,
        },
      })),
    });
    const adjustmentRequest = {
      kind: 'proposal_adaptation',
      objectives: [],
      note: '',
      isinConstraints: [
        {
          action: 'exclude',
          isin: 'IE00B4L5Y983',
          validFormat: true,
          validCheckDigit: true,
        },
      ],
      invalidIsinConstraints: [],
      hasRequest: true,
    };
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest,
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'rebalance_adapt',
        mode: 'enabled',
        requestedChanges: expect.objectContaining({
          isinConstraints: [
            expect.objectContaining({
              action: 'exclude',
              isin: 'IE00B4L5Y983',
            }),
          ],
        }),
      })
    );
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        universe: expect.not.arrayContaining([
          expect.objectContaining({
            i: 'IE00B4L5Y983',
          }),
        ]),
        rebalanceContext: expect.objectContaining({
          mode: 'proposal_adaptation',
          adaptationMaxEquityPct: 100,
          adjustmentRequest: expect.objectContaining({
            isinConstraints: [
              expect.objectContaining({
                action: 'exclude',
                isin: 'IE00B4L5Y983',
              }),
            ],
          }),
        }),
      })
    );
    expect(dependencies.buildPortfolioAiFingerprint).toHaveBeenCalledWith(
      doc,
      expect.objectContaining({
        flow: 'rebalance_adapt',
        adaptationRequest: expect.objectContaining({
          isinConstraints: [
            expect.objectContaining({
              action: 'exclude',
              isin: 'IE00B4L5Y983',
            }),
          ],
        }),
      })
    );
    expect(dependencies.saveAiSnapshot).toHaveBeenCalledWith(
      db,
      expect.objectContaining({
        type: 'adaptation',
        segment: 'suggestion',
      })
    );
    expect(result.body.adaptationUsage).toEqual(
      expect.objectContaining({
        used: 1,
        limit: 2,
        remaining: 1,
      })
    );
    expect(
      db.state.updateCalls.find((call) => call.update?.$set?.rebalanceDraft)?.update.$set.rebalanceDraft
        .adaptationMaxEquityPct
    ).toBe(100);
  });
  test('reuses canonical themes, one retry and deterministic disclosure for guided adaptation tags', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const baseCollection = db.collection.bind(db);
    const metadataToArray = jest.fn(async () => [
      {
        _id: 'IE00BKM4GZ66',
        isin: 'IE00BKM4GZ66',
        l: 'Emerging Markets',
        preferenceThemeIds: ['defense_aerospace'],
      },
    ]);
    db.collection = jest.fn((name) =>
      name === 'universe_assets'
        ? {
            find: jest.fn(() => ({ toArray: metadataToArray })),
          }
        : baseCollection(name)
    );
    const shapePromptUniverseForPortfolioConstruction = jest.fn(({ promptUniverse }) => ({
      promptUniverse,
      review: {
        applied: false,
        mode: 'enabled',
        flow: 'rebalance_adapt',
      },
    }));
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const proposal = {
        summary_en: 'Review',
        strategy_en: 'Strategy',
        asset_allocation: { equities: 80, bonds: 0, commodities: 0, cash: 20 },
        holdings: [
          { isin: 'IE00B3YLTY66', name: 'ACWI IMI', weight: 80 },
          { isin: 'LU0290358497', name: 'Money Market', weight: 20 },
        ],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      };
      const issues = options.evaluateProposalRetryIssues({ proposal });
      expect(issues).toEqual([
        expect.objectContaining({
          code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
          tag: 'defense_aerospace',
          candidateIsins: ['IE00BKM4GZ66'],
        }),
      ]);
      expect(options.buildProposalReviewRetryPrompt('prompt', issues, { proposal })).toContain(
        'ONE-TIME PREFERENCE ALIGNMENT RETRY'
      );
      return {
        proposal,
        enrichedProposal: proposal,
        wholeShareIssues: [],
        retryUsed: true,
        retryReason: 'preference_alignment',
        proposalRetryAudit: {
          version: 1,
          maxProposalAttempts: 2,
          attempted: true,
          kind: 'preference_alignment',
          triggerIssueCodes: ['EXPLICIT_PREFERENCE_NOT_REPRESENTED'],
          outcome: 'retry_unresolved_original_retained',
          originalProposalRetained: true,
          unresolvedIssueCodes: ['EXPLICIT_PREFERENCE_NOT_REPRESENTED'],
        },
      };
    });
    const dependencies = createGuidedDependencies({
      getUniverseForLLM: jest
        .fn()
        .mockResolvedValueOnce(compactExecutableUniverseRows())
        .mockResolvedValueOnce(classificationExecutableUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({ universe })),
      shapePromptUniverseForPortfolioConstruction,
      generatePortfolioProposalWithWholeShareRetry,
    });

    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: normalizeAdjustmentRequest({ preferenceTags: ['defense_aerospace'] }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });

    expect(result.status).toBe(200);
    expect(metadataToArray).toHaveBeenCalledTimes(1);
    expect(shapePromptUniverseForPortfolioConstruction).toHaveBeenCalledWith(
      expect.objectContaining({
        flow: 'rebalance_adapt',
        classificationUniverse: expect.arrayContaining([
          expect.objectContaining({
            i: 'IE00BKM4GZ66',
            preferenceThemeIds: ['defense_aerospace'],
          }),
        ]),
      })
    );
    expect(result.body.preferenceAlignmentReview).toEqual(
      expect.objectContaining({
        status: 'deviations',
        assessmentMode: 'retry_once_then_disclosure',
      })
    );
    expect(result.body.proposal.warnings).toContain(
      'La preferenza "Difesa e aerospazio" non è rappresentata nella proposta finale; hanno prevalso gli altri vincoli di costruzione.'
    );
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.proposal.preferenceAlignmentReview).toEqual(
      expect.objectContaining({ status: 'deviations' })
    );
  });
  test('blocks a third guided adaptation without calling AI', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      getAdaptationAiUsageStatus: jest.fn(async () => ({
        isAvailable: false,
        used: 2,
        limit: 2,
        remaining: 0,
        nextAvailableAt: '2026-08-01T12:00:00.000Z',
        daysRemaining: 8,
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: {
        kind: 'proposal_adaptation',
        objectives: ['more_growth'],
        note: '',
        isinConstraints: [],
        invalidIsinConstraints: [],
        hasRequest: true,
      },
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(429);
    expect(result.body).toEqual(
      expect.objectContaining({
        error: 'ADAPTATION_AI_LIMIT_REACHED',
        adaptationUsage: expect.objectContaining({
          used: 2,
          remaining: 0,
        }),
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(dependencies.saveAiSnapshot).not.toHaveBeenCalled();
  });
  /* eslint-disable jest/no-conditional-expect -- Parameterized cache hit/miss cases assert distinct response contracts. */
  test.each(['current', 'legacy', 'different_request', 'different_profile', 'different_universe', 'different_locale'])(
    'handles %s guided adaptation cache when the generation limit is full',
    async (cacheCase) => {
      const cachedProposal = {
        summary_en: 'Cached adaptation',
        strategy_en: 'Cached strategy',
        asset_allocation: {
          equities: 80,
          bonds: 0,
          commodities: 0,
          cash: 20,
        },
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 80,
          },
          {
            isin: 'LU0290358497',
            symbol: 'MMF',
            name: 'Money Market',
            weight: 20,
          },
        ],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      };
      const db = createGuidedDb();
      const dependencies = createGuidedDependencies({
        loadInvestorDefaults: jest.fn(async () =>
          withCalculatedProfileEvidence({
            result: {
              profile: {
                code: 'aggressive',
                label: 'aggressive',
              },
              constructionPolicy: {
                limits: {
                  maxEquityPct: 100,
                  maxSingleAssetPct: 100,
                },
              },
            },
          })
        ),
        buildPortfolioAiFingerprint: jest.fn(portfolioAiSnapshots.buildPortfolioAiFingerprint),
        findFreshAiSnapshot: jest.fn(async (_db, query) => {
          const [fingerprintDoc, context] = dependencies.buildPortfolioAiFingerprint.mock.calls[0];
          const storedContext = { ...context };
          if (cacheCase !== 'current') {
            delete storedContext.contentLocale;
            storedContext.narrativeVersion = 'rebalance_narrative_facts_v3';
          }
          if (cacheCase === 'different_request')
            storedContext.adaptationRequest = { ...context.adaptationRequest, objectives: ['less_risk'] };
          if (cacheCase === 'different_profile')
            storedContext.aiReallocationContext = { ...context.aiReallocationContext, profileFingerprint: 'different' };
          if (cacheCase === 'different_universe') storedContext.universeIsins = [];
          const expected = portfolioAiSnapshots.buildPortfolioAiFingerprint(fingerprintDoc, storedContext);
          if (query.portfolioFingerprint !== expected) return null;
          return {
            _id: 'adaptation-snapshot',
            snapshotSchemaVersion: 3,
            value: {
              mode: 'adapt',
              adjustmentRequest: {
                objectives: ['more_growth'],
                note: '',
                isinConstraints: [],
              },
              diagnostics: {
                mode: 'adaptation',
                locale: cacheCase === 'different_locale' ? 'en' : 'it',
              },
              proposal: cachedProposal,
            },
          };
        }),
        getAdaptationAiUsageStatus: jest.fn(async () => ({
          isAvailable: false,
          used: 2,
          limit: 2,
          remaining: 0,
          nextAvailableAt: '2026-08-01T12:00:00.000Z',
          daysRemaining: 8,
        })),
      });
      const result = await buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc: createGuidedDoc(),
        adjustmentRequest: {
          kind: 'proposal_adaptation',
          objectives: ['more_growth'],
          note: '',
          isinConstraints: [],
          invalidIsinConstraints: [],
          hasRequest: true,
        },
        isAdaptationRequest: true,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        logger: null,
        ...dependencies,
      });
      if (cacheCase.startsWith('different_')) {
        expect(result.status).toBe(429);
        expect(result.body.error).toBe('ADAPTATION_AI_LIMIT_REACHED');
        expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
        expect(dependencies.saveAiSnapshot).not.toHaveBeenCalled();
        expect(db.state.updateCalls).toHaveLength(0);
        return;
      }
      if (cacheCase === 'legacy') {
        const current = dependencies.buildPortfolioAiFingerprint.mock.calls[0][1];
        const legacy = dependencies.buildPortfolioAiFingerprint.mock.calls[1][1];
        const { contentLocale, narrativeVersion, ...financialContext } = current;
        expect(contentLocale).toBe('it');
        expect(narrativeVersion).toBe('rebalance_narrative_facts_v4');
        expect(legacy).toEqual({ ...financialContext, narrativeVersion: 'rebalance_narrative_facts_v3' });
      }
      expect(result.status).toBe(200);
      expect(result.body.proposal.holdings).toEqual(cachedProposal.holdings);
      expect(result.body.proposal.asset_allocation).toEqual(cachedProposal.asset_allocation);
      expect(result.body.proposal.narrativeNormalization.version).toBe('rebalance_narrative_facts_v4');
      expect(result.body.adaptationUsage).toEqual(
        expect.objectContaining({
          remaining: 0,
        })
      );
      expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
      expect(dependencies.saveAiSnapshot).not.toHaveBeenCalled();
      expect(db.state.updateCalls[0].update.$set.rebalanceDraft.source).toBe('adaptation');
    }
  );
  /* eslint-enable jest/no-conditional-expect */
  test('keeps the ordinary profile cap on all-equity cache replay while validating the acknowledged override', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        riskUsage: 'all_equity',
        constructionOverride: {
          version: 1,
          type: 'user_directed_all_equity',
          source: 'create',
          acknowledgedAt: '2026-08-25T12:00:00.000Z',
        },
      },
    });
    const db = createGuidedDb();
    const allEquityProposal = {
      summary_en: 'Equity proposal',
      strategy_en: 'Monitorare i costi di negoziazione.',
      asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      holdings: [
        { isin: 'IE00B3YLTY66', name: 'ACWI IMI', weight: 50 },
        { isin: 'IE00B4L5Y983', name: 'World Dev', weight: 50 },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    let snapshot = null;
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: { code: 'balanced', label: 'Bilanciato' },
            constructionPolicy: { limits: { maxEquityPct: 50, maxSingleAssetPct: 50 } },
          },
        })
      ),
      buildPortfolioAiFingerprint: portfolioAiSnapshots.buildPortfolioAiFingerprint,
      serializeAiSnapshotMeta: portfolioAiSnapshots.serializeAiSnapshotMeta,
      shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
        promptUniverse,
        review: { applied: false, mode: 'enabled', flow: 'rebalance_adapt' },
      })),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async ({ normalizeProposal }) => {
        normalizeProposal(allEquityProposal);
        return { proposal: allEquityProposal, enrichedProposal: allEquityProposal, wholeShareIssues: [], retryUsed: false };
      }),
      findFreshAiSnapshot: jest.fn(async (_db, query) =>
        snapshot?.portfolioFingerprint === query.portfolioFingerprint ? snapshot : null
      ),
      saveAiSnapshot: jest.fn(async (_db, value) => {
        snapshot = {
          ...value,
          _id: 'ordinary-profile-cache-snapshot',
          createdAt: new Date(),
          expiresAt: new Date(Date.now() + 86400000),
        };
        return snapshot;
      }),
    });
    const options = {
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: normalizeAdjustmentRequest({ objectives: ['all_equity'] }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    };
    const generated = await buildGuidedRebalanceSuggestion(options);
    expect(generated.status).toBe(200);
    expect(generated.body.proposal.narrativeFacts.profile.maxEquityPct).toBe(50);
    expect(dependencies.portfolioRebalancePrompt.mock.calls[0][0].investorDefaults.riskProfile).toMatchObject({
      constructionPolicy: { limits: { maxEquityPct: 100 } },
    });
    dependencies.getAdaptationAiUsageStatus.mockResolvedValue({ isAvailable: false, used: 2, limit: 2, remaining: 0 });
    const replay = await buildGuidedRebalanceSuggestion(options);
    expect(replay.status).toBe(200);
    expect(replay.body.aiSnapshot.source).toBe('cache');
    expect(replay.body.proposal.narrativeFacts.profile.maxEquityPct).toBe(50);
    expect(replay.body.proposal.warnings.filter((text) => text.includes('limite azionario ordinario'))).toEqual([
      'Il limite azionario ordinario del profilo è 50%; non è una garanzia sulla perdita massima del portafoglio.',
    ]);
    expect(replay.body.proposal.asset_allocation.equities).toBe(100);
    expect(replay.body.proposal.holdings).toEqual(generated.body.proposal.holdings);
    expect(replay.body.proposal.warnings).toEqual(generated.body.proposal.warnings);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(dependencies.saveAiSnapshot).toHaveBeenCalledTimes(1);
    expect(replay.body.adaptationUsage).toMatchObject({ used: 2, limit: 2, remaining: 0 });
  });
  test('turns an unchanged cached adaptation into no_action without recreating a draft', async () => {
    const cachedProposal = {
      summary_en: 'Cached unchanged adaptation',
      strategy_en: 'Cached unchanged strategy',
      asset_allocation: {
        equities: 80,
        bonds: 0,
        commodities: 0,
        cash: 20,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          weight: 80,
        },
        {
          isin: 'LU0290358497',
          symbol: 'MMF',
          name: 'Money Market',
          weight: 20,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'aggressive',
              label: 'aggressive',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 100,
                maxSingleAssetPct: 100,
              },
            },
          },
        })
      ),
      findFreshAiSnapshot: jest.fn(async () => ({
        _id: 'unchanged-adaptation-snapshot',
        snapshotSchemaVersion: 3,
        value: {
          mode: 'adapt',
          adjustmentRequest: {
            objectives: ['more_growth'],
            note: '',
            isinConstraints: [],
          },
          diagnostics: {
            mode: 'adaptation',
          },
          proposal: cachedProposal,
        },
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc: createGuidedDoc({
        result: {
          holdings: [
            {
              isin: 'IE00B3YLTY66',
              symbol: 'ACWI',
              name: 'ACWI IMI',
              weight: 80,
              priceCcy: 'EUR',
              categoryId: 'EQ_ALL_WORLD_CORE',
              assetClass: 'equity',
              calc: {
                targetBase: 800,
              },
            },
            {
              isin: 'LU0290358497',
              symbol: 'MMF',
              name: 'Money Market',
              weight: 20,
              priceCcy: 'EUR',
              categoryId: 'CASH_MMF_CORE',
              assetClass: 'cash',
              calc: {
                targetBase: 200,
              },
            },
          ],
        },
      }),
      adjustmentRequest: normalizeAdjustmentRequest({
        kind: 'proposal_adaptation',
        objectives: ['more_growth'],
      }),
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.body).toEqual(
      expect.objectContaining({
        applyToken: null,
        proposal: null,
        diagnostics: expect.objectContaining({
          mode: 'no_action',
          noAction: true,
          reason: 'executable_portfolio_unchanged',
        }),
      })
    );
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(db.state.updateCalls[0].update).toEqual({
      $unset: {
        rebalanceDraft: '',
      },
    });
  });
  test('derives missing rebalance baseline price currency from resolved market data before prompting', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 100,
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 1000,
            },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const missingCurrencyError = new Error('A valid price currency is required for holding IE00B3YLTY66.');
    missingCurrencyError.code = 'HOLDING_PRICE_CURRENCY_REQUIRED';
    const dependencies = createGuidedDependencies({
      getRequiredHoldingPriceCurrency: jest.fn(() => {
        throw missingCurrencyError;
      }),
      resolvePortfolioAssetMap: jest.fn(
        async () =>
          new Map([
            [
              'IE00B3YLTY66',
              {
                symbol: 'ACWI',
                name: 'ACWI IMI',
                categoryId: 'EQ_ALL_WORLD_CORE',
                assetClass: 'equity',
                currency: 'USD',
              },
            ],
          ])
      ),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.portfolioRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        existingPortfolio: expect.objectContaining({
          holdings: [
            expect.objectContaining({
              isin: 'IE00B3YLTY66',
              priceCcy: 'USD',
            }),
          ],
        }),
      })
    );
  });
  test('returns controlled 422 when rebalance baseline price currency cannot be derived', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 100,
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 1000,
            },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const missingCurrencyError = new Error('A valid price currency is required for holding IE00B3YLTY66.');
    missingCurrencyError.code = 'HOLDING_PRICE_CURRENCY_REQUIRED';
    const dependencies = createGuidedDependencies({
      getRequiredHoldingPriceCurrency: jest.fn(() => {
        throw missingCurrencyError;
      }),
      resolvePortfolioAssetMap: jest.fn(
        async () =>
          new Map([
            [
              'IE00B3YLTY66',
              {
                symbol: 'ACWI',
                name: 'ACWI IMI',
                categoryId: 'EQ_ALL_WORLD_CORE',
                assetClass: 'equity',
              },
            ],
          ])
      ),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        traceId: TRACE_ID,
        error: 'HOLDING_PRICE_CURRENCY_REQUIRED',
        holdings: [
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
          }),
        ],
      })
    );
    expect(dependencies.portfolioRebalancePrompt).not.toHaveBeenCalled();
  });
  test('returns controlled 422 when rebalance suggest AI does not produce a proposal', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: null,
        enrichedProposal: null,
        wholeShareIssues: [],
        retryUsed: false,
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        traceId: TRACE_ID,
        error: 'REBALANCE_AI_PROPOSAL_UNAVAILABLE',
        reason: 'invalid_ai_proposal',
      })
    );
    expect(db.state.updateCalls).toEqual([
      expect.objectContaining({
        update: {
          $unset: {
            rebalanceDraft: '',
          },
        },
      }),
    ]);
  });
  test('returns controlled 422 when rebalance adapt hits an OpenAI provider error', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const providerError = new Error('OpenAI bad request');
    providerError.provider = 'openai';
    providerError.status = 400;
    providerError.providerCode = 'bad_request';
    const dependencies = createGuidedDependencies({
      isAiProviderError: jest.fn((error) => error?.provider === 'openai'),
      isAiProviderTimeoutError: jest.fn(() => false),
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => {
        throw providerError;
      }),
    });
    const adjustmentRequest = {
      kind: 'proposal_adaptation',
      objectives: [],
      note: '',
      isinConstraints: [
        {
          action: 'exclude',
          isin: 'IE00B4L5Y983',
          validFormat: true,
          validCheckDigit: true,
        },
      ],
      invalidIsinConstraints: [],
      hasRequest: true,
    };
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest,
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        traceId: TRACE_ID,
        error: 'REBALANCE_AI_PROPOSAL_UNAVAILABLE',
        reason: 'ai_provider_unavailable',
        provider: 'openai',
        providerCode: 'bad_request',
        status: 400,
      })
    );
    expect(db.state.updateCalls).toEqual([
      expect.objectContaining({
        update: {
          $unset: {
            rebalanceDraft: '',
          },
        },
      }),
    ]);
  });
  test('uses classification universe for rebalance_adapt while respecting excludes and protected holdings', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 70,
            priceCcy: 'EUR',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 700,
            },
          },
          {
            isin: 'IE00BKM4GZ66',
            symbol: 'EM',
            name: 'Emerging Markets',
            weight: 30,
            priceCcy: 'EUR',
            categoryId: 'EQ_EM_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 300,
            },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const getUniverseForLLM = jest
      .fn()
      .mockResolvedValueOnce(compactExecutableUniverseRows())
      .mockResolvedValueOnce(classificationExecutableUniverseRows());
    const dependencies = createGuidedDependencies({
      portfolioEquityArchitecturePolicyMode: 'enabled',
      getUniverseForLLM,
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
    });
    const adjustmentRequest = {
      kind: 'proposal_adaptation',
      objectives: [],
      note: '',
      isinConstraints: [
        {
          action: 'exclude',
          isin: 'IE00B4L5Y983',
          validFormat: true,
          validCheckDigit: true,
        },
        {
          action: 'keep',
          isin: 'IE00BKM4GZ66',
          validFormat: true,
          validCheckDigit: true,
        },
      ],
      invalidIsinConstraints: [],
      hasRequest: true,
    };
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest,
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    const promptUniverse = dependencies.portfolioRebalancePrompt.mock.calls[0][0].universe;
    expect(promptUniverse.map((row) => row.i)).toEqual(['IE00B3YLTY66', 'IE00BKM4GZ66', 'LU0290358497']);
    expect(promptUniverse.map((row) => row.i)).not.toContain('IE00B4L5Y983');
    expect(promptUniverse.map((row) => row.i)).not.toContain('IE00B6R52259');
    expect(promptUniverse.find((row) => row.i === 'IE00BKM4GZ66')).not.toHaveProperty('categoryId');
    expect(promptUniverse.find((row) => row.i === 'IE00BKM4GZ66')).toEqual(
      expect.objectContaining({
        cat: 'EQ_EM_CORE',
        rank: 30,
        h: false,
      })
    );
  });
  test('does not call the construction shaper for direct-suggest', async () => {
    const shaper = jest.fn();
    const result = await buildDirectRebalanceSuggestion({
      db: createGuidedDb(),
      doc: createGuidedDoc(),
      adjustmentRequestInput: {},
      contentLocale: 'it',
      baseCurrency: 'EUR',
      traceId: TRACE_ID,
      shapePromptUniverseForPortfolioConstruction: shaper,
      createRebalanceApplyTokenPayload: jest.fn(),
      enrichProposalHoldings: jest.fn(),
      getWholeShareAmountIssueHoldings: jest.fn(),
      getIncompleteEnrichedHoldings: jest.fn(),
      buildWholeShareAmountIssuePayload: jest.fn(),
    });
    expect(result.status).toBe(400);
    expect(result.body.error).toBe('DIRECT_ADAPTATION_EMPTY');
    expect(shaper).not.toHaveBeenCalled();
  });
  test('keeps current and proposed amounts separate in a direct adaptation preview', async () => {
    const doc = createGuidedDoc({
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            symbol: 'ACWI',
            name: 'ACWI IMI',
            weight: 70,
            priceCcy: 'EUR',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: {
              targetBase: 700,
            },
          },
          {
            isin: 'IE00BDBRDM35',
            symbol: 'EUNA',
            name: 'Global Aggregate',
            weight: 30,
            priceCcy: 'EUR',
            categoryId: 'BD_GLOBAL_AGG_CORE',
            assetClass: 'bonds',
            calc: {
              targetBase: 300,
            },
          },
        ],
      },
    });
    const marketData = new Map([
      [
        'IE00B3YLTY66',
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          price: 10,
          currency: 'EUR',
          assetClass: 'equity',
          categoryId: 'EQ_ALL_WORLD_CORE',
        },
      ],
      [
        'IE00BDBRDM35',
        {
          isin: 'IE00BDBRDM35',
          symbol: 'EUNA',
          name: 'Global Aggregate',
          price: 10,
          currency: 'EUR',
          assetClass: 'bonds',
          categoryId: 'BD_GLOBAL_AGG_CORE',
        },
      ],
    ]);
    const enrichProposalHoldings = jest.fn(async (proposal, { budgetBase, useHoldingTargetBase }) => ({
      ...proposal,
      holdings: proposal.holdings.map((holding) => ({
        ...holding,
        calc: {
          targetBase:
            useHoldingTargetBase && Number(holding.amountBase) > 0
              ? Number(holding.amountBase)
              : (Number(holding.weight) / 100) * Number(budgetBase),
        },
      })),
    }));
    const result = await buildDirectRebalanceSuggestion({
      db: createGuidedDb(),
      doc,
      adjustmentRequestInput: {
        isinConstraints: [
          {
            action: 'keep',
            isin: 'IE00BDBRDM35',
            amount: 550,
            currency: 'EUR',
          },
        ],
      },
      contentLocale: 'it',
      baseCurrency: 'EUR',
      riskProfileResult: {
        profile: {
          code: 'balanced',
          label: 'balanced',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
            maxSingleAssetPct: 25,
            maxCommoditiesPct: 8,
            minLiquidityPct: 0,
          },
        },
      },
      portfolioInput: doc.portfolioInput,
      traceId: TRACE_ID,
      resolvePortfolioAssetMap: jest.fn(async () => marketData),
      resolveIsinMarketDataMap: jest.fn(async () => marketData),
      resolveClassicUniverseMembershipFilter: jest.fn(async () => ({})),
      getFxRate: jest.fn(async () => ({
        rate: 1,
        pair: 'EUREUR',
        asOf: '2026-07-26',
      })),
      universeSetId: 'universe_set_default_v1',
      universeTaxonomyId: 'universe_taxonomy_v2_1',
      createRebalanceApplyTokenPayload: jest.fn(() => ({
        applyToken: 'apply-token',
        applyTokenHash: 'apply-token-hash',
        applyTokenExpiresAt: new Date(Date.now() + 60_000),
      })),
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      getIncompleteEnrichedHoldings: jest.fn(() => []),
      buildWholeShareAmountIssuePayload: jest.fn(),
    });
    expect(result.status).toBe(200);
    expect(enrichProposalHoldings).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        useHoldingTargetBase: true,
      })
    );
    expect(result.body.currentPortfolio).toEqual(
      expect.objectContaining({
        totalAmount: 1000,
        holdings: [
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
            weight: 70,
            amountBase: 700,
          }),
          expect.objectContaining({
            isin: 'IE00BDBRDM35',
            weight: 30,
            amountBase: 300,
          }),
        ],
      })
    );
    expect(result.body.proposedPortfolio).toEqual(
      expect.objectContaining({
        totalAmount: 1250,
        holdings: [
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
            weight: 56,
            amountBase: 700,
          }),
          expect.objectContaining({
            isin: 'IE00BDBRDM35',
            weight: 44,
            amountBase: 550,
          }),
        ],
      })
    );
    const userDirectedConcentration = await buildDirectRebalanceSuggestion({
      db: createGuidedDb(),
      doc,
      adjustmentRequestInput: {
        isinConstraints: [
          {
            action: 'keep',
            isin: 'IE00B3YLTY66',
            amount: 1250,
            currency: 'EUR',
          },
        ],
      },
      contentLocale: 'it',
      baseCurrency: 'EUR',
      riskProfileResult: {
        profile: {
          code: 'balanced',
          label: 'balanced',
        },
        constructionPolicy: {
          limits: {
            maxEquityPct: 60,
            maxSingleAssetPct: 25,
            maxCommoditiesPct: 8,
            minLiquidityPct: 5,
          },
        },
      },
      portfolioInput: doc.portfolioInput,
      traceId: `${TRACE_ID}-cap`,
      resolvePortfolioAssetMap: jest.fn(async () => marketData),
      resolveIsinMarketDataMap: jest.fn(async () => marketData),
      resolveClassicUniverseMembershipFilter: jest.fn(async () => ({})),
      getFxRate: jest.fn(async () => ({
        rate: 1,
        pair: 'EUREUR',
        asOf: '2026-07-26',
      })),
      universeSetId: 'universe_set_default_v1',
      universeTaxonomyId: 'universe_taxonomy_v2_1',
      createRebalanceApplyTokenPayload: jest.fn(() => ({
        applyToken: 'direct-apply-token',
        applyTokenHash: 'direct-apply-token-hash',
        applyTokenExpiresAt: new Date(Date.now() + 60_000),
      })),
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      getIncompleteEnrichedHoldings: jest.fn(() => []),
      buildWholeShareAmountIssuePayload: jest.fn(),
    });
    expect(userDirectedConcentration.status).toBe(200);
    expect(userDirectedConcentration.body.proposal).toEqual(
      expect.objectContaining({
        asset_allocation: {
          equities: 80.64516129,
          bonds: 19.35483871,
          commodities: 0,
          cash: 0,
        },
        holdings: expect.arrayContaining([
          expect.objectContaining({
            isin: 'IE00B3YLTY66',
            weight: 80.64516129,
            amountBase: 1250,
          }),
          expect.objectContaining({
            isin: 'IE00BDBRDM35',
            weight: 19.35483871,
            amountBase: 300,
          }),
        ]),
      })
    );
  });
  test('returns no_action when a direct request repeats the current executable amount', async () => {
    const doc = createGuidedDoc();
    const marketData = new Map([
      [
        'IE00B3YLTY66',
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          price: 10,
          currency: 'EUR',
          assetClass: 'equity',
          categoryId: 'EQ_ALL_WORLD_CORE',
        },
      ],
    ]);
    const createRebalanceApplyTokenPayload = jest.fn(() => ({
      applyToken: 'must-not-be-created',
      applyTokenHash: 'must-not-be-created',
      applyTokenExpiresAt: new Date(Date.now() + 60_000),
    }));
    const result = await buildDirectRebalanceSuggestion({
      db: createGuidedDb(),
      doc,
      adjustmentRequestInput: {
        isinConstraints: [
          {
            action: 'keep',
            isin: 'IE00B3YLTY66',
            amount: 1000,
            currency: 'EUR',
          },
        ],
      },
      contentLocale: 'it',
      baseCurrency: 'EUR',
      portfolioInput: doc.portfolioInput,
      traceId: TRACE_ID,
      resolvePortfolioAssetMap: jest.fn(async () => marketData),
      resolveIsinMarketDataMap: jest.fn(async () => marketData),
      resolveClassicUniverseMembershipFilter: jest.fn(async () => ({})),
      getFxRate: jest.fn(async () => ({
        rate: 1,
        pair: 'EUREUR',
        asOf: '2026-07-26',
      })),
      universeSetId: 'universe_set_default_v1',
      universeTaxonomyId: 'universe_taxonomy_v2_1',
      createRebalanceApplyTokenPayload,
      enrichProposalHoldings: jest.fn(async (proposal) => ({
        ...proposal,
        holdings: proposal.holdings.map((holding) => ({
          ...holding,
          calc: {
            targetBase: holding.amountBase,
          },
        })),
      })),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      getIncompleteEnrichedHoldings: jest.fn(() => []),
      buildWholeShareAmountIssuePayload: jest.fn(),
    });
    expect(result.status).toBe(200);
    expect(result.rebalanceDraft).toBeNull();
    expect(result.body).toEqual(
      expect.objectContaining({
        applyToken: null,
        proposal: null,
        diagnostics: expect.objectContaining({
          mode: 'no_action',
          noAction: true,
          reason: 'executable_portfolio_unchanged',
        }),
      })
    );
    expect(createRebalanceApplyTokenPayload).not.toHaveBeenCalled();
  });
  test('retries rebalance suggest when the first AI proposal exceeds a candidate cap', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const retryPrompts = [];
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = rebalanceValidationProposal({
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

      const proposal = rebalanceValidationProposal();
      options.normalizeProposal(proposal);
      return {
        proposal,
        enrichedProposal: proposal,
        wholeShareIssues: [],
        retryUsed: true,
      };
    });
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'Bilanciato',
            },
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
      getUniverseForLLM: jest.fn(async () => balancedRebalanceUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
      portfolioEquityArchitecturePolicyMode: 'disabled',
      generatePortfolioProposalWithWholeShareRetry,
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(retryPrompts[0]).toContain('Your previous proposal exceeded a candidate-specific concentration cap.');
    expect(retryPrompts[0]).toContain('Candidate cap: 25%');
    expect(retryPrompts[0]).toContain('IE00BKM4GZ66');
    expect(retryPrompts[0]).toContain('35%');
    expect(result.body.proposal.holdings.find((holding) => holding.isin === 'IE00B3YLTY66').weight).toBe(20);
  });
  test('retries rebalance capital_protection when AI keeps equity above the operational quality limit', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 55000,
        baseCurrency: 'EUR',
        objective: 'capital_preservation',
        horizonBucket: '1_3y',
        horizonYears: 2,
        riskUsage: 'capital_protection',
      },
    });
    const db = createGuidedDb();
    const retryPrompts = [];
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = rebalanceValidationProposal();

      try {
        options.normalizeProposal(invalid);
      } catch (error) {
        retryPrompts.push(options.buildValidationRetryPrompt(options.prompt, error.validationIssue));
      }

      const proposal = rebalanceValidationProposal({
        IE00B3YLTY66: 0,
        IE00BKM4GZ66: 0,
        IE00BDBRDM35: 40,
        IE00B4L5Y983: 30,
        LU0290358497: 30,
      });
      proposal.holdings = proposal.holdings.filter((holding) => holding.weight > 0);
      options.normalizeProposal(proposal);
      return {
        proposal,
        enrichedProposal: proposal,
        wholeShareIssues: [],
        retryUsed: true,
      };
    });
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'Bilanciato',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 60,
                maxCommoditiesPct: 10,
                minLiquidityPct: 5,
                maxSingleAssetPct: 40,
              },
            },
          },
        })
      ),
      getUniverseForLLM: jest.fn(async () => balancedRebalanceUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
      portfolioEquityArchitecturePolicyMode: 'disabled',
      generatePortfolioProposalWithWholeShareRetry,
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(retryPrompts[0]).toContain('Your previous proposal used an ISIN outside the candidate universe.');
    expect(result.body.proposal.asset_allocation.equities).toBe(0);
  });
  test.each([
    ['M25-21 baseline-only', 0, {}],
    ['M25-22 complete growth context', 20, { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' }],
    ['missing horizon', 20, { objective: 'growth', riskUsage: 'auto', horizonBucket: undefined }],
    ['missing risk usage', 20, { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: undefined }],
  ])('rejects standard no-profile rebalance: %s', async (_title, baselineEquity, context) => {
    const doc = createGuidedDoc({ portfolioInput: { amount: 50000, baseCurrency: 'EUR', ...context } });
    doc.result.asset_allocation = { equities: baselineEquity, bonds: 100 - baselineEquity, commodities: 0, cash: 0 };
    const before = JSON.stringify(doc);
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    });
    expect(result.status).toBe(409);
    expect(result.body.error).toBe('PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED');
    expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
    expect(dependencies.findFreshAiSnapshot).not.toHaveBeenCalled();
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
    expect(JSON.stringify(doc)).toBe(before);
  });
  test('limits a standard rebalance to ten equity points above the current baseline', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 1000,
        baseCurrency: 'EUR',
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        riskUsage: 'profile_consistent',
      },
      result: {
        holdings: [
          {
            isin: 'IE00B3YLTY66',
            name: 'ACWI IMI',
            weight: 50,
            priceCcy: 'EUR',
            categoryId: 'EQ_ALL_WORLD_CORE',
            assetClass: 'equity',
            calc: { targetBase: 500 },
          },
          {
            isin: 'LU0290358497',
            name: 'Money Market',
            weight: 50,
            priceCcy: 'EUR',
            categoryId: 'CASH_MMF_CORE',
            assetClass: 'cash',
            calc: { targetBase: 500 },
          },
        ],
      },
    });
    const db = createGuidedDb();
    const validationIssues = [];
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const buildProposal = (equityWeight, cashWeight) => ({
        summary_en: 'Review',
        strategy_en: 'Strategy',
        asset_allocation: { equities: equityWeight, bonds: 0, commodities: 0, cash: cashWeight },
        holdings: [
          { isin: 'IE00B3YLTY66', name: 'ACWI IMI', weight: equityWeight - 10 },
          { isin: 'IE00B6R52259', name: 'World ex-US', weight: 10 },
          { isin: 'LU0290358497', name: 'Money Market', weight: cashWeight },
        ],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      });
      const excessive = buildProposal(70, 30);
      try {
        options.normalizeProposal(excessive);
      } catch (error) {
        validationIssues.push(error.validationIssue);
      }

      const proposal = buildProposal(60, 40);
      options.normalizeProposal(proposal);
      return { proposal, enrichedProposal: proposal, wholeShareIssues: [], retryUsed: true };
    });
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: { code: 'aggressive', label: 'Aggressivo' },
            constructionPolicy: { limits: { maxEquityPct: 100, maxCommoditiesPct: 15 }, budgets: {} },
          },
        })
      ),
      getUniverseForLLM: jest.fn(async () => compactExecutableUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({ universe })),
      portfolioEquityArchitecturePolicyMode: 'disabled',
      generatePortfolioProposalWithWholeShareRetry,
    });

    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });

    expect(result.status).toBe(200);
    expect(validationIssues).toEqual([
      expect.objectContaining({
        code: 'PORTFOLIO_BASELINE_EQUITY_INCREASE_EXCEEDED',
        details: expect.objectContaining({ equities: 70, maxEquityPct: 60 }),
      }),
    ]);
    expect(result.body.proposal.asset_allocation.equities).toBe(60);
    expect(dependencies.portfolioRebalancePrompt.mock.calls[0][0].investorDefaults.riskProfile).toEqual(
      expect.objectContaining({
        profile: expect.objectContaining({ code: 'aggressive' }),
        constructionPolicy: expect.objectContaining({
          limits: expect.objectContaining({ maxEquityPct: 60 }),
        }),
      })
    );
    expect(db.state.updateCalls[0].update.$set.rebalanceDraft.baselineMaxEquityPct).toBe(60);
  });
  test('returns controlled 422 when rebalance capital_protection still keeps equity above the quality limit', async () => {
    const doc = createGuidedDoc({
      portfolioInput: {
        amount: 55000,
        baseCurrency: 'EUR',
        objective: 'capital_preservation',
        horizonBucket: '1_3y',
        horizonYears: 2,
        riskUsage: 'capital_protection',
      },
    });
    const db = createGuidedDb();
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      options.normalizeProposal(rebalanceValidationProposal());
    });
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'Bilanciato',
            },
            constructionPolicy: {
              limits: {
                maxEquityPct: 60,
                maxCommoditiesPct: 10,
                minLiquidityPct: 5,
                maxSingleAssetPct: 40,
              },
            },
          },
        })
      ),
      getUniverseForLLM: jest.fn(async () => balancedRebalanceUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
      portfolioEquityArchitecturePolicyMode: 'disabled',
      generatePortfolioProposalWithWholeShareRetry,
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(422);
    expect(result.body).toEqual(
      expect.objectContaining({
        traceId: TRACE_ID,
        error: 'PORTFOLIO_PROPOSAL_VALIDATION_FAILED',
        code: 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
      })
    );
    expect(result.body.details).toEqual(
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
      })
    );
  });
  test('applies the canonical zero-equity capital_protection policy with architecture enabled and disabled', async () => {
    const runWithMode = async (portfolioEquityArchitecturePolicyMode) => {
      const doc = createGuidedDoc({
        portfolioInput: {
          amount: 55000,
          baseCurrency: 'EUR',
          objective: 'capital_preservation',
          horizonBucket: '1_3y',
          horizonYears: 2,
          riskUsage: 'capital_protection',
        },
      });
      const db = createGuidedDb();
      const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
        try {
          options.normalizeProposal(rebalanceValidationProposal());
        } catch (error) {
          options.buildValidationRetryPrompt(options.prompt, error.validationIssue);
        }

        const proposal = rebalanceValidationProposal({
          IE00B3YLTY66: 0,
          IE00BKM4GZ66: 0,
          IE00BDBRDM35: 40,
          IE00B4L5Y983: 30,
          LU0290358497: 30,
        });
        proposal.holdings = proposal.holdings.filter((holding) => holding.weight > 0);
        options.normalizeProposal(proposal);
        return {
          proposal,
          enrichedProposal: proposal,
          wholeShareIssues: [],
          retryUsed: true,
        };
      });
      const dependencies = createGuidedDependencies({
        loadInvestorDefaults: jest.fn(async () =>
          withCalculatedProfileEvidence({
            result: {
              profile: {
                code: 'balanced',
                label: 'Bilanciato',
              },
              constructionPolicy: {
                limits: {
                  maxEquityPct: 60,
                  maxCommoditiesPct: 10,
                  minLiquidityPct: 5,
                  maxSingleAssetPct: 40,
                },
              },
            },
          })
        ),
        getUniverseForLLM: jest.fn(async () => balancedRebalanceUniverseRows()),
        getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
          universe,
        })),
        shapePromptUniverseForPortfolioConstruction: jest.fn(({ promptUniverse }) => ({
          promptUniverse,
          review: {
            applied: portfolioEquityArchitecturePolicyMode === 'enabled',
            mode: portfolioEquityArchitecturePolicyMode,
            flow: 'rebalance_suggest',
            beforeCount: promptUniverse.length,
            afterCount: promptUniverse.length,
          },
        })),
        portfolioEquityArchitecturePolicyMode,
        generatePortfolioProposalWithWholeShareRetry,
      });
      return buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc,
        adjustmentRequest: null,
        isAdaptationRequest: false,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        logger: null,
        ...dependencies,
      });
    };

    const disabled = await runWithMode('disabled');
    const enabled = await runWithMode('enabled');
    expect(disabled.status).toBe(200);
    expect(enabled.status).toBe(200);
    expect(disabled.body.proposal.asset_allocation.equities).toBe(0);
    expect(enabled.body.proposal.asset_allocation.equities).toBe(0);
  });
  test('retries rebalance adapt while keeping requestedKeep ISIN below max single asset', async () => {
    const doc = createGuidedDoc();
    doc.result.holdings = [
      {
        isin: 'IE00B3YLTY66',
        symbol: 'ACWI',
        name: 'ACWI IMI',
        weight: 80,
        priceCcy: 'EUR',
        categoryId: 'EQ_ALL_WORLD_CORE',
        assetClass: 'equity',
        calc: { targetBase: 800 },
      },
      {
        isin: 'IE00BKM4GZ66',
        symbol: 'EM',
        name: 'Emerging Markets',
        weight: 20,
        priceCcy: 'EUR',
        categoryId: 'EQ_EM_CORE',
        assetClass: 'equity',
        calc: { targetBase: 200 },
      },
    ];
    const db = createGuidedDb();
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async (options) => {
      const invalid = rebalanceValidationProposal({
        IE00B3YLTY66: 30,
        IE00BKM4GZ66: 10,
        IE00BDBRDM35: 20,
        IE00B4L5Y983: 20,
        LU0290358497: 20,
      });

      try {
        options.normalizeProposal(invalid);
      } catch (error) {
        options.buildValidationRetryPrompt(options.prompt, error.validationIssue);
      }

      const proposal = rebalanceValidationProposal();
      options.normalizeProposal(proposal);
      return {
        proposal,
        enrichedProposal: proposal,
        wholeShareIssues: [],
        retryUsed: true,
      };
    });
    const dependencies = createGuidedDependencies({
      loadInvestorDefaults: jest.fn(async () =>
        withCalculatedProfileEvidence({
          result: {
            profile: {
              code: 'balanced',
              label: 'Bilanciato',
            },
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
      getUniverseForLLM: jest.fn(async () => balancedRebalanceUniverseRows()),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
      portfolioEquityArchitecturePolicyMode: 'disabled',
      generatePortfolioProposalWithWholeShareRetry,
    });
    const adjustmentRequest = {
      kind: 'proposal_adaptation',
      objectives: [],
      note: '',
      isinConstraints: [
        {
          action: 'keep',
          isin: 'IE00B3YLTY66',
          validFormat: true,
          validCheckDigit: true,
        },
      ],
      invalidIsinConstraints: [],
      hasRequest: true,
    };
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest,
      isAdaptationRequest: true,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    const kept = result.body.proposal.holdings.find((holding) => holding.isin === 'IE00B3YLTY66');
    expect(kept).toEqual(
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        weight: 20,
      })
    );
    expect(result.body.adjustmentRequest.isinConstraints).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'keep',
          isin: 'IE00B3YLTY66',
        }),
      ])
    );
  });
  test('synchronizes only the final rebalance narrative after generation and preserves the proposal structure', async () => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const generatedProposal = {
      summary_en: 'La proposta riduce la liquidità molto elevata.',
      strategy_en:
        'Allocazione finale: 70% azioni, 20% obbligazioni, 0% materie prime e 10% liquidità su quattro strumenti.',
      asset_allocation: {
        equities: 80,
        bonds: 0,
        commodities: 0,
        cash: 20,
      },
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          symbol: 'ACWI',
          name: 'ACWI IMI',
          weight: 80,
        },
        {
          isin: 'LU0290358497',
          symbol: 'MMF',
          name: 'Money Market',
          weight: 20,
        },
      ],
      strengths: ['unchanged'],
      future_watchouts: [],
      warnings: ['unchanged'],
      error: null,
    };
    const structureBefore = {
      assetAllocation: JSON.parse(JSON.stringify(generatedProposal.asset_allocation)),
      holdings: JSON.parse(JSON.stringify(generatedProposal.holdings)),
    };
    const dependencies = createGuidedDependencies({
      generatePortfolioProposalWithWholeShareRetry: jest.fn(async () => ({
        proposal: generatedProposal,
        enrichedProposal: generatedProposal,
        wholeShareIssues: [],
        retryUsed: false,
      })),
    });
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      logger: null,
      ...dependencies,
    });
    expect(result.status).toBe(200);
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(result.body.proposal.summary_en).not.toContain('molto elevata');
    expect(result.body.proposal.summary_en).toContain(
      'Allocazione obiettivo proposta: 80% azioni, 0% obbligazioni, 0% materie prime e 20% componente monetaria'
    );
    expect(result.body.proposal.summary_en).toContain('1 nella composizione iniziale e 2 nella proposta');
    expect(result.body.proposal.strategy_en).toContain('quota minore');
    expect(result.body.proposal.strategy_en).not.toMatch(/IE00B3YLTY66|Profilo investitore registrato/);
    expect(result.body.proposal.narrativeNormalization.replaced).toMatchObject({
      strategy_en: generatedProposal.strategy_en,
      strengths: ['unchanged'],
    });
    expect(result.body.proposal.narrativeNormalization.omitted).toContainEqual({
      field: 'warnings',
      text: 'unchanged',
      reason: 'structural_claim',
    });
    expect(result.body.proposal).toEqual(
      expect.objectContaining({
        asset_allocation: structureBefore.assetAllocation,
        holdings: structureBefore.holdings,
      })
    );
    const persistedDraft = db.state.updateCalls.find((call) => call.update?.$set?.rebalanceDraft)?.update.$set
      .rebalanceDraft;
    expect(persistedDraft.proposal).toBe(result.body.proposal);
  });
});

describe('AI reallocation context prerequisites', () => {
  test('a manual apply cannot overwrite a context edit completed while pricing was in progress', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation_direct';
    const db = createDb(doc);
    const dependencies = createDependencies();
    const enrich = dependencies.enrichProposalHoldings.getMockImplementation();
    dependencies.enrichProposalHoldings.mockImplementation(async (...args) => {
      db.state.portfolio.portfolioInput = { ...db.state.portfolio.portfolioInput, objective: 'income' };
      db.state.portfolio.contextRevision = 1;
      db.state.portfolio.updatedAt = new Date();
      return enrich(...args);
    });
    const holdingsBefore = JSON.stringify(db.state.portfolio.result.holdings);
    const result = await applyDraft({ db, doc, dependencies });
    expect(result.status).toBe(409);
    expect(db.state.portfolio.portfolioInput.objective).toBe('income');
    expect(JSON.stringify(db.state.portfolio.result.holdings)).toBe(holdingsBefore);
    expect(db.state.portfolio.rebalanceDraft.tokenHash).toBe(TOKEN_HASH);
    expect(dependencies.deleteStalePortfolioAiSnapshots).not.toHaveBeenCalled();
  });
  test('an AI apply rejects a questionnaire changed during pricing before updating holdings', async () => {
    const doc = createDoc();
    const db = createDb(doc);
    const dependencies = createDependencies();
    const profile = await dependencies.loadInvestorDefaults.getMockImplementation()();
    doc.rebalanceDraft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults: profile,
      portfolioInput: doc.portfolioInput,
    });
    const changed = JSON.parse(JSON.stringify(profile));
    changed.result.profile.score += 1;
    dependencies.loadInvestorDefaults.mockResolvedValueOnce(profile).mockResolvedValue(changed);
    const result = await applyDraft({ db, doc, dependencies });
    expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' } });
    expect(dependencies.enrichProposalHoldings).toHaveBeenCalledTimes(1);
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test.each(['profile', 'portfolio'])('does not persist a proposal when %s changes during AI generation', async (change) => {
    const doc = createGuidedDoc();
    const db = createGuidedDb();
    const dependencies = createGuidedDependencies();
    if (change === 'profile') {
      const profile = await dependencies.loadInvestorDefaults.getMockImplementation()();
      const updated = JSON.parse(JSON.stringify(profile));
      updated.result.profile.score += 1;
      dependencies.loadInvestorDefaults.mockResolvedValueOnce(profile).mockResolvedValue(updated);
    } else {
      const collection = db.collection.bind(db);
      db.collection = (name) =>
        name === 'portfolios' ? { updateOne: jest.fn(async () => ({ matchedCount: 0 })) } : collection(name);
    }
    const result = await buildGuidedRebalanceSuggestion({
      app: {},
      db,
      emailNorm: EMAIL,
      doc,
      adjustmentRequest: null,
      isAdaptationRequest: false,
      traceId: TRACE_ID,
      startedAtMs: Date.now(),
      ...dependencies,
    });
    expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' } });
    expect(dependencies.generatePortfolioProposalWithWholeShareRetry).toHaveBeenCalledTimes(1);
    expect(dependencies.saveAiSnapshot).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('does not unlock an old AI draft after a profile is subsequently completed', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.aiReallocationContext = null;
    const db = createDb(doc);
    const dependencies = createDependencies();
    const result = await applyDraft({ db, doc, dependencies });
    expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' } });
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('rejects a valid token when objectives changed since its AI draft was generated', async () => {
    const doc = createDoc();
    const dependencies = createDependencies();
    doc.rebalanceDraft.aiReallocationContext = buildAiReallocationContextEvidence({
      investorDefaults: await dependencies.loadInvestorDefaults.getMockImplementation()(null, EMAIL),
      portfolioInput: doc.portfolioInput,
    });
    doc.portfolioInput.objective = 'income';
    const db = createDb(doc);
    const result = await applyDraft({ db, doc, dependencies });
    expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' } });
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test.each(['objective', 'horizonBucket', 'riskUsage'])(
    'requires explicit %s even with a calculated profile',
    async (field) => {
      const doc = createGuidedDoc();
      delete doc.portfolioInput[field];
      const db = createGuidedDb();
      const dependencies = createGuidedDependencies();
      const result = await buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc,
        adjustmentRequest: null,
        isAdaptationRequest: true,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        ...dependencies,
      });
      expect(result).toMatchObject({ status: 409, body: { missingFields: [field] } });
      expect(dependencies.resolvePortfolioAssetMap).not.toHaveBeenCalled();
      expect(dependencies.findFreshAiSnapshot).not.toHaveBeenCalled();
      expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
    }
  );
  test('rejects a legacy AI draft when planning context disappeared despite a calculated profile', async () => {
    const doc = createDoc();
    delete doc.portfolioInput.horizonBucket;
    const db = createDb(doc);
    const dependencies = createDependencies();
    const result = await applyDraft({ db, doc, dependencies });
    expect(result).toMatchObject({ status: 409, body: { missingFields: ['horizonBucket'] } });
    expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
    expect(db.state.updateCalls).toHaveLength(0);
  });
  test('keeps explicit manual direct apply available without questionnaire or planning context', async () => {
    const doc = createDoc();
    doc.rebalanceDraft.source = 'adaptation_direct';
    doc.portfolioInput = { amount: 1000, baseCurrency: 'EUR' };
    const db = createDb(doc);
    const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
    const result = await applyDraft({ db, doc, dependencies });
    expect(result.status).toBe(200);
    expect(db.state.updateCalls).toHaveLength(1);
  });
  test.each([false, true])(
    'blocks missing profile before universe, cache and AI (guided=%s)',
    async (isAdaptationRequest) => {
      const doc = createGuidedDoc({ portfolioInput: { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' } });
      const db = createGuidedDb();
      const dependencies = createGuidedDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
      const result = await buildGuidedRebalanceSuggestion({
        app: {},
        db,
        emailNorm: EMAIL,
        doc,
        adjustmentRequest: null,
        isAdaptationRequest,
        traceId: TRACE_ID,
        startedAtMs: Date.now(),
        ...dependencies,
      });
      expect(result).toMatchObject({
        status: 409,
        body: { error: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED', missingFields: ['riskProfile'] },
      });
      expect(dependencies.getUniverseForLLM).not.toHaveBeenCalled();
      expect(dependencies.findFreshAiSnapshot).not.toHaveBeenCalled();
      expect(dependencies.generatePortfolioProposalWithWholeShareRetry).not.toHaveBeenCalled();
      expect(db.state.updateCalls).toHaveLength(0);
    }
  );

  test.each(['rebalance', 'adaptation', 'ai_snapshot', undefined])(
    'blocks an existing valid-token AI draft without a profile, source=%s',
    async (source) => {
      const doc = createDoc();
      doc.rebalanceDraft.source = source;
      doc.rebalanceDraft.baselineMaxEquityPct = 0;
      const db = createDb(doc);
      const dependencies = createDependencies({ loadInvestorDefaults: jest.fn(async () => null) });
      const result = await applyDraft({ db, doc, dependencies });
      expect(result).toMatchObject({ status: 409, body: { error: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED' } });
      expect(dependencies.enrichProposalHoldings).not.toHaveBeenCalled();
      expect(db.state.updateCalls).toHaveLength(0);
    }
  );
});
