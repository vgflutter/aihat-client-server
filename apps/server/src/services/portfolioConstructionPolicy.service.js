const { PROFILE_BUDGETS } = require('../config/portfolioConcentrationPolicy');

const PROFILE_LIMITS = Object.freeze({
  very_conservative: Object.freeze({ maxEquityPct: 20, maxCommoditiesPct: 0 }),
  conservative: Object.freeze({ maxEquityPct: 35, maxCommoditiesPct: 5 }),
  balanced: Object.freeze({ maxEquityPct: 60, maxCommoditiesPct: 8 }),
  dynamic: Object.freeze({ maxEquityPct: 80, maxCommoditiesPct: 10 }),
  aggressive: Object.freeze({ maxEquityPct: 100, maxCommoditiesPct: 15 }),
});

const LOSS_GUARDRAILS = Object.freeze({
  loss_5: Object.freeze({ code: 'strong', maxEquityPct: 25, singleStocks: 0, crypto: 0, satellites: 0, highRiskBonds: 0 }),
  loss_10: Object.freeze({
    code: 'significant',
    maxEquityPct: 50,
    singleStocks: 5,
    crypto: 0,
    satellites: 5,
    highRiskBonds: 5,
  }),
  loss_20: Object.freeze({
    code: 'moderate',
    maxEquityPct: 70,
    singleStocks: 10,
    crypto: 2,
    satellites: 15,
    highRiskBonds: 10,
  }),
  loss_30: Object.freeze({ code: 'none' }),
  loss_40: Object.freeze({ code: 'none' }),
});

const BASELINE_EQUITY_MAX_INCREASE_PCT = 10;

function intersectValue(base, guardrail) {
  return Number.isFinite(guardrail) ? Math.min(base, guardrail) : base;
}

function buildConstructionPolicy(profileCode, lossTolerance) {
  const baseLimits = PROFILE_LIMITS[profileCode];
  const baseBudgets = PROFILE_BUDGETS[profileCode];
  const guardrail = LOSS_GUARDRAILS[lossTolerance];
  if (!baseLimits || !baseBudgets || !guardrail) return null;

  const limits = Object.fromEntries(
    Object.entries(baseLimits).map(([key, value]) => [key, intersectValue(value, guardrail[key])])
  );
  const budgets = Object.fromEntries(
    Object.entries(baseBudgets).map(([key, value]) => [key, intersectValue(value, guardrail[key])])
  );

  return Object.freeze({
    version: 1,
    guardrail: Object.freeze({ code: guardrail.code, lossTolerance }),
    limits: Object.freeze(limits),
    budgets: Object.freeze(budgets),
  });
}

function hasExplicitEquityIncreaseRequest({ portfolioInput, requestedChanges } = {}) {
  if (
    String(portfolioInput?.riskUsage || '')
      .trim()
      .toLowerCase() === 'all_equity'
  )
    return true;
  const objectives = Array.isArray(requestedChanges?.objectives) ? requestedChanges.objectives : [];
  return objectives.some((value) =>
    ['more_growth', 'all_equity'].includes(
      String(value || '')
        .trim()
        .toLowerCase()
    )
  );
}

function applyBaselineEquityIncreaseGuardrail({
  riskProfileResult,
  baselineEquityPct,
  maxIncreasePct = BASELINE_EQUITY_MAX_INCREASE_PCT,
  reason = 'no_explicit_growth_request',
  details = {},
  allowMissingProfile = false,
} = {}) {
  if ((!riskProfileResult || typeof riskProfileResult !== 'object') && !allowMissingProfile) {
    return { riskProfileResult, review: { applied: false, reason: 'risk_profile_unavailable' } };
  }

  const baseline =
    typeof baselineEquityPct === 'number' || (typeof baselineEquityPct === 'string' && baselineEquityPct.trim() !== '')
      ? Number(baselineEquityPct)
      : NaN;
  const rawProfileLimit = riskProfileResult?.constructionPolicy?.limits?.maxEquityPct;
  const profileMaxEquityPct =
    rawProfileLimit !== null && rawProfileLimit !== undefined && Number.isFinite(Number(rawProfileLimit))
      ? Number(rawProfileLimit)
      : null;
  const allowedIncreasePct = Number(maxIncreasePct);
  if (!Number.isFinite(baseline) || baseline < 0 || baseline > 100) {
    return { riskProfileResult, review: { applied: false, reason: 'baseline_equity_unavailable' } };
  }
  if (profileMaxEquityPct === null && !allowMissingProfile) {
    return { riskProfileResult, review: { applied: false, reason: 'profile_equity_limit_unavailable' } };
  }
  if (!Number.isFinite(allowedIncreasePct) || allowedIncreasePct < 0) {
    return { riskProfileResult, review: { applied: false, reason: 'invalid_max_increase' } };
  }

  const maxEquityPct = Math.min(profileMaxEquityPct ?? 100, baseline + allowedIncreasePct, 100);
  const baselineEquityGuardrail = {
    version: 1,
    code: 'baseline_equity_increase_guardrail',
    applied: true,
    binding: profileMaxEquityPct === null || maxEquityPct < profileMaxEquityPct,
    reason,
    baselineEquityPct: baseline,
    allowedIncreasePct,
    profileMaxEquityPct,
    maxEquityPct,
    ...details,
  };

  return {
    riskProfileResult: {
      ...riskProfileResult,
      constructionPolicy: {
        ...riskProfileResult?.constructionPolicy,
        limits: {
          ...riskProfileResult?.constructionPolicy?.limits,
          maxEquityPct,
        },
        baselineEquityGuardrail,
      },
    },
    review: baselineEquityGuardrail,
  };
}

function getProfile(result) {
  return result?.profile && typeof result.profile === 'object' ? result.profile : null;
}

function getProfileCode(result) {
  return typeof getProfile(result)?.code === 'string' ? getProfile(result).code : '';
}

function getConstructionPolicy(result) {
  return result?.constructionPolicy && typeof result.constructionPolicy === 'object' ? result.constructionPolicy : null;
}

function getConstructionLimits(result) {
  return getConstructionPolicy(result)?.limits || {};
}

function getConstructionBudgets(result) {
  return getConstructionPolicy(result)?.budgets || {};
}

module.exports = {
  BASELINE_EQUITY_MAX_INCREASE_PCT,
  LOSS_GUARDRAILS,
  PROFILE_LIMITS,
  applyBaselineEquityIncreaseGuardrail,
  buildConstructionPolicy,
  getConstructionBudgets,
  getConstructionLimits,
  getConstructionPolicy,
  getProfile,
  getProfileCode,
  hasExplicitEquityIncreaseRequest,
};
