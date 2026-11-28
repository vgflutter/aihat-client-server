const {
  buildPortfolioPolicyAlignmentReview,
  loadPortfolioPolicyAssetMetadata,
} = require('./portfolioPolicyAlignmentReview.service');

function proposal(allocation, holdings = []) {
  return {
    asset_allocation: allocation,
    holdings,
    warnings: [],
  };
}

function riskProfile(maxEquityPct, maxCommoditiesPct, budgets = {}) {
  return {
    constructionPolicy: {
      limits: { maxEquityPct, maxCommoditiesPct },
      budgets,
    },
  };
}

describe('portfolio policy alignment review', () => {
  test('reports deterministic limit violations without changing holdings', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 30, bonds: 40, commodities: 20, cash: 10 }),
      riskProfileResult: riskProfile(60, 8),
      portfolioInput: { riskUsage: 'auto' },
    });

    expect(review).toEqual({
      version: 1,
      status: 'outside_policy',
      assessmentMode: 'disclosure_only',
      holdingsModified: false,
      violations: [{ code: 'COMMODITIES_LIMIT_EXCEEDED', actualPct: 20, allowedPct: 8 }],
      preferenceDeviations: [],
    });
  });

  test('reports an explicit all-equity preference separately from policy limits', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 40, bonds: 30, commodities: 20, cash: 10 }),
      riskProfileResult: riskProfile(100, 15),
      portfolioInput: { riskUsage: 'all_equity' },
    });

    expect(review.status).toBe('outside_policy');
    expect(review.violations).toEqual([{ code: 'COMMODITIES_LIMIT_EXCEEDED', actualPct: 20, allowedPct: 15 }]);
    expect(review.preferenceDeviations).toEqual([
      { code: 'ALL_EQUITY_PREFERENCE_NOT_MET', actualPct: 40, expectedPct: 100 },
    ]);
  });

  test('returns aligned when limits and explicit preferences are respected', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 50, bonds: 45, commodities: 5, cash: 0 }),
      riskProfileResult: riskProfile(60, 8),
      portfolioInput: { riskUsage: 'profile_consistent' },
    });

    expect(review.status).toBe('aligned');
    expect(review.violations).toEqual([]);
    expect(review.preferenceDeviations).toEqual([]);
  });

  test('reports aggregate construction-budget violations on an imported portfolio', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 55, bonds: 32, commodities: 7, cash: 6 }, [
        { categoryId: 'EQ_SECTOR_SAT', assetClass: 'equity', weight: 12 },
        { categoryId: 'EQ_THEME_SAT', assetClass: 'equity', weight: 9 },
        { categoryId: 'ALT_CRYPTO_ETP_SAT', assetClass: 'alternatives', weight: 7 },
      ]),
      riskProfileResult: riskProfile(60, 8, { satellites: 10, crypto: 0 }),
      portfolioInput: { riskUsage: 'auto' },
    });

    expect(review.status).toBe('outside_policy');
    expect(review.violations).toEqual([
      {
        code: 'AGGREGATE_BUDGET_EXCEEDED',
        budgetGroup: 'satellites',
        actualPct: 21,
        allowedPct: 10,
      },
      {
        code: 'AGGREGATE_BUDGET_EXCEEDED',
        budgetGroup: 'crypto',
        actualPct: 7,
        allowedPct: 0,
      },
    ]);
  });

  test('counts provider-classified company shares in the aggregate single-stock budget', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 20, bonds: 70, commodities: 0, cash: 10 }, [
        {
          categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
          assetClass: 'equity',
          weight: 12.34,
        },
        {
          categoryId: 'PROVIDER_FALLBACK_EQUITY',
          assetClass: 'equity',
          weight: 7.66,
        },
      ]),
      riskProfileResult: riskProfile(60, 8, { singleStocks: 10, tilts: 15 }),
      portfolioInput: { riskUsage: 'auto' },
    });

    expect(review.violations).toContainEqual({
      code: 'AGGREGATE_BUDGET_EXCEEDED',
      budgetGroup: 'singleStocks',
      actualPct: 12.34,
      allowedPct: 10,
    });
  });

  test('discloses currency-hedge deviations on an imported portfolio without changing holdings', () => {
    const holdings = [
      { isin: 'EQUITY', assetClass: 'equity', weight: 60 },
      { isin: 'BOND', assetClass: 'bonds', weight: 40 },
    ];
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 60, bonds: 40, commodities: 0, cash: 0 }, holdings),
      riskProfileResult: riskProfile(80, 8),
      portfolioInput: { baseCurrency: 'EUR', currencyHedge: 'all' },
      assetMetadataByIsin: new Map([
        ['EQUITY', { hedged: false, quoteCurrency: 'USD', k: 'ETF_EQ' }],
        ['BOND', { hedged: true, hedgeTo: 'EUR', quoteCurrency: 'USD', k: 'ETF_BD' }],
      ]),
    });

    expect(review.status).toBe('outside_policy');
    expect(review.preferenceDeviations).toEqual([
      expect.objectContaining({
        code: 'FX_PREFERENCE_DEVIATION',
        mode: 'reduce_fx_risk',
        baseCurrency: 'EUR',
        actualMismatchPct: 60,
        unverifiedPct: 0,
        holdings: [expect.objectContaining({ isin: 'EQUITY', reason: 'EXPLICITLY_UNHEDGED' })],
      }),
    ]);
  });

  test('assesses only defensive holdings for bonds-only currency protection', () => {
    const review = buildPortfolioPolicyAlignmentReview({
      proposal: proposal({ equities: 70, bonds: 30, commodities: 0, cash: 0 }, [
        { isin: 'EQUITY', assetClass: 'equity', weight: 70 },
        { isin: 'BOND', assetClass: 'bonds', weight: 30 },
      ]),
      riskProfileResult: riskProfile(80, 8),
      portfolioInput: { baseCurrency: 'CHF', currencyHedge: 'bonds_only' },
      assetMetadataByIsin: new Map([
        ['EQUITY', { hedged: false, quoteCurrency: 'USD', k: 'ETF_EQ' }],
        ['BOND', { hedged: false, quoteCurrency: 'EUR', k: 'ETF_BD' }],
      ]),
    });

    expect(review.preferenceDeviations[0]).toEqual(
      expect.objectContaining({
        code: 'FX_PREFERENCE_DEVIATION',
        actualMismatchPct: 30,
        holdings: [expect.objectContaining({ isin: 'BOND', reason: 'DEFENSIVE_CURRENCY_NOT_ALIGNED' })],
      })
    );
  });

  test('loads hedge metadata for selected holdings only', async () => {
    const toArray = jest
      .fn()
      .mockResolvedValue([{ _id: 'EQUITY', quoteCurrency: 'USD', hedged: false, hedgeTo: null, k: 'ETF_EQ' }]);
    const find = jest.fn(() => ({ toArray }));
    const db = { collection: jest.fn(() => ({ find })) };

    const metadata = await loadPortfolioPolicyAssetMetadata(db, [{ isin: 'equity' }]);

    expect(metadata.get('EQUITY')).toEqual(expect.objectContaining({ hedged: false, quoteCurrency: 'USD' }));
    expect(find).toHaveBeenCalledWith(
      expect.objectContaining({ $or: expect.any(Array) }),
      expect.objectContaining({ projection: expect.objectContaining({ hedgeTo: 1 }) })
    );
  });
});
