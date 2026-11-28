const { buildPortfolioAuditFacts, validateHoldingWeightsAgainstAmounts } = require('./portfolioAuditFacts.service');

describe('buildPortfolioAuditFacts', () => {
  test('reconciles allocation, monetary instruments and quote-currency coverage without exposing holdings', () => {
    const facts = buildPortfolioAuditFacts({
      baseCurrency: 'CHF',
      assetAllocation: { equities: 60, bonds: 20, commodities: 0, cash: 20 },
      holdings: [
        {
          isin: 'EQUITY',
          weight: 0.6,
          assetClass: 'equity',
          priceCcy: 'USD',
          calc: { price: 100 },
        },
        {
          isin: 'BOND',
          weight: 0.2,
          categoryId: 'BD_GOV_SHORT_CORE',
          quoteCurrency: 'CHF',
          price: 10,
        },
        {
          isin: 'MONEY',
          weight: 0.2,
          k: 'ETF_MM',
          categoryId: 'CASH_MMF_CORE',
          quoteCurrency: 'CHF',
          providerPrice: 5,
        },
      ],
    });

    expect(facts).toEqual(
      expect.objectContaining({
        schemaVersion: 'portfolio_audit_facts_v1',
        holdingCount: 3,
        weights: { totalPct: 100, sumsTo100: true },
        allocation: expect.objectContaining({
          declared: { equities: 60, bonds: 20, commodities: 0, cash: 20 },
          derived: { equities: 60, bonds: 20, commodities: 0, cash: 20 },
          reconciled: true,
        }),
        monetaryComponent: {
          declaredCashPct: 20,
          directCashPct: 0,
          investedMonetaryPct: 20,
          classifiedCashPct: 20,
        },
        quoteCurrency: expect.objectContaining({
          baseCurrency: 'CHF',
          knownWeightPct: 100,
          baseCurrencyWeightPct: 40,
          foreignCurrencyWeightPct: 60,
          byCurrencyPct: { CHF: 40, USD: 60 },
        }),
        issues: [],
      })
    );
    expect(JSON.stringify(facts)).not.toContain('EQUITY');
    expect(JSON.stringify(facts)).not.toContain('BOND');
    expect(JSON.stringify(facts)).not.toContain('MONEY');
  });

  test('reconciles the all-bond allocation observed in a live CHF portfolio with an ultrashort bond holding', () => {
    const facts = buildPortfolioAuditFacts({
      baseCurrency: 'CHF',
      assetAllocation: { equities: 0, bonds: 100, commodities: 0, cash: 0 },
      holdings: [
        { weight: 70, assetClass: 'bonds', categoryId: 'BD_GOV_SHORT_CORE', quoteCurrency: 'CHF' },
        { weight: 30, assetClass: 'bonds', categoryId: 'CASH_ULTRASHORT_OPT', quoteCurrency: 'CHF' },
      ],
    });

    expect(facts.allocation).toMatchObject({
      derived: { equities: 0, bonds: 100, commodities: 0, cash: 0 },
      reconciled: true,
      maxDeltaPct: 0,
    });
    expect(facts.monetaryComponent.classifiedCashPct).toBe(0);
    expect(facts.issues).toEqual([]);
  });

  test.each([
    [{ categoryId: 'CASH_ULTRASHORT_OPT', assetClass: 'cash' }, 'bonds'],
    [{ cat: ' cash_ultrashort_opt ', k: 'ETF_MM' }, 'bonds'],
    [{ categoryId: 'CASH_MMF_CORE', assetClass: 'bonds' }, 'cash'],
    [{ categoryId: 'CASH_MM_CORE', k: 'ETF_BD' }, 'cash'],
    [{ categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK' }, 'equities'],
    [{ categoryId: 'ALT_CRYPTO_ETP_SAT', assetClass: 'alternatives' }, 'commodities'],
    [{ categoryId: 'CASH_UNKNOWN' }, 'cash'],
    [{ assetClass: 'bonds' }, 'bonds'],
  ])('keeps authoritative category metadata ahead of fallback classification for %j', (holding, expectedBucket) => {
    const allocation = { equities: 0, bonds: 0, commodities: 0, cash: 0, [expectedBucket]: 100 };
    const facts = buildPortfolioAuditFacts({
      baseCurrency: 'EUR',
      assetAllocation: allocation,
      holdings: [{ ...holding, weight: 100, quoteCurrency: 'EUR' }],
    });

    expect(facts.allocation.derived).toEqual(allocation);
    expect(facts.allocation.reconciled).toBe(true);
    expect(facts.issues).toEqual([]);
  });

  test('reports incomplete classification and currency data without inventing values', () => {
    const facts = buildPortfolioAuditFacts({
      assetAllocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      holdings: [{ isin: 'UNKNOWN', weight: 100 }],
    });

    expect(facts.allocation.reconciled).toBe(false);
    expect(facts.quoteCurrency.knownWeightPct).toBe(0);
    expect(facts.quoteCurrency.baseCurrencyWeightPct).toBeNull();
    expect(facts.issues).toEqual(
      expect.arrayContaining(['ALLOCATION_CLASSIFICATION_INCOMPLETE', 'QUOTE_CURRENCY_COVERAGE_INCOMPLETE'])
    );
  });

  test('treats a cash balance read from a bank document as direct cash', () => {
    const facts = buildPortfolioAuditFacts({
      baseCurrency: 'EUR',
      assetAllocation: { equities: 0, bonds: 0, commodities: 0, cash: 100 },
      holdings: [
        {
          isin: 'CASH-EUR',
          weight: 100,
          assetClass: 'cash',
          categoryId: 'CASH_DOCUMENT_BALANCE',
          priceCcy: 'EUR',
          price: 1,
        },
      ],
    });

    expect(facts.monetaryComponent).toEqual({
      declaredCashPct: 100,
      directCashPct: 100,
      investedMonetaryPct: 0,
      classifiedCashPct: 100,
    });
  });

  test('validates every holding weight against amount divided by portfolio total', () => {
    expect(
      validateHoldingWeightsAgainstAmounts({
        totalAmount: 1000,
        holdings: [
          { isin: 'MAIN', weight: 99.35, amount: 993.5 },
          { isin: 'CASH', weight: 0.65, amount: 6.5 },
        ],
      })
    ).toEqual(expect.objectContaining({ valid: true, issues: [] }));
  });

  test.each([
    ['absent primary amount', { amount: 1000 }],
    ['undefined primary amount', { amountBase: undefined, amount: 1000 }],
    ['null primary amount', { amountBase: null, amount: 1000 }],
    ['empty primary amount', { amountBase: '', amount: 1000 }],
    ['blank primary amount', { amountBase: ' \t ', amount: 1000 }],
    ['negative primary amount', { amountBase: -1, amount: 1000 }],
    ['non-finite primary amount', { amountBase: Infinity, amount: 1000 }],
    ['non-numeric primary amount', { amountBase: 'unknown', amount: 1000 }],
    ['calculated fallback', { amountBase: null, amount: '', calc: { targetBase: '1000' } }],
    ['valid primary amount', { amountBase: '1000', amount: 900, calc: { targetBase: 800 } }],
  ])('reconciles the first available amount for %s', (_label, amounts) => {
    expect(
      validateHoldingWeightsAgainstAmounts({
        totalAmount: 1000,
        holdings: [{ isin: 'MAIN', weight: 100, ...amounts }],
      })
    ).toMatchObject({ valid: true, issues: [] });
  });

  test.each([{}, { amountBase: null }, { amountBase: '', amount: ' ', calc: { targetBase: NaN } }])(
    'reports an absent amount instead of inventing zero for %j',
    (amounts) => {
      expect(
        validateHoldingWeightsAgainstAmounts({
          totalAmount: 1000,
          holdings: [{ isin: 'MAIN', weight: 100, ...amounts }],
        })
      ).toMatchObject({ valid: false, issues: [{ reason: 'AMOUNT_MISSING' }] });
    }
  );

  test.each([0, '0'])('preserves explicit zero %j ahead of a positive fallback', (amountBase) => {
    expect(
      validateHoldingWeightsAgainstAmounts({
        totalAmount: 1000,
        holdings: [{ isin: 'MAIN', weight: 100, amountBase, amount: 1000, calc: { targetBase: 1000 } }],
      })
    ).toMatchObject({
      valid: false,
      issues: [{ reason: 'WEIGHT_AMOUNT_MISMATCH', amountBase: 0, expectedWeightPct: 0 }],
    });
  });

  test('rejects a table that sums to 100 but assigns the residual to cash', () => {
    const result = validateHoldingWeightsAgainstAmounts({
      totalAmount: 1000,
      holdings: [
        { isin: 'MAIN', weight: 60.53, amount: 993.5 },
        { isin: 'CASH', weight: 39.47, amount: 6.5 },
      ],
    });

    expect(result.valid).toBe(false);
    expect(result.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ isin: 'MAIN', reason: 'WEIGHT_AMOUNT_MISMATCH' }),
        expect.objectContaining({ isin: 'CASH', reason: 'WEIGHT_AMOUNT_MISMATCH' }),
      ])
    );
  });
});
