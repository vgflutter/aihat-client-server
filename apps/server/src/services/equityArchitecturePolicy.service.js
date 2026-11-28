const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');
const {
  isAllEquityRiskUsage,
  isUserDirectedAllEquityOverride,
  requiresZeroEquity,
} = require('./portfolioAllEquityPolicy.service');
const { getProfileCode } = require('./portfolioConstructionPolicy.service');
const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

const GLOBAL_CORE_REMOVE = new Set(['EQ_DEV_WORLD_CORE', 'EQ_EM_CORE', 'EQ_DEV_EXUS_OPT']);
const MODULAR_CORE_REMOVE = new Set(['EQ_ALL_WORLD_CORE', 'EQ_DEV_EXUS_OPT']);
const MODULAR_REGIONAL_CATEGORIES = new Set([
  'EQ_US_BROAD_OPT',
  'EQ_EUROPE_BROAD_OPT',
  'EQ_JAPAN_BROAD_OPT',
  'EQ_PACIFIC_EX_JAPAN_OPT',
]);
const EQUITY_TILT_CATEGORIES = new Set([
  'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT',
  'EQ_FACTOR_MINVOL_TILT',
  'EQ_FACTOR_QUALITY_TILT',
  'EQ_FACTOR_VALUE_TILT_OPT',
  'EQ_FACTOR_MOMENTUM_TILT_OPT',
  'EQ_DEV_SMALL_CAP_TILT',
  'EQ_REIT_OPT',
]);
const EQUITY_SATELLITE_CATEGORIES = new Set(['EQ_SECTOR_SAT', 'EQ_THEME_SAT']);

function normalizeText(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

function normalizeLookup(value) {
  return normalizeText(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function normalizeCategoryId(value) {
  return normalizeText(value).toUpperCase();
}

function getCandidateIsin(candidate) {
  return normalizeText(candidate?.i || candidate?.isin).toUpperCase();
}

function getCandidateName(candidate) {
  return normalizeText(candidate?.l || candidate?.label || candidate?.name || getCandidateIsin(candidate));
}

function getCandidateCategoryId(candidate) {
  return normalizeCategoryId(candidate?.cat || candidate?.categoryId);
}

function getCandidateKind(candidate) {
  return normalizeText(candidate?.k || candidate?.type || candidate?.kind).toUpperCase();
}

function getCandidateAssetClass(candidate, meta) {
  return normalizeLookup(candidate?.ac || candidate?.assetClass || meta?.assetClass);
}

function isEquityCandidate(candidate) {
  const categoryId = getCandidateCategoryId(candidate);
  const meta = getCategoryConstructionMeta(categoryId);
  const kind = getCandidateKind(candidate);
  const assetClass = getCandidateAssetClass(candidate, meta);
  return (
    meta?.assetClass === 'equity' ||
    assetClass === 'equity' ||
    assetClass === 'equities' ||
    kind === 'STOCK' ||
    kind.startsWith('ETF_EQ')
  );
}

function hasEquityCandidates(candidates) {
  return (Array.isArray(candidates) ? candidates : []).some(isEquityCandidate);
}

function getPortfolioInput(context) {
  return context?.portfolioInput || context?.input || {};
}

function getRiskProfileResult(context) {
  return context?.riskProfileResult || context?.riskProfile || context?.profile || {};
}

function getGeos(portfolioInput) {
  return (Array.isArray(portfolioInput?.geos) ? portfolioInput.geos : []).map(normalizeLookup).filter(Boolean);
}

function hasGeo(portfolioInput, values) {
  const geos = getGeos(portfolioInput);
  return values.some((value) => geos.includes(value));
}

function hasExplicitRegionalPreference(portfolioInput) {
  return hasGeo(portfolioInput, ['emerging', 'asia', 'usa', 'japan']);
}

function isDynamicOrAggressiveProfile(riskProfileResult) {
  return ['dynamic', 'aggressive'].includes(normalizeLookup(getProfileCode(riskProfileResult)));
}

function isLongHorizon(portfolioInput) {
  return normalizeLookup(portfolioInput?.horizonBucket) === 'gt_7y';
}

function hasModularCoreBuildingBlocks(candidates) {
  const categories = new Set((Array.isArray(candidates) ? candidates : []).map(getCandidateCategoryId));
  return categories.has('EQ_DEV_WORLD_CORE') && categories.has('EQ_EM_CORE');
}

function getGlobalAllWorldCoreCount(candidates) {
  return (Array.isArray(candidates) ? candidates : []).filter(
    (candidate) => getCandidateCategoryId(candidate) === 'EQ_ALL_WORLD_CORE'
  ).length;
}

function hasBaseCurrencyHedgedGlobalCore(portfolioInput, candidates) {
  if (normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge) !== CURRENCY_HEDGE_MODES.REDUCE_FX_RISK) return false;
  if (!hasGeo(portfolioInput, ['global'])) return false;

  const baseCurrency = normalizeText(portfolioInput?.baseCurrency).toUpperCase();
  if (!/^[A-Z]{3}$/.test(baseCurrency)) return false;

  return (Array.isArray(candidates) ? candidates : []).some((candidate) => {
    const categoryId = getCandidateCategoryId(candidate);
    const hedged = candidate?.h === true || candidate?.hedged === true;
    const hedgeTo = normalizeText(candidate?.ht || candidate?.hedgeTo).toUpperCase();
    return categoryId === 'EQ_ALL_WORLD_CORE' && hedged && hedgeTo === baseCurrency;
  });
}

function requiresZeroEquityArchitecture(context) {
  const portfolioInput = getPortfolioInput(context);
  if (isUserDirectedAllEquityOverride(portfolioInput)) return false;
  if (requiresZeroEquity(portfolioInput)) return true;
  const maxEquityPct = getRiskProfileResult(context)?.constructionPolicy?.limits?.maxEquityPct;
  const hasNumericLimit =
    typeof maxEquityPct === 'number' || (typeof maxEquityPct === 'string' && maxEquityPct.trim() !== '');
  return hasNumericLimit && Number(maxEquityPct) === 0;
}

function selectEquityArchitecture(context, candidates) {
  const portfolioInput = getPortfolioInput(context);
  const modularCoreAvailable = hasModularCoreBuildingBlocks(candidates);
  const globalCoreAvailable = getGlobalAllWorldCoreCount(candidates) > 0;
  const maySelectModularCore = modularCoreAvailable || !globalCoreAvailable;

  if (requiresZeroEquityArchitecture(context)) {
    return {
      selectedArchitecture: 'none',
      reason: 'The portfolio request or effective construction policy requires zero equity exposure.',
    };
  }

  if (!hasEquityCandidates(candidates)) {
    return {
      selectedArchitecture: 'none',
      reason: 'No equity candidates available after production candidate filtering.',
    };
  }

  if (isAllEquityRiskUsage(portfolioInput)) {
    return {
      selectedArchitecture: 'modular_core',
      reason: 'An all-equity portfolio requires the existing diversified modular equity core.',
      codes: ['ALL_EQUITY_MODULAR_CORE_REQUIRED'],
    };
  }

  if (hasBaseCurrencyHedgedGlobalCore(portfolioInput, candidates)) {
    return {
      selectedArchitecture: 'global_core',
      reason: 'A global equity core hedged to the base currency best satisfies the explicit FX-risk preference.',
      codes: ['BASE_CURRENCY_HEDGED_GLOBAL_CORE_PREFERRED'],
      details: { baseCurrency: normalizeText(portfolioInput?.baseCurrency).toUpperCase() },
    };
  }

  if (hasExplicitRegionalPreference(portfolioInput) && maySelectModularCore) {
    return {
      selectedArchitecture: 'modular_core',
      reason: 'An explicit regional preference is better represented by a modular equity core.',
      codes: [],
    };
  }

  return {
    selectedArchitecture: 'global_core',
    reason: 'No regional preference: prefer the simpler broad global equity core.',
    codes: [],
  };
}

function inferEquityExposure(candidate) {
  const categoryId = getCandidateCategoryId(candidate);
  const label = normalizeLookup(getCandidateName(candidate));

  if (categoryId === 'EQ_HOME_BIAS_OPT') {
    if (label.includes('switzerland') || label.includes('swiss')) {
      return { exposureType: 'country', exposureKey: 'switzerland' };
    }
    if (label.includes('uk') || label.includes('united_kingdom') || label.includes('britain')) {
      return { exposureType: 'country', exposureKey: 'uk' };
    }
    return { exposureType: 'country', exposureKey: 'unknown' };
  }

  if (categoryId === 'EQ_US_BROAD_OPT') return { exposureType: 'country', exposureKey: 'usa' };
  if (categoryId === 'EQ_EUROPE_BROAD_OPT') return { exposureType: 'region', exposureKey: 'europe' };
  if (categoryId === 'EQ_JAPAN_BROAD_OPT') return { exposureType: 'country', exposureKey: 'japan' };
  if (categoryId === 'EQ_PACIFIC_EX_JAPAN_OPT') return { exposureType: 'region', exposureKey: 'pacific_ex_japan' };
  if (categoryId === 'EQ_ALL_WORLD_CORE') return { exposureType: 'global', exposureKey: 'global_all_world' };
  if (categoryId === 'EQ_DEV_WORLD_CORE') return { exposureType: 'developed', exposureKey: 'developed_world' };
  if (categoryId === 'EQ_EM_CORE') return { exposureType: 'emerging', exposureKey: 'emerging_markets' };
  if (categoryId === 'EQ_REIT_OPT') return { exposureType: 'reit', exposureKey: 'global_reit' };
  if (categoryId === 'EQ_FACTOR_DIVIDEND_INCOME_TILT_OPT') return { exposureType: 'factor', exposureKey: 'factor_dividend' };
  if (categoryId === 'EQ_FACTOR_MINVOL_TILT') return { exposureType: 'factor', exposureKey: 'factor_minvol' };
  if (categoryId === 'EQ_FACTOR_QUALITY_TILT') return { exposureType: 'factor', exposureKey: 'factor_quality' };
  if (categoryId === 'EQ_FACTOR_VALUE_TILT_OPT') return { exposureType: 'factor', exposureKey: 'factor_value' };
  if (categoryId === 'EQ_FACTOR_MOMENTUM_TILT_OPT') return { exposureType: 'factor', exposureKey: 'factor_momentum' };
  if (categoryId === 'EQ_DEV_SMALL_CAP_TILT') return { exposureType: 'factor', exposureKey: 'small_cap' };

  return { exposureType: 'unknown', exposureKey: 'unknown' };
}

function isEquityTiltCoherentWithContext(candidate, context) {
  const portfolioInput = getPortfolioInput(context);
  const exposure = inferEquityExposure(candidate);

  if (exposure.exposureKey === 'switzerland') return hasGeo(portfolioInput, ['switzerland']);
  if (exposure.exposureKey === 'usa') return hasGeo(portfolioInput, ['usa', 'us', 'united_states']);
  if (exposure.exposureKey === 'europe') return hasGeo(portfolioInput, ['europe', 'eu', 'eurozone']);
  if (exposure.exposureKey === 'uk') return hasGeo(portfolioInput, ['uk', 'united_kingdom']);
  if (exposure.exposureKey === 'japan') return hasGeo(portfolioInput, ['japan', 'asia']);
  if (exposure.exposureKey === 'pacific_ex_japan') return hasGeo(portfolioInput, ['pacific', 'asia']);
  if (exposure.exposureType === 'reit') return false;

  return false;
}

function isReitAllowedForModularCore(context) {
  const portfolioInput = getPortfolioInput(context);
  const riskProfileResult = getRiskProfileResult(context);
  return isDynamicOrAggressiveProfile(riskProfileResult) || isLongHorizon(portfolioInput);
}

function candidateSummary(candidate, reason) {
  const exposure = inferEquityExposure(candidate);
  return {
    isin: getCandidateIsin(candidate),
    name: getCandidateName(candidate),
    categoryId: getCandidateCategoryId(candidate),
    exposureType: exposure.exposureType,
    exposureKey: exposure.exposureKey,
    reason,
  };
}

function shouldKeepOne(state, key, categoryId) {
  if (state.get(key)) return false;
  state.set(key, categoryId);
  return true;
}

function shouldRemoveGlobalCoreCandidate(candidate, context, state) {
  const categoryId = getCandidateCategoryId(candidate);
  if (GLOBAL_CORE_REMOVE.has(categoryId)) return true;
  if (MODULAR_REGIONAL_CATEGORIES.has(categoryId)) return true;
  if (EQUITY_TILT_CATEGORIES.has(categoryId)) return true;
  if (EQUITY_SATELLITE_CATEGORIES.has(categoryId)) return true;
  if (categoryId === 'EQ_HOME_BIAS_OPT') {
    if (!isEquityTiltCoherentWithContext(candidate, context)) return true;
    return !shouldKeepOne(state, 'keptHomeBias', categoryId);
  }
  return false;
}

function shouldRemoveModularCoreCandidate(candidate, context, state) {
  const categoryId = getCandidateCategoryId(candidate);
  if (MODULAR_CORE_REMOVE.has(categoryId)) return true;
  if (categoryId === 'EQ_HOME_BIAS_OPT') {
    if (!isEquityTiltCoherentWithContext(candidate, context)) return true;
    return !shouldKeepOne(state, 'keptHomeBias', categoryId);
  }
  if (MODULAR_REGIONAL_CATEGORIES.has(categoryId)) {
    if (!isEquityTiltCoherentWithContext(candidate, context)) return true;
    return !shouldKeepOne(state, 'keptRegionalCategory', categoryId);
  }
  if (categoryId === 'EQ_REIT_OPT') {
    if (!isReitAllowedForModularCore(context)) return true;
    return !shouldKeepOne(state, 'keptReit', categoryId);
  }
  return false;
}

function shouldRemoveCandidate(candidate, architecture, context, state) {
  if (!isEquityCandidate(candidate)) return false;

  if (architecture === 'none') return true;
  if (architecture === 'global_core') return shouldRemoveGlobalCoreCandidate(candidate, context, state);
  if (architecture === 'modular_core') return shouldRemoveModularCoreCandidate(candidate, context, state);
  return false;
}

function getExplicitPreferencePriorityIsins(context) {
  const values = Array.isArray(context?.policyOptions?.explicitPreferencePriorityIsins)
    ? context.policyOptions.explicitPreferencePriorityIsins
    : [];
  return new Set(values.map((value) => normalizeText(value).toUpperCase()).filter(Boolean));
}

function applyEquityArchitecturePolicy(candidates, context, options = {}) {
  const inputCandidates = Array.isArray(candidates) ? candidates : [];
  const beforeCount = inputCandidates.length;

  if (options.enabled !== true) {
    return {
      candidates: inputCandidates,
      review: {
        enabled: false,
        selectedArchitecture: null,
        reason: 'Equity architecture policy disabled.',
        beforeCount,
        afterCount: beforeCount,
        kept: [],
        removed: [],
        notes: [],
      },
    };
  }

  const forcedArchitecture = context?.policyOptions?.forceArchitecture;
  const forceArchitectureReason = context?.policyOptions?.forceArchitectureReason;
  let selected;
  if (
    !requiresZeroEquityArchitecture(context) &&
    !isAllEquityRiskUsage(getPortfolioInput(context)) &&
    ['none', 'global_core', 'modular_core'].includes(forcedArchitecture)
  ) {
    selected =
      forceArchitectureReason === 'baseline_existing_holdings'
        ? {
            selectedArchitecture: forcedArchitecture,
            reason: `Existing holdings preserve the ${forcedArchitecture} equity architecture.`,
            codes: ['BASELINE_ARCHITECTURE_PRESERVED'],
          }
        : {
            selectedArchitecture: forcedArchitecture,
            reason: `Architecture reselected after executable-capacity validation: ${forcedArchitecture}.`,
            codes: ['ARCHITECTURE_RESELECTED_AFTER_CAPACITY_CHECK'],
          };
  } else {
    selected = selectEquityArchitecture(context, inputCandidates);
  }
  const { selectedArchitecture, reason, codes = [], details = null } = selected;
  const state = new Map();
  const explicitPreferencePriorityIsins = getExplicitPreferencePriorityIsins(context);
  const keptCandidates = [];
  const kept = [];
  const removed = [];

  inputCandidates.forEach((candidate) => {
    const protectedByExplicitPreference = explicitPreferencePriorityIsins.has(getCandidateIsin(candidate));
    const architectureWouldRemove = shouldRemoveCandidate(candidate, selectedArchitecture, context, state);
    const keptBecauseExplicitPreference = protectedByExplicitPreference && architectureWouldRemove;
    const remove = architectureWouldRemove && !protectedByExplicitPreference;
    if (remove) {
      removed.push(candidateSummary(candidate, `removed_by_${selectedArchitecture}`));
      return;
    }
    keptCandidates.push(candidate);
    if (isEquityCandidate(candidate)) {
      kept.push(
        candidateSummary(
          candidate,
          keptBecauseExplicitPreference
            ? `kept_by_explicit_preference_priority_against_${selectedArchitecture}`
            : `kept_by_${selectedArchitecture}`
        )
      );
    }
  });

  return {
    candidates: keptCandidates,
    review: {
      enabled: true,
      selectedArchitecture,
      reason,
      codes,
      details,
      beforeCount,
      afterCount: keptCandidates.length,
      kept,
      removed,
      notes: [...codes, 'Equity architecture applied before concentration and final shortlist validation.'],
    },
  };
}

module.exports = {
  applyEquityArchitecturePolicy,
  inferEquityExposure,
  isEquityTiltCoherentWithContext,
  selectEquityArchitecture,
};
