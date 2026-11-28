const {
  CANDIDATE_CAPS,
  CORE_BUDGETS,
  EQUITY_ARCHITECTURE_BUDGETS,
  PROFILE_BUDGETS,
} = require('../config/portfolioConcentrationPolicy');
const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const { getEffectiveMaxEquityPct, isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');
const { getConstructionBudgets, getConstructionLimits, getProfileCode } = require('./portfolioConstructionPolicy.service');
const { buildPortfolioWeightPctReader } = require('../utils/portfolioWeightScale');

const PROFILE_CODES = ['very_conservative', 'conservative', 'balanced', 'dynamic', 'aggressive'];
const ZERO_BUDGETS = Object.freeze({
  singleStocks: 0,
  satellites: 0,
  tilts: 0,
  highRiskBonds: 0,
  crypto: 0,
  longGovernmentBondTilts: 0,
  inflationLinkedBondTilts: 0,
});

const BUDGET_GROUP_BY_CLASS = Object.freeze({
  all_world_equity_core: 'allWorldEquityCore',
  global_aggregate_bond_core: 'globalAggregateBondCore',
  money_market_core: 'moneyMarketCore',
  short_government_core: 'shortGovernmentCore',
  single_stock: 'singleStocks',
  equity_thematic: 'satellites',
  equity_minvol_tilt: 'tilts',
  equity_quality_tilt: 'tilts',
  equity_value_momentum: 'tilts',
  equity_small_cap: 'tilts',
  equity_reit: 'tilts',
  regional_optional_tilt: 'tilts',
  unknown_equity_low_medium: 'tilts',
  high_yield: 'highRiskBonds',
  emerging_debt: 'highRiskBonds',
  long_government_bond_tilt: 'longGovernmentBondTilts',
  inflation_linked_bond_tilt: 'inflationLinkedBondTilts',
  unknown_bond_high: 'highRiskBonds',
  crypto_satellite: 'crypto',
});

const ARCHITECTURE_BUDGET_GROUP_BY_CATEGORY = Object.freeze({
  global_core: Object.freeze({
    EQ_EM_CORE: 'globalCoreEmergingTilt',
  }),
});

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeCode(value) {
  return normalizeText(value).replace(/[^a-z0-9]+/g, '_');
}

function getCandidateKind(candidate) {
  return String(candidate?.k || candidate?.kind || candidate?.type || '')
    .trim()
    .toUpperCase();
}

function getCandidateCategory(candidate) {
  return String(candidate?.cat || candidate?.categoryId || candidate?.category || '')
    .trim()
    .toUpperCase();
}

function getCandidateAssetClass(candidate) {
  return normalizeCode(candidate?.ac || candidate?.assetClass);
}

function getCandidateRiskBucket(candidate) {
  const value = Number(candidate?.x ?? candidate?.riskBucket);
  return Number.isFinite(value) ? value : null;
}

function isHighRisk(candidate) {
  const risk = normalizeCode(candidate?.risk || candidate?.riskLabel || candidate?.membershipRiskLabel);
  const bucket = getCandidateRiskBucket(candidate);
  return risk === 'high' || risk === 'very_high' || (bucket !== null && bucket >= 4);
}

function isLowOrMediumRisk(candidate) {
  const risk = normalizeCode(candidate?.risk || candidate?.riskLabel || candidate?.membershipRiskLabel);
  const bucket = getCandidateRiskBucket(candidate);
  if (isHighRisk(candidate)) return false;
  return !risk || ['very_low', 'low', 'medium', 'moderate'].includes(risk) || bucket === null || bucket <= 3;
}

function isContradictoryCandidate(candidate) {
  const kind = getCandidateKind(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  const categoryMeta = getCategoryConstructionMeta(getCandidateCategory(candidate));
  if (!categoryMeta?.assetClass) return false;
  if ((kind === 'STOCK' || kind.startsWith('ETF_EQ')) && categoryMeta.assetClass !== 'equity') return true;
  if (kind.startsWith('ETF_BD') && categoryMeta.assetClass === 'equity') return true;
  if (assetClass === 'equity' && categoryMeta.assetClass !== 'equity') return true;
  if ((assetClass === 'bond' || assetClass === 'bonds') && categoryMeta.assetClass === 'equity') return true;
  return false;
}

function classifyCandidate(candidate) {
  const kind = getCandidateKind(candidate);
  const category = getCandidateCategory(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  const categoryMeta = getCategoryConstructionMeta(category);

  if (isContradictoryCandidate(candidate)) {
    return { constructionClass: null, classificationStatus: 'excluded', reason: 'contradictory_metadata' };
  }

  if (kind.includes('CRYPTO') || category.includes('CRYPTO') || category === 'HIGH_VOL_BETS') {
    if (categoryMeta?.constructionClass === 'crypto_satellite') {
      return { constructionClass: categoryMeta.constructionClass, classificationStatus: 'confirmed' };
    }
    return { constructionClass: null, classificationStatus: 'excluded', reason: 'speculative_or_crypto' };
  }

  if (categoryMeta?.constructionClass) {
    return { constructionClass: categoryMeta.constructionClass, classificationStatus: 'confirmed' };
  }

  if (kind === 'STOCK') {
    return { constructionClass: 'single_stock', classificationStatus: 'fallback' };
  }
  if (kind.startsWith('ETF_EQ') || assetClass === 'equity' || assetClass === 'equities') {
    if (!isLowOrMediumRisk(candidate)) {
      return { constructionClass: null, classificationStatus: 'excluded', reason: 'unknown_high_risk_equity' };
    }
    return { constructionClass: 'unknown_equity_low_medium', classificationStatus: 'fallback' };
  }
  if (kind.startsWith('ETF_BD') || kind === 'BOND' || assetClass === 'bond' || assetClass === 'bonds') {
    return {
      constructionClass: isHighRisk(candidate) ? 'unknown_bond_high' : 'unknown_bond_low_medium',
      classificationStatus: 'fallback',
    };
  }
  if (kind.startsWith('ETF_MM') || assetClass === 'cash') {
    return { constructionClass: 'unknown_money_market', classificationStatus: 'fallback' };
  }
  if (kind === 'ETC' || kind.startsWith('ETF_CM') || assetClass === 'commodity' || assetClass === 'commodities') {
    return { constructionClass: 'unknown_commodity', classificationStatus: 'fallback' };
  }
  return { constructionClass: null, classificationStatus: 'excluded', reason: 'unclassified_candidate' };
}

function getCandidateBudgetGroup(candidate) {
  const { constructionClass } = classifyCandidate(candidate);
  return constructionClass ? BUDGET_GROUP_BY_CLASS[constructionClass] || null : null;
}

function getArchitectureBudgetGroup(candidate, architecture) {
  const normalizedArchitecture = normalizeCode(architecture);
  const category = getCandidateCategory(candidate);
  return ARCHITECTURE_BUDGET_GROUP_BY_CATEGORY[normalizedArchitecture]?.[category] || null;
}

function resolveConcentrationProfile(riskProfileResult = {}) {
  const profileCode = normalizeCode(getProfileCode(riskProfileResult));
  if (PROFILE_CODES.includes(profileCode)) {
    return { code: profileCode, source: 'profileCode', fallback: false };
  }
  return { code: 'very_conservative', source: 'prudent_default', fallback: true };
}

function hasStrongWithdrawalWithinTwelveMonths(portfolioInput, now = new Date()) {
  const withdrawals = Array.isArray(portfolioInput?.plannedWithdrawals) ? portfolioInput.plannedWithdrawals : [];
  const start = now.getTime();
  const end = new Date(now);
  end.setMonth(end.getMonth() + 12);
  return withdrawals.some((withdrawal) => {
    const probability = normalizeCode(withdrawal?.probability);
    if (probability !== 'certain' && probability !== 'probable') return false;
    const timestamp = new Date(withdrawal?.date).getTime();
    return Number.isFinite(timestamp) && timestamp >= start && timestamp <= end.getTime();
  });
}

function resolveAggregateBudgets({ riskProfileResult, portfolioInput, architecture, now } = {}) {
  const profileResolution = resolveConcentrationProfile(riskProfileResult);
  const constructionBudgets = getConstructionBudgets(riskProfileResult);
  const profileBudgets = PROFILE_BUDGETS[profileResolution.code] || ZERO_BUDGETS;
  const hasCompleteConstructionBudgets = Object.keys(profileBudgets).every((field) =>
    Number.isFinite(Number(constructionBudgets[field]))
  );
  const base = {
    ...CORE_BUDGETS,
    ...(hasCompleteConstructionBudgets ? constructionBudgets : profileBudgets),
    ...(EQUITY_ARCHITECTURE_BUDGETS[normalizeCode(architecture)] || {}),
  };
  const riskUsage = normalizeCode(portfolioInput?.riskUsage);
  const horizon = normalizeCode(portfolioInput?.horizonBucket);
  const objective = normalizeCode(portfolioInput?.objective);
  const userDirectedAllEquity = isUserDirectedAllEquityOverride(portfolioInput);
  const reasons = [`profile_${profileResolution.code}`];

  if (
    !userDirectedAllEquity &&
    (horizon === 'lt_12m' ||
      objective === 'capital_protection' ||
      objective === 'capital_preservation' ||
      riskUsage === 'capital_protection')
  ) {
    return {
      budgets: { ...CORE_BUDGETS, ...ZERO_BUDGETS },
      profileResolution,
      reasons: [...reasons, 'defensive_context_zero'],
    };
  }

  if (riskUsage === 'more_defensive') {
    base.singleStocks = 0;
    base.satellites = 0;
    base.highRiskBonds = 0;
    base.crypto = 0;
    base.longGovernmentBondTilts = 0;
    base.inflationLinkedBondTilts = Math.floor(base.inflationLinkedBondTilts / 2);
    base.tilts = Math.floor(base.tilts / 2);
    reasons.push('more_defensive_override');
  }

  if (!userDirectedAllEquity && hasStrongWithdrawalWithinTwelveMonths(portfolioInput, now)) {
    base.singleStocks = 0;
    base.satellites = 0;
    base.highRiskBonds = 0;
    base.crypto = 0;
    base.longGovernmentBondTilts = 0;
    base.inflationLinkedBondTilts = Math.min(base.inflationLinkedBondTilts, 5);
    base.tilts = Math.min(base.tilts, 5);
    reasons.push('withdrawal_within_12m_override');
  }

  return { budgets: base, profileResolution, reasons };
}

function getAssetClassCeiling(candidate, riskProfileResult, portfolioInput) {
  const kind = getCandidateKind(candidate);
  const assetClass = getCandidateAssetClass(candidate);
  if (kind === 'STOCK' || kind.startsWith('ETF_EQ') || assetClass === 'equity' || assetClass === 'equities') {
    const effectiveMaxEquityPct = getEffectiveMaxEquityPct(portfolioInput, riskProfileResult);
    const value = Number(effectiveMaxEquityPct);
    if (effectiveMaxEquityPct === null || effectiveMaxEquityPct === undefined) return 100;
    return Number.isFinite(value) ? value : 100;
  }
  if (kind === 'ETC' || kind.startsWith('ETF_CM') || assetClass === 'commodity' || assetClass === 'commodities') {
    if (normalizeCode(portfolioInput?.horizonBucket) === 'lt_12m') return 0;
    const value = Number(getConstructionLimits(riskProfileResult).maxCommoditiesPct);
    return Number.isFinite(value) ? value : 100;
  }
  return 100;
}

function normalizeIsin(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function findExistingHolding(candidate, existingHoldings) {
  const isin = normalizeIsin(candidate?.i || candidate?.isin);
  return (Array.isArray(existingHoldings) ? existingHoldings : []).find(
    (holding) => normalizeIsin(holding?.isin || holding?.i) === isin
  );
}

function resolveCandidatePolicy({
  candidate,
  flow,
  riskProfileResult,
  portfolioInput,
  architecture,
  existingHoldings,
  currentGroupWeights = {},
  readExistingWeightPct,
  now,
} = {}) {
  const existingHolding = findExistingHolding(candidate, existingHoldings);
  const classificationCandidate = existingHolding ? { ...existingHolding, ...candidate } : candidate;
  const classification = classifyCandidate(classificationCandidate);
  const aggregate = resolveAggregateBudgets({ riskProfileResult, portfolioInput, architecture, now });
  const { constructionClass } = classification;
  const architectureBudgetGroup = getArchitectureBudgetGroup(classificationCandidate, architecture);
  const budgetGroup =
    architectureBudgetGroup || (constructionClass ? BUDGET_GROUP_BY_CLASS[constructionClass] || null : null);
  const policyCapPct = constructionClass ? Number(CANDIDATE_CAPS[constructionClass]) : 0;
  const policyBudgetPct = budgetGroup ? Number(aggregate.budgets[budgetGroup] || 0) : null;
  const assetClassCeiling = getAssetClassCeiling(candidate, riskProfileResult, portfolioInput);
  const weightPctReader =
    typeof readExistingWeightPct === 'function' ? readExistingWeightPct : buildPortfolioWeightPctReader(existingHoldings);
  const currentWeightPct = Math.max(0, Number(weightPctReader(existingHolding)) || 0);
  const rebalanceFlow = flow === 'rebalance_suggest' || flow === 'rebalance_adapt';
  const currentGroupWeightPct = budgetGroup ? Number(currentGroupWeights[budgetGroup] || 0) : 0;
  const groupOverBudget = rebalanceFlow && budgetGroup && currentGroupWeightPct > policyBudgetPct;
  const strictCapPct = Math.max(0, Math.min(policyCapPct || 0, assetClassCeiling, policyBudgetPct ?? 100));
  const strictCryptoPolicy = constructionClass === 'crypto_satellite';
  const hardSuitabilityExclusion =
    assetClassCeiling <= 0 ||
    classification.classificationStatus === 'excluded' ||
    (strictCryptoPolicy && policyBudgetPct <= 0);
  let effectiveCapPct = strictCapPct;
  let capMode = 'strict_new_position';
  let budgetMode = 'strict';
  let effectiveBudgetPct = policyBudgetPct;
  let allowNewGroupPositions = true;

  if (hardSuitabilityExclusion) {
    effectiveCapPct = 0;
    capMode = 'hard_suitability_exclusion';
  } else if (rebalanceFlow && !strictCryptoPolicy && currentWeightPct > strictCapPct) {
    effectiveCapPct = currentWeightPct;
    capMode = 'grandfathered_existing';
  }

  if (groupOverBudget && !strictCryptoPolicy) {
    budgetMode = 'grandfathered_existing';
    effectiveBudgetPct = currentGroupWeightPct;
    allowNewGroupPositions = false;
    if (!existingHolding) effectiveCapPct = 0;
    else effectiveCapPct = Math.min(effectiveCapPct, currentWeightPct);
  }

  const minimumWeightRawPct = Number(candidate?.minimumWeightRawPct ?? candidate?.mwRaw ?? candidate?.mw);
  const minimumWeightIntegerPct = Number.isFinite(minimumWeightRawPct) ? Math.ceil(minimumWeightRawPct) : null;
  const policyReasons = [
    classification.reason || `class_cap_${policyCapPct}`,
    ...aggregate.reasons,
    ...(budgetGroup ? [`${budgetGroup}_budget_${policyBudgetPct}`] : []),
    ...(architectureBudgetGroup ? [`architecture_${normalizeCode(architecture)}`] : []),
    `asset_class_ceiling_${assetClassCeiling}`,
  ];

  return {
    constructionClass,
    architecture: normalizeCode(architecture) || null,
    architectureBudgetGroup,
    budgetGroup,
    policyCapPct,
    effectiveCapPct,
    capMode,
    policyBudgetPct,
    effectiveBudgetPct,
    budgetMode,
    allowNewGroupPositions,
    minimumWeightRawPct: Number.isFinite(minimumWeightRawPct) ? minimumWeightRawPct : null,
    minimumWeightIntegerPct,
    classificationStatus: classification.classificationStatus,
    policyReasons,
  };
}

function buildCurrentGroupWeights({ candidates, architecture, existingHoldings, readExistingWeightPct } = {}) {
  const byIsin = new Map(
    (Array.isArray(candidates) ? candidates : []).map((row) => [normalizeIsin(row?.i || row?.isin), row])
  );
  return (Array.isArray(existingHoldings) ? existingHoldings : []).reduce((totals, holding) => {
    const promptCandidate = byIsin.get(normalizeIsin(holding?.isin || holding?.i));
    const candidate = promptCandidate ? { ...holding, ...promptCandidate } : holding;
    const classification = classifyCandidate(candidate);
    const group =
      getArchitectureBudgetGroup(candidate, architecture) || BUDGET_GROUP_BY_CLASS[classification.constructionClass] || null;
    if (!group) return totals;
    const weightPct = Math.max(0, Number(readExistingWeightPct(holding)) || 0);
    return { ...totals, [group]: Number(totals[group] || 0) + weightPct };
  }, {});
}

function applyConcentrationPolicyToCandidates({
  candidates,
  flow,
  riskProfileResult,
  portfolioInput,
  architecture,
  existingHoldings,
  now,
} = {}) {
  const rows = Array.isArray(candidates) ? candidates : [];
  const normalizedExistingHoldings = Array.isArray(existingHoldings) ? existingHoldings : [];
  const readExistingWeightPct = buildPortfolioWeightPctReader(normalizedExistingHoldings);
  const aggregate = resolveAggregateBudgets({ riskProfileResult, portfolioInput, architecture, now });
  const currentGroupWeights = buildCurrentGroupWeights({
    candidates: rows,
    architecture,
    existingHoldings: normalizedExistingHoldings,
    readExistingWeightPct,
  });
  const effectiveAggregateBudgets = { ...aggregate.budgets };
  if (flow === 'rebalance_suggest' || flow === 'rebalance_adapt') {
    Object.keys(effectiveAggregateBudgets).forEach((group) => {
      if (group === 'crypto') return;
      effectiveAggregateBudgets[group] = Math.max(
        Number(effectiveAggregateBudgets[group] || 0),
        Number(currentGroupWeights[group] || 0)
      );
    });
  }
  const policiesByIsin = {};
  const excluded = [];
  const kept = [];

  rows.forEach((candidate) => {
    const policy = resolveCandidatePolicy({
      candidate,
      flow,
      riskProfileResult,
      portfolioInput,
      architecture,
      existingHoldings: normalizedExistingHoldings,
      currentGroupWeights,
      readExistingWeightPct,
      now,
    });
    const isin = normalizeIsin(candidate?.i || candidate?.isin);
    if (isin) policiesByIsin[isin] = policy;
    if (
      policy.effectiveCapPct <= 0 ||
      (Number.isFinite(policy.minimumWeightIntegerPct) && policy.minimumWeightIntegerPct > policy.effectiveCapPct)
    ) {
      excluded.push({ isin, policy, reason: policy.effectiveCapPct <= 0 ? 'policy_cap_zero' : 'mw_exceeds_policy_cap' });
      return;
    }

    const promptCandidate = { ...candidate };
    const minimumWeightFields = {};
    delete promptCandidate.mwRaw;
    delete promptCandidate.minimumWeightRawPct;
    if (Number.isFinite(policy.minimumWeightIntegerPct)) {
      minimumWeightFields.mw = policy.minimumWeightIntegerPct;
    } else if (candidate?.mw !== undefined) {
      minimumWeightFields.mw = candidate.mw;
    }
    kept.push({
      ...promptCandidate,
      ...minimumWeightFields,
      cap: policy.effectiveCapPct,
      ...(policy.budgetGroup ? { budgetGroup: policy.budgetGroup } : {}),
    });
  });

  return {
    candidates: kept,
    policiesByIsin,
    aggregateBudgets: effectiveAggregateBudgets,
    policyAggregateBudgets: aggregate.budgets,
    profileResolution: aggregate.profileResolution,
    currentGroupWeights,
    excluded,
  };
}

function getUniverseCandidates(candidateUniverse) {
  if (Array.isArray(candidateUniverse)) return candidateUniverse;
  if (Array.isArray(candidateUniverse?.candidates)) return candidateUniverse.candidates;
  return [];
}

function getUniverseAggregateBudgets(candidateUniverse) {
  if (!candidateUniverse || typeof candidateUniverse !== 'object') return {};
  return candidateUniverse.aggregateBudgets && typeof candidateUniverse.aggregateBudgets === 'object'
    ? candidateUniverse.aggregateBudgets
    : {};
}

function evaluatePortfolioConcentrationConstraints({ holdings, candidateUniverse } = {}) {
  const candidates = getUniverseCandidates(candidateUniverse);
  const candidatesByIsin = new Map(
    candidates.map((candidate) => [normalizeIsin(candidate?.i || candidate?.isin), candidate])
  );
  const groupWeights = {};

  for (const holding of Array.isArray(holdings) ? holdings : []) {
    const isin = normalizeIsin(holding?.isin || holding?.i);
    const candidate = candidatesByIsin.get(isin);
    if (!candidate) continue;
    const weight = Number(holding?.weightPct ?? holding?.weight);
    const minimumWeight = Number(candidate?.mw);
    const resolvedCap = Number(candidate?.cap);
    const cap = Number.isFinite(resolvedCap) ? resolvedCap : null;

    if (Number.isFinite(minimumWeight) && weight < minimumWeight) {
      return {
        code: 'PORTFOLIO_MINIMUM_WEIGHT_NOT_RESPECTED',
        message: 'Portfolio proposal does not respect the minimum whole-share weight.',
        details: { isin, weight, minimumWeight },
      };
    }
    if (Number.isFinite(cap) && weight > cap) {
      return {
        code: 'PORTFOLIO_CANDIDATE_CAP_EXCEEDED',
        message: 'Portfolio proposal exceeds the candidate concentration cap.',
        details: { isin, weight, cap },
      };
    }
    if (candidate?.budgetGroup) {
      groupWeights[candidate.budgetGroup] = Number(groupWeights[candidate.budgetGroup] || 0) + weight;
    }
  }

  const aggregateBudgets = getUniverseAggregateBudgets(candidateUniverse);
  for (const [budgetGroup, weight] of Object.entries(groupWeights)) {
    const budget = Number(aggregateBudgets[budgetGroup]);
    if (Number.isFinite(budget) && weight > budget) {
      return {
        code: 'PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED',
        message: 'Portfolio proposal exceeds an aggregate concentration budget.',
        details: { budgetGroup, weight, budget },
      };
    }
  }

  return null;
}

module.exports = {
  applyConcentrationPolicyToCandidates,
  classifyCandidate,
  evaluatePortfolioConcentrationConstraints,
  getCandidateBudgetGroup,
  resolveAggregateBudgets,
  resolveCandidatePolicy,
  resolveConcentrationProfile,
};
