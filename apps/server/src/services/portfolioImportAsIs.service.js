/* eslint-disable no-nested-ternary */
const { normalizeWeight } = require('../utils/walletPerformance');
const {
  hasValidPortfolioIsinCheckDigit: hasValidIsinCheckDigit,
  hasValidPortfolioIsinShape: hasValidIsinShape,
  normalizePortfolioIsin: normalizeImportedIsin,
} = require('../utils/portfolioIsin');
const { normalizeWeights01 } = require('./portfolioAnalytics.service');
const { consolidateImportedHoldingsByIsin, getRequiredImportedBaseCurrency } = require('./portfolioImport.service');
const { isUnresolvableSourceHolding } = require('./portfolioImportSourceReview.service');

function getImportedTotal({ importedPortfolioRaw, requestPayload }) {
  return typeof importedPortfolioRaw?.totalAmount === 'number' && Number.isFinite(importedPortfolioRaw.totalAmount)
    ? importedPortfolioRaw.totalAmount
    : Array.isArray(requestPayload?.holdings)
    ? requestPayload.holdings.reduce((sum, row) => {
        const amount = typeof row?.amount === 'number' && Number.isFinite(row.amount) ? row.amount : 0;
        return sum + amount;
      }, 0)
    : 0;
}

function normalizeImportedAllocationForResult(metrics) {
  const raw = metrics?.assetAllocation && typeof metrics.assetAllocation === 'object' ? metrics.assetAllocation : {};
  const keys = ['equities', 'bonds', 'commodities', 'cash', 'structured_products'];
  const values = keys.reduce((acc, key) => {
    const value = Number(raw[key]);
    acc[key] = Number.isFinite(value) && value > 0 ? value : 0;
    return acc;
  }, {});
  const sum = keys.reduce((acc, key) => acc + values[key], 0);

  if (!(sum > 0)) {
    return { equities: 0, bonds: 0, commodities: 0, cash: 0, structured_products: 0 };
  }

  return keys.reduce((acc, key) => {
    acc[key] = Number(((values[key] / sum) * 100).toFixed(2));
    return acc;
  }, {});
}

const IMPORTED_AS_IS_WEIGHT_DECIMALS = 2;
const IMPORTED_AS_IS_TOTAL_WEIGHT_UNITS = 100 * 10 ** IMPORTED_AS_IS_WEIGHT_DECIMALS;
const IMPORTED_AS_IS_ROUNDING_TOLERANCE_PCT = 10 ** -IMPORTED_AS_IS_WEIGHT_DECIMALS;

function importedAsIsHoldingsError(reason) {
  return {
    error: {
      statusCode: 422,
      code: 'IMPORT_AS_IMPORTED_HOLDINGS_INVALID',
      message: 'Imported holdings are not structurally valid and were not saved.',
      details: { reason },
    },
  };
}

function containsNonFiniteNumber(value, seen = new Set()) {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (!value || typeof value !== 'object') return false;
  if (seen.has(value)) return false;
  seen.add(value);
  return Object.values(value).some((nested) => containsNonFiniteNumber(nested, seen));
}

function getOptionalNonNegativeNumberIssue(holding) {
  for (const field of ['amount', 'amountOriginal', 'quantity', 'qty']) {
    const value = holding?.[field];
    if (value == null) continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return `${field}_invalid`;
  }
  return null;
}

function getImportedHoldingRawWeight(holding) {
  return holding?.weight ?? holding?.allocation ?? holding?.weightPct;
}

/**
 * Valida e normalizza esclusivamente le holdings importate as-is.
 * Usa la precisione percentuale gia' adottata dal contratto as-imported (2 decimali).
 */
function validateAndNormalizeImportedAsIsHoldings(holdings) {
  if (!Array.isArray(holdings) || !holdings.length) return importedAsIsHoldingsError('holdings_empty');

  const seenIsins = new Set();
  const normalizedHoldings = [];

  for (const holding of holdings) {
    if (!holding || typeof holding !== 'object' || Array.isArray(holding)) {
      return importedAsIsHoldingsError('holding_invalid');
    }
    if (containsNonFiniteNumber(holding)) return importedAsIsHoldingsError('numeric_value_not_finite');

    const isin = normalizeImportedIsin(holding.isin);
    if (!isin) return importedAsIsHoldingsError('isin_missing');
    if (!hasValidIsinShape(isin) || !hasValidIsinCheckDigit(isin)) {
      return importedAsIsHoldingsError('isin_invalid');
    }
    if (seenIsins.has(isin)) return importedAsIsHoldingsError('duplicate_isin');
    seenIsins.add(isin);

    if (typeof holding.weight !== 'number' || !Number.isFinite(holding.weight) || holding.weight <= 0) {
      return importedAsIsHoldingsError('weight_invalid');
    }

    const optionalNumberIssue = getOptionalNonNegativeNumberIssue(holding);
    if (optionalNumberIssue) return importedAsIsHoldingsError(optionalNumberIssue);

    normalizedHoldings.push({ ...holding, isin });
  }

  const weightSum = normalizedHoldings.reduce((sum, holding) => sum + holding.weight, 0);
  const floatingPointMargin = Number.EPSILON * Math.max(100, Math.abs(weightSum));
  if (Math.abs(weightSum - 100) > IMPORTED_AS_IS_ROUNDING_TOLERANCE_PCT + floatingPointMargin) {
    return importedAsIsHoldingsError('weight_sum_invalid');
  }

  const proportionalRows = normalizeWeights01(normalizedHoldings, (holding) => holding.weight);
  const unitRows = proportionalRows.map(({ item, weight }, index) => {
    const exactUnits = weight * IMPORTED_AS_IS_TOTAL_WEIGHT_UNITS;
    const floorUnits = Math.floor(exactUnits);
    return { index, item, units: floorUnits, fraction: exactUnits - floorUnits };
  });
  let unitsToAssign = IMPORTED_AS_IS_TOTAL_WEIGHT_UNITS - unitRows.reduce((sum, row) => sum + row.units, 0);
  const rankedRows = [...unitRows].sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < unitsToAssign; index += 1) {
    rankedRows[index % rankedRows.length].units += 1;
  }
  unitsToAssign = IMPORTED_AS_IS_TOTAL_WEIGHT_UNITS - unitRows.reduce((sum, row) => sum + row.units, 0);
  if (unitsToAssign !== 0 || unitRows.some((row) => row.units <= 0)) {
    return importedAsIsHoldingsError('weight_precision_invalid');
  }

  return {
    holdings: unitRows.map((row) => ({
      ...row.item,
      weight: row.units / 10 ** IMPORTED_AS_IS_WEIGHT_DECIMALS,
    })),
  };
}

/**
 * Costruisce proposta as_imported da una review gia' analizzata.
 * Non salva portfolio e non chiama AI.
 */
function buildImportedAsIsProposalFromReview({ review, contentLocale = 'it' }) {
  const requestPayload = review?.request && typeof review.request === 'object' ? review.request : {};
  const responsePayload = review?.response && typeof review.response === 'object' ? review.response : {};
  const importedPortfolioRaw =
    responsePayload?.importedPortfolio && typeof responsePayload.importedPortfolio === 'object'
      ? responsePayload.importedPortfolio
      : {};
  const diagnostics =
    responsePayload?.diagnostics && typeof responsePayload.diagnostics === 'object' ? responsePayload.diagnostics : {};
  const baseCurrency = getRequiredImportedBaseCurrency(requestPayload);
  const sourceHoldings = Array.isArray(importedPortfolioRaw?.holdings) ? importedPortfolioRaw.holdings : [];
  const resolvableHoldings = sourceHoldings.filter((holding) => !isUnresolvableSourceHolding(holding));
  const ignoredUnresolvableHoldings = sourceHoldings.length - resolvableHoldings.length;

  for (const holding of resolvableHoldings) {
    if (!holding || typeof holding !== 'object' || Array.isArray(holding)) {
      return importedAsIsHoldingsError('holding_invalid');
    }
    if (containsNonFiniteNumber(holding)) return importedAsIsHoldingsError('numeric_value_not_finite');
    const optionalNumberIssue = getOptionalNonNegativeNumberIssue(holding);
    if (optionalNumberIssue) return importedAsIsHoldingsError(optionalNumberIssue);
    const rawWeight = getImportedHoldingRawWeight(holding);
    if (rawWeight != null && (typeof rawWeight !== 'number' || !Number.isFinite(rawWeight) || rawWeight <= 0)) {
      return importedAsIsHoldingsError('weight_invalid');
    }
  }

  const importedHoldings = consolidateImportedHoldingsByIsin(resolvableHoldings, { baseCurrency });
  const importedTotal = ignoredUnresolvableHoldings
    ? importedHoldings.reduce((sum, holding) => {
        const amount = Number(holding?.amount);
        return Number.isFinite(amount) && amount > 0 ? sum + amount : sum;
      }, 0)
    : getImportedTotal({ importedPortfolioRaw, requestPayload });

  if (!(importedTotal > 0)) {
    return {
      error: {
        code: 'IMPORT_PORTFOLIO_INCOMPLETE',
        message: 'Imported portfolio cannot be saved without amount and holdings.',
      },
    };
  }
  if (!importedHoldings.length) return importedAsIsHoldingsError('holdings_empty');

  const importedWeightsArePercent = importedHoldings.some((holding) => {
    const rawWeight = ignoredUnresolvableHoldings ? null : getImportedHoldingRawWeight(holding);
    return typeof rawWeight === 'number' && Number.isFinite(rawWeight) && rawWeight > 1;
  });

  const mappedHoldings = importedHoldings.map((holding) => {
    const isin = normalizeImportedIsin(holding.isin);
    const amount = holding.amount == null ? null : holding.amount;
    const providerPrice =
      typeof holding?.price === 'number' && Number.isFinite(holding.price) && holding.price > 0
        ? holding.price
        : typeof holding?.providerPrice === 'number' && Number.isFinite(holding.providerPrice) && holding.providerPrice > 0
        ? holding.providerPrice
        : null;
    const priceCcy =
      typeof holding?.priceCcy === 'string' && holding.priceCcy.trim() ? holding.priceCcy.trim().toUpperCase() : null;
    const minimumWholeShareAmount =
      typeof holding?.minimumWholeShareAmount === 'number' &&
      Number.isFinite(holding.minimumWholeShareAmount) &&
      holding.minimumWholeShareAmount > 0
        ? holding.minimumWholeShareAmount
        : null;
    const rawWeight = ignoredUnresolvableHoldings ? null : getImportedHoldingRawWeight(holding);
    const normalizedWeight =
      typeof rawWeight === 'number' ? (importedWeightsArePercent ? rawWeight / 100 : normalizeWeight(rawWeight)) : null;
    const weight =
      rawWeight != null
        ? normalizedWeight == null
          ? rawWeight
          : normalizedWeight * 100
        : typeof amount === 'number' && Number.isFinite(amount) && amount > 0 && importedTotal > 0
        ? (amount / importedTotal) * 100
        : null;

    return {
      isin,
      symbol: typeof holding?.symbol === 'string' && holding.symbol.trim() ? holding.symbol.trim() : null,
      name:
        (typeof holding?.name === 'string' && holding.name.trim()) ||
        (typeof holding?.sourceName === 'string' && holding.sourceName.trim()) ||
        (typeof holding?.symbol === 'string' && holding.symbol.trim()) ||
        isin,
      amount,
      amountOriginal:
        typeof holding?.amountOriginal === 'number' && Number.isFinite(holding.amountOriginal)
          ? holding.amountOriginal
          : null,
      currency:
        typeof holding?.currency === 'string' && holding.currency.trim()
          ? holding.currency.trim().toUpperCase()
          : baseCurrency,
      sourceName: typeof holding?.sourceName === 'string' && holding.sourceName.trim() ? holding.sourceName.trim() : null,
      productType:
        typeof holding?.productType === 'string' && holding.productType.trim() ? holding.productType.trim() : null,
      securityType:
        typeof holding?.securityType === 'string' && holding.securityType.trim() ? holding.securityType.trim() : null,
      documentSection:
        typeof holding?.documentSection === 'string' && holding.documentSection.trim()
          ? holding.documentSection.trim()
          : null,
      assetClass: typeof holding?.assetClass === 'string' && holding.assetClass.trim() ? holding.assetClass.trim() : null,
      categoryId: typeof holding?.categoryId === 'string' && holding.categoryId.trim() ? holding.categoryId.trim() : null,
      classificationSource:
        typeof holding?.classificationSource === 'string' && holding.classificationSource.trim()
          ? holding.classificationSource.trim()
          : null,
      classificationConfidence:
        typeof holding?.classificationConfidence === 'string' && holding.classificationConfidence.trim()
          ? holding.classificationConfidence.trim()
          : null,
      price: providerPrice,
      providerPrice,
      priceCcy,
      minimumWholeShareAmount,
      wholeShareEligible: typeof holding?.wholeShareEligible === 'boolean' ? holding.wholeShareEligible : null,
      source: typeof holding?.source === 'string' && holding.source.trim() ? holding.source.trim() : null,
      marketData: holding?.marketData && typeof holding.marketData === 'object' ? holding.marketData : null,
      verification: holding?.verification && typeof holding.verification === 'object' ? holding.verification : null,
      weight,
    };
  });

  const normalizedResult = validateAndNormalizeImportedAsIsHoldings(mappedHoldings);

  if (normalizedResult.error) return normalizedResult;

  const strengths = Array.isArray(diagnostics?.strengths) ? diagnostics.strengths.filter(Boolean).slice(0, 4) : [];
  const weaknesses = Array.isArray(diagnostics?.weaknesses) ? diagnostics.weaknesses.filter(Boolean).slice(0, 4) : [];
  const it = contentLocale !== 'en';

  return {
    summary_en:
      it && typeof diagnostics?.summary === 'string' && diagnostics.summary.trim()
        ? diagnostics.summary.trim()
        : it
        ? 'Portafoglio importato e salvato senza modifiche ai pesi indicati.'
        : 'Imported portfolio saved without changes to the submitted weights.',
    strategy_en: it
      ? 'Il portafoglio è stato salvato così come importato, dopo la verifica dei dati di mercato disponibili. Nessun ribilanciamento è stato applicato.'
      : 'The portfolio was saved as imported after checking the available market data. No rebalancing was applied.',
    asset_allocation: normalizeImportedAllocationForResult(diagnostics?.metrics),
    holdings: normalizedResult.holdings,
    strengths,
    future_watchouts: weaknesses,
    warnings: [],
    error: null,
  };
}

module.exports = {
  buildImportedAsIsProposalFromReview,
  getImportedTotal,
  normalizeImportedAllocationForResult,
  validateAndNormalizeImportedAsIsHoldings,
};
