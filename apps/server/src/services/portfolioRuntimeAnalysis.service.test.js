const { buildRateEvidence } = require('./portfolioRateEvidence.service');
const {
  appendSavedPortfolioAnalysisGuardrails,
  buildDiagnosisAiFingerprint,
  buildFxRiskSignal,
  compactScenarioNarrative,
  computeForeignCurrencyShock,
  normalizeInsightsResponse,
  normalizeRateResponse,
} = require('./portfolioRuntimeAnalysis.service');
const { buildPortfolioAiFingerprint } = require('./portfolioAiSnapshot.service');
const { filterAssetClassImpact } = require('../utils/helpers');

describe('real-audit narrative evidence regressions', () => {
  test.each([
    'Le azioni (es. Vodafone) possono oscillare. Non vi è garanzia sul capitale',
    'Equities (e.g. Vodafone) can fluctuate. Capital is not guaranteed',
  ])('keeps examples, final unpunctuated cautions and whole sentences: %s', (text) => {
    expect(compactScenarioNarrative(text, { maxChars: 15, maxSentences: 2 })).toBe(text);
  });
  const rateContext = {
    rateEvidence: buildRateEvidence(),
    enrichedHoldings: [
      { isin: 'ACWI', weight: 0.68, assetClass: 'equity' },
      { isin: 'TECH', weight: 0.07, assetClass: 'equity' },
      { isin: 'BONDS', weight: 0.17, assetClass: 'bonds' },
      { isin: 'GOLD', weight: 0.05, assetClass: 'commodities' },
      { isin: 'BTC', weight: 0.03, assetClass: 'crypto' },
    ],
    diagnosisEvidence: {
      classified_standard_asset_classes_weight_pct: 97,
      outside_standard_asset_classes_weight_pct: 3,
      geography_lookthrough_coverage_weight_pct: 75,
    },
    investmentAllocation: {
      asset_class: { Equities: 75, Bonds: 17, Commodities: 5, Crypto: 3 },
      geography: { 'North America': 50, Europe: 25 },
      sectors: { Technology: 29, Financials: 14 },
    },
  };

  test('retains the known equity mechanism while marking only the explicit crypto rate model unavailable', () => {
    const comment = 'Equities can respond to rates through valuations and the cost of capital.';
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          asset_class_impact: {
            equities: { impact_level: 'High', comment },
            crypto: { impact_level: 'Medium', comment: 'N/A' },
          },
        },
      },
      rateContext.investmentAllocation.asset_class,
      rateContext,
      'en'
    ).interest_rate_analysis;
    expect(result.asset_class_impact.equities).toEqual({ impact_level: 'High', comment });
    expect(result.asset_class_impact.crypto.impact_level).toBe('NA');
    expect(result.asset_class_impact.crypto.comment).toContain('3%');
    expect(result.evidence.portfolioExposure.classifiedEquitiesWeightPct).toBe(75);
  });

  test('retains the real Real Estate rate mechanism and its recommendation through both validators', () => {
    const comment = 'Financial Services e Real Estate possono reagire diversamente ai tassi e ai multipli.';
    const recommendation = 'Monitorare i settori sensibili ai tassi: Financial Services, Real Estate e Utilities.';
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          asset_class_impact: { equities: { impact_level: 'High', comment } },
          recommendations: [recommendation],
        },
      },
      rateContext.investmentAllocation.asset_class,
      rateContext,
      'it'
    ).interest_rate_analysis;
    expect(result.asset_class_impact.equities).toEqual({ impact_level: 'High', comment });
    expect(result.recommendations).toEqual([recommendation]);
    expect(result.evidence.omittedNarrativeCategories).not.toContain('real_rate');
  });

  test.each(['N/A', '', 'Le azioni rappresentano il 75% del peso azionario.'])(
    'omits an impact rating whose explanation is missing or rejected, without reviving filtered NA classes: %s',
    (comment) => {
      const result = normalizeRateResponse(
        filterAssetClassImpact({
          interest_rate_analysis: {
            asset_class_impact: {
              equities: { impact_level: 'High', comment },
              commodities: { impact_level: 'Medium', comment },
              gold: { impact_level: 'NA', comment: 'N/A' },
            },
          },
        }),
        rateContext.investmentAllocation.asset_class,
        rateContext,
        'it'
      ).interest_rate_analysis;
      expect(result.asset_class_impact.equities).toBeUndefined();
      expect(result.asset_class_impact.commodities).toBeUndefined();
      expect(result.asset_class_impact.gold).toBeUndefined();
      expect(result.asset_class_impact.crypto).toMatchObject({ impact_level: 'NA' });
      expect(Object.values(result.asset_class_impact).some((item) => item.comment === 'N/A')).toBe(false);
    }
  );

  test('retains verified geography while leaving the currency-coverage caution qualified', () => {
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          country_specific_warnings: [
            {
              region: 'Japan',
              comment:
                "L'esposizione giapponese è limitata ma potrebbe subire impatti dal mutamento di politica locale e dalle fluttuazioni valutarie; la copertura della valuta sottostante non è disponibile per quantificare l'effetto.",
            },
          ],
        },
      },
      rateContext.investmentAllocation.asset_class,
      { ...rateContext, investmentAllocation: { ...rateContext.investmentAllocation, geography: { Japan: 4.1174 } } },
      'it'
    ).interest_rate_analysis;
    expect(result.country_specific_warnings).toEqual([
      expect.objectContaining({
        region: 'Japan',
        exposureSource: 'verified_underlying_geography',
        geographyCoveragePct: 75,
        comment: expect.stringContaining(
          "la copertura della valuta sottostante non è disponibile per quantificare l'effetto"
        ),
      }),
    ]);
    expect(result.country_specific_warnings[0].comment).not.toContain('servono dati geografici');
    expect(result.evidence.omittedNarrativeCategories).toEqual([]);
  });

  test.each(['it', 'en'])(
    'supplies a qualified bond mechanism and useful action when duration prose is removed (%s)',
    (locale) => {
      const result = normalizeRateResponse(
        {
          interest_rate_analysis: {
            summary: 'Duration is unavailable; monitor interest rates.',
            recommendations: ['Monitor bond prices; duration is unavailable.'],
          },
        },
        { Bonds: 70 },
        {
          rateEvidence: buildRateEvidence(),
          diagnosisEvidence: { duration: { bond_weight_pct: 70, coverage_pct_of_bond_weight: 0 } },
        },
        locale
      ).interest_rate_analysis;
      expect(result.asset_class_impact.bonds.impact_level).toBe('Not measurable');
      expect(result.summary).toContain(
        locale === 'en' ? 'insufficient to quantify this effect' : 'non permettono di quantificare questo effetto'
      );
      expect(result.recommendations).toHaveLength(1);
      expect(result.recommendations[0]).toContain(
        locale === 'en' ? 'Monitor interest-rate movements' : 'Monitorare i movimenti dei tassi'
      );
      expect(result.recommendations[0]).toContain(
        locale === 'en' ? 'verified duration data' : 'dati verificati di duration'
      );
      expect(result.recommendations[0]).not.toMatch(/monthly|mensil|weekly|settiman|\d/);
    }
  );

  test('removes the complete captured p.es. recommendation instead of leaking a fragment that blocks the bond fallback', () => {
    const captured =
      'Introdurre regole di revisione periodica (p.es. trimestrale) che includano controllo della liquidità e conferma dei dati di rischio degli strumenti, con attenzione alla linea a bassa liquidità e alla concentrazione del 65% nella principale posizione.';
    const result = normalizeRateResponse(
      { interest_rate_analysis: { recommendations: [captured] } },
      { Bonds: 70 },
      {
        rateEvidence: buildRateEvidence(),
        diagnosisEvidence: { duration: { bond_weight_pct: 70, coverage_pct_of_bond_weight: 0 } },
      },
      'it'
    ).interest_rate_analysis;
    expect(result.recommendations).toEqual([
      'Monitorare i movimenti dei tassi e i prezzi degli strumenti obbligazionari e acquisire dati verificati di duration prima di quantificarne la sensibilità di prezzo.',
    ]);
    expect(result.evidence.omittedNarrativeCategories).toContain('quantitative_prose');
  });

  test('preserves complete recommendations with abbreviations while filtering a subsequent unobserved real-rate claim', () => {
    const first =
      'Monitor financing conditions (e.g. Real Estate borrowing costs), comparing observed changes across the documented holdings and checking the available evidence before drawing conclusions about their sensitivity; the observation should remain qualified by the limitations of the supplied data and should not imply a guaranteed outcome or a quantified impact on the entire portfolio.';
    expect(first.length).toBeGreaterThan(360);
    const result = normalizeRateResponse(
      { interest_rate_analysis: { recommendations: [`${first} Real interest rates are currently rising.`] } },
      rateContext.investmentAllocation.asset_class,
      rateContext,
      'en'
    ).interest_rate_analysis;
    expect(result.recommendations[0]).toContain(first);
    expect(result.recommendations[0]).not.toContain('Real interest rates are currently rising');
    expect(result.recommendations[0]).not.toContain('…');
    expect(result.evidence.omittedNarrativeCategories).toContain('real_rate');
  });

  test.each([
    { bond_weight_pct: 0, coverage_pct_of_bond_weight: 0 },
    { bond_weight_pct: 70, coverage_pct_of_bond_weight: 100 },
    { bond_weight_pct: 70 },
  ])('does not invent the partial-duration fallback outside its evidence condition: %j', (duration) => {
    const result = normalizeRateResponse(
      { interest_rate_analysis: { recommendations: [] } },
      {},
      { rateEvidence: buildRateEvidence(), diagnosisEvidence: { duration } },
      'en'
    ).interest_rate_analysis;
    expect(result.recommendations).toEqual([]);
  });

  test('requires actual underlying geography for country warnings and rejects listing-currency causality', () => {
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          country_specific_warnings: [
            { region: 'US', comment: 'US rates dominate because the funds are quoted in USD.' },
            { region: 'Europe', comment: 'European rates can affect valuations in the verified regional equity exposure.' },
          ],
          summary: 'La quotazione in USD rende i tassi USA il driver nominale dominante, ma non garantisce stabilità.',
        },
      },
      rateContext.investmentAllocation.asset_class,
      rateContext,
      'it'
    ).interest_rate_analysis;
    expect(result.country_specific_warnings).toEqual([
      expect.objectContaining({
        region: 'Europe',
        exposureSource: 'verified_underlying_geography',
        geographyCoveragePct: 75,
      }),
    ]);
    expect(result.summary).not.toContain('driver nominale dominante');
    expect(result.evidence.omittedNarrativeCategories).toEqual(
      expect.arrayContaining(['unsupported_country_exposure', 'geography_inference'])
    );
  });

  test('supplies weighted lookthrough rather than turning an ACWI dominant sector into total sector exposure', () => {
    const prompt = appendSavedPortfolioAnalysisGuardrails('Rates', rateContext, 'rates');
    expect(prompt).toContain('"Technology": 29');
    expect(prompt).toContain('"North America": 50');
    expect(prompt).toContain('"classifiedEquitiesWeightPct": 75');
    expect(prompt).toContain('"quotationCurrencyIsEconomicExposure": false');
  });

  test('does not infer single-issuer exposure from the largest fund position', () => {
    const issuerContext = {
      enrichedHoldings: [
        { isin: 'GBPO', weight: 0.45, assetClass: 'cash', isEtf: true },
        { isin: 'IGLS', weight: 0.4, assetClass: 'bonds', isEtf: true },
        { isin: 'VOD', weight: 0.15, assetClass: 'equity' },
      ],
      investmentAllocation: { asset_class: { Cash: 45, Bonds: 40, Equities: 15 } },
    };
    const result = normalizeInsightsResponse({
      parsedInsights: {
        recommended_actions: [
          {
            action: 'Monitorare la concentrazione della posizione maggiore.',
            rationale: 'Il peso del 45% rende il risultato del portafoglio sensibile a un singolo emittente.',
            tradeoff: 'I limiti riducono la flessibilità.',
          },
        ],
      },
      context: issuerContext,
      contentLocale: 'it',
    });
    expect(result.recommended_actions[0].rationale).toContain('servono dati sui titoli detenuti');
    expect(result.recommended_actions[0].rationale).not.toContain('45%');
    expect(result.client_report_evidence.corrected_narrative_categories).toContain('issuer_exposure');
  });

  test('does not claim prudent-profile suitability when only the portfolio composition is known', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        analysis_overview: { summary: 'Il portafoglio è robusto per un profilo prudente, ma non garantisce rendimenti.' },
        decision_pulse: { key_strength: 'Il profilo di rischio è difensivo.' },
      },
      context: {
        investorProfileEvidence: { available: false, label: null },
        investmentAllocation: { asset_class: { Bonds: 80, Equities: 20 } },
      },
      contentLocale: 'it',
    });
    expect(result.analysis_overview.summary).toContain('non è stata valutata');
    expect(result.analysis_overview.summary).not.toContain('robusto per');
    expect(result.decision_pulse.key_strength).not.toContain('è difensivo');
    expect(result.technical_notes.limitations.join(' ')).toContain('Questionario');
    expect(result.client_report_evidence.narrative_evidence.investorProfile.available).toBe(false);
  });

  test('retains the complete downside caveat after an initial conditional defensive scenario', () => {
    const first =
      'In una fase di avversione al rischio la quota azionaria limita il canale di perdita diretto, mentre la tenuta del portafoglio dipenderebbe soprattutto dalla componente obbligazionaria.';
    const caveat =
      'Tuttavia uno shock ai tassi o al credito può produrre perdite anche sulle obbligazioni, la cui duration non è disponibile.';
    const result = normalizeInsightsResponse({
      parsedInsights: {
        analysis_overview: { summary: 'Analisi della composizione disponibile.' },
        scenario_frame: { pessimistic: `${first} ${caveat}` },
      },
      context: { investmentAllocation: { asset_class: { Bonds: 80, Equities: 20 } } },
      contentLocale: 'it',
    });
    expect(result.scenario_frame.pessimistic).toBe(`${first} ${caveat}`);
  });
});

describe.each(['insights', 'rates'])('diagnosis %s cache context', (segment) => {
  const doc = {
    _id: 'portfolio-cache-context',
    updatedAt: new Date('2026-09-01T10:00:00.000Z'),
    result: { holdings: [{ isin: 'IE00B4L5Y983', weight: 100 }] },
  };
  const options = {
    segment,
    investorDefaults: { result: { profile: { code: 'balanced' }, description_en: 'Balanced profile.' } },
    macroText: 'Macro A',
    contentLocale: 'en',
    buildPortfolioAiFingerprint,
  };

  test('invalidates independently for language, profile, macro and saved state', () => {
    const fingerprint = buildDiagnosisAiFingerprint(doc, options);
    expect(buildDiagnosisAiFingerprint(doc, { ...options, contentLocale: 'it' })).not.toBe(fingerprint);
    expect(
      buildDiagnosisAiFingerprint(doc, { ...options, investorDefaults: { result: { profile: { code: 'prudent' } } } })
    ).not.toBe(fingerprint);
    expect(buildDiagnosisAiFingerprint(doc, { ...options, macroText: 'Macro B' })).not.toBe(fingerprint);
    expect(buildDiagnosisAiFingerprint({ ...doc, updatedAt: new Date('2026-09-02T10:00:00.000Z') }, options)).not.toBe(
      fingerprint
    );
  });

  test('stays stable across key ordering, profile storage metadata and equivalent dates', () => {
    const fingerprint = buildDiagnosisAiFingerprint(doc, options);
    expect(
      buildDiagnosisAiFingerprint(
        { ...doc, updatedAt: doc.updatedAt.toISOString() },
        {
          ...options,
          macroText: '  Macro A  ',
          investorDefaults: {
            updatedAt: new Date('2026-09-02T10:00:00.000Z'),
            result: { description_en: 'Balanced profile.', profile: { code: 'balanced' } },
          },
        }
      )
    ).toBe(fingerprint);
  });

  test('does not reuse a legacy fingerprint that omitted request context', () => {
    const legacy = buildPortfolioAiFingerprint(doc, {
      portfolioId: String(doc._id),
      flow: segment === 'rates' ? 'diagnosis_rates' : 'diagnosis_insights',
      analysisVersion:
        segment === 'rates' ? 'diagnosis_evidence_v3' : 'diagnosis_fx_v2:diagnosis_evidence_v3:diagnosis_equity_stress_v1',
    });
    expect(buildDiagnosisAiFingerprint(doc, options)).not.toBe(legacy);
  });
});

function context(fxRiskEvidence, currencyExposure = { EUR: 100 }) {
  return {
    legacyPortfolio: { currencyPreference: 'EUR' },
    investmentAllocation: {
      currency_exposure: currencyExposure,
      fx_risk_evidence: fxRiskEvidence,
    },
  };
}

describe.each(['it', 'en'])('diagnosis volatility signal consistency (%s)', (contentLocale) => {
  test('uses the displayed metric for both its risk level and explanation', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        analysis_overview: {
          summary: 'Weighted historical volatility is 6.03%. Available coverage is 100%. Review limitations.',
        },
        risk_signals: { volatility: { level: 'moderate', comment: 'Weighted volatility is 6.03% on 100% coverage.' } },
      },
      context: {
        investmentAllocation: {
          asset_class: { Equities: 30, Bonds: 70 },
          portfolio_volatility: { diagonal_portfolio_volatility: 4.06, weighted_volatility: 6.03 },
        },
        diagnosisEvidence: { volatility_coverage_weight_pct: 100 },
      },
      contentLocale,
      usedInsightsParseFallback: false,
    });
    expect(result.risk_signals.volatility).toMatchObject({ value_pct: 4.06, level: 'low' });
    expect(result.risk_signals.volatility.comment).toMatch(/4[.,]06%/);
    expect(result.risk_signals.volatility.comment).toContain('100%');
    expect(result.risk_signals.volatility.comment).not.toContain('6.03');
    expect(result.risk_signals.volatility.comment).toMatch(/correlazion|correlation/);
    expect(result.analysis_overview.summary).toBe(
      'Weighted historical volatility is 6.03%. Available coverage is 100%. Review limitations.'
    );
  });
});

describe('portfolio runtime diagnosis currency risk', () => {
  test('tells the model not to infer economic exposure from quote currency', () => {
    const prompt = appendSavedPortfolioAnalysisGuardrails(
      'Base prompt',
      {
        contentLocale: 'en',
        dataQuality: {
          total_holdings: 1,
          explicit_fx_hedge_evidence_coverage_pct: 0,
          underlying_currency_lookthrough_coverage_pct: 0,
        },
      },
      'insights'
    );

    expect(prompt).toMatch(/quotation\/share-class currency only/i);
    expect(prompt).toMatch(/literal.*Hedged.*share-class label may count as explicit evidence/i);
    expect(prompt).toMatch(/do not classify currency risk as low/i);
    expect(prompt).toMatch(/liquidity_analysis.*market-liquidity buckets/i);
    expect(prompt).toMatch(/NOT cash, a monetary allocation or an amount available for withdrawal/i);
  });

  test('does not classify an unhedged EUR-quoted global instrument as low risk', () => {
    const result = buildFxRiskSignal({
      rawSignal: { level: 'low', comment: 'All holdings are quoted in EUR.' },
      contentLocale: 'it',
      context: context({
        base_currency: 'EUR',
        explicitly_hedged_to_base_pct: 0,
        unresolved_underlying_currency_pct: 100,
        can_quantify_fx_shock: false,
      }),
    });

    expect(result).toMatchObject({
      level: 'not_measurable',
      fx_shock_5pct_pct: null,
      evidenceStatus: 'partial',
    });
    expect(result.comment).toMatch(/valuta di quotazione/i);
    expect(result.comment).toMatch(/non si può concludere.*rischio sia basso/i);
  });

  test('returns low risk and zero shock when all exposure is explicitly hedged to base currency', () => {
    expect(
      buildFxRiskSignal({
        rawSignal: { level: 'high', comment: 'Provider narrative.' },
        contentLocale: 'en',
        context: context({
          base_currency: 'EUR',
          known_hedge_currency_distribution: { EUR: 100 },
          explicitly_hedged_to_base_pct: 100,
          unresolved_underlying_currency_pct: 0,
          can_quantify_fx_shock: true,
        }),
      })
    ).toMatchObject({
      level: 'low',
      fx_shock_5pct_pct: 0,
      evidenceStatus: 'complete',
    });
  });

  test('computes the shock only from complete explicit foreign-currency evidence', () => {
    expect(
      buildFxRiskSignal({
        rawSignal: {},
        contentLocale: 'en',
        context: context({
          base_currency: 'EUR',
          known_hedge_currency_distribution: { USD: 70, GBP: 30 },
          explicitly_hedged_to_base_pct: 0,
          unresolved_underlying_currency_pct: 0,
          can_quantify_fx_shock: true,
        }),
      })
    ).toMatchObject({
      level: 'high',
      fx_shock_5pct_pct: -3.5,
      evidenceStatus: 'complete',
    });
  });

  test('never applies a foreign-currency shock to base-currency-only evidence', () => {
    expect(computeForeignCurrencyShock({ EUR: 100 }, 'EUR')).toBe(0);
  });
});

describe('portfolio runtime diagnosis evidence discipline', () => {
  const diagnosisContext = {
    legacyPortfolio: { currencyPreference: 'EUR' },
    diagnosisEvidence: {
      classified_standard_asset_classes_weight_pct: 76,
      outside_standard_asset_classes_weight_pct: 24,
      explicitly_structured_weight_pct: 0,
      volatility_coverage_weight_pct: 62,
      duration: {
        bond_weight_pct: 70,
        coverage_pct_of_bond_weight: 0,
      },
    },
    investmentAllocation: {
      asset_class: { Equities: 20, Bonds: 70, Other: 10 },
      currency_exposure: {},
      portfolio_volatility: { diagonal_portfolio_volatility: 5 },
      fx_risk_evidence: {
        base_currency: 'EUR',
        explicitly_hedged_to_base_pct: 0,
        unresolved_underlying_currency_pct: 100,
        can_quantify_fx_shock: false,
      },
    },
  };

  test('surfaces partial coverage and never invents a structured-product classification', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        insights_v2: {
          analysis_overview: {
            summary: 'Portfolio assessment.',
            portfolio_resilience_score: 7,
            qualitative_resilience_score: 7,
            confidence: 'high',
          },
          risk_signals: {
            volatility: { level: 'moderate', comment: 'Observed volatility is moderate.' },
            concentration: { level: 'moderate', comment: 'Asset-class concentration is moderate.' },
            currency_risk: { level: 'low', comment: 'Quoted in EUR.' },
            equity_stress: { level: 'moderate', comment: 'Equity stress remains contained.' },
          },
          technical_notes: { limitations: [], notes: [] },
        },
      },
      context: diagnosisContext,
      contentLocale: 'en',
      usedInsightsParseFallback: false,
    });

    expect(result.risk_signals.volatility.comment).toMatch(/on 62% of portfolio weight/i);
    expect(result.risk_signals.volatility.level).toBe('not_measurable');
    expect(result.risk_signals.volatility.comment).toMatch(/portfolio as a whole is not conclusive/i);
    expect(result.risk_signals.concentration.comment).toMatch(/Standard asset-class coverage: 76%/);
    expect(result.technical_notes.limitations).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/24% of portfolio weight is outside the standard asset-class analysis perimeter/),
        expect.stringMatching(/Explicit duration evidence covers 0% of bond weight/),
      ])
    );
    expect(result.technical_notes.limitations.join(' ')).not.toMatch(/structured/i);
    expect(result.analysis_overview.confidence).toBe('medium');
    expect(result.analysis_overview.portfolio_resilience_score).toBeNull();
    expect(result.analysis_overview.qualitative_resilience_score).toBeNull();
    expect(result.portfolio_summary.key_strengths[0]).toMatch(/does not establish a low level of risk/i);
    expect(result.client_report_evidence).toMatchObject({
      standard_classification_coverage_pct: 76,
      outside_standard_classification_pct: 24,
      volatility_coverage_pct: 62,
      concentration_method: 'hhi_saved_economic_allocation',
      client_scores_available: false,
    });
  });

  test('keeps the deterministic equity shock when the AI returns NA', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        insights_v2: {
          analysis_overview: { summary: 'Partial assessment.', confidence: 'medium' },
          risk_signals: {
            equity_stress: {
              level: 'moderate',
              estimated_impact_pct: 0,
              estimated_impact_range: 'NA',
              comment: 'The impact cannot be estimated reliably.',
            },
          },
        },
      },
      context: {
        ...diagnosisContext,
        investmentAllocation: {
          ...diagnosisContext.investmentAllocation,
          asset_class: { Equities: 84.99, Other: 15.01 },
        },
      },
      contentLocale: 'en',
      usedInsightsParseFallback: false,
    });

    expect(result.risk_signals.equity_stress).toEqual(expect.objectContaining({ level: 'high', estimated_impact_pct: -34 }));
    expect(result.risk_signals.equity_stress.comment).toMatch(/-40% equity shock/i);
    expect(result.risk_signals.equity_stress.comment).toMatch(/not a forecast/i);
    expect(result.quantitative_analysis.black_swan_event_impact.equity_market_crash_impact).toEqual(
      expect.objectContaining({ estimated_portfolio_impact: -34 })
    );
  });

  test('uses null and not_measurable only when the equity allocation itself is unavailable', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        insights_v2: {
          analysis_overview: { summary: 'Partial assessment.', confidence: 'medium' },
          risk_signals: {
            equity_stress: {
              level: 'high',
              estimated_impact_pct: -50,
              estimated_impact_range: '-45% / -55%',
              comment: 'Provider estimate.',
            },
          },
        },
      },
      context: {
        ...diagnosisContext,
        investmentAllocation: {
          ...diagnosisContext.investmentAllocation,
          asset_class: { Bonds: 70, Other: 30 },
        },
      },
      contentLocale: 'en',
      usedInsightsParseFallback: false,
    });

    expect(result.risk_signals.equity_stress).toEqual(
      expect.objectContaining({ level: 'not_measurable', estimated_impact_pct: null })
    );
    expect(result.quantitative_analysis.black_swan_event_impact.equity_market_crash_impact).toEqual(
      expect.objectContaining({ estimated_portfolio_impact: null })
    );
  });

  test('caps confidence and qualitative resilience when structured-product evidence is incomplete', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        insights_v2: {
          analysis_overview: {
            summary: 'The portfolio is robust.',
            portfolio_resilience_score: 8,
            qualitative_resilience_score: 8,
            confidence: 'high',
          },
          decision_pulse: {
            key_strength: 'Low volatility measured across the whole portfolio.',
          },
          portfolio_summary: {
            key_strengths: ['Low volatility measured across the whole portfolio.', 'Income-oriented structure.'],
          },
          risk_signals: {},
        },
      },
      context: {
        ...diagnosisContext,
        diagnosisEvidence: {
          ...diagnosisContext.diagnosisEvidence,
          explicitly_structured_weight_pct: 13.8,
          outside_standard_asset_classes_weight_pct: 13.8,
        },
      },
      contentLocale: 'en',
      usedInsightsParseFallback: false,
    });

    expect(result.analysis_overview.confidence).toBe('low');
    expect(result.analysis_overview.portfolio_resilience_score).toBeNull();
    expect(result.analysis_overview.qualitative_resilience_score).toBeNull();
    expect(result.analysis_overview.summary).toMatch(/cannot be assessed with high confidence/i);
    expect(result.analysis_overview.summary).toMatch(/covering 62% of portfolio weight/i);
    expect(result.portfolio_summary.key_strengths[0]).toMatch(/does not establish a low level of risk/i);
    expect(result.decision_pulse.key_strength).toBe(result.portfolio_summary.key_strengths[0]);
    expect(result.client_report_evidence).toMatchObject({
      explicitly_structured_pct: 13.8,
      structured_is_included_in_outside_standard: true,
    });
  });

  test('adds explicit duration coverage to the rate analysis without inferring from names', () => {
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          summary: 'Rates affect the bond allocation.',
          asset_class_impact: {},
          country_specific_warnings: [],
          recommendations: [],
        },
      },
      {},
      diagnosisContext,
      'en'
    );

    expect(result.interest_rate_analysis.summary).toMatch(/insufficient to quantify this effect/i);
  });

  test('rejects a money-market percentage presented as explicit direct liquidity', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: {
        analysis_overview: { summary: 'Sintesi prudente basata sui dati disponibili.' },
        decision_pulse: { key_strength: 'Liquidità esplicita pari al 2,68%.' },
        portfolio_summary: {
          key_strengths: ['Liquidità esplicita pari al 2,68%.', 'Struttura orientata al reddito.'],
        },
      },
      context: {
        investmentAllocation: {
          diagnosis_evidence: { direct_cash_weight_pct: 0.65 },
        },
      },
      contentLocale: 'it',
      usedInsightsParseFallback: false,
    });

    expect(result.portfolio_summary.key_strengths).toEqual(['Struttura orientata al reddito.']);
    expect(result.decision_pulse.key_strength).toBe('Struttura orientata al reddito.');
  });

  test('removes unsupported duration claims from every rate-analysis section', () => {
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          summary: 'Bond risk is relevant. Duration is documented for 20% of the portfolio.',
          asset_class_impact: {
            bonds: {
              impact_level: 'High',
              comment: 'Bonds are rate-sensitive because inferred duration is long.',
            },
          },
          country_specific_warnings: [
            {
              region: 'Europe',
              comment: 'Central-bank policy matters. Maturity is estimated from product labels.',
            },
          ],
          recommendations: ['Monitor rates.', 'Review the inferred duration.'],
        },
      },
      { Bonds: 70 },
      diagnosisContext,
      'en'
    );

    expect(result.interest_rate_analysis.summary).toMatch(/insufficient to quantify this effect/i);
    expect(result.interest_rate_analysis.asset_class_impact.bonds.comment).toMatch(/insufficient to quantify this effect/i);
    expect(result.interest_rate_analysis.asset_class_impact.bonds.impact_level).toBe('Not measurable');
    expect(result.interest_rate_analysis.asset_class_impact.equities).toEqual(
      expect.objectContaining({
        impact_level: 'Not measurable',
        comment: expect.stringMatching(/cannot therefore be measured reliably/i),
      })
    );
    expect(result.interest_rate_analysis.country_specific_warnings).toEqual([
      { region: 'Europe', comment: 'Central-bank policy matters.' },
    ]);
    expect(result.interest_rate_analysis.recommendations).toEqual(['Monitor rates.']);
    expect(JSON.stringify(result)).not.toMatch(/inferred duration|maturity is estimated/i);
  });

  test('does not treat decimal points as sentence endings', () => {
    expect(
      compactScenarioNarrative('Standard coverage is 52.1% and the remaining 47.9% is unresolved. Review required.', {
        maxChars: 240,
        maxSentences: 2,
      })
    ).toBe('Standard coverage is 52.1% and the remaining 47.9% is unresolved. Review required.');
  });

  test('preserves central-bank rate decimals when removing an unsupported duration claim', () => {
    const rates = 'BCE: DFR 2.5%, MLF 2.9%, MRO 2.65%.';
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          country_specific_warnings: [{ region: 'Europa', comment: `${rates} La duration breve limita il rischio.` }],
          recommendations: ['Monitorare DFR 2.5% e MRO 2.65%. La scadenza stimata è breve.'],
        },
      },
      { Bonds: 70 },
      diagnosisContext,
      'it'
    );

    expect(result.interest_rate_analysis.country_specific_warnings).toEqual([{ region: 'Europa', comment: rates }]);
    expect(result.interest_rate_analysis.recommendations).toEqual(['Monitorare DFR 2.5% e MRO 2.65%.']);
  });
});

describe('server-owned narrative facts', () => {
  test('keeps HHI value, level and explanation on asset classes even if AI discusses technology', () => {
    const result = normalizeInsightsResponse({
      parsedInsights: { risk_signals: { concentration: { level: 'low', comment: 'Technology is diversified at 30%.' } } },
      context: { investmentAllocation: { asset_class: { Equities: 100 } } },
      contentLocale: 'en',
    });
    expect(result.risk_signals.concentration).toMatchObject({
      value: 100,
      level: 'high',
      comment: expect.stringContaining('Asset-class concentration index: 100'),
    });
    expect(result.risk_signals.concentration.comment).not.toContain('Technology');
    expect(result.risk_signals.volatility.value_pct).toBeNull();
  });

  test('rejects invented real rates and domicile-based hedge costs in all rate narrative fields', () => {
    const raw = 'US real rates are 3.8%. Irish domicile makes hedging expensive.';
    const rateEvidence = buildRateEvidence(
      {
        provider: 'eodhd',
        referenceRates: [{ code: 'SOFR', currency: 'USD', rate: 3.8, date: '2026-09-18', source: 'NY_FED' }],
      },
      'USD'
    );
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          summary: raw,
          asset_class_impact: { gold: { impact_level: 'High', comment: raw } },
          country_specific_warnings: [{ region: 'US', comment: raw }],
          recommendations: [{ recommendation: raw, reason: 'Monitor changing policy.' }],
        },
      },
      { Commodities: 15 },
      { rateEvidence },
      'en'
    ).interest_rate_analysis;
    expect(result.summary).toContain('Nominal reference rate SOFR (USD): 3.8%');
    expect(result.evidence.nominalRates[0]).toMatchObject({ rate: 3.8, basis: 'nominal' });
    expect(result.evidence.omittedNarrativeCategories).toEqual(expect.arrayContaining(['real_rate', 'hedge_cost']));
    expect(JSON.stringify(result)).not.toContain('US real rates are 3.8%');
    expect(JSON.stringify(result)).not.toContain('Irish domicile makes');
    expect(result.recommendations.length).toBeGreaterThan(0);
  });

  test('preserves useful qualitative transmission alongside the exact partial-duration caveat', () => {
    const result = normalizeRateResponse(
      {
        interest_rate_analysis: {
          summary: 'Tighter financing can weigh on equity valuations. Duration is long.',
          recommendations: [
            { recommendation: 'Monitor financing conditions.', reason: 'They affect corporate investment.' },
          ],
        },
      },
      { Bonds: 70, Equities: 30 },
      {
        rateEvidence: buildRateEvidence(),
        diagnosisEvidence: { duration: { bond_weight_pct: 70, coverage_pct_of_bond_weight: 0 } },
      },
      'en'
    ).interest_rate_analysis;
    expect(result.summary).toContain('Tighter financing can weigh on equity valuations.');
    expect(result.summary).toContain('insufficient to quantify this effect');
    expect(result.summary).not.toContain('Duration is long');
    expect(result.recommendations).toEqual(['Monitor financing conditions. They affect corporate investment.']);
  });
});
