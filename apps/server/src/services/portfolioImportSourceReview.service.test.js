const { buildPortfolioImportSourceReview, isUnresolvableSourceHolding } = require('./portfolioImportSourceReview.service');

describe('portfolio import source review', () => {
  test('discloses unresolved source holdings and their reallocated capital', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [
          {
            isin: 'IE00B4L5Y983',
            amount: 9000,
            weightPct: 90,
            verification: { providerStatus: 'verified' },
          },
          {
            isin: 'zz0000000032',
            amount: 1000,
            weight: 0.1,
            marketData: { providerStatus: 'unavailable' },
            verification: {
              inUniverse: false,
              providerSymbolResolved: false,
              historicalAvailable: false,
            },
          },
        ],
      },
      proposal: {
        holdings: [
          { isin: 'IE00B4L5Y983' },
          {
            isin: 'IE00B3WJKG14',
            name: 'iShares Core MSCI World',
            weight: 25,
            calc: { targetBase: 2500 },
          },
        ],
      },
    });

    expect(review).toEqual({
      version: 3,
      status: 'completed_with_exclusions',
      assessmentMode: 'post_generation_disclosure',
      excludedHoldings: [
        {
          isin: 'ZZ0000000032',
          name: null,
          sourceWeightPct: 10,
          sourceAmountBase: 1000,
          reason: 'UNRESOLVABLE_INSTRUMENT',
        },
      ],
      addedHoldings: [
        {
          isin: 'IE00B3WJKG14',
          name: 'iShares Core MSCI World',
          proposedWeightPct: 25,
          proposedAmountBase: 2500,
        },
      ],
      excludedWeightPct: 10,
      excludedAmountBase: 1000,
      capitalReallocated: true,
      userConsent: {
        mode: 'explicit_improve_action',
        confirmed: true,
      },
    });
  });

  test('returns a completed review when every source holding is resolvable', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [{ isin: 'IE00B4L5Y983', verification: { providerStatus: 'verified' } }],
      },
      proposal: { holdings: [{ isin: 'IE00B4L5Y983' }] },
    });

    expect(review.status).toBe('completed');
    expect(review.excludedHoldings).toEqual([]);
    expect(review.addedHoldings).toEqual([]);
    expect(review.capitalReallocated).toBe(false);
  });

  test('does not classify a verified inline holding as unresolvable', () => {
    expect(
      isUnresolvableSourceHolding({
        verification: {
          providerStatus: 'verified',
          inUniverse: false,
          providerSymbolResolved: true,
          historicalAvailable: true,
        },
      })
    ).toBe(false);
  });

  test('uses positive universe and history evidence before a generic provider status', () => {
    expect(
      isUnresolvableSourceHolding({
        marketData: { providerStatus: 'unavailable', inUniverse: true, historicalAvailable: true },
        verification: {
          providerStatus: 'unavailable',
          inUniverse: true,
          providerSymbolResolved: true,
          historicalAvailable: true,
        },
      })
    ).toBe(false);
  });

  test('distinguishes FX exclusions from recognized holdings not selected by the proposal', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [
          {
            isin: 'IE0004WPSAM9',
            weightPct: 10,
            verification: {
              providerStatus: 'unavailable',
              inUniverse: true,
              providerSymbolResolved: true,
              historicalAvailable: true,
            },
          },
          { isin: 'IE00B4L5YC18', weightPct: 5, verification: { providerStatus: 'verified' } },
        ],
      },
      proposal: { holdings: [] },
      shortlistReview: {
        currencyCompatibility: {
          excluded: [{ isin: 'IE0004WPSAM9', reason: 'third_currency_hedge_incompatible' }],
        },
      },
    });

    expect(review.excludedHoldings).toEqual([
      expect.objectContaining({ isin: 'IE0004WPSAM9', reason: 'EXCLUDED_BY_FX_POLICY' }),
      expect.objectContaining({ isin: 'IE00B4L5YC18', reason: 'RECOGNIZED_NOT_SELECTED' }),
    ]);
  });

  test('identifies a source holding excluded explicitly by the user', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [{ isin: 'IE00B4L5Y983', weightPct: 20, verification: { providerStatus: 'verified' } }],
      },
      proposal: { holdings: [] },
      requestedChanges: {
        isinConstraints: [{ action: 'exclude', isin: 'IE00B4L5Y983' }],
      },
    });

    expect(review.excludedHoldings).toEqual([
      expect.objectContaining({ isin: 'IE00B4L5Y983', reason: 'USER_REQUESTED_EXCLUSION' }),
    ]);
  });

  test('builds a deterministic added and removed diff from imported and proposed ISINs', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [
          { isin: 'IE00B4L5Y983', name: 'Retained ETF', amount: 6000, weight: 0.6 },
          { isin: 'IE00B5BMR087', sourceName: 'Removed ETF', amount: 4000, weight: 0.4 },
        ],
      },
      proposal: {
        holdings: [
          { isin: 'IE00B4L5Y983', name: 'Retained ETF', weight: 60, calc: { targetBase: 6000 } },
          { isin: 'IE00B3WJKG14', name: 'Added ETF', weight: 40, calc: { targetBase: 4000 } },
        ],
      },
    });

    expect(review.excludedHoldings).toEqual([
      expect.objectContaining({
        isin: 'IE00B5BMR087',
        name: 'Removed ETF',
        sourceWeightPct: 40,
        sourceAmountBase: 4000,
      }),
    ]);
    expect(review.addedHoldings).toEqual([
      {
        isin: 'IE00B3WJKG14',
        name: 'Added ETF',
        proposedWeightPct: 40,
        proposedAmountBase: 4000,
      },
    ]);
  });

  test('keeps small percentage weights as percentages when the portfolio total is already 100', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [
          { isin: 'IE00B4L5Y983', amount: 9851, weight: 98.51 },
          { isin: 'US4592001014', amount: 100, weight: 1, weightPct: null },
          { isin: 'US74766W1080', amount: 49, weight: 0.49 },
        ],
      },
      proposal: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
    });

    expect(review.excludedHoldings).toEqual([
      expect.objectContaining({ isin: 'US4592001014', sourceWeightPct: 1 }),
      expect.objectContaining({ isin: 'US74766W1080', sourceWeightPct: 0.49 }),
    ]);
    expect(review.excludedWeightPct).toBe(1.49);
  });

  test('replays the audited exclusion vector without inflating its 0.74 percent row', () => {
    const excludedWeights = [42.92, 3.6, 1.71, 1.49, 2.21, 4.07, 1.65, 4.13, 8.93, 0.74, 2.01];
    const importedHoldings = [
      { isin: 'RETAINED', weight: 26.54 },
      ...excludedWeights.map((weight, index) => ({ isin: `EXCLUDED_${index}`, weight })),
    ];
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: { holdings: importedHoldings },
      proposal: { holdings: [{ isin: 'RETAINED', weight: 100 }] },
    });

    expect(review.excludedHoldings[9].sourceWeightPct).toBe(0.74);
    expect(review.excludedWeightPct).toBe(73.46);
  });

  test('keeps small added-position weights on the proposal percentage scale', () => {
    const review = buildPortfolioImportSourceReview({
      importedPortfolio: {
        holdings: [{ isin: 'IE00B4L5Y983', amount: 10000, weight: 100 }],
      },
      proposal: {
        holdings: [
          { isin: 'IE00B4L5Y983', weight: 98.51, calc: { targetBase: 9851 } },
          { isin: 'US4592001014', weight: 1, calc: { targetBase: 100 } },
          { isin: 'US74766W1080', weight: 0.49, calc: { targetBase: 49 } },
        ],
      },
    });

    expect(review.addedHoldings).toEqual([
      expect.objectContaining({ isin: 'US4592001014', proposedWeightPct: 1 }),
      expect.objectContaining({ isin: 'US74766W1080', proposedWeightPct: 0.49 }),
    ]);
  });
});
