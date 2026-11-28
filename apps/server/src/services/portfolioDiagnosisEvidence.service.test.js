const {
  DIAGNOSIS_EVIDENCE_VERSION,
  buildPortfolioDiagnosisEvidence,
  hasExplicitDurationEvidence,
  isDirectCashHolding,
  isExplicitStructuredInstrument,
} = require('./portfolioDiagnosisEvidence.service');

describe('portfolio diagnosis evidence', () => {
  test('never infers duration or structure from a product name', () => {
    const holding = {
      name: 'Short Duration Structured Certificate 2028',
      assetClass: 'bonds',
      type: null,
      weight: 1,
    };

    expect(hasExplicitDurationEvidence(holding)).toBe(false);
    expect(isExplicitStructuredInstrument(holding)).toBe(false);
  });

  test('uses only explicit structured fields and duration metadata', () => {
    const result = buildPortfolioDiagnosisEvidence({
      holdings: [
        {
          symbol: 'A',
          assetClass: 'bonds',
          type: 'Structured Product',
          durationBucket: 'short',
          weight: 0.4,
        },
        { symbol: 'B', assetClass: 'other', weight: 0.2 },
        { symbol: 'C', assetClass: 'equity', weight: 0.4 },
      ],
      volatilitySymbols: new Set(['A', 'C']),
      sectorSymbols: new Set(['C']),
      geographySymbols: new Set(['C']),
      liquiditySymbols: new Set(['A']),
    });

    expect(result).toMatchObject({
      methodology: DIAGNOSIS_EVIDENCE_VERSION,
      classified_standard_asset_classes_weight_pct: 80,
      outside_standard_asset_classes_weight_pct: 20,
      explicitly_structured_weight_pct: 40,
      explicitly_structured_holdings: 1,
      volatility_coverage_weight_pct: 80,
      sector_lookthrough_coverage_weight_pct: 40,
      geography_lookthrough_coverage_weight_pct: 40,
      liquidity_coverage_weight_pct: 40,
      duration: {
        evidence_source: 'explicit_fields_only',
        bond_weight_pct: 40,
        covered_bond_weight_pct: 40,
        coverage_pct_of_bond_weight: 100,
        holdings_with_explicit_duration: 1,
        total_bond_holdings: 1,
      },
    });
  });

  test('reports zero duration coverage when bond labels are the only clue', () => {
    const result = buildPortfolioDiagnosisEvidence({
      holdings: [
        { symbol: 'A', name: 'Short Term Bond Fund', assetClass: 'bonds', weight: 0.7 },
        { symbol: 'B', assetClass: 'cash', weight: 0.3 },
      ],
    });

    expect(result.duration).toEqual({
      evidence_source: 'explicit_fields_only',
      bond_weight_pct: 70,
      covered_bond_weight_pct: 0,
      coverage_pct_of_bond_weight: 0,
      holdings_with_explicit_duration: 0,
      total_bond_holdings: 1,
    });
  });

  test('counts certificate evidence propagated from a bank document', () => {
    const result = buildPortfolioDiagnosisEvidence({
      holdings: [
        {
          assetClass: 'structured_products',
          productType: 'certificate',
          documentSection: 'Certificati',
          weight: 0.138,
        },
        { assetClass: 'bonds', weight: 0.862 },
      ],
    });

    expect(result.explicitly_structured_weight_pct).toBe(13.8);
    expect(result.explicitly_structured_holdings).toBe(1);
    expect(result.outside_standard_asset_classes_weight_pct).toBe(13.8);
  });

  test('keeps direct cash separate from money-market exposure', () => {
    const result = buildPortfolioDiagnosisEvidence({
      holdings: [
        { categoryId: 'CASH_DOCUMENT_BALANCE', assetClass: 'cash', weight: 0.0065 },
        { categoryId: 'CASH_ULTRASHORT_OPT', assetClass: 'cash', weight: 0.0203 },
        { assetClass: 'bonds', weight: 0.9732 },
      ],
    });

    expect(result.direct_cash_weight_pct).toBe(0.65);
    expect(isDirectCashHolding({ categoryId: 'CASH_ULTRASHORT_OPT' })).toBe(false);
  });
});
