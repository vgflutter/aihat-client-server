const { DIAGNOSIS_FX_ANALYSIS_VERSION, buildPortfolioFxEvidence } = require('./portfolioDiagnosisFx.service');

describe('portfolio diagnosis FX evidence', () => {
  test('does not treat a base-currency quote as underlying currency exposure', () => {
    expect(
      buildPortfolioFxEvidence({
        baseCurrency: 'EUR',
        holdings: [{ weight: 1, quoteCurrency: 'EUR', hedged: false }],
      })
    ).toEqual({
      methodology: DIAGNOSIS_FX_ANALYSIS_VERSION,
      base_currency: 'EUR',
      quote_currency_distribution: { EUR: 100 },
      known_hedge_currency_distribution: {},
      explicitly_hedged_to_base_pct: 0,
      explicitly_hedged_to_other_pct: 0,
      unresolved_underlying_currency_pct: 100,
      underlying_currency_lookthrough_coverage_pct: 0,
      explicit_hedge_evidence_coverage_pct: 0,
      evidence_status: 'partial',
      can_quantify_fx_shock: false,
    });
  });

  test('recognizes a portfolio explicitly hedged to the base currency', () => {
    const evidence = buildPortfolioFxEvidence({
      baseCurrency: 'EUR',
      holdings: [{ weight: 100, quoteCurrency: 'USD', hedged: true, hedgeTo: 'EUR' }],
    });

    expect(evidence).toMatchObject({
      known_hedge_currency_distribution: { EUR: 100 },
      explicitly_hedged_to_base_pct: 100,
      unresolved_underlying_currency_pct: 0,
      evidence_status: 'explicit_hedge_complete',
      can_quantify_fx_shock: true,
    });
  });

  test('keeps mixed explicit hedges and unresolved holdings separate', () => {
    const evidence = buildPortfolioFxEvidence({
      baseCurrency: 'CHF',
      holdings: [
        { weight: 0.4, quoteCurrency: 'USD', hedged: true, hedgeTo: 'CHF' },
        { weight: 0.6, quoteCurrency: 'CHF', hedged: false },
      ],
    });

    expect(evidence).toMatchObject({
      quote_currency_distribution: { USD: 40, CHF: 60 },
      known_hedge_currency_distribution: { CHF: 40 },
      explicitly_hedged_to_base_pct: 40,
      unresolved_underlying_currency_pct: 60,
      explicit_hedge_evidence_coverage_pct: 40,
      can_quantify_fx_shock: false,
    });
  });

  test('tracks an explicit hedge to a currency different from the base', () => {
    const evidence = buildPortfolioFxEvidence({
      baseCurrency: 'EUR',
      holdings: [{ weight: 1, quoteCurrency: 'GBP', hedged: true, hedgeTo: 'USD' }],
    });

    expect(evidence).toMatchObject({
      known_hedge_currency_distribution: { USD: 100 },
      explicitly_hedged_to_base_pct: 0,
      explicitly_hedged_to_other_pct: 100,
      can_quantify_fx_shock: true,
    });
  });

  test('recognizes an explicit EUR Hedged share-class label but not Unhedged', () => {
    const evidence = buildPortfolioFxEvidence({
      baseCurrency: 'EUR',
      holdings: [
        { weight: 3, quoteCurrency: 'EUR', name: 'PIMCO Capital Securities EUR Hedged Acc' },
        { weight: 97, quoteCurrency: 'EUR', name: 'PIMCO Emerging Local Bond EUR Unhedged Acc' },
      ],
    });

    expect(evidence).toMatchObject({
      explicitly_hedged_to_base_pct: 3,
      unresolved_underlying_currency_pct: 97,
      explicit_hedge_evidence_coverage_pct: 3,
      can_quantify_fx_shock: false,
    });
  });
});
