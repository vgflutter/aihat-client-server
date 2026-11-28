const {
  buildConstrainedAlternativeProposal,
  buildConstrainedAlternativeSuggestion,
  getAlternativeAllocationKey,
  getConstrainedHoldingEligibilityIssue,
  normalizeConstrainedCurrentHoldings,
  sanitizeAlternativeHoldingName,
  sanitizeConstrainedNarrative,
  validateConstrainedModelProposal,
} = require('./portfolioConstrainedRebalance.service');

describe('constrained rebalance alternative', () => {
  test('loads compact membership metadata before shaping and validating the required equity architecture', async () => {
    const doc = {
      _id: 'compact-category-test',
      userEmail: 'compact@example.test',
      updatedAt: new Date('2026-09-21T00:00:00Z'),
      portfolioInput: {
        amount: 10000,
        baseCurrency: 'EUR',
        risk: 'conservative',
        objective: 'moderate_growth',
        horizonBucket: '3_7y',
        instruments: 'etf_only',
      },
      result: {
        holdings: [
          {
            isin: 'US86311R3012',
            name: 'Certificate',
            weight: 40,
            amountBase: 4000,
            assetClass: 'structured_products',
            productType: 'certificate',
          },
          {
            isin: 'IE00B3YLTY66',
            name: 'All World',
            weight: 30,
            amountBase: 3000,
            assetClass: 'equity',
            categoryId: 'EQ_ALL_WORLD_CORE',
            classificationSource: 'mongo_taxonomy',
            classificationConfidence: 'high',
            calc: { priceCcy: 'EUR' },
          },
          {
            isin: 'IE00B1FZS681',
            name: 'Government bonds',
            weight: 30,
            amountBase: 3000,
            assetClass: 'bonds',
            categoryId: 'BD_GOV_INTERMEDIATE_OPT',
            classificationSource: 'mongo_taxonomy',
            classificationConfidence: 'high',
            calc: { priceCcy: 'EUR' },
          },
        ],
      },
    };
    const compactRows = [
      { i: 'IE00B3YLTY66', k: 'ETF_EQ', l: 'All World', x: 3, p: 11.49, mw: 1 },
      { i: 'IE00B1FZS681', k: 'ETF_BD', l: 'Government bonds', x: 2, p: 156.38, mw: 3 },
    ];
    const getUniverseForLLM = jest.fn(async (_app, _db, { includeMembershipMeta }) =>
      compactRows.map((row, index) => ({
        ...row,
        ...(includeMembershipMeta ? { cat: index ? 'BD_GOV_INTERMEDIATE_OPT' : 'EQ_ALL_WORLD_CORE' } : {}),
      }))
    );
    const prompt = jest.fn(() => 'metadata-aware prompt');
    const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
    const result = await buildConstrainedAlternativeSuggestion({
      app: {},
      db: { collection: () => ({ updateOne, findOne: async () => doc }) },
      emailNorm: doc.userEmail,
      doc,
      traceId: 'compact-categories-test',
      loadInvestorDefaults: async () => ({
        result: {
          profile: { code: 'conservative' },
          constructionPolicy: { limits: { maxEquityPct: 35, maxCommoditiesPct: 5 } },
        },
      }),
      loadUserContentLocale: async () => 'it',
      getRequiredPortfolioBaseCurrencyFromDoc: () => 'EUR',
      normalizeRiskProfileValue: (value) => value,
      sanitizePortfolioInput: (value) => value,
      toInvestorDefaultsForLLM: (value) => value,
      mergeE2ERequestContext: async (_context, fn) => fn(),
      getUniverseForLLM,
      getExecutableUniverseForPrompt: async ({ universe }) => ({ universe }),
      portfolioConstrainedRebalancePrompt: prompt,
      generatePortfolioProposalWithWholeShareRetry: async ({ normalizeProposal }) => {
        const proposal = {
          summary_en: 'Test',
          strategy_en: 'Test',
          holdings: compactRows.map((row) => ({ isin: row.i, name: row.l, weight: 50 })),
          strengths: [],
          future_watchouts: [],
          warnings: [],
          error: null,
        };
        normalizeProposal(proposal);
        return { proposal };
      },
      isAiProviderError: () => false,
    });
    expect(result.status).toBe(200);
    expect(getUniverseForLLM).toHaveBeenCalledWith(
      expect.any(Object),
      expect.any(Object),
      expect.objectContaining({ compact: true, includeMembershipMeta: true }),
      expect.any(Object)
    );
    const promptInput = prompt.mock.calls[0][0];
    expect(promptInput.architectureRequirements).toEqual([['EQ_ALL_WORLD_CORE']]);
    expect(promptInput.candidateUniverse.find((row) => row.i === 'IE00B3YLTY66')).toMatchObject({
      cat: 'EQ_ALL_WORLD_CORE',
    });
    expect(result.body.proposal.asset_allocation).toMatchObject({ structured_products: 40, equities: 30, bonds: 30 });
    expect(result.body.proposal.constraints.residual_limit_breaches).toEqual([]);
    expect(updateOne).toHaveBeenCalledTimes(1);
  });

  test('recognizes an explicit certificate in a legacy stock-classified holding without changing saved data', () => {
    const original = {
      isin: 'US86311R3012',
      weight: 40,
      amountBase: 4000,
      assetClass: 'equity',
      productType: 'certificate',
      categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
      classificationSource: 'provider_inferred',
    };
    const saved = JSON.parse(JSON.stringify(original));
    const [certificate, stock] = normalizeConstrainedCurrentHoldings(
      [original, { isin: 'US0378331005', weight: 60, amountBase: 6000, assetClass: 'equity', productType: 'stock' }],
      10000
    );

    expect(certificate).toMatchObject({ assetClass: 'structured_products', productType: 'certificate', weight: 40 });
    expect(getAlternativeAllocationKey(certificate.assetClass, certificate.productType)).toBe('structured_products');
    expect(stock.assetClass).toBe('equity');
    expect(original).toEqual(saved);
  });

  test.each([undefined, null, '', ' \t '])(
    'retains a holding whose missing primary amount %j has a valid fallback',
    (amountBase) => {
      const holdings = [{ isin: 'IE00B4L5Y983', amountBase, amount: 1000 }];
      expect(normalizeConstrainedCurrentHoldings(holdings, 1000)).toEqual([
        expect.objectContaining({ isin: 'IE00B4L5Y983', amountBase: 1000, weight: 100 }),
      ]);
      expect(holdings[0].amountBase).toBe(amountBase);
    }
  );

  test.each([undefined, null, '', ' \t ', -1, NaN, Infinity])(
    'freezes a holding with unavailable or invalid amount %j',
    (amountBase) => {
      expect(
        getConstrainedHoldingEligibilityIssue({
          isin: 'IE00B4L5Y983',
          amountBase,
          assetClass: 'equity',
          classificationSource: 'provider',
          classificationConfidence: 'high',
          priceCcy: 'EUR',
        })
      ).toBe('holding_value_unavailable');
    }
  );

  test('keeps a weighted holding with no monetary evidence marked unavailable', () => {
    const [holding] = normalizeConstrainedCurrentHoldings(
      [
        {
          isin: 'IE00B4L5Y983',
          weight: 100,
          amountBase: null,
          assetClass: 'equity',
          classificationSource: 'provider',
          classificationConfidence: 'high',
          calc: { priceCcy: 'EUR' },
        },
      ],
      1000
    );
    expect(holding).toMatchObject({ weight: 100, amountBase: null });
    expect(getConstrainedHoldingEligibilityIssue(holding)).toBe('holding_value_unavailable');
  });

  test.each([0, '0'])('preserves an explicit zero amount %j in eligibility checks', (amountBase) => {
    expect(
      getConstrainedHoldingEligibilityIssue({
        isin: 'IE00B4L5Y983',
        amountBase,
        assetClass: 'equity',
        classificationSource: 'provider',
        classificationConfidence: 'high',
        priceCcy: 'EUR',
      })
    ).toBeNull();
  });

  test('maps compact universe kinds to client-facing asset classes', () => {
    expect(getAlternativeAllocationKey(null, 'ETF_EQ')).toBe('equities');
    expect(getAlternativeAllocationKey(null, 'ETF_BD')).toBe('bonds');
    expect(getAlternativeAllocationKey(null, 'ETF_CM')).toBe('commodities');
  });
  test('removes compact taxonomy codes from customer-facing narrative', () => {
    expect(sanitizeConstrainedNarrative('65% in ETF_EQ, 27% in ETF_BD e 5% in ETF_CM.', 'it')).toBe(
      '65% in ETF azionari, 27% in ETF obbligazionari e 5% in strumenti su materie prime.'
    );
  });
  test('keeps unverified hedge wording out of the alternative without changing source data', () => {
    expect(sanitizeAlternativeHoldingName('PIMCO Emerging Local Bond EUR Hdg Acc')).toBe(
      'PIMCO Emerging Local Bond EUR Acc'
    );
    expect(
      sanitizeAlternativeHoldingName('Verified EUR Hedged Fund', {
        hedgeStatus: 'hedged_to_eur',
      })
    ).toBe('Verified EUR Hedged Fund');
  });
  test('freezes holdings whose classification is not sufficiently verified', () => {
    expect(
      getConstrainedHoldingEligibilityIssue({
        isin: 'IE00B3YLTY66',
        amountBase: 800,
        assetClass: 'equity',
        classificationSource: 'inferred_fallback',
        classificationConfidence: 'low',
        priceCcy: 'EUR',
      })
    ).toBe('classification_unverified');
  });
  test('keeps incomplete structured products frozen and never creates an apply token', async () => {
    const updateOne = jest.fn(async () => ({
      matchedCount: 1,
    }));
    const db = {
      collection: jest.fn(() => ({
        updateOne,
      })),
    };
    const doc = {
      _id: 'portfolio-1',
      updatedAt: new Date('2026-07-31T10:00:00.000Z'),
      portfolioInput: {
        amount: 1000,
        baseCurrency: 'EUR',
        risk: 'balanced',
      },
      result: {
        holdings: [
          {
            isin: 'CH0000000001',
            name: 'Certificate',
            weight: 20,
            amountBase: 200,
            assetClass: 'structured_products',
            productType: 'certificate',
          },
          {
            isin: 'IE00B3YLTY66',
            name: 'Current equity',
            weight: 80,
            amountBase: 800,
            assetClass: 'equity',
            classificationSource: 'client_statement',
            classificationConfidence: 'high',
            calc: {
              priceCcy: 'EUR',
            },
          },
        ],
      },
    };
    const portfolioConstrainedRebalancePrompt = jest.fn(() => 'dedicated constrained prompt');
    const modelProposal = {
      summary_en: 'Alternative scenario.',
      strategy_en: 'Keep the frozen sleeve and improve the rest.',
      holdings: [
        {
          isin: 'IE00B14X4S71',
          name: 'Short bond 1',
          weight: 20,
        },
        { isin: 'IE00B14X4S72', name: 'Short bond 2', weight: 20 },
        { isin: 'IE00B14X4S73', name: 'Short bond 3', weight: 20 },
        { isin: 'IE00B14X4S74', name: 'Short bond 4', weight: 20 },
        { isin: 'IE00B14X4S75', name: 'Short bond 5', weight: 20 },
      ],
      strengths: [],
      future_watchouts: ['The frozen sleeve limits full alignment.'],
      warnings: ['Informational only.'],
      error: null,
    };
    const generatePortfolioProposalWithWholeShareRetry = jest.fn(async ({ normalizeProposal }) => {
      normalizeProposal(modelProposal);
      return {
        proposal: modelProposal,
        wholeShareIssues: [],
      };
    });
    const result = await buildConstrainedAlternativeSuggestion({
      app: {},
      db,
      emailNorm: 'user@example.com',
      doc,
      traceId: 'rb-constrained-test',
      logger: {
        info: jest.fn(),
      },
      loadInvestorDefaults: jest.fn(async () => ({
        result: {
          profile: {
            code: 'balanced',
            label: 'balanced',
          },
          constructionPolicy: {
            limits: {
              maxEquityPct: 60,
              minLiquidityPct: 0,
            },
          },
        },
      })),
      loadUserContentLocale: jest.fn(async () => 'it'),
      getRequiredPortfolioBaseCurrencyFromDoc: jest.fn(() => 'EUR'),
      normalizeRiskProfileValue: jest.fn(() => 'balanced'),
      sanitizePortfolioInput: jest.fn((value) => value),
      toInvestorDefaultsForLLM: jest.fn((value) => value),
      mergeE2ERequestContext: jest.fn(async (_context, fn) => fn()),
      getUniverseForLLM: jest.fn(async () =>
        ['IE00B14X4S71', 'IE00B14X4S72', 'IE00B14X4S73', 'IE00B14X4S74', 'IE00B14X4S75'].map((isin, index) => ({
          i: isin,
          l: `Short bond ${index + 1}`,
          ac: 'bonds',
          k: 'ETF_BOND',
        }))
      ),
      getExecutableUniverseForPrompt: jest.fn(async ({ universe }) => ({
        universe,
      })),
      portfolioConstrainedRebalancePrompt,
      generatePortfolioProposalWithWholeShareRetry,
      isAiProviderError: jest.fn(() => false),
      universeSetId: 'universe_set_default_v1',
      universeTaxonomyId: 'universe_taxonomy_v2_1',
      rebalanceAiTimeoutMs: 1000,
    });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      applyToken: null,
      mode: 'constrained_alternative',
      diagnostics: {
        informationalOnly: true,
        originalExecutionBlocked: true,
      },
    });
    expect(result.body.proposal.holdings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          isin: 'CH0000000001',
          weight: 20,
          amountBase: 200,
          constraint: 'frozen_missing_contract_data',
        }),
        expect.objectContaining({
          isin: 'IE00B14X4S71',
          weight: 16,
          amountBase: 160,
        }),
      ])
    );
    expect(result.body.proposal.constraints).toMatchObject({
      profile_alignment: 'not_measurable_subject_to_frozen_sleeve',
      turnover: {
        one_way_pct: 80,
        estimated_amount_base: 800,
        costs_taxes_and_market_movement_included: false,
      },
    });
    expect(portfolioConstrainedRebalancePrompt).toHaveBeenCalledWith(
      expect.objectContaining({
        frozenWeightPct: 20,
        modifiableWeightPct: 80,
      })
    );
    expect(updateOne).toHaveBeenCalledWith(
      {
        _id: 'portfolio-1',
        userEmail: 'user@example.com',
        updatedAt: doc.updatedAt,
      },
      expect.objectContaining({
        $set: expect.objectContaining({
          constrainedAlternativePreview: expect.objectContaining({
            traceId: 'rb-constrained-test',
          }),
        }),
      })
    );
  });
  test('rejects any model output that selects a frozen ISIN', () => {
    expect(() =>
      validateConstrainedModelProposal(
        {
          summary_en: 'Alternative scenario.',
          strategy_en: 'Strategy.',
          holdings: [
            {
              isin: 'CH0000000001',
              name: 'Certificate',
              weight: 100,
            },
          ],
          strengths: [],
          future_watchouts: [],
          warnings: [],
          error: null,
        },
        {
          allowedIsins: new Set(['CH0000000001']),
          frozenIsins: new Set(['CH0000000001']),
        }
      )
    ).toThrow(/attempted to modify frozen ISIN/i);
  });
  test('rejects a scenario that misses the direct-cash hard minimum', () => {
    expect(() =>
      validateConstrainedModelProposal(
        {
          summary_en: 'Scenario.',
          strategy_en: 'Strategy.',
          holdings: [
            {
              isin: 'IE00B14X4S71',
              name: 'Bond ETF',
              weight: 100,
            },
          ],
          strengths: [],
          future_watchouts: [],
          warnings: [],
          error: null,
        },
        {
          allowedIsins: new Set(['IE00B14X4S71']),
          frozenIsins: new Set(),
          allocationKeyByIsin: new Map([['IE00B14X4S71', 'bonds']]),
          minimumSleeveCashPct: 2,
        }
      )
    ).toThrow(/direct cash/i);
  });
  test('rejects overlapping or duplicated equity cores', () => {
    const proposal = {
      summary_en: 'Scenario.',
      strategy_en: 'Strategy.',
      holdings: [
        {
          isin: 'IE0000000001',
          name: 'All world',
          weight: 50,
        },
        {
          isin: 'IE0000000002',
          name: 'Developed world',
          weight: 50,
        },
      ],
      strengths: [],
      future_watchouts: [],
      warnings: [],
      error: null,
    };
    expect(() =>
      validateConstrainedModelProposal(proposal, {
        allowedIsins: new Set(['IE0000000001', 'IE0000000002']),
        frozenIsins: new Set(),
        categoryByIsin: new Map([
          ['IE0000000001', 'EQ_ALL_WORLD_CORE'],
          ['IE0000000002', 'EQ_DEV_WORLD_CORE'],
        ]),
      })
    ).toThrow(/overlapping/i);
  });
  test('requires the architecture categories selected by the shared shaper', () => {
    expect(() =>
      validateConstrainedModelProposal(
        {
          summary_en: 'Scenario.',
          strategy_en: 'Strategy.',
          holdings: [{ isin: 'IE0000000001', name: 'Bond', weight: 100 }],
          strengths: [],
          future_watchouts: [],
          warnings: [],
          error: null,
        },
        {
          allowedIsins: new Set(['IE0000000001']),
          frozenIsins: new Set(),
          categoryByIsin: new Map([['IE0000000001', 'BD_GLOBAL_AGG_CORE']]),
          requiredCategoryGroups: [['EQ_ALL_WORLD_CORE']],
        }
      )
    ).toThrow(/required construction categories/i);
  });
  test('reports a shared aggregate-budget breach on whole-portfolio weights', () => {
    const candidateUniverse = Object.assign(
      [
        {
          i: 'IE0000000001',
          l: 'Candidate bond',
          ac: 'bonds',
          k: 'ETF_BD',
          cap: 100,
          budgetGroup: 'testBondBudget',
        },
      ],
      { aggregateBudgets: { testBondBudget: 50 } }
    );
    const proposal = buildConstrainedAlternativeProposal({
      modelProposal: {
        holdings: [{ isin: 'IE0000000001', name: 'Candidate bond', weight: 100 }],
        strengths: [],
        future_watchouts: [],
        warnings: [],
      },
      frozenHoldings: [{ isin: 'CH0000000001', name: 'Frozen', weight: 20, amountBase: 200 }],
      modifiableHoldings: [],
      incompleteByIsin: new Map([['CH0000000001', ['barrier']]]),
      candidateUniverse,
      totalAmount: 1000,
      riskProfileResult: { constructionPolicy: { limits: { maxEquityPct: 60, maxCommoditiesPct: 8 } } },
      currentHoldings: [{ isin: 'CH0000000001', name: 'Frozen', weight: 20, amountBase: 200 }],
      frozenReasonByIsin: new Map([['CH0000000001', 'missing_contract_data']]),
    });
    expect(proposal.constraints.residual_limit_breaches).toContainEqual({
      limit: 'aggregate_budget_pct',
      required: 50,
      resulting: 80,
      identifier: 'testBondBudget',
    });
  });

  test.each([
    [40, 116.666667, 422],
    [30, 100, 200],
    [20, 87.5, 200],
  ])('checks cash feasibility before AI with %s%% frozen capital', async (frozenWeight, minimumCash, status) => {
    const doc = {
      _id: 'cash-feasibility-portfolio',
      portfolioInput: { amount: 1000, baseCurrency: 'EUR', risk: 'balanced', objective: 'cash_parking' },
      result: {
        holdings: [
          {
            isin: 'CH0000000001',
            weight: frozenWeight,
            amountBase: frozenWeight * 10,
            assetClass: 'structured_products',
            productType: 'certificate',
          },
          {
            isin: 'IE00B3YLTY66',
            weight: 100 - frozenWeight,
            amountBase: (100 - frozenWeight) * 10,
            assetClass: 'equity',
            classificationSource: 'provider',
            classificationConfidence: 'high',
            calc: { priceCcy: 'EUR' },
          },
        ],
      },
    };
    const updateOne = jest.fn(async () => ({ matchedCount: 1 }));
    const prompt = jest.fn(() => 'cash feasibility prompt');
    const generation = jest.fn(async ({ normalizeProposal }) => {
      const cashWeight = Math.min(100, minimumCash);
      const proposal = {
        summary_en: 'Cash allocation.',
        strategy_en: 'Respect the whole-portfolio cash minimum.',
        holdings: [
          { isin: 'LU0290358497', name: 'Synthetic cash', weight: cashWeight },
          ...(cashWeight < 100 ? [{ isin: 'IE00B14X4S71', name: 'Synthetic bond', weight: 100 - cashWeight }] : []),
        ],
        strengths: [],
        future_watchouts: [],
        warnings: [],
        error: null,
      };
      normalizeProposal(proposal);
      return { proposal };
    });
    const result = await buildConstrainedAlternativeSuggestion({
      app: {},
      db: { collection: () => ({ updateOne, findOne: async () => doc }) },
      emailNorm: 'cash-feasibility@example.test',
      doc,
      traceId: `cash-feasibility-${frozenWeight}`,
      loadInvestorDefaults: async () => ({ result: { profile: { code: 'balanced' } } }),
      loadUserContentLocale: async () => 'en',
      getRequiredPortfolioBaseCurrencyFromDoc: () => 'EUR',
      normalizeRiskProfileValue: (value) => value,
      sanitizePortfolioInput: (value) => value,
      toInvestorDefaultsForLLM: (value) => value,
      mergeE2ERequestContext: async (_context, fn) => fn(),
      getUniverseForLLM: async () => [
        { i: 'LU0290358497', l: 'Synthetic cash', ac: 'cash', k: 'ETF_MM', cat: 'CASH_MMF_CORE' },
        { i: 'IE00B14X4S71', l: 'Synthetic bond', ac: 'bonds', k: 'ETF_BD', cat: 'BD_EUR_SHORT_CORE' },
      ],
      getExecutableUniverseForPrompt: async ({ universe }) => ({ universe }),
      portfolioConstrainedRebalancePrompt: prompt,
      generatePortfolioProposalWithWholeShareRetry: generation,
      isAiProviderError: () => false,
    });
    expect(result.status).toBe(status);
    const expectedCalls = status === 200 ? 1 : 0;
    expect(prompt).toHaveBeenCalledTimes(expectedCalls);
    expect(generation).toHaveBeenCalledTimes(expectedCalls);
    expect(updateOne).toHaveBeenCalledTimes(expectedCalls);
    expect(result.body.details).toEqual(
      status === 422
        ? expect.objectContaining({ reason: 'MINIMUM_CASH_EXCEEDS_MODIFIABLE_SLEEVE', minimumSleeveCashPct: minimumCash })
        : undefined
    );
    expect(result.body.error).toBe(status === 422 ? 'CONSTRAINED_ALTERNATIVE_INVALID' : undefined);
    expect(prompt.mock.calls[0]?.[0]?.minimumSleeveCashPct).toBe(status === 200 ? minimumCash : undefined);
    expect(result.body.proposal?.asset_allocation?.cash).toBe(status === 200 ? 70 : undefined);
    expect(result.body.applyToken).toBe(status === 200 ? null : undefined);
  });
});
