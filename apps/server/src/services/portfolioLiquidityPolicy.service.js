const { isUserDirectedAllEquityOverride } = require('./portfolioAllEquityPolicy.service');

const STRATEGIC_LIQUIDITY_REASONS = Object.freeze({
  MANUAL_ALLOCATION: 'manual_allocation',
  CASH_PARKING: 'cash_parking',
  CAPITAL_PRESERVATION: 'capital_preservation',
  CAPITAL_PROTECTION: 'capital_protection',
  SHORT_HORIZON: 'short_horizon',
  PLANNED_WITHDRAWAL: 'planned_withdrawal',
  NONE: 'none',
});

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function getManualCashPct(portfolioInput) {
  const allocation =
    portfolioInput?.allocation && typeof portfolioInput.allocation === 'object' && !Array.isArray(portfolioInput.allocation)
      ? portfolioInput.allocation
      : null;
  if (!allocation) return null;

  const allocationKeys = ['equities', 'bonds', 'commodities', 'cash'];
  if (!allocationKeys.every((key) => Object.prototype.hasOwnProperty.call(allocation, key))) return null;
  const cash = Number(allocation.cash);
  return Number.isFinite(cash) && cash >= 0 && cash <= 100 ? cash : null;
}

function getWithdrawalMonthIndex(value) {
  if (typeof value !== 'string') return null;
  const parts = value.trim().split('-');
  if ((parts.length !== 2 && parts.length !== 3) || parts[0].length !== 4 || parts[1].length !== 2) return null;
  if (parts.some((part) => !part || [...part].some((character) => character < '0' || character > '9'))) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) return null;
  return year * 12 + month - 1;
}

function isNearTermStrongWithdrawal(withdrawal, now) {
  const probability = normalizeText(withdrawal?.probability);
  if (probability !== 'certain' && probability !== 'probable') return false;

  const withdrawalMonth = getWithdrawalMonthIndex(withdrawal?.date);
  if (withdrawalMonth === null) return false;
  const currentMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  const monthsUntilWithdrawal = withdrawalMonth - currentMonth;
  return monthsUntilWithdrawal >= 0 && monthsUntilWithdrawal <= 12;
}

function makePolicy({ allowed, required = false, min = 0, max = allowed ? 100 : 0, target = null, reason, explicit }) {
  return {
    strategicCashRequired: required,
    strategicCashAllowed: allowed,
    minLiquidityPct: min,
    maxLiquidityPct: max,
    targetLiquidityPct: target,
    reason,
    explicit,
  };
}

function getWithdrawalCoveragePct(portfolioInput, now) {
  const amount = Number(portfolioInput?.amount);
  if (!Number.isFinite(amount) || amount <= 0) return 0;

  const withdrawals = Array.isArray(portfolioInput?.plannedWithdrawals) ? portfolioInput.plannedWithdrawals : [];
  const protectedAmount = withdrawals.reduce((sum, withdrawal) => {
    const withdrawalAmount = Number(withdrawal?.amount);
    if (!isNearTermStrongWithdrawal(withdrawal, now) || !Number.isFinite(withdrawalAmount) || withdrawalAmount <= 0) {
      return sum;
    }
    return sum + withdrawalAmount;
  }, 0);

  return Math.min(100, Math.max(0, Math.ceil((protectedAmount / amount) * 100)));
}

function resolvePortfolioLiquidityPolicy(portfolioInput = {}, { now = new Date() } = {}) {
  if (isUserDirectedAllEquityOverride(portfolioInput)) {
    return makePolicy({ allowed: false, target: 0, reason: STRATEGIC_LIQUIDITY_REASONS.NONE, explicit: true });
  }
  const manualCashPct = getManualCashPct(portfolioInput);
  const objective = normalizeText(portfolioInput?.objective);
  const riskUsage = normalizeText(portfolioInput?.riskUsage);
  const horizonBucket = normalizeText(portfolioInput?.horizonBucket);

  if (objective === 'cash_parking') {
    return makePolicy({
      allowed: true,
      required: true,
      min: 70,
      reason: STRATEGIC_LIQUIDITY_REASONS.CASH_PARKING,
      explicit: true,
    });
  }

  const withdrawalCoveragePct = getWithdrawalCoveragePct(portfolioInput, now);
  if (withdrawalCoveragePct > 0) {
    return makePolicy({
      allowed: true,
      required: true,
      min: withdrawalCoveragePct,
      reason: STRATEGIC_LIQUIDITY_REASONS.PLANNED_WITHDRAWAL,
      explicit: true,
    });
  }

  if (manualCashPct !== null) {
    return makePolicy({
      allowed: manualCashPct > 0,
      required: manualCashPct > 0,
      min: manualCashPct,
      max: manualCashPct,
      target: manualCashPct,
      reason: STRATEGIC_LIQUIDITY_REASONS.MANUAL_ALLOCATION,
      explicit: true,
    });
  }

  if (riskUsage === 'capital_protection') {
    return makePolicy({ allowed: true, reason: STRATEGIC_LIQUIDITY_REASONS.CAPITAL_PROTECTION, explicit: true });
  }

  if (objective === 'capital_preservation') {
    return makePolicy({ allowed: true, reason: STRATEGIC_LIQUIDITY_REASONS.CAPITAL_PRESERVATION, explicit: true });
  }

  if (horizonBucket === 'lt_12m') {
    return makePolicy({ allowed: true, reason: STRATEGIC_LIQUIDITY_REASONS.SHORT_HORIZON, explicit: true });
  }

  return makePolicy({ allowed: false, target: 0, reason: STRATEGIC_LIQUIDITY_REASONS.NONE, explicit: false });
}

function applyPortfolioLiquidityPolicyToRiskProfile(riskProfileResult, portfolioInput = {}) {
  if (!riskProfileResult || typeof riskProfileResult !== 'object') return riskProfileResult;
  const liquidityPolicy = resolvePortfolioLiquidityPolicy(portfolioInput);
  const { constructionPolicy } = riskProfileResult;
  const limits = constructionPolicy?.limits;
  const canonicalLimits =
    limits && typeof limits === 'object'
      ? Object.fromEntries(Object.entries(limits).filter(([key]) => key !== 'minLiquidityPct'))
      : limits;

  return {
    ...riskProfileResult,
    ...(constructionPolicy && typeof constructionPolicy === 'object'
      ? { constructionPolicy: { ...constructionPolicy, ...(canonicalLimits ? { limits: canonicalLimits } : {}) } }
      : {}),
    liquidityPolicy,
  };
}

function applyPortfolioLiquidityPolicyToInvestorDefaults(investorDefaults, portfolioInput = {}) {
  if (!investorDefaults || typeof investorDefaults !== 'object') return investorDefaults;

  if (investorDefaults.riskProfile && typeof investorDefaults.riskProfile === 'object') {
    return {
      ...investorDefaults,
      riskProfile: applyPortfolioLiquidityPolicyToRiskProfile(investorDefaults.riskProfile, portfolioInput),
    };
  }

  if (investorDefaults.result && typeof investorDefaults.result === 'object') {
    return {
      ...investorDefaults,
      result: applyPortfolioLiquidityPolicyToRiskProfile(investorDefaults.result, portfolioInput),
    };
  }

  return applyPortfolioLiquidityPolicyToRiskProfile(investorDefaults, portfolioInput);
}

module.exports = {
  STRATEGIC_LIQUIDITY_REASONS,
  applyPortfolioLiquidityPolicyToInvestorDefaults,
  applyPortfolioLiquidityPolicyToRiskProfile,
  resolvePortfolioLiquidityPolicy,
};
