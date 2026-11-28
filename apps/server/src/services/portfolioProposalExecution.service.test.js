const { buildPortfolioValidationRetryPrompt } = require('./portfolioProposalValidation.service');
const { buildWholeShareRetryPrompt } = require('../prompts/portfolio/wholeShareRetry.prompt');
const portfolioProposalExecutionService = require('./portfolioProposalExecution.service');
const portfolioInputNormalizationService = require('./portfolioInputNormalization.service');

const {
  enrichProposalHoldings: enrichPortfolioProposalHoldings,
  buildWholeShareExecutionSummary,
  generatePortfolioProposalWithWholeShareRetry,
  getWholeShareExecutionDriftIssues,
  isRetryableAiProviderError,
  normalizeProposalWeightPct,
  sanitizePortfolioInput,
} = portfolioProposalExecutionService;

describe('portfolio input normalization compatibility exports', () => {
  test.each(['allocationSum', 'getPortfolioInputQualityIssue', 'sanitizePortfolioInput'])(
    'keeps %s on the historical proposal-execution facade',
    (exportName) => {
      expect(portfolioProposalExecutionService[exportName]).toBe(portfolioInputNormalizationService[exportName]);
    }
  );
});

describe('whole-share execution quality', () => {
  test('treats proposal weights as percentage points at the 1% boundary', () => {
    expect(normalizeProposalWeightPct(65)).toBe(0.65);
    expect(normalizeProposalWeightPct(1)).toBe(0.01);
    expect(normalizeProposalWeightPct(0.5)).toBe(0.005);
  });

  test('keeps an over-budget execution visible and blocking', () => {
    const execution = buildWholeShareExecutionSummary(
      {
        holdings: [
          {
            isin: 'OVERWEIGHT',
            weight: 100,
            qty: 11,
            calc: { targetBase: 10000, price: 1000, fxRate: 1, priceCcy: 'EUR' },
          },
        ],
      },
      { capitalBase: 10000, baseCurrency: 'EUR' }
    );

    expect(execution).toMatchObject({
      investedAmountBase: 11000,
      realizedWeightPct: 110,
      executionResidualCashBase: -1000,
      executionResidualCashPct: -10,
    });
    expect(getWholeShareExecutionDriftIssues(execution)).toEqual(
      expect.arrayContaining([expect.objectContaining({ issueType: 'execution_over_budget', severity: 'blocking' })])
    );
  });

  test('keeps target weights separate from realizable weights and reports material drift', () => {
    const execution = buildWholeShareExecutionSummary(
      {
        holdings: [
          {
            isin: 'IE00B53SZB19',
            weight: 10,
            qty: 2,
            calc: { targetBase: 5000, price: 1708, fxRate: 1, priceCcy: 'USD' },
          },
          {
            isin: 'IE00B3YLTY66',
            weight: 90,
            qty: 300,
            calc: { targetBase: 45000, price: 145, fxRate: 1, priceCcy: 'USD' },
          },
        ],
      },
      { capitalBase: 50000, baseCurrency: 'USD' }
    );

    expect(execution).toMatchObject({
      complete: true,
      executionResidualCashBase: 3084,
      executionResidualCashPct: 6.168,
    });
    expect(execution.holdings[0]).toMatchObject({
      targetWeightPct: 10,
      realizedWeightPct: 6.832,
      weightDriftPct: -3.168,
    });
    expect(getWholeShareExecutionDriftIssues(execution)).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ issueType: 'execution_residual' }),
        expect.objectContaining({ issueType: 'holding_weight_drift', isin: 'IE00B53SZB19' }),
      ])
    );
  });

  test('counts whole-share residual toward an existing cash target', () => {
    const execution = buildWholeShareExecutionSummary(
      {
        asset_allocation: { equities: 0, bonds: 30, commodities: 0, cash: 70 },
        holdings: [
          {
            isin: 'GBP_MMF',
            assetClass: 'cash',
            categoryId: 'CASH_MMF_CORE',
            weight: 70,
            qty: 19,
            calc: { targetBase: 10500, price: 527.15, fxRate: 1, priceCcy: 'GBP' },
          },
          {
            isin: 'GBP_BOND',
            assetClass: 'cash',
            categoryId: 'CASH_ULTRASHORT_OPT',
            weight: 30,
            qty: 45,
            calc: { targetBase: 4500, price: 99.93, fxRate: 1, priceCcy: 'GBP' },
          },
        ],
      },
      { capitalBase: 15000, baseCurrency: 'GBP' }
    );

    expect(execution).toMatchObject({
      executionResidualCashPct: 3.2487,
      cashExecution: {
        targetWeightPct: 70,
        investedWeightPct: 66.7723,
        residualContributionPct: 3.2277,
        realizedWeightPct: 70,
        driftPct: 0,
        unallocatedResidualPct: 0.021,
      },
    });
    expect(getWholeShareExecutionDriftIssues(execution)).toEqual([]);
  });

  test('does not invent execution drift when pricing metadata is incomplete', () => {
    const execution = buildWholeShareExecutionSummary(
      { holdings: [{ isin: 'IE00B3YLTY66', weight: 100 }] },
      { capitalBase: 10000, baseCurrency: 'EUR' }
    );

    expect(execution.complete).toBe(false);
    expect(execution.executionResidualCashPct).toBeNull();
    expect(getWholeShareExecutionDriftIssues(execution)).toEqual([]);
  });

  test('does not report an over-budget target from per-holding currency rounding', () => {
    const capitalBase = 380135.75;
    const execution = buildWholeShareExecutionSummary(
      {
        holdings: [
          {
            isin: 'EQUITY',
            weight: 60,
            qty: 1,
            calc: { targetBase: capitalBase * 0.6, price: 1, fxRate: 1, priceCcy: 'USD' },
          },
          {
            isin: 'BOND',
            weight: 35,
            qty: 1,
            calc: { targetBase: capitalBase * 0.35, price: 1, fxRate: 1, priceCcy: 'USD' },
          },
          {
            isin: 'COMMODITY',
            weight: 5,
            qty: 1,
            calc: { targetBase: capitalBase * 0.05, price: 1, fxRate: 1, priceCcy: 'USD' },
          },
        ],
      },
      { capitalBase, baseCurrency: 'USD' }
    );

    expect(execution.targetAmountBase).toBe(capitalBase);
    expect(getWholeShareExecutionDriftIssues(execution)).not.toEqual(
      expect.arrayContaining([expect.objectContaining({ issueType: 'execution_target_over_budget' })])
    );
  });

  test('flags a concentrated holding drift above half a percentage point even when total residual is below two percent', () => {
    const execution = {
      executionResidualCashPct: 0.8,
      holdings: [
        {
          isin: 'IE00B579F325',
          targetWeightPct: 5,
          realizedWeightPct: 4.25,
          weightDriftPct: -0.75,
        },
      ],
    };

    expect(getWholeShareExecutionDriftIssues(execution)).toEqual([
      expect.objectContaining({
        issueType: 'holding_weight_drift',
        isin: 'IE00B579F325',
        maxHoldingAbsoluteDriftPct: 0.5,
      }),
    ]);
  });
});

describe('enrichProposalHoldings direct target amounts', () => {
  test.each([
    ['an unsupported document label', { categoryId: null, classificationSource: 'client_statement' }, {}],
    ['low-confidence document classification', { classificationConfidence: 'low' }, {}],
    ['authoritative catalog classification', {}, { inUniverse: true, classificationSource: 'mongo_taxonomy' }],
    ['authoritative provider classification', {}, { classificationSource: 'eodhd' }],
  ])('does not override provider classification with %s', async (_label, holdingOverrides, providerOverrides) => {
    const holding = {
      isin: 'US86311R3012',
      weight: 100,
      assetClass: 'structured_products',
      categoryId: 'DOCUMENT_STRUCTURED_CERTIFICATE',
      classificationSource: 'document_section',
      classificationConfidence: 'high',
      productType: 'certificate',
      ...holdingOverrides,
    };
    const providerAsset = {
      isin: holding.isin,
      symbol: 'GJS.US',
      price: 25,
      currency: 'USD',
      assetClass: 'equity',
      categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'high',
      inUniverse: false,
      ...providerOverrides,
    };
    const enriched = await enrichPortfolioProposalHoldings(
      { holdings: [holding] },
      {
        baseCurrency: 'EUR',
        budgetBase: 20000,
        resolvePortfolioAssetMap: jest.fn(async () => new Map([[holding.isin, providerAsset]])),
        symbolToSnapshot: jest.fn(async () => null),
        getFxRate: jest.fn(async () => ({ rate: 1.25, pair: 'EUR_USD' })),
      }
    );
    expect(enriched.holdings[0]).toMatchObject({
      assetClass: 'equity',
      categoryId: providerAsset.categoryId,
      classificationSource: providerAsset.classificationSource,
      qty: 1000,
      calc: { price: 25, fxRate: 1.25, priceCcy: 'USD' },
    });
  });

  test('calculates the exact 65/34/1 percentage targets without inflating 1% to 100%', async () => {
    const proposal = {
      holdings: [
        { isin: 'IE00B4WXJK79', symbol: 'IGLS.LSE', weight: 65, m: { px: 125.43, ccy: 'GBP' } },
        { isin: 'IE000WNEYKM1', symbol: 'GBPO.LSE', weight: 34, m: { px: 5.2695, ccy: 'GBP' } },
        { isin: 'LU0290358497', symbol: 'XEON.XETRA', weight: 1, m: { px: 149.871, ccy: 'EUR' } },
      ],
    };

    const enriched = await enrichPortfolioProposalHoldings(proposal, {
      baseCurrency: 'GBP',
      budgetBase: 75000,
      resolvePortfolioAssetMap: jest.fn(async () => new Map()),
      getFxRate: jest.fn(async (baseCurrency, priceCurrency) => ({
        rate: priceCurrency === 'EUR' ? 1.1706 : 1,
        pair: `${baseCurrency}_${priceCurrency}`,
        asOf: '2026-08-13',
      })),
    });

    const targetAmounts = enriched.holdings.map((holding) => holding.calc.targetBase);
    expect(targetAmounts[0]).toBeCloseTo(48750, 8);
    expect(targetAmounts[1]).toBeCloseTo(25500, 8);
    expect(targetAmounts[2]).toBeCloseTo(750, 8);
    expect(targetAmounts.reduce((sum, amount) => sum + amount, 0)).toBeCloseTo(75000, 8);
    expect(enriched.holdings.map((holding) => holding.qty)).toEqual([388, 4839, 5]);

    const execution = buildWholeShareExecutionSummary(enriched, {
      capitalBase: 75000,
      baseCurrency: 'GBP',
    });
    expect(execution).toMatchObject({
      complete: true,
      capitalBase: 75000,
      targetAmountBase: 75000,
      targetWeightPct: 100,
      investedAmountBase: 74806.1,
      realizedWeightPct: 99.7414,
      executionResidualCashBase: 193.9,
      executionResidualCashPct: 0.2585,
    });
    expect(execution.holdings[2]).toMatchObject({
      isin: 'LU0290358497',
      targetWeightPct: 1,
      targetAmountBase: 750,
      quantity: 5,
      investedAmountBase: 640.15,
      realizedWeightPct: 0.8535,
      weightDriftPct: -0.1465,
    });
    expect(getWholeShareExecutionDriftIssues(execution)).toEqual([]);
  });

  test('uses explicit holding amounts without redistributing them from rounded weights', async () => {
    const proposal = {
      holdings: [
        {
          isin: 'IE00B3YLTY66',
          name: 'ACWI IMI',
          symbol: 'IMID.LSE',
          weight: 76.92307692,
          amountBase: 150000,
          m: { px: 50, ccy: 'CHF' },
        },
        {
          isin: 'LU1681044993',
          name: 'MSCI Switzerland',
          symbol: 'CSWC.SW',
          weight: 11.53846154,
          amountBase: 22500,
          m: { px: 100, ccy: 'CHF' },
        },
      ],
    };

    const enriched = await enrichPortfolioProposalHoldings(proposal, {
      baseCurrency: 'CHF',
      budgetBase: 195000,
      useHoldingTargetBase: true,
      getFxRate: jest.fn(async () => ({
        rate: 1,
        pair: 'CHF_CHF',
        asOf: '2026-07-26',
      })),
    });

    expect(enriched.holdings).toEqual([
      expect.objectContaining({
        isin: 'IE00B3YLTY66',
        amountBase: 150000,
        calc: expect.objectContaining({ targetBase: 150000 }),
      }),
      expect.objectContaining({
        isin: 'LU1681044993',
        amountBase: 22500,
        calc: expect.objectContaining({ targetBase: 22500 }),
      }),
    ]);
  });
});

describe('sanitizePortfolioInput', () => {
  test('preserves the explicit all-equity risk usage', () => {
    expect(sanitizePortfolioInput({ riskUsage: 'all_equity' })).toEqual({
      riskUsage: 'all_equity',
    });
  });

  test.each(['1_3y', '3_7y', 'gt_7y'])('keeps %s without deriving horizonYears', (horizonBucket) => {
    const sanitized = sanitizePortfolioInput({ horizonBucket });
    expect(sanitized.horizonBucket).toBe(horizonBucket);
    expect(sanitized).not.toHaveProperty('horizonYears');
  });

  test('keeps and normalizes the new portfolio wizard fields', () => {
    const sanitized = sanitizePortfolioInput({
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      plannedWithdrawals: [
        {
          amount: '1200',
          date: '2027-06',
          probability: 'probable',
        },
        {
          amount: '2400',
          date: '2028-12',
          probability: 'possible',
        },
      ],
      riskUsage: 'more_defensive',
      incomeNeed: 'important',
      yieldPreference: 'distribution',
      risk: 'balanced',
      amount: '10000',
      periodicFrequency: 'monthly',
      periodicAmount: '250',
      baseCurrency: 'eur',
      currencyHedge: 'bonds_only',
      geos: ['global', 'usa', 'usa', 'invalid'],
      instruments: 'etf_plus_bonds',
      allocation: {
        equities: '35',
        bonds: 55,
        commodities: 5,
        cash: 5,
      },
      preferenceTags: ['defense_aerospace', 'healthcare', 'defense_aerospace', 'gold', 'ignored'],
      note: '  prefer low cost instruments  ',
      horizonYears: 5,
      ignored: 'remove-me',
    });

    expect(sanitized).toEqual({
      objective: 'moderate_growth',
      horizonBucket: '3_7y',
      plannedWithdrawals: [
        {
          amount: 1200,
          date: '2027-06',
          probability: 'probable',
        },
        {
          amount: 2400,
          date: '2028-12',
          probability: 'possible',
        },
      ],
      riskUsage: 'more_defensive',
      incomeNeed: 'important',
      risk: 'balanced',
      amount: 10000,
      periodicFrequency: 'monthly',
      periodicAmount: 250,
      baseCurrency: 'EUR',
      currencyHedge: 'bonds_only',
      geos: ['global', 'usa'],
      instruments: 'etf_plus_bonds',
      yieldPreference: 'distribution',
      allocation: {
        equities: 35,
        bonds: 55,
        commodities: 5,
        cash: 5,
      },
      preferenceTags: ['defense_aerospace', 'healthcare', 'gold'],
      note: 'prefer low cost instruments',
    });
  });

  test('removes invalid plannedWithdrawals and invalid allocation totals', () => {
    const sanitized = sanitizePortfolioInput({
      horizonBucket: '1_3y',
      plannedWithdrawals: [
        {
          amount: -1,
          date: '2027-99',
          probability: 'certain',
        },
      ],
      allocation: {
        equities: 60,
        bonds: 20,
        commodities: 10,
        cash: 5,
      },
      geos: [],
      riskUsage: 'invalid',
    });

    expect(sanitized).toEqual({ horizonBucket: '1_3y' });
  });

  test.each([undefined, []])('keeps the no-withdrawal behavior for %p', (plannedWithdrawals) => {
    const sanitized = sanitizePortfolioInput({ plannedWithdrawals });
    expect(sanitized).not.toHaveProperty('plannedWithdrawals');
  });

  test('keeps one valid planned withdrawal unchanged', () => {
    const plannedWithdrawal = { amount: 1500, date: '2027-09', probability: 'certain' };
    const sanitized = sanitizePortfolioInput({ plannedWithdrawals: [plannedWithdrawal] });
    expect(sanitized.plannedWithdrawals).toEqual([plannedWithdrawal]);
  });

  test('keeps valid withdrawals around an invalid record in their original order', () => {
    const first = { amount: 5000, date: '2027-06', probability: 'probable' };
    const invalid = { amount: -1, date: 'not-a-date', probability: 'certain' };
    const second = { amount: 8000, date: '2028-12', probability: 'possible' };

    const sanitized = sanitizePortfolioInput({ plannedWithdrawals: [first, invalid, second] });

    expect(sanitized.plannedWithdrawals).toEqual([first, second]);
  });

  test('does not invent preferences when they are missing', () => {
    expect(sanitizePortfolioInput({ incomeNeed: 'none' })).toEqual({ incomeNeed: 'none' });
    expect(sanitizePortfolioInput({})).toEqual({});
  });

  test('preserves explicit frontend defaults', () => {
    expect(
      sanitizePortfolioInput({
        riskUsage: 'auto',
        geos: ['global'],
        instruments: 'dont_know',
        yieldPreference: 'dont_know',
      })
    ).toEqual({
      riskUsage: 'auto',
      geos: ['global'],
      instruments: 'dont_know',
      yieldPreference: 'dont_know',
    });
  });

  test('normalizes runtime yieldPreference aliases without changing schema values', () => {
    expect(sanitizePortfolioInput({ yieldPreference: 'distributing' })).toEqual({
      yieldPreference: 'distribution',
    });
    expect(sanitizePortfolioInput({ yieldPreference: 'accumulating' })).toEqual({
      yieldPreference: 'accumulation',
    });
    expect(sanitizePortfolioInput({ yieldPreference: 'unknown' })).toEqual({
      yieldPreference: 'dont_know',
    });
  });

  test('keeps growth as a valid objective alias for prompt narration', () => {
    expect(sanitizePortfolioInput({ objective: 'growth' })).toEqual({
      objective: 'growth',
    });
  });
});

describe('generatePortfolioProposalWithWholeShareRetry validation retry', () => {
  test('uses the shared single retry to satisfy a soft proposal-review issue', async () => {
    const responses = [
      JSON.stringify({
        error: null,
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'CORE', weight: 100 }],
      }),
      JSON.stringify({
        error: null,
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [
          { isin: 'CORE', weight: 95 },
          { isin: 'DEFENCE', weight: 5 },
        ],
      }),
    ];
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };
    const buildProposalReviewRetryPrompt = jest.fn(() => 'PREFERENCE_RETRY');
    const evaluateProposalRetryIssues = jest.fn(({ proposal }) =>
      proposal.holdings.some((holding) => holding.isin === 'DEFENCE')
        ? []
        : [
            {
              code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
              retryKind: 'preference_alignment',
              severity: 'soft',
              candidateIsins: ['DEFENCE'],
            },
          ]
    );

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      evaluateProposalRetryIssues,
      buildProposalReviewRetryPrompt,
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(buildProposalReviewRetryPrompt).toHaveBeenCalledTimes(1);
    expect(result.proposal.holdings).toEqual(expect.arrayContaining([expect.objectContaining({ isin: 'DEFENCE' })]));
    expect(result.retryUsed).toBe(true);
    expect(result.retryReason).toBe('preference_alignment');
    expect(result.proposalRetryAudit).toEqual(
      expect.objectContaining({
        attempted: true,
        kind: 'preference_alignment',
        triggerIssueCodes: ['EXPLICIT_PREFERENCE_NOT_REPRESENTED'],
        outcome: 'resolved',
        originalProposalRetained: false,
      })
    );
    expect(result.attempts).toHaveLength(2);
  });

  test('allows a request-alignment retry to make the minimum asset-allocation change needed for an explicit add', async () => {
    const responses = [
      JSON.stringify({
        asset_allocation: { equities: 60, bonds: 40, commodities: 0, cash: 0 },
        holdings: [
          { isin: 'CORE', weight: 60 },
          { isin: 'BOND', weight: 40 },
        ],
      }),
      JSON.stringify({
        asset_allocation: { equities: 60, bonds: 30, commodities: 0, cash: 10 },
        holdings: [
          { isin: 'CORE', weight: 60 },
          { isin: 'BOND', weight: 30 },
          { isin: 'REQUESTED_CASH', weight: 10 },
        ],
      }),
    ];
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };
    const evaluateProposalRetryIssues = jest.fn(({ proposal }) =>
      proposal.holdings.some((holding) => holding.isin === 'REQUESTED_CASH')
        ? []
        : [
            {
              code: 'EXPLICIT_ADD_NOT_REPRESENTED',
              retryKind: 'request_alignment',
              severity: 'soft',
              allowAssetAllocationChange: true,
            },
          ]
    );

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      evaluateProposalRetryIssues,
      buildProposalReviewRetryPrompt: jest.fn(() => 'REQUEST_ALIGNMENT_RETRY'),
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.proposal.asset_allocation).toEqual({ equities: 60, bonds: 30, commodities: 0, cash: 10 });
    expect(result.retryReason).toBe('request_alignment');
    expect(result.executionRetryRejected).toBe(false);
    expect(result.proposalRetryAudit).toEqual(
      expect.objectContaining({
        kind: 'request_alignment',
        triggerIssueCodes: ['EXPLICIT_ADD_NOT_REPRESENTED'],
        outcome: 'resolved',
      })
    );
  });

  test('retains the first valid proposal when the one-time soft retry remains unresolved', async () => {
    const responses = [
      JSON.stringify({
        marker: 'first',
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'CORE', weight: 100 }],
      }),
      JSON.stringify({
        marker: 'second',
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'OTHER_CORE', weight: 100 }],
      }),
    ];
    const issue = {
      code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
      retryKind: 'preference_alignment',
      severity: 'soft',
      candidateIsins: ['DEFENCE'],
    };
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      evaluateProposalRetryIssues: jest.fn(() => [issue]),
      buildProposalReviewRetryPrompt: jest.fn(() => 'PREFERENCE_RETRY'),
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.accepted).toBe(true);
    expect(result.proposal.marker).toBe('first');
    expect(result.proposalRetryAudit).toEqual(
      expect.objectContaining({
        outcome: 'retry_unresolved_original_retained',
        originalProposalRetained: true,
        unresolvedIssueCodes: ['EXPLICIT_PREFERENCE_NOT_REPRESENTED'],
      })
    );
  });

  test('retains the first valid proposal when a soft retry introduces an execution issue', async () => {
    const responses = [
      JSON.stringify({
        marker: 'first',
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'CORE', weight: 100 }],
      }),
      JSON.stringify({
        marker: 'worse-retry',
        asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
        holdings: [{ isin: 'EXPENSIVE', weight: 100 }],
      }),
    ];
    const issue = {
      code: 'EXPLICIT_PREFERENCE_NOT_REPRESENTED',
      retryKind: 'preference_alignment',
      severity: 'soft',
    };
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      evaluateProposalRetryIssues: jest.fn(({ proposal }) => (proposal.marker === 'first' ? [issue] : [])),
      buildProposalReviewRetryPrompt: jest.fn(() => 'PREFERENCE_RETRY'),
      enrichProposalHoldings: jest.fn(async (proposal) =>
        proposal.marker === 'worse-retry'
          ? {
              ...proposal,
              holdings: [
                {
                  ...proposal.holdings[0],
                  qty: 9,
                  calc: { targetBase: 10000, price: 1000, fxRate: 1, priceCcy: 'EUR' },
                },
              ],
            }
          : proposal
      ),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.accepted).toBe(true);
    expect(result.proposal.marker).toBe('first');
    expect(result.proposalRetryAudit).toEqual(
      expect.objectContaining({
        outcome: 'retry_execution_invalid_original_retained',
        originalProposalRetained: true,
      })
    );
    expect(result.attempts[1]).toEqual(
      expect.objectContaining({ retryKind: 'preference_alignment', technicallyAccepted: false })
    );
  });

  test('does not spend a second proposal call when centralized review finds no issue', async () => {
    const aiService = {
      invokeAI: jest.fn(async () =>
        JSON.stringify({
          asset_allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
          holdings: [{ isin: 'CORE', weight: 100 }],
        })
      ),
    };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      evaluateProposalRetryIssues: jest.fn(() => []),
      buildProposalReviewRetryPrompt: jest.fn(() => 'PREFERENCE_RETRY'),
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(1);
    expect(result.retryUsed).toBe(false);
    expect(result.proposalRetryAudit).toEqual(expect.objectContaining({ attempted: false, outcome: 'not_needed' }));
  });

  test('uses the existing single retry when whole-share execution drift is material', async () => {
    const responses = [
      JSON.stringify({ error: null, holdings: [{ isin: 'EXPENSIVE', name: 'Expensive ETF', weight: 100 }] }),
      JSON.stringify({ error: null, holdings: [{ isin: 'CHEAPER', name: 'Cheaper ETF', weight: 100 }] }),
    ];
    const prompts = [];
    const aiService = {
      invokeAI: jest.fn(async (_setup, prompt) => {
        prompts.push(prompt);
        return responses.shift();
      }),
    };
    const buildExecutionRetryPrompt = jest.fn((prompt, issues) => `${prompt}\nEXECUTION_RETRY ${issues[0].issueType}`);
    const enrichProposalHoldings = jest.fn(async (proposal) => {
      const expensive = proposal.holdings[0].isin === 'EXPENSIVE';
      return {
        ...proposal,
        holdings: [
          {
            ...proposal.holdings[0],
            qty: expensive ? 9 : 100,
            calc: {
              targetBase: 10000,
              price: expensive ? 1000 : 100,
              fxRate: 1,
              priceCcy: 'EUR',
            },
          },
        ],
      };
    });

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: buildExecutionRetryPrompt,
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(buildExecutionRetryPrompt).toHaveBeenCalledWith(
      'ORIGINAL_PROMPT',
      expect.arrayContaining([expect.objectContaining({ issueType: 'execution_residual' })]),
      expect.objectContaining({ baseCurrency: 'EUR', currentAmount: 10000 })
    );
    expect(prompts[1]).toContain('EXECUTION_RETRY execution_residual');
    expect(result.enrichedProposal.holdings[0].isin).toBe('CHEAPER');
    expect(result.execution.executionResidualCashPct).toBe(0);
    expect(result.executionIssues).toEqual([]);
    expect(result.retryUsed).toBe(true);
  });

  test('rejects an execution-only retry that changes the decided asset allocation', async () => {
    const responses = [
      JSON.stringify({
        error: null,
        asset_allocation: { equities: 85, bonds: 15, commodities: 0, cash: 0 },
        holdings: [
          { isin: 'EXPENSIVE', name: 'Expensive equity ETF', weight: 85 },
          { isin: 'BOND', name: 'Bond ETF', weight: 15 },
        ],
      }),
      JSON.stringify({
        error: null,
        asset_allocation: { equities: 92, bonds: 8, commodities: 0, cash: 0 },
        holdings: [
          { isin: 'CHEAPER', name: 'Cheaper equity ETF', weight: 92 },
          { isin: 'BOND', name: 'Bond ETF', weight: 8 },
        ],
      }),
    ];
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };
    const enrichProposalHoldings = jest.fn(async (proposal) => ({
      ...proposal,
      holdings: proposal.holdings.map((holding) => ({
        ...holding,
        qty: holding.isin === 'EXPENSIVE' ? 8 : holding.weight,
        calc: {
          targetBase: holding.weight * 100,
          price: holding.isin === 'EXPENSIVE' ? 1000 : 100,
          fxRate: 1,
          priceCcy: 'EUR',
        },
      })),
    }));

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(() => 'EXECUTION_RETRY'),
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.proposal.asset_allocation).toEqual({ equities: 85, bonds: 15, commodities: 0, cash: 0 });
    expect(result.executionRetryRejected).toBe(true);
    expect(result.executionRetryRejection).toEqual(
      expect.objectContaining({ code: 'EXECUTION_RETRY_CHANGED_ASSET_ALLOCATION' })
    );
    expect(result.attempts[1]).toEqual(expect.objectContaining({ retryKind: 'execution_quality', accepted: false }));
  });

  test('observes material whole-share drift without retrying flows that did not opt in', async () => {
    const aiService = {
      invokeAI: jest.fn(async () =>
        JSON.stringify({ error: null, holdings: [{ isin: 'EXPENSIVE', name: 'Expensive ETF', weight: 100 }] })
      ),
    };
    const buildExecutionRetryPrompt = jest.fn();

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: buildExecutionRetryPrompt,
      enrichProposalHoldings: jest.fn(async (proposal) => ({
        ...proposal,
        holdings: [
          {
            ...proposal.holdings[0],
            qty: 9,
            calc: { targetBase: 10000, price: 1000, fxRate: 1, priceCcy: 'EUR' },
          },
        ],
      })),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(1);
    expect(buildExecutionRetryPrompt).not.toHaveBeenCalled();
    expect(result.executionIssues).toEqual(
      expect.arrayContaining([expect.objectContaining({ issueType: 'execution_residual' })])
    );
    expect(result.retryUsed).toBe(false);
  });

  test('fails closed when every execution-quality attempt is rejected', async () => {
    const aiService = {
      invokeAI: jest.fn(async () =>
        JSON.stringify({ error: null, holdings: [{ isin: 'EXPENSIVE', name: 'Expensive ETF', weight: 100 }] })
      ),
    };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(() => 'EXECUTION_RETRY'),
      enrichProposalHoldings: jest.fn(async (proposal) => ({
        ...proposal,
        holdings: [
          {
            ...proposal.holdings[0],
            qty: 9,
            calc: { targetBase: 10000, price: 1000, fxRate: 1, priceCcy: 'EUR' },
          },
        ],
      })),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(result.accepted).toBe(false);
    expect(result.attempts).toHaveLength(2);
    expect(result.attempts.every((attempt) => attempt.accepted === false)).toBe(true);
    expect(result.executionRetryRejected).toBe(true);
    expect(result.executionRetryRejection).toEqual(expect.objectContaining({ code: 'PORTFOLIO_EXECUTION_RETRY_EXHAUSTED' }));
  });

  test('accepts a non-blocking holding-only drift without spending an operational retry', async () => {
    const aiService = {
      invokeAI: jest.fn(async () =>
        JSON.stringify({ error: null, holdings: [{ isin: 'EXPENSIVE', name: 'Expensive ETF', weight: 100 }] })
      ),
    };
    const buildExecutionRetryPrompt = jest.fn(() => 'EXECUTION_RETRY');

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'GBP',
      budgetBase: 75000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: buildExecutionRetryPrompt,
      enrichProposalHoldings: jest.fn(async (proposal) => ({
        ...proposal,
        holdings: [
          {
            ...proposal.holdings[0],
            qty: 141,
            calc: { targetBase: 75000, price: 526.95, fxRate: 1, priceCcy: 'GBP' },
          },
        ],
      })),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(1);
    expect(buildExecutionRetryPrompt).not.toHaveBeenCalled();
    expect(result.accepted).toBe(true);
    expect(result.retryUsed).toBe(false);
    expect(result.execution.executionResidualCashPct).toBeLessThan(2);
    expect(result.executionIssues).toEqual([
      expect.objectContaining({ issueType: 'holding_weight_drift', isin: 'EXPENSIVE' }),
    ]);
    expect(result.attempts).toEqual([expect.objectContaining({ retryKind: 'initial', accepted: true })]);
  });

  test('accepts the 2026-08-29 import audit before its holding-only retry can make execution worse', async () => {
    const budgetBase = 28018.41;
    const proposal = {
      error: null,
      asset_allocation: { equities: 84, bonds: 16, commodities: 0, cash: 0 },
      holdings: [
        { isin: 'IE00B4L5Y983', name: 'World Dev', weight: 50 },
        { isin: 'IE00BKM4GZ66', name: 'EM IMI', weight: 10 },
        { isin: 'IE00B5BMR087', name: 'S&P 500', weight: 14 },
        { isin: 'IE000YU9K6K2', name: 'VanEck Space Innovators UCITS ETF', weight: 7 },
        { isin: 'IE000M7V94E1', name: 'VanEck Uranium and Nuclear Technologies UCITS ETF', weight: 3 },
        { isin: 'IE00BDBRDM35', name: 'Global Agg EUR-H', weight: 16 },
      ],
    };
    const executionByIsin = {
      IE00B4L5Y983: { price: 128.22, categoryId: 'EQ_DEV_WORLD_CORE', assetClass: 'equity' },
      IE00BKM4GZ66: { price: 47.79, categoryId: 'EQ_EM_CORE', assetClass: 'equity' },
      IE00B5BMR087: { price: 721.3, categoryId: 'EQ_US_BROAD_OPT', assetClass: 'equity' },
      IE000YU9K6K2: { price: 70.09, categoryId: 'EQ_THEME_SAT', assetClass: 'equity' },
      IE000M7V94E1: { price: 49.32, categoryId: 'EQ_THEME_SAT', assetClass: 'equity' },
      IE00BDBRDM35: { price: 4.89, categoryId: 'BD_GLOBAL_AGG_CORE', assetClass: 'bonds' },
    };
    const aiService = { invokeAI: jest.fn(async () => JSON.stringify(proposal)) };
    const buildExecutionRetryPrompt = jest.fn(() => 'EXECUTION_RETRY');

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: buildExecutionRetryPrompt,
      enrichProposalHoldings: jest.fn(async (generatedProposal) => ({
        ...generatedProposal,
        holdings: generatedProposal.holdings.map((holding) => {
          const execution = executionByIsin[holding.isin];
          const targetBase = (budgetBase * holding.weight) / 100;
          return {
            ...holding,
            categoryId: execution.categoryId,
            assetClass: execution.assetClass,
            qty: Math.floor(targetBase / execution.price),
            calc: { targetBase, price: execution.price, fxRate: 1, priceCcy: 'EUR' },
          };
        }),
      })),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      executionQualityMode: 'retry',
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(1);
    expect(buildExecutionRetryPrompt).not.toHaveBeenCalled();
    expect(result.accepted).toBe(true);
    expect(result.retryUsed).toBe(false);
    expect(result.execution.executionResidualCashPct).toBeLessThan(2);
    expect(result.executionIssues).toEqual([
      expect.objectContaining({
        issueType: 'holding_weight_drift',
        isin: 'IE00B5BMR087',
      }),
    ]);
    expect(result.attempts).toEqual([expect.objectContaining({ retryKind: 'initial', accepted: true })]);
  });

  test('forwards explicit operational pricing dependencies to final enrichment', async () => {
    const enrichProposalHoldings = jest.fn(async (proposal) => proposal);
    const resolvePortfolioAssetMap = jest.fn(async () => new Map());
    const symbolToSnapshot = jest.fn(async () => null);
    const getFxRate = jest.fn(async () => ({ pair: 'EUR_EUR', rate: 1, asOf: null }));

    await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService: {
        invokeAI: jest.fn(async () =>
          JSON.stringify({ error: null, holdings: [{ isin: 'IE00BDBRDM35', name: 'ETF', weight: 100 }] })
        ),
      },
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      enrichmentOptions: {
        resolvePortfolioAssetMap,
        symbolToSnapshot,
        getFxRate,
      },
      enrichProposalHoldings,
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
    });

    expect(enrichProposalHoldings).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        baseCurrency: 'EUR',
        budgetBase: 10000,
        resolvePortfolioAssetMap,
        symbolToSnapshot,
        getFxRate,
      })
    );
  });

  test('retries NO_VALID_ISINS once and accepts a valid second proposal', async () => {
    const responses = [
      JSON.stringify({ error: { code: 'NO_VALID_ISINS', message: 'No valid construction found.' }, holdings: [] }),
      JSON.stringify({ error: null, holdings: [{ isin: 'IE00BDBRDM35', weight: 100 }] }),
    ];
    const aiService = { invokeAI: jest.fn(async () => responses.shift()) };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      buildValidationRetryPrompt: buildPortfolioValidationRetryPrompt,
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      normalizeProposal: (proposal) => {
        if (proposal.error?.code !== 'NO_VALID_ISINS') return;
        const error = new Error('Model returned an error proposal.');
        error.validationIssue = {
          code: 'PORTFOLIO_PROPOSAL_MODEL_ERROR',
          details: { modelError: proposal.error },
        };
        throw error;
      },
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.proposal.error).toBeNull();
    expect(result.retryUsed).toBe(true);
  });

  test('stops after one NO_VALID_ISINS retry when the model refuses again', async () => {
    const response = JSON.stringify({
      error: { code: 'NO_VALID_ISINS', message: 'No valid construction found.' },
      holdings: [],
    });
    const aiService = { invokeAI: jest.fn(async () => response) };

    await expect(
      generatePortfolioProposalWithWholeShareRetry({
        prompt: 'ORIGINAL_PROMPT',
        system: 'system',
        baseCurrency: 'EUR',
        budgetBase: 10000,
        aiService,
        safeJsonParse: JSON.parse,
        buildWholeShareRetryPrompt: jest.fn(),
        buildValidationRetryPrompt: buildPortfolioValidationRetryPrompt,
        normalizeProposal: (proposal) => {
          const error = new Error('Model returned an error proposal.');
          error.validationIssue = {
            code: 'PORTFOLIO_PROPOSAL_MODEL_ERROR',
            details: { modelError: proposal.error },
          };
          throw error;
        },
      })
    ).rejects.toMatchObject({
      validationIssue: expect.objectContaining({ code: 'PORTFOLIO_PROPOSAL_MODEL_ERROR' }),
    });
    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
  });

  test('retries once when normalizeProposal returns a max single asset validation issue', async () => {
    const responses = [
      JSON.stringify({ holdings: [{ isin: 'IE00BDBRDM35', weight: 20 }] }),
      JSON.stringify({ holdings: [{ isin: 'IE00BDBRDM35', weight: 15 }] }),
    ];
    const prompts = [];
    const aiService = {
      invokeAI: jest.fn(async (_setup, prompt) => {
        prompts.push(prompt);
        return responses.shift();
      }),
    };
    const buildValidationRetryPrompt = jest.fn((prompt, issue) => `${prompt}\nVALIDATION_RETRY ${issue.code}`);

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      buildValidationRetryPrompt,
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      normalizeProposal: (proposal) => {
        const maxWeight = Math.max(...proposal.holdings.map((holding) => holding.weight));
        if (maxWeight > 15) {
          const error = new Error('max single exceeded');
          error.validationIssue = {
            code: 'PORTFOLIO_MAX_SINGLE_ASSET_EXCEEDED',
            details: { isin: 'IE00BDBRDM35', weight: maxWeight, maxSingleAssetPct: 15 },
          };
          throw error;
        }
      },
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(buildValidationRetryPrompt).toHaveBeenCalledWith(
      'ORIGINAL_PROMPT',
      expect.objectContaining({
        code: 'PORTFOLIO_MAX_SINGLE_ASSET_EXCEEDED',
      }),
      expect.objectContaining({
        baseCurrency: 'EUR',
        currentAmount: 10000,
        proposal: expect.objectContaining({
          holdings: [{ isin: 'IE00BDBRDM35', weight: 20 }],
        }),
      })
    );
    expect(prompts[1]).toContain('VALIDATION_RETRY PORTFOLIO_MAX_SINGLE_ASSET_EXCEEDED');
    expect(result.proposal.holdings[0].weight).toBe(15);
    expect(result.retryUsed).toBe(true);
  });

  test.each([
    ['timeout', { code: 'ECONNABORTED', isTimeout: true }],
    ['HTTP 429', { status: 429 }],
    ['HTTP 503', { response: { status: 503 } }],
  ])('retries once on transient AI provider %s before parsing the proposal', async (_label, properties) => {
    const transientError = Object.assign(new Error('temporary provider failure'), {
      provider: 'openai',
      ...properties,
    });

    const aiService = {
      invokeAI: jest
        .fn()
        .mockRejectedValueOnce(transientError)
        .mockResolvedValueOnce(JSON.stringify({ holdings: [{ isin: 'IE00BDBRDM35', weight: 100 }] })),
    };

    const result = await generatePortfolioProposalWithWholeShareRetry({
      prompt: 'ORIGINAL_PROMPT',
      system: 'system',
      baseCurrency: 'EUR',
      budgetBase: 10000,
      aiService,
      safeJsonParse: JSON.parse,
      buildWholeShareRetryPrompt: jest.fn(),
      enrichProposalHoldings: jest.fn(async (proposal) => proposal),
      getWholeShareAmountIssueHoldings: jest.fn(() => []),
      aiProviderRetryBackoffMs: 0,
    });

    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
    expect(result.proposal.holdings[0].isin).toBe('IE00BDBRDM35');
    expect(result.aiProviderRetryCount).toBe(1);
    expect(result.retryUsed).toBe(false);
  });

  test('returns the provider error after one retry when HTTP 503 repeats', async () => {
    const providerError = Object.assign(new Error('service unavailable'), { provider: 'openai', status: 503 });
    const aiService = { invokeAI: jest.fn().mockRejectedValue(providerError) };

    await expect(
      generatePortfolioProposalWithWholeShareRetry({
        prompt: 'ORIGINAL_PROMPT',
        system: 'system',
        baseCurrency: 'EUR',
        budgetBase: 10000,
        aiService,
        safeJsonParse: JSON.parse,
        buildWholeShareRetryPrompt: jest.fn(),
        aiProviderRetryBackoffMs: 0,
      })
    ).rejects.toMatchObject({ status: 503, aiProviderRetryCount: 1 });
    expect(aiService.invokeAI).toHaveBeenCalledTimes(2);
  });

  test.each([400, 422])('does not retry non-transient HTTP %i', async (status) => {
    const providerError = Object.assign(new Error('non-retryable provider error'), { provider: 'openai', status });
    const aiService = { invokeAI: jest.fn().mockRejectedValue(providerError) };

    await expect(
      generatePortfolioProposalWithWholeShareRetry({
        prompt: 'ORIGINAL_PROMPT',
        system: 'system',
        baseCurrency: 'EUR',
        budgetBase: 10000,
        aiService,
        safeJsonParse: JSON.parse,
        buildWholeShareRetryPrompt: jest.fn(),
        aiProviderRetryBackoffMs: 0,
      })
    ).rejects.toMatchObject({ status, aiProviderRetryCount: 0 });
    expect(aiService.invokeAI).toHaveBeenCalledTimes(1);
  });
});

describe('isRetryableAiProviderError', () => {
  test.each([
    ['status', 429],
    ['statusCode', 500],
    ['response.status', 502],
    ['status', 503],
    ['cause.status', 504],
    ['status', 520],
  ])('accepts transient HTTP status from %s: %i', (path, status) => {
    let statusShape = { [path]: status };
    if (path === 'response.status') statusShape = { response: { status } };
    if (path === 'cause.status') statusShape = { cause: { status } };
    expect(isRetryableAiProviderError({ provider: 'openai', ...statusShape })).toBe(true);
  });

  test.each([400, 401, 403, 404, 422])('rejects non-transient HTTP status %i', (status) => {
    expect(isRetryableAiProviderError({ provider: 'openai', status })).toBe(false);
  });
});

describe('buildPortfolioValidationRetryPrompt', () => {
  test('builds a defensive currency retry using only compatible candidates from the same universe', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_DEFENSIVE_CURRENCY_INCOMPATIBLE',
      details: {
        isin: 'IE00BDBRDM35',
        baseCurrency: 'CHF',
        currencyHedge: 'bonds_only',
        quoteCurrency: 'EUR',
        hedged: true,
        hedgeTo: 'EUR',
      },
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('IE00BDBRDM35 is hedged to EUR');
    expect(retryPrompt).toContain('explicitly hedged to CHF or unhedged and quoted in CHF');
    expect(retryPrompt).toContain('Do not weaken the requested currency protection');
  });

  test('builds an exact-allocation retry prompt for all-equity mode', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_ALL_EQUITY_ALLOCATION_REQUIRED',
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('exactly 100% equities, 0% bonds, 0% commodities and 0% cash');
    expect(retryPrompt).toContain('Every selected holding must be an equity instrument');
    expect(retryPrompt).toContain('Do not use leverage');
  });

  test('builds a profile-consistent retry prompt with the health risk classification', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_PROFILE_CONSISTENT_RISK_MISMATCH',
      details: { investorRisk: 'aggressive', portfolioRisk: 'conservative' },
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('riskUsage=profile_consistent');
    expect(retryPrompt).toContain('Investor risk: aggressive');
    expect(retryPrompt).toContain('Inferred portfolio risk: conservative');
    expect(retryPrompt).toContain('equities <= 45% AND bonds + cash >= 35%');
    expect(retryPrompt).toContain('equities >= 75% AND bonds + cash <= 20%');
  });

  test('builds a managed-universe retry prompt for outside candidate universe ISINs', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_HOLDING_OUTSIDE_CANDIDATE_UNIVERSE',
      details: { isin: 'US0378331005' },
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('used an ISIN outside the candidate universe');
    expect(retryPrompt).toContain('US0378331005');
    expect(retryPrompt).toContain('Use ONLY ISINs explicitly listed in the same candidate universe');
  });

  test('builds a structural retry prompt for a duplicate ISIN', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_DUPLICATE_ISIN',
      details: {
        isin: 'IE00BDFL4P12',
        conflictingRows: [
          {
            matchingCandidateName: 'Global Govt GBP-H (Dist)',
            matchingCandidateIsin: 'IE00BDFK3H31',
          },
          {
            matchingCandidateName: 'Commodities',
            matchingCandidateIsin: 'IE00BDFL4P12',
          },
        ],
      },
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('Duplicate ISIN: IE00BDFL4P12');
    expect(retryPrompt).toContain('Every final holding must use a distinct ISIN');
    expect(retryPrompt).toContain('copy the exact matching candidate label');
    expect(retryPrompt).toContain('Global Govt GBP-H (Dist) -> IE00BDFK3H31');
    expect(retryPrompt).toContain('Commodities -> IE00BDFL4P12');
  });

  test('builds a candidate-cap retry prompt with exact mappings for a confused ISIN and label', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt(
      'ORIGINAL_PROMPT',
      {
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
        details: {
          isin: 'IE00BDFL4P12',
          weight: 30,
          cap: 8,
          candidateName: 'Commodities',
          requestedName: 'Global Govt GBP-H (Dist)',
          matchingCandidateName: 'Global Govt GBP-H (Dist)',
          matchingCandidateIsin: 'IE00BDFK3H31',
        },
      },
      {
        proposal: {
          asset_allocation: { equities: 20, bonds: 50, commodities: 30, cash: 0 },
          holdings: [
            { isin: 'IE00BDFL4P12', name: 'Untrusted model label', weight: 30, ignored: 'remove-me' },
            { isin: 'IE00BDFK3H31', name: 'Global Govt GBP-H (Dist)', weight: 50 },
            { isin: 'IE00B4L5Y983', name: 'World equity', weight: 20 },
          ],
          summary_en: 'Do not copy the full previous response.',
        },
      }
    );

    expect(retryPrompt).toContain('Exact candidate mapping: Commodities -> IE00BDFL4P12');
    expect(retryPrompt).toContain('the exact matching candidate is Global Govt GBP-H (Dist) -> IE00BDFK3H31');
    expect(retryPrompt).toContain('Previous proposal to repair (compact server snapshot):');
    expect(retryPrompt).toContain(
      '{"asset_allocation":{"equities":20,"bonds":50,"commodities":30,"cash":0},"holdings":[{"isin":"IE00BDFL4P12","weight":30},{"isin":"IE00BDFK3H31","weight":50},{"isin":"IE00B4L5Y983","weight":20}]}'
    );
    expect(retryPrompt).toContain('Preserve asset_allocation exactly when feasible.');
    expect(retryPrompt).toContain('preferably inside the same asset class');
    expect(retryPrompt).not.toContain('Untrusted model label');
    expect(retryPrompt).not.toContain('remove-me');
    expect(retryPrompt).not.toContain('Do not copy the full previous response.');
  });

  test('keeps candidate-cap retry backward compatible when no previous proposal is available', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
      details: { isin: 'IE00BDFL4P12', weight: 30, cap: 8 },
    });

    expect(retryPrompt).toContain('Fix only this issue.');
    expect(retryPrompt).not.toContain('Previous proposal to repair');
    expect(retryPrompt).not.toContain('Minimal repair requirements:');
  });

  test.each([
    [
      'PORTFOLIO_HOLDING_WEIGHTS_SUM_INVALID',
      { sum: 90 },
      ['Holdings weight sum: 90%', 'all holding weights must sum exactly to 100'],
    ],
    [
      'PORTFOLIO_ASSET_ALLOCATION_INCOHERENT',
      { key: 'cash', declared: 20, computed: 40 },
      ['cash: declared 20%, computed from holdings 40%', 'asset_allocation must use non-negative integers'],
    ],
  ])('builds a structural validation retry prompt for %s', (code, details, expectedTexts) => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', { code, details });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('previous proposal was structurally inconsistent');
    expect(retryPrompt).toContain('same client objective, riskUsage, horizon, income need, planned withdrawals');
    expectedTexts.forEach((text) => expect(retryPrompt).toContain(text));
  });

  test('builds a structural retry prompt for a zero-weight holding', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_HOLDING_WEIGHT_INVALID',
      details: { isin: 'IE00BDFK3H31', weight: 0 },
    });

    expect(retryPrompt).toContain('IE00BDFK3H31: weight 0%');
    expect(retryPrompt).toContain('Remove any zero-weight holding');
    expect(retryPrompt).toContain('positive integer');
  });

  test('keeps defensive replacements in the requested base currency during an execution retry', () => {
    const retryPrompt = buildWholeShareRetryPrompt(
      'ORIGINAL_PROMPT',
      [
        {
          issueType: 'execution_residual',
          executionResidualCashPct: 3,
          executionResidualCashBase: 300,
          maxTotalResidualPct: 2,
        },
      ],
      { baseCurrency: 'USD', currentAmount: 10000, targetAssetAllocation: { equities: 60, bonds: 40, cash: 0 } }
    );

    expect(retryPrompt).toContain('Preserve the requested currency-hedge mode');
    expect(retryPrompt).toContain('explicitly hedged to USD');
    expect(retryPrompt).toContain('unhedged and quoted in USD');
  });

  test('builds a retry prompt for hard allocation limit violations', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_MAX_EQUITY_EXCEEDED',
      details: { equities: 36, maxEquityPct: 25 },
    });

    expect(retryPrompt).toContain('violated a hard asset-allocation limit');
    expect(retryPrompt).toContain('equity allocation');
    expect(retryPrompt).toContain('36%');
    expect(retryPrompt).toContain('must not exceed 25%');
    expect(retryPrompt).toContain('adapt it minimally to respect the client risk profile');
  });

  test('builds a focused retry prompt when an adaptation increases equity without a growth request', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_ADAPTATION_EQUITY_INCREASE_NOT_REQUESTED',
      details: { equities: 60, maxEquityPct: 50 },
    });

    expect(retryPrompt).toContain('equity allocation');
    expect(retryPrompt).toContain('must not exceed 50%');
    expect(retryPrompt).toContain('finance new thematic equity holdings by reducing other equity holdings');
  });

  test('builds a retry prompt for a missing selected architecture component', () => {
    const retryPrompt = buildPortfolioValidationRetryPrompt('ORIGINAL_PROMPT', {
      code: 'PORTFOLIO_EQUITY_ARCHITECTURE_NOT_RESPECTED',
      details: {
        architecture: 'modular_core',
        missingRequirements: [['EQ_EM_CORE']],
      },
    });

    expect(retryPrompt).toContain('ORIGINAL_PROMPT');
    expect(retryPrompt).toContain('Selected architecture: modular_core');
    expect(retryPrompt).toContain('one holding from: EQ_EM_CORE');
    expect(retryPrompt).toContain('same candidate universe');
  });
});
