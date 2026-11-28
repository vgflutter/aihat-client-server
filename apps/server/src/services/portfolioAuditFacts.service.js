const { readPortfolioHoldingAmountBase: getHoldingAmountBase } = require('../utils/portfolioHoldingAmount');
const { getCategoryConstructionMeta } = require('./categoryConstructionMeta.service');

const ALLOCATION_KEYS = ['equities', 'bonds', 'commodities', 'cash'];

function roundFact(value, decimals = 4) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) return null;
  const factor = 10 ** decimals;
  return Math.round((number + Number.EPSILON) * factor) / factor;
}

function normalizeCurrency(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null;
}

function normalizeAllocation(value) {
  const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  return Object.fromEntries(ALLOCATION_KEYS.map((key) => [key, roundFact(Number(source[key] || 0))]));
}

function getAllocationBucket(holding) {
  let categoryId = '';
  if (typeof holding?.categoryId === 'string') categoryId = holding.categoryId.trim().toUpperCase();
  else if (typeof holding?.cat === 'string') categoryId = holding.cat.trim().toUpperCase();
  if (categoryId === 'ALT_CRYPTO_ETP_SAT') return 'commodities';
  const categoryAssetClass = getCategoryConstructionMeta(categoryId)?.assetClass;
  if (categoryAssetClass === 'equity') return 'equities';
  if (['bonds', 'commodities', 'cash'].includes(categoryAssetClass)) return categoryAssetClass;
  if (categoryId.startsWith('EQ_')) return 'equities';
  if (categoryId.startsWith('BD_')) return 'bonds';
  if (categoryId.startsWith('CM_')) return 'commodities';
  if (categoryId.startsWith('CASH_')) return 'cash';

  const assetClass = String(holding?.assetClass || holding?.ac || '')
    .trim()
    .toLowerCase();
  if (['equity', 'equities', 'stock', 'stocks'].includes(assetClass)) return 'equities';
  if (['bond', 'bonds', 'fixed_income'].includes(assetClass)) return 'bonds';
  if (['commodity', 'commodities', 'gold'].includes(assetClass)) return 'commodities';
  if (['cash', 'money_market'].includes(assetClass)) return 'cash';

  const kind = String(holding?.k || holding?.kind || '')
    .trim()
    .toUpperCase();
  if (kind === 'STOCK' || kind.startsWith('ETF_EQ')) return 'equities';
  if (kind === 'BOND' || kind.startsWith('ETF_BD')) return 'bonds';
  if (kind === 'ETC' || kind.startsWith('ETF_CM')) return 'commodities';
  if (kind.startsWith('ETF_MM') || kind === 'CASH') return 'cash';
  return null;
}

function getHoldingCurrency(holding) {
  return (
    normalizeCurrency(holding?.quoteCurrency) ||
    normalizeCurrency(holding?.priceCcy) ||
    normalizeCurrency(holding?.calc?.priceCcy) ||
    normalizeCurrency(holding?.calc?.quoteCurrency) ||
    normalizeCurrency(holding?.marketData?.quoteCurrency) ||
    normalizeCurrency(holding?.m?.ccy)
  );
}

function isDirectCashHolding(holding) {
  const kind = String(holding?.k || holding?.kind || '')
    .trim()
    .toUpperCase();
  const categoryId = String(holding?.categoryId || holding?.cat || '')
    .trim()
    .toUpperCase();
  return kind === 'CASH' || categoryId === 'CASH_DIRECT' || categoryId === 'CASH_DOCUMENT_BALANCE';
}

function getWeightRows(holdings) {
  const rows = (Array.isArray(holdings) ? holdings : [])
    .map((holding) => ({ holding, weight: Number(holding?.weight) }))
    .filter((row) => Number.isFinite(row.weight) && row.weight >= 0);
  const rawTotal = rows.reduce((sum, row) => sum + row.weight, 0);
  const multiplier = rawTotal > 0 && rawTotal <= 1.000001 ? 100 : 1;
  return rows.map((row) => ({ ...row, weightPct: row.weight * multiplier }));
}

function validateHoldingWeightsAgainstAmounts({ holdings, totalAmount, tolerancePct = 0.02 } = {}) {
  const rows = getWeightRows(holdings);
  const total = Number(totalAmount);
  const tolerance = Number(tolerancePct);
  if (!rows.length || !Number.isFinite(total) || total <= 0 || !Number.isFinite(tolerance) || tolerance < 0) {
    return { valid: false, reason: 'INVALID_INPUT', issues: [] };
  }

  const issues = [];
  rows.forEach(({ holding, weightPct }) => {
    const amountBase = getHoldingAmountBase(holding);
    if (amountBase == null) {
      issues.push({
        isin: typeof holding?.isin === 'string' ? holding.isin : null,
        reason: 'AMOUNT_MISSING',
        actualWeightPct: roundFact(weightPct),
        expectedWeightPct: null,
        deltaPct: null,
      });
      return;
    }

    const expectedWeightPct = (amountBase / total) * 100;
    const deltaPct = weightPct - expectedWeightPct;
    if (Math.abs(deltaPct) > tolerance) {
      issues.push({
        isin: typeof holding?.isin === 'string' ? holding.isin : null,
        reason: 'WEIGHT_AMOUNT_MISMATCH',
        amountBase: roundFact(amountBase, 2),
        actualWeightPct: roundFact(weightPct),
        expectedWeightPct: roundFact(expectedWeightPct),
        deltaPct: roundFact(deltaPct),
      });
    }
  });

  return {
    valid: issues.length === 0 && rows.length === (Array.isArray(holdings) ? holdings.length : 0),
    reason: issues.length ? 'WEIGHT_AMOUNT_RECONCILIATION_FAILED' : null,
    tolerancePct: tolerance,
    checkedHoldings: rows.length,
    issues,
  };
}

function buildPortfolioAuditFacts({ holdings, assetAllocation, baseCurrency } = {}) {
  const rows = getWeightRows(holdings);
  const normalizedBaseCurrency = normalizeCurrency(baseCurrency);
  const declaredAllocation = normalizeAllocation(assetAllocation);
  const derivedAllocation = { equities: 0, bonds: 0, commodities: 0, cash: 0 };
  const currencyWeights = new Map();
  let classifiedWeightPct = 0;
  let directCashPct = 0;
  let investedMonetaryPct = 0;
  let knownCurrencyWeightPct = 0;
  let priceMetricWeightPct = 0;

  rows.forEach(({ holding, weightPct }) => {
    const bucket = getAllocationBucket(holding);
    if (bucket) {
      derivedAllocation[bucket] += weightPct;
      classifiedWeightPct += weightPct;
      if (bucket === 'cash') {
        if (isDirectCashHolding(holding)) directCashPct += weightPct;
        else investedMonetaryPct += weightPct;
      }
    }

    const currency = getHoldingCurrency(holding);
    if (currency) {
      knownCurrencyWeightPct += weightPct;
      currencyWeights.set(currency, (currencyWeights.get(currency) || 0) + weightPct);
    }

    const price = Number(
      holding?.calc?.price ?? holding?.price ?? holding?.providerPrice ?? holding?.marketData?.price ?? holding?.m?.price
    );
    if (Number.isFinite(price) && price > 0) priceMetricWeightPct += weightPct;
  });

  ALLOCATION_KEYS.forEach((key) => {
    derivedAllocation[key] = roundFact(derivedAllocation[key]);
  });

  const totalWeightPct = rows.reduce((sum, row) => sum + row.weightPct, 0);
  const declaredTotalPct = ALLOCATION_KEYS.reduce((sum, key) => sum + Number(declaredAllocation[key] || 0), 0);
  const derivedTotalPct = ALLOCATION_KEYS.reduce((sum, key) => sum + Number(derivedAllocation[key] || 0), 0);
  const fullyClassified = totalWeightPct > 0 && Math.abs(classifiedWeightPct - totalWeightPct) <= 0.01;
  const allocationDeltas = Object.fromEntries(
    ALLOCATION_KEYS.map((key) => [
      key,
      roundFact(Number(derivedAllocation[key] || 0) - Number(declaredAllocation[key] || 0)),
    ])
  );
  const maxAllocationDeltaPct = fullyClassified
    ? Math.max(...ALLOCATION_KEYS.map((key) => Math.abs(Number(allocationDeltas[key] || 0))))
    : null;
  const baseCurrencyWeightPct = normalizedBaseCurrency ? Number(currencyWeights.get(normalizedBaseCurrency) || 0) : null;
  const issues = [];

  if (rows.length && Math.abs(totalWeightPct - 100) > 0.01) issues.push('HOLDING_WEIGHTS_DO_NOT_SUM_TO_100');
  if (Math.abs(declaredTotalPct - 100) > 0.01) issues.push('DECLARED_ALLOCATION_DOES_NOT_SUM_TO_100');
  if (!fullyClassified && rows.length) issues.push('ALLOCATION_CLASSIFICATION_INCOMPLETE');
  if (maxAllocationDeltaPct !== null && maxAllocationDeltaPct > 0.1) {
    issues.push('DECLARED_AND_DERIVED_ALLOCATION_DIFFER');
  }
  if (rows.length && knownCurrencyWeightPct + 0.01 < totalWeightPct) issues.push('QUOTE_CURRENCY_COVERAGE_INCOMPLETE');

  return {
    schemaVersion: 'portfolio_audit_facts_v1',
    holdingCount: Array.isArray(holdings) ? holdings.length : 0,
    weights: {
      totalPct: roundFact(totalWeightPct),
      sumsTo100: rows.length > 0 && Math.abs(totalWeightPct - 100) <= 0.01,
    },
    allocation: {
      declared: declaredAllocation,
      declaredTotalPct: roundFact(declaredTotalPct),
      derived: derivedAllocation,
      derivedTotalPct: roundFact(derivedTotalPct),
      classifiedWeightPct: roundFact(classifiedWeightPct),
      deltasPct: allocationDeltas,
      maxDeltaPct: roundFact(maxAllocationDeltaPct),
      reconciled: maxAllocationDeltaPct !== null && maxAllocationDeltaPct <= 0.1,
    },
    monetaryComponent: {
      declaredCashPct: declaredAllocation.cash,
      directCashPct: roundFact(directCashPct),
      investedMonetaryPct: roundFact(investedMonetaryPct),
      classifiedCashPct: roundFact(directCashPct + investedMonetaryPct),
    },
    quoteCurrency: {
      baseCurrency: normalizedBaseCurrency,
      knownWeightPct: roundFact(knownCurrencyWeightPct),
      unknownWeightPct: roundFact(Math.max(0, totalWeightPct - knownCurrencyWeightPct)),
      baseCurrencyWeightPct: roundFact(baseCurrencyWeightPct),
      foreignCurrencyWeightPct:
        baseCurrencyWeightPct === null ? null : roundFact(Math.max(0, knownCurrencyWeightPct - baseCurrencyWeightPct)),
      byCurrencyPct: Object.fromEntries(
        [...currencyWeights.entries()]
          .sort(([left], [right]) => left.localeCompare(right))
          .map(([currency, weightPct]) => [currency, roundFact(weightPct)])
      ),
    },
    metricCoverage: {
      holdingCount: rows.length,
      classifiedHoldingCount: rows.filter(({ holding }) => getAllocationBucket(holding)).length,
      quoteCurrencyHoldingCount: rows.filter(({ holding }) => getHoldingCurrency(holding)).length,
      priceWeightPct: roundFact(priceMetricWeightPct),
    },
    issues,
  };
}

module.exports = {
  buildPortfolioAuditFacts,
  validateHoldingWeightsAgainstAmounts,
};
