/* eslint-disable no-param-reassign */
const { getRiskProfileQuestionnaire, scoreRiskProfileAnswers } = require('./investorRiskProfile.service');
const {
  buildAiReallocationContextEvidence,
  getAiReallocationContextIssue,
  getAiReallocationDraftIssue,
} = require('./portfolioAiReallocationPolicy.service');

function calculatedProfile() {
  const answers = Object.fromEntries(
    getRiskProfileQuestionnaire().sections.flatMap((section) =>
      section.questions.map((question) => [
        question.id,
        question.type === 'multi_select' ? [question.answers[0].id] : question.answers[0].id,
      ])
    )
  );
  const scored = scoreRiskProfileAnswers(answers);
  return JSON.parse(JSON.stringify({ answers: scored.answers, scores: scored.scores, result: scored.deterministicResult }));
}

const context = { objective: 'growth', horizonBucket: 'gt_7y', riskUsage: 'auto' };

describe('AI reallocation requires a calculated profile and explicit planning context', () => {
  test('accepts a stored calculated profile with complete explicit context without changing either', () => {
    const investorDefaults = calculatedProfile();
    const original = JSON.stringify(investorDefaults);
    expect(getAiReallocationContextIssue({ investorDefaults, portfolioInput: context })).toBeNull();
    expect(JSON.stringify(investorDefaults)).toBe(original);
  });

  test.each([
    null,
    undefined,
    {},
    { result: null },
    { result: { profile: { code: 'balanced' } } },
    { result: { constructionPolicy: { limits: { maxEquityPct: 0 } } } },
  ])('rejects missing/fallback profile %j even with full context', (investorDefaults) => {
    expect(getAiReallocationContextIssue({ investorDefaults, portfolioInput: context })).toMatchObject({
      status: 409,
      body: {
        error: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED',
        missingFields: ['riskProfile'],
        nextSteps: ['complete_risk_profile'],
      },
    });
  });

  test.each(['objective', 'horizonBucket', 'riskUsage'])('rejects a missing or invalid explicit %s', (field) => {
    for (const value of [undefined, null, '', 'invalid', false]) {
      expect(
        getAiReallocationContextIssue({
          investorDefaults: calculatedProfile(),
          portfolioInput: { ...context, [field]: value },
        })
      ).toMatchObject({
        status: 409,
        body: { missingFields: [field], nextSteps: ['complete_portfolio_context'] },
      });
    }
  });

  test('reports both missing profile and missing planning inputs, without defaulting to balanced', () => {
    expect(
      getAiReallocationContextIssue({
        investorDefaults: null,
        portfolioInput: { amount: 20000, baseCurrency: 'EUR', risk: 'balanced' },
      })
    ).toMatchObject({
      body: {
        missingFields: ['riskProfile', 'objective', 'horizonBucket', 'riskUsage'],
        nextSteps: ['complete_risk_profile', 'complete_portfolio_context'],
      },
    });
  });

  test.each([
    [
      'answers missing',
      (doc) => {
        delete doc.answers;
      },
    ],
    [
      'answer missing',
      (doc) => {
        delete doc.answers.incomeStability;
      },
    ],
    [
      'answer invalid',
      (doc) => {
        doc.answers.incomeStability.answerId = 'made_up';
      },
    ],
    [
      'profile code invalid',
      (doc) => {
        doc.result.profile.code = 'made_up';
      },
    ],
    [
      'score missing',
      (doc) => {
        delete doc.result.profile.score;
      },
    ],
    [
      'score null',
      (doc) => {
        doc.result.profile.score = null;
      },
    ],
    [
      'score non-numeric',
      (doc) => {
        doc.result.profile.score = '50';
      },
    ],
    [
      'version missing',
      (doc) => {
        delete doc.result.profile.scoringVersion;
      },
    ],
    [
      'error result',
      (doc) => {
        doc.result.error = { code: 'FAILED' };
      },
    ],
    [
      'cap missing',
      (doc) => {
        delete doc.result.constructionPolicy.limits.maxEquityPct;
      },
    ],
  ])('rejects invalid calculated evidence: %s', (_title, mutate) => {
    const investorDefaults = calculatedProfile();
    mutate(investorDefaults);
    expect(getAiReallocationContextIssue({ investorDefaults, portfolioInput: context })).toMatchObject({
      body: { missingFields: ['riskProfile'] },
    });
  });

  test('an all-equity directive is not a substitute for a calculated profile', () => {
    expect(
      getAiReallocationContextIssue({
        investorDefaults: null,
        portfolioInput: { ...context, riskUsage: 'all_equity', constructionOverride: { type: 'user_directed_all_equity' } },
      })
    ).toMatchObject({ body: { missingFields: ['riskProfile'] } });
  });
});

describe('AI draft binds the verified profile and planning context', () => {
  test('accepts current evidence and ignores non-policy profile prose', () => {
    const investorDefaults = calculatedProfile();
    const draft = {
      aiReallocationContext: buildAiReallocationContextEvidence({ investorDefaults, portfolioInput: context }),
    };
    investorDefaults.result.summary_en = 'Updated profile description';
    expect(getAiReallocationDraftIssue({ investorDefaults, portfolioInput: context, draft })).toBeNull();
  });
  test.each([undefined, null, {}, { version: 'old', fingerprint: 'old' }])(
    'rejects legacy evidence %j after the user completes the profile',
    (aiReallocationContext) => {
      expect(
        getAiReallocationDraftIssue({
          investorDefaults: calculatedProfile(),
          portfolioInput: context,
          draft: { aiReallocationContext },
        })
      ).toMatchObject({
        status: 409,
        body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED', nextSteps: ['regenerate_ai_reallocation'] },
      });
    }
  );
  test.each([
    [
      'objective',
      (profile, input) => {
        input.objective = 'income';
      },
    ],
    [
      'horizon',
      (profile, input) => {
        input.horizonBucket = 'lt_12m';
      },
    ],
    [
      'risk usage',
      (profile, input) => {
        input.riskUsage = 'more_defensive';
      },
    ],
    [
      'withdrawals',
      (profile, input) => {
        input.plannedWithdrawals = [{ amount: 1000, date: '2027-01-01', probability: 'certain' }];
      },
    ],
    [
      'profile policy',
      (profile) => {
        profile.result.constructionPolicy.limits.maxEquityPct = 30;
      },
    ],
    [
      'questionnaire answer',
      (profile) => {
        profile.answers.incomeStability.answerId = 'variable';
      },
    ],
  ])('rejects changed %s while keeping the draft intact', (_title, change) => {
    const investorDefaults = calculatedProfile();
    const portfolioInput = { ...context };
    const draft = { aiReallocationContext: buildAiReallocationContextEvidence({ investorDefaults, portfolioInput }) };
    const original = JSON.stringify(draft);
    change(investorDefaults, portfolioInput);
    expect(getAiReallocationDraftIssue({ investorDefaults, portfolioInput, draft })).toMatchObject({
      status: 409,
      body: { error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED' },
    });
    expect(JSON.stringify(draft)).toBe(original);
  });
});
