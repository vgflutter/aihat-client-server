const { normalizePortfolioPreferenceThemeIds } = require('../config/portfolioPreferenceThemes');
const { normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

function allocationSum(a) {
  if (!a || typeof a !== 'object') return null;
  const sum = (Number(a.equities) || 0) + (Number(a.bonds) || 0) + (Number(a.commodities) || 0) + (Number(a.cash) || 0);
  return Number.isFinite(sum) ? sum : null;
}

function normalizeEnum(value, allowedValues, fallback) {
  if (typeof value !== 'string') return fallback;
  const normalized = value.trim();
  return allowedValues.has(normalized) ? normalized : fallback;
}

function normalizeYieldPreference(value, allowedValues) {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (normalized === 'distributing') return 'distribution';
  if (normalized === 'accumulating') return 'accumulation';
  if (normalized === 'auto' || normalized === 'unknown') return 'dont_know';
  return normalizeEnum(normalized, allowedValues);
}

function positiveNumber(value) {
  const numberValue = Number(value);
  return Number.isFinite(numberValue) && numberValue > 0 ? numberValue : undefined;
}

function normalizeBaseCurrency(value) {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim().toUpperCase();
  return ['CHF', 'EUR', 'USD', 'GBP'].includes(normalized) ? normalized : undefined;
}

function isValidWithdrawalDate(value) {
  if (typeof value !== 'string') return false;
  const normalized = value.trim();
  const parts = normalized.split('-');
  if (parts.length !== 2 && parts.length !== 3) return false;
  const [yearPart, monthPart, dayPart = '01'] = parts;
  const isDigits = (part) => [...part].every((char) => char >= '0' && char <= '9');
  if (yearPart.length !== 4 || monthPart.length !== 2 || dayPart.length !== 2) return false;
  if (!isDigits(yearPart) || !isDigits(monthPart) || !isDigits(dayPart)) return false;

  const year = Number(yearPart);
  const month = Number(monthPart);
  const day = Number(dayPart);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

function normalizePlannedWithdrawals(value) {
  if (!Array.isArray(value)) return undefined;
  const allowedProbabilities = new Set(['certain', 'probable', 'possible']);
  const withdrawals = value
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({
      amount: positiveNumber(item.amount),
      date: typeof item.date === 'string' ? item.date.trim() : '',
      probability: normalizeEnum(item.probability, allowedProbabilities),
    }))
    .filter(({ amount, date, probability }) => amount && date && probability && isValidWithdrawalDate(date));

  return withdrawals.length ? withdrawals : undefined;
}

function normalizeGeos(value) {
  const allowedGeos = new Set(['global', 'switzerland', 'usa', 'europe', 'emerging', 'asia']);
  if (!Array.isArray(value)) return undefined;

  const geos = [...new Set(value.map((item) => normalizeEnum(item, allowedGeos)).filter(Boolean))];
  return geos.length ? geos : undefined;
}

function normalizeAllocation(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;

  const allocation = {};
  ['equities', 'bonds', 'commodities', 'cash'].forEach((key) => {
    const numberValue = Number(value[key]);
    if (Number.isFinite(numberValue)) allocation[key] = numberValue;
  });

  const sum = allocationSum(allocation);
  return sum === 100 ? allocation : undefined;
}

function normalizeNote(value) {
  if (typeof value !== 'string') return undefined;
  const normalized = value.trim();
  if (!normalized) return undefined;
  return normalized.slice(0, 2000);
}

function normalizePreferenceTags(value) {
  const tags = normalizePortfolioPreferenceThemeIds(value);
  return tags.length ? tags : undefined;
}

/**
 * Normalizza l'input portfolio prima della generazione proposta.
 * Usato da create/import/rebalance senza salvare Mongo e senza applicare proposalPolicy.
 */
function sanitizePortfolioInput(input) {
  if (!input || typeof input !== 'object') return {};

  const allowedObjectives = new Set([
    'capital_preservation',
    'moderate_growth',
    'growth',
    'long_term_growth',
    'income',
    'cash_parking',
    'mixed_or_unsure',
  ]);
  const allowedHorizonBuckets = new Set(['lt_12m', '1_3y', '3_7y', 'gt_7y']);
  const allowedRiskUsage = new Set(['auto', 'profile_consistent', 'more_defensive', 'capital_protection', 'all_equity']);
  const allowedIncomeNeed = new Set(['none', 'nice_to_have', 'important', 'unknown']);
  const allowedYieldPreferences = new Set(['accumulation', 'distribution', 'dont_know']);
  const allowedInstruments = new Set(['dont_know', 'etf_only', 'etf_plus_bonds']);
  const allowedPeriodicFrequencies = new Set(['none', 'monthly', 'quarterly', 'yearly']);
  const allowedLegacyRisk = new Set(['conservative', 'balanced', 'aggressive']);

  const out = {};

  const objective = normalizeEnum(input.objective, allowedObjectives);
  if (objective) out.objective = objective;

  const horizonBucket = normalizeEnum(input.horizonBucket, allowedHorizonBuckets);
  if (horizonBucket) out.horizonBucket = horizonBucket;

  const plannedWithdrawals = normalizePlannedWithdrawals(input.plannedWithdrawals);
  if (plannedWithdrawals) out.plannedWithdrawals = plannedWithdrawals;

  const riskUsage = normalizeEnum(input.riskUsage, allowedRiskUsage);
  if (riskUsage) out.riskUsage = riskUsage;

  const incomeNeed = normalizeEnum(input.incomeNeed, allowedIncomeNeed);
  if (incomeNeed) out.incomeNeed = incomeNeed;

  const amount = positiveNumber(input.amount);
  if (amount) out.amount = amount;

  const periodicFrequency = normalizeEnum(input.periodicFrequency, allowedPeriodicFrequencies);
  if (periodicFrequency) out.periodicFrequency = periodicFrequency;

  const periodicAmount = positiveNumber(input.periodicAmount);
  if (periodicAmount) out.periodicAmount = periodicAmount;

  const baseCurrency = normalizeBaseCurrency(input.baseCurrency);
  if (baseCurrency) out.baseCurrency = baseCurrency;

  const currencyHedge = normalizeCurrencyHedgeMode(input.currencyHedge);
  if (currencyHedge) out.currencyHedge = currencyHedge;

  const geos = normalizeGeos(input.geos);
  if (geos) out.geos = geos;

  const instruments = normalizeEnum(input.instruments, allowedInstruments);
  if (instruments) out.instruments = instruments;

  const yieldPreference = normalizeYieldPreference(input.yieldPreference, allowedYieldPreferences);
  if (yieldPreference) out.yieldPreference = yieldPreference;

  const allocation = normalizeAllocation(input.allocation);
  if (allocation) out.allocation = allocation;

  const preferenceTags = normalizePreferenceTags(input.preferenceTags);
  if (preferenceTags) out.preferenceTags = preferenceTags;

  const note = normalizeNote(input.note);
  if (note) out.note = note;

  const legacyRisk = normalizeEnum(input.risk, allowedLegacyRisk);
  if (legacyRisk) out.risk = legacyRisk;

  return out;
}

/**
 * Valida i campi minimi dell'input portfolio.
 * Restituisce lo stesso payload errore usato dalla route storica.
 */
function getPortfolioInputQualityIssue(input) {
  const baseCurrency = typeof input?.baseCurrency === 'string' ? input.baseCurrency.trim().toUpperCase() : '';
  const amount = Number(input?.amount);

  if (!/^[A-Z]{3}$/.test(baseCurrency)) {
    return {
      code: 'PORTFOLIO_BASE_CURRENCY_REQUIRED',
      message: 'A valid 3-letter base currency is required before building a portfolio.',
    };
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      code: 'PORTFOLIO_AMOUNT_REQUIRED',
      message: 'A positive portfolio amount is required before building a portfolio.',
    };
  }

  return null;
}

module.exports = {
  allocationSum,
  getPortfolioInputQualityIssue,
  sanitizePortfolioInput,
};
