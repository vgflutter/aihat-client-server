const { getConstructionLimits, getProfileCode: getCanonicalProfileCode } = require('./portfolioConstructionPolicy.service');

const ALL_EQUITY_RISK_USAGE = 'all_equity';
const USER_DIRECTED_ALL_EQUITY_OVERRIDE = 'user_directed_all_equity';
const USER_DIRECTED_ALL_EQUITY_OVERRIDE_VERSION = 1;
const USER_DIRECTED_ALL_EQUITY_SOURCES = new Set(['create', 'import']);
const USER_DIRECTED_ALL_EQUITY_BUDGETS = Object.freeze({
  singleStocks: 0,
  // Explicit equity themes remain compatible with an all-equity portfolio.
  // The existing concentration policy still caps each thematic ETF at 10%.
  satellites: 30,
  tilts: 25,
  highRiskBonds: 0,
  crypto: 0,
  longGovernmentBondTilts: 0,
  inflationLinkedBondTilts: 0,
});

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function isAllEquityRiskUsage(portfolioInput) {
  return normalizeText(portfolioInput?.riskUsage) === ALL_EQUITY_RISK_USAGE;
}

function isUserDirectedAllEquityOverride(portfolioInput) {
  const override = portfolioInput?.constructionOverride;
  return Boolean(
    override &&
      typeof override === 'object' &&
      override.version === USER_DIRECTED_ALL_EQUITY_OVERRIDE_VERSION &&
      override.type === USER_DIRECTED_ALL_EQUITY_OVERRIDE &&
      USER_DIRECTED_ALL_EQUITY_SOURCES.has(override.source) &&
      typeof override.acknowledgedAt === 'string' &&
      !Number.isNaN(Date.parse(override.acknowledgedAt))
  );
}

function applyUserDirectedAllEquityDirective(portfolioInput, directive, { source, now = new Date() } = {}) {
  if (directive === undefined || directive === null) {
    return { portfolioInput, applied: false, issue: null };
  }
  if (
    !directive ||
    typeof directive !== 'object' ||
    Array.isArray(directive) ||
    directive.type !== USER_DIRECTED_ALL_EQUITY_OVERRIDE
  ) {
    return {
      portfolioInput,
      applied: false,
      issue: {
        code: 'PORTFOLIO_ALL_EQUITY_DIRECTIVE_INVALID',
        message: 'The all-equity construction directive is invalid.',
      },
    };
  }
  if (directive.acknowledged !== true) {
    return {
      portfolioInput,
      applied: false,
      issue: {
        code: 'PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED',
        message: 'Explicit acknowledgement is required for a user-directed all-equity portfolio.',
      },
    };
  }
  if (!USER_DIRECTED_ALL_EQUITY_SOURCES.has(source)) {
    return {
      portfolioInput,
      applied: false,
      issue: {
        code: 'PORTFOLIO_ALL_EQUITY_DIRECTIVE_NOT_ALLOWED',
        message: 'The all-equity construction directive is not allowed in this flow.',
      },
    };
  }

  const acknowledgedAt = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(acknowledgedAt.getTime())) {
    throw new TypeError('A valid server timestamp is required for the all-equity directive.');
  }

  return {
    portfolioInput: {
      ...(portfolioInput || {}),
      riskUsage: ALL_EQUITY_RISK_USAGE,
      allocation: { equities: 100, bonds: 0, commodities: 0, cash: 0 },
      constructionOverride: {
        version: USER_DIRECTED_ALL_EQUITY_OVERRIDE_VERSION,
        type: USER_DIRECTED_ALL_EQUITY_OVERRIDE,
        source,
        acknowledgedAt: acknowledgedAt.toISOString(),
      },
    },
    applied: true,
    issue: null,
  };
}

function getProfileCode(riskProfileResult) {
  return normalizeText(getCanonicalProfileCode(riskProfileResult));
}

function getAllEquityCompatibilityIssues(portfolioInput, riskProfileResult) {
  if (!isAllEquityRiskUsage(portfolioInput)) return [];
  const issues = [];
  const maxEquityPct = Number(getConstructionLimits(riskProfileResult).maxEquityPct);
  const profileCode = getProfileCode(riskProfileResult);
  if (profileCode !== 'aggressive' || !Number.isFinite(maxEquityPct) || maxEquityPct < 100) {
    issues.push({
      code: 'PORTFOLIO_ALL_EQUITY_PROFILE_INCOMPATIBLE',
      message: 'All-equity mode requires an Aggressive profile with a 100% equity hard limit.',
      details: { profileCode: profileCode || null, maxEquityPct: Number.isFinite(maxEquityPct) ? maxEquityPct : null },
    });
  }

  const objective = normalizeText(portfolioInput?.objective);
  if (!['growth', 'long_term_growth'].includes(objective)) {
    issues.push({
      code: 'PORTFOLIO_ALL_EQUITY_OBJECTIVE_INCOMPATIBLE',
      message: 'All-equity mode requires a long-term growth objective.',
      details: { objective: objective || null },
    });
  }

  const horizonBucket = normalizeText(portfolioInput?.horizonBucket);
  if (horizonBucket !== 'gt_7y') {
    issues.push({
      code: 'PORTFOLIO_ALL_EQUITY_HORIZON_INCOMPATIBLE',
      message: 'All-equity mode requires an investment horizon longer than seven years.',
      details: { horizonBucket: horizonBucket || null },
    });
  }

  let plannedWithdrawals = [];
  if (Array.isArray(portfolioInput?.plannedWithdrawals)) {
    plannedWithdrawals = portfolioInput.plannedWithdrawals;
  } else if (portfolioInput?.plannedWithdrawals) {
    plannedWithdrawals = [portfolioInput.plannedWithdrawals];
  }
  if (plannedWithdrawals.length > 0) {
    issues.push({
      code: 'PORTFOLIO_ALL_EQUITY_WITHDRAWALS_INCOMPATIBLE',
      message: 'All-equity mode is not compatible with planned withdrawals.',
      details: { plannedWithdrawalsCount: plannedWithdrawals.length },
    });
  }

  const incomeNeed = normalizeText(portfolioInput?.incomeNeed);
  if (incomeNeed && incomeNeed !== 'none' && incomeNeed !== 'unknown') {
    issues.push({
      code: 'PORTFOLIO_ALL_EQUITY_INCOME_INCOMPATIBLE',
      message: 'All-equity mode is not compatible with a periodic income requirement.',
      details: { incomeNeed },
    });
  }

  return issues;
}

function getAllEquityEligibilityIssue(portfolioInput, riskProfileResult) {
  if (!isAllEquityRiskUsage(portfolioInput) || isUserDirectedAllEquityOverride(portfolioInput)) return null;
  return getAllEquityCompatibilityIssues(portfolioInput, riskProfileResult)[0] || null;
}

function applyUserDirectedAllEquityToRiskProfile(riskProfileResult, portfolioInput) {
  if (!isUserDirectedAllEquityOverride(portfolioInput)) return riskProfileResult;
  if (!riskProfileResult || typeof riskProfileResult !== 'object') return riskProfileResult;

  const constructionPolicy =
    riskProfileResult.constructionPolicy && typeof riskProfileResult.constructionPolicy === 'object'
      ? riskProfileResult.constructionPolicy
      : {};
  return {
    ...riskProfileResult,
    constructionPolicy: {
      ...constructionPolicy,
      limits: {
        ...(constructionPolicy.limits || {}),
        maxEquityPct: 100,
        maxCommoditiesPct: 0,
      },
      budgets: {
        ...(constructionPolicy.budgets || {}),
        ...USER_DIRECTED_ALL_EQUITY_BUDGETS,
      },
      override: { ...portfolioInput.constructionOverride },
    },
  };
}

function getAllEquityAllocationIssue(allocation, portfolioInput) {
  if (!isAllEquityRiskUsage(portfolioInput)) return null;
  const equities = Number(allocation?.equities);
  const bonds = Number(allocation?.bonds);
  const commodities = Number(allocation?.commodities);
  const cash = Number(allocation?.cash);
  if (equities === 100 && bonds === 0 && commodities === 0 && cash === 0) return null;
  return {
    code: 'PORTFOLIO_ALL_EQUITY_ALLOCATION_REQUIRED',
    message: 'All-equity mode requires exactly 100% equities.',
    details: {
      equities: Number.isFinite(equities) ? equities : null,
      bonds: Number.isFinite(bonds) ? bonds : null,
      commodities: Number.isFinite(commodities) ? commodities : null,
      cash: Number.isFinite(cash) ? cash : null,
    },
  };
}

function requiresDefensiveZeroEquity(portfolioInput) {
  if (isUserDirectedAllEquityOverride(portfolioInput)) return false;
  const objective = normalizeText(portfolioInput?.objective);
  const riskUsage = normalizeText(portfolioInput?.riskUsage);
  const horizonBucket = normalizeText(portfolioInput?.horizonBucket);

  return (
    objective === 'cash_parking' ||
    objective === 'capital_preservation' ||
    objective === 'capital_protection' ||
    riskUsage === 'capital_protection' ||
    ['lt_12m', 'less_than_12m'].includes(horizonBucket)
  );
}

function requiresZeroEquity(portfolioInput) {
  if (isUserDirectedAllEquityOverride(portfolioInput)) return false;
  const allocation = portfolioInput?.allocation;
  const hasExplicitEquityTarget =
    allocation &&
    typeof allocation === 'object' &&
    Object.prototype.hasOwnProperty.call(allocation, 'equities') &&
    Number.isFinite(Number(allocation.equities));

  return (hasExplicitEquityTarget && Number(allocation.equities) === 0) || requiresDefensiveZeroEquity(portfolioInput);
}

function getEffectiveMaxEquityPct(portfolioInput, riskProfileResult) {
  if (isUserDirectedAllEquityOverride(portfolioInput)) return 100;
  if (requiresZeroEquity(portfolioInput)) return 0;
  const configuredMax = Number(getConstructionLimits(riskProfileResult).maxEquityPct);
  if (!Number.isFinite(configuredMax)) return null;
  return configuredMax;
}

module.exports = {
  ALL_EQUITY_RISK_USAGE,
  USER_DIRECTED_ALL_EQUITY_OVERRIDE,
  applyUserDirectedAllEquityDirective,
  applyUserDirectedAllEquityToRiskProfile,
  getAllEquityAllocationIssue,
  getAllEquityCompatibilityIssues,
  getAllEquityEligibilityIssue,
  getEffectiveMaxEquityPct,
  isAllEquityRiskUsage,
  isUserDirectedAllEquityOverride,
  requiresDefensiveZeroEquity,
  requiresZeroEquity,
};
