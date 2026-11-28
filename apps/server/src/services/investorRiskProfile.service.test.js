const {
  RiskProfileValidationError,
  getRiskProfileQuestionnaire,
  scoreRiskProfileAnswers,
} = require('./investorRiskProfile.service');

function highAnswers(overrides = {}) {
  return {
    incomeStability: 'stable',
    emergencyReserve: 'over_12_months',
    financialCommitments: 'low',
    lossImpact: 'limited',
    forcedSaleRisk: 'unlikely',
    investmentExperienceYears: 'over_seven_years',
    instrumentExperience: ['complex_high_risk_products'],
    decisionFrequency: 'over_ten',
    marketRiskUnderstanding: 'can_fluctuate_no_guarantee',
    maxTemporaryLoss: 'loss_40',
    reactionToLoss: 'buy_more',
    volatilityComfort: 'high',
    downturnPatience: 'over_five_years',
    financialBaseCurrency: 'CHF',
    ...overrides,
  };
}

describe('investor risk profile deterministic scoring', () => {
  it('exposes concrete questionnaire strings without localization keys', () => {
    const questionnaire = getRiskProfileQuestionnaire();
    expect(questionnaire.sections[0].title).toBe('Capacità finanziaria');
    expect(questionnaire.sections[0].questions[0]).toEqual(
      expect.objectContaining({
        id: 'incomeStability',
        title: 'Quanto è stabile il tuo reddito?',
        description: expect.any(String),
      })
    );
    expect(questionnaire.sections[0].questions[0].answers[0]).toEqual({
      id: 'stable',
      label: 'Stabile',
      description: '',
      message: '',
    });
    expect(questionnaire.sections[1].questions[1].answers.map((answer) => answer.id)).toEqual([
      'none',
      'money_market',
      'broad_etfs',
      'bond_etfs',
      'equity_etfs',
      'single_stocks',
      'commodities_etc',
      'complex_high_risk_products',
    ]);
    expect(questionnaire.sections[1].questions[1].answers[7]).toEqual({
      id: 'complex_high_risk_products',
      label: 'Prodotti complessi o ad alta volatilità',
      description:
        'Esempi futuri o disponibili se presenti: strumenti a leva, crypto ETP, prodotti strutturati, derivati o strumenti simili.',
      message: '',
    });
    expect(JSON.stringify(questionnaire)).not.toContain('titleKey');
    expect(JSON.stringify(questionnaire)).not.toContain('labelKey');
    expect(JSON.stringify(questionnaire)).not.toContain('messageKey');
  });
  it('uses combined capacity instead of making emergencyReserve none an isolated severe cap', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        emergencyReserve: 'none',
      })
    );
    expect(result.deterministicResult.profile.code).toBe('aggressive');
    expect(result.deterministicResult.constructionPolicy.limits).toEqual({
      maxEquityPct: 100,
      maxCommoditiesPct: 15,
    });
    expect(result.scores.capacityScore).toBe(80);
    expect(result.scores.finalScore).toBe(93);
  });
  it('classifies the reported mostly-stable/no-reserve/weak-understanding case as dynamic', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        incomeStability: 'mostly_stable',
        emergencyReserve: 'none',
        marketRiskUnderstanding: 'loss_only_if_sell',
      })
    );
    expect(result.scores).toEqual(
      expect.objectContaining({
        capacityScore: 74,
        knowledgeScore: 75,
        toleranceScore: 100,
        finalScore: 86,
      })
    );
    expect(result.deterministicResult.profile.code).toBe('aggressive');
  });
  it('uses maxTemporaryLoss loss_10 only as a construction guardrail', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        maxTemporaryLoss: 'loss_10',
      })
    );
    expect(result.deterministicResult.profile.code).toBe('aggressive');
    expect(result.deterministicResult.constructionPolicy.guardrail.code).toBe('significant');
    expect(result.deterministicResult.constructionPolicy.limits.maxEquityPct).toBe(50);
    expect(result.scores.finalScore).toBe(91);
  });
  it('uses combined tolerance instead of making reactionToLoss an isolated conservative cap', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        reactionToLoss: 'sell_all',
      })
    );
    expect(result.deterministicResult.profile.code).toBe('aggressive');
    expect(result.scores.toleranceScore).toBe(75);
    expect(result.scores.finalScore).toBe(89);
  });
  it('keeps multiple weak tolerance signals restrictive', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        reactionToLoss: 'sell_all',
        volatilityComfort: 'very_low',
        downturnPatience: 'under_one_year',
      })
    );
    expect(result.scores.toleranceScore).toBe(25);
    expect(result.scores.finalScore).toBe(66);
    expect(result.deterministicResult.profile.code).toBe('aggressive');
  });
  it.each(['long_term_always_positive', 'loss_only_if_sell', 'dont_know'])(
    'treats weak market-risk understanding consistently for %s',
    (marketRiskUnderstanding) => {
      const result = scoreRiskProfileAnswers(
        highAnswers({
          marketRiskUnderstanding,
        })
      );
      expect(result.scores.knowledgeScore).toBe(75);
      expect(result.scores.finalScore).toBe(95);
      expect(result.deterministicResult.profile.code).toBe('aggressive');
    }
  );
  it('does not apply a second aggregate profile ceiling for low knowledge when market risk is understood', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        investmentExperienceYears: 'none',
        instrumentExperience: ['none'],
        decisionFrequency: 'none',
      })
    );
    expect(result.scores.knowledgeScore).toBe(25);
    expect(result.scores.finalScore).toBe(85);
    expect(result.deterministicResult.profile.code).toBe('aggressive');
  });
  it('keeps a financially capable loss-20 investor balanced instead of forcing very conservative for knowledge alone', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        emergencyReserve: 'none',
        investmentExperienceYears: 'one_to_three_years',
        instrumentExperience: ['none'],
        decisionFrequency: 'one_to_three',
        marketRiskUnderstanding: 'long_term_always_positive',
        maxTemporaryLoss: 'loss_20',
        reactionToLoss: 'hold',
        volatilityComfort: 'medium',
        downturnPatience: 'one_to_two_years',
      })
    );
    expect(result.scores).toEqual(
      expect.objectContaining({
        capacityScore: 80,
        knowledgeScore: 20,
        toleranceScore: 56,
        finalScore: 57,
      })
    );
    expect(result.deterministicResult.profile.code).toBe('dynamic');
  });
  it('scores all high answers as aggressive', () => {
    const result = scoreRiskProfileAnswers(highAnswers());
    expect(result.deterministicResult.profile.code).toBe('aggressive');
    expect(result.deterministicResult.profile.level).toBe(5);
    expect(result.deterministicResult.profile.score).toBe(100);
    expect(result.deterministicResult).not.toHaveProperty('warnings');
    expect(result.deterministicResult).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(result.deterministicResult).not.toHaveProperty('restrictedInstrumentFamilies');
  });
  it('keeps instrumentExperience as client experience without product-family mapping', () => {
    const result = scoreRiskProfileAnswers(
      highAnswers({
        financialCommitments: 'high',
        instrumentExperience: ['money_market', 'bond_etfs'],
        volatilityComfort: 'low',
        downturnPatience: 'under_one_year',
      })
    );
    expect(result.deterministicResult.profile.code).toBe('aggressive');
    expect(result.deterministicResult.profile.level).toBe(5);
    expect(result.scores.finalScore).toBe(71);
    expect(result.answers.instrumentExperience).toEqual({
      answerIds: ['money_market', 'bond_etfs'],
      labels: ['Strumenti monetari / ETF money market', 'ETF obbligazionari'],
      score: 11,
      maxComplexityRank: 3,
    });
    expect(result.deterministicResult).not.toHaveProperty('warnings');
    expect(result.deterministicResult).not.toHaveProperty('eligibleInstrumentFamilies');
    expect(result.deterministicResult).not.toHaveProperty('restrictedInstrumentFamilies');
  });
  it('rejects none combined with another instrumentExperience answer', () => {
    expect(() =>
      scoreRiskProfileAnswers(
        highAnswers({
          instrumentExperience: ['none', 'bond_etfs'],
        })
      )
    ).toThrow(RiskProfileValidationError);
  });
  it('rejects invalid answerIds', () => {
    expect(() =>
      scoreRiskProfileAnswers(
        highAnswers({
          emergencyReserve: 'invalid_answer',
        })
      )
    ).toThrow(RiskProfileValidationError);
  });
});
