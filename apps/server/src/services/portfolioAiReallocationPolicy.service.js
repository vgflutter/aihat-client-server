const { getRiskProfileQuestionnaire, scoreRiskProfileAnswers } = require('./investorRiskProfile.service');
const { hashStableValue } = require('./portfolioAiSnapshot.service');
const { sanitizePortfolioInput } = require('./portfolioInputNormalization.service');

const AI_REALLOCATION_POLICY_VERSION = 'ai_reallocation_context_v1';
const CONTEXT_FIELDS = ['objective', 'horizonBucket', 'riskUsage'];
const PROFILE_CODES = new Set(['very_conservative', 'conservative', 'balanced', 'dynamic', 'aggressive']);
const QUESTIONS = getRiskProfileQuestionnaire().sections.flatMap((section) => section.questions);

function hasCalculatedRiskProfile(investorDefaults) {
  const result = investorDefaults?.result;
  const profile = result?.profile;
  const maxEquityPct = result?.constructionPolicy?.limits?.maxEquityPct;
  if (
    !profile ||
    !PROFILE_CODES.has(profile.code) ||
    profile.scoringVersion !== 2 ||
    typeof profile.score !== 'number' ||
    !Number.isFinite(profile.score) ||
    profile.score < 0 ||
    profile.score > 100 ||
    result.error ||
    typeof maxEquityPct !== 'number' ||
    !Number.isFinite(maxEquityPct) ||
    maxEquityPct < 0 ||
    maxEquityPct > 100
  ) {
    return false;
  }

  // Stored answer labels/scores are not evidence of completion. Validate their
  // canonical IDs using the questionnaire's existing validator, without saving
  // or substituting the freshly calculated result for the persisted profile.
  const rawAnswers = Object.fromEntries(
    QUESTIONS.map((question) => [
      question.id,
      question.type === 'multi_select'
        ? investorDefaults?.answers?.[question.id]?.answerIds
        : investorDefaults?.answers?.[question.id]?.answerId,
    ])
  );
  try {
    scoreRiskProfileAnswers(rawAnswers);
    return true;
  } catch (error) {
    if (error?.name === 'RiskProfileValidationError') return false;
    throw error;
  }
}

function getAiReallocationContextIssue({ investorDefaults, portfolioInput } = {}) {
  const missingFields = [];
  if (!hasCalculatedRiskProfile(investorDefaults)) missingFields.push('riskProfile');
  const explicitInput = sanitizePortfolioInput(portfolioInput);
  const missingContext = CONTEXT_FIELDS.filter((field) => !explicitInput[field]);
  missingFields.push(...missingContext);
  if (!missingFields.length) return null;

  return {
    status: 409,
    body: {
      error: 'PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED',
      message: 'Complete your risk questionnaire and portfolio objectives before requesting or applying an AI reallocation.',
      missingFields,
      nextSteps: [
        ...(missingFields.includes('riskProfile') ? ['complete_risk_profile'] : []),
        ...(missingContext.length ? ['complete_portfolio_context'] : []),
      ],
    },
  };
}

function buildAiReallocationContextEvidence({ investorDefaults, portfolioInput } = {}) {
  if (getAiReallocationContextIssue({ investorDefaults, portfolioInput })) return null;
  return {
    version: AI_REALLOCATION_POLICY_VERSION,
    fingerprint: hashStableValue({
      profile: investorDefaults.result.profile,
      constructionPolicy: investorDefaults.result.constructionPolicy,
      answers: Object.fromEntries(
        QUESTIONS.map((question) => [
          question.id,
          question.type === 'multi_select'
            ? investorDefaults.answers[question.id].answerIds
            : investorDefaults.answers[question.id].answerId,
        ])
      ),
      portfolioInput: sanitizePortfolioInput(portfolioInput),
      constructionOverride: portfolioInput?.constructionOverride || null,
    }),
  };
}

function getAiReallocationDraftIssue({ investorDefaults, portfolioInput, draft } = {}) {
  const contextIssue = getAiReallocationContextIssue({ investorDefaults, portfolioInput });
  if (contextIssue) return contextIssue;
  const expected = buildAiReallocationContextEvidence({ investorDefaults, portfolioInput });
  const actual = draft?.aiReallocationContext;
  if (actual?.version === expected.version && actual?.fingerprint === expected.fingerprint) return null;
  return {
    status: 409,
    body: {
      error: 'PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED',
      message:
        'Generate a new AI proposal using your completed questionnaire and current portfolio objectives before applying it.',
      reason: actual ? 'profile_or_context_changed' : 'legacy_draft_without_context_evidence',
      nextSteps: ['regenerate_ai_reallocation'],
    },
  };
}

function buildPortfolioContextWriteFilter(doc, emailNorm) {
  return {
    _id: doc._id,
    userEmail: emailNorm,
    portfolioInput: doc.portfolioInput === undefined ? { $exists: false } : doc.portfolioInput,
    updatedAt: doc.updatedAt === undefined ? { $exists: false } : doc.updatedAt,
    contextRevision: doc.contextRevision === undefined ? { $exists: false } : doc.contextRevision,
  };
}

module.exports = {
  buildAiReallocationContextEvidence,
  getAiReallocationContextIssue,
  getAiReallocationDraftIssue,
  hasCalculatedRiskProfile,
  buildPortfolioContextWriteFilter,
};
