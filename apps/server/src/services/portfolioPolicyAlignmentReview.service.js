const { getCandidateBudgetGroup } = require('./portfolioConcentrationPolicy.service');
const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function normalizeText(value) {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function normalizeCurrency(value) {
  const currency = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function normalizeIsin(value) {
  return typeof value === 'string' ? value.trim().toUpperCase() : '';
}

function getHoldingWeightPct(holding) {
  return finiteNumber(holding?.weightPct ?? holding?.weight) || 0;
}

function isBondOrCashLike(holding, metadata) {
  const kind = String(metadata?.k || metadata?.kind || metadata?.type || holding?.k || holding?.type || '')
    .trim()
    .toUpperCase();
  const categoryId = String(holding?.categoryId || holding?.cat || metadata?.categoryId || metadata?.cat || '')
    .trim()
    .toUpperCase();
  const assetClass = String(holding?.assetClass || holding?.ac || metadata?.assetClass || metadata?.ac || '')
    .trim()
    .toLowerCase();
  return (
    kind === 'BOND' ||
    kind.startsWith('ETF_BD') ||
    kind.startsWith('ETF_MM') ||
    categoryId.startsWith('BD_') ||
    categoryId.startsWith('CASH_') ||
    assetClass === 'bond' ||
    assetClass === 'bonds' ||
    assetClass === 'cash'
  );
}

function buildFxPreferenceDeviation({ holdings, portfolioInput, assetMetadataByIsin } = {}) {
  const mode = normalizeCurrencyHedgeMode(portfolioInput?.currencyHedge);
  const baseCurrency = normalizeCurrency(portfolioInput?.baseCurrency);
  if (!baseCurrency || (mode !== CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && mode !== CURRENCY_HEDGE_MODES.BONDS_ONLY))
    return null;

  const metadataMap = assetMetadataByIsin instanceof Map ? assetMetadataByIsin : new Map();

  const assessedHoldings = [];
  for (const holding of Array.isArray(holdings) ? holdings : []) {
    const isin = normalizeIsin(holding?.isin);
    const metadata = metadataMap.get(isin) || {};
    const defensive = isBondOrCashLike(holding, metadata);
    if (mode === CURRENCY_HEDGE_MODES.BONDS_ONLY && !defensive) continue;

    const hedged = metadata?.hedged === true || holding?.hedged === true;
    const explicitlyUnhedged = metadata?.hedged === false || holding?.hedged === false;
    const hedgeTo = normalizeCurrency(metadata?.hedgeTo || holding?.hedgeTo);
    const quoteCurrency = normalizeCurrency(
      metadata?.quoteCurrency || holding?.quoteCurrency || (defensive ? holding?.priceCcy : null)
    );
    let alignment = 'unverified';
    let reason = 'FX_METADATA_UNAVAILABLE';

    if (hedged && hedgeTo) {
      alignment = hedgeTo === baseCurrency ? 'aligned' : 'mismatch';
      reason = hedgeTo === baseCurrency ? 'HEDGED_TO_BASE_CURRENCY' : 'HEDGED_TO_DIFFERENT_CURRENCY';
    } else if (hedged) {
      reason = 'HEDGE_TARGET_UNAVAILABLE';
    } else if (mode === CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && !defensive && explicitlyUnhedged) {
      alignment = 'mismatch';
      reason = 'EXPLICITLY_UNHEDGED';
    } else if (defensive && quoteCurrency) {
      alignment = quoteCurrency === baseCurrency ? 'aligned' : 'mismatch';
      reason = quoteCurrency === baseCurrency ? 'DENOMINATED_IN_BASE_CURRENCY' : 'DEFENSIVE_CURRENCY_NOT_ALIGNED';
    } else if (mode === CURRENCY_HEDGE_MODES.REDUCE_FX_RISK && !defensive && quoteCurrency && explicitlyUnhedged) {
      alignment = 'mismatch';
      reason = 'EXPLICITLY_UNHEDGED';
    }

    assessedHoldings.push({
      isin: isin || null,
      weightPct: getHoldingWeightPct(holding),
      assetClass: holding?.assetClass || holding?.ac || metadata?.assetClass || metadata?.ac || null,
      quoteCurrency,
      hedged,
      hedgeTo,
      alignment,
      reason,
    });
  }

  const mismatches = assessedHoldings.filter((holding) => holding.alignment === 'mismatch');
  const unverified = assessedHoldings.filter((holding) => holding.alignment === 'unverified');
  if (mismatches.length === 0 && unverified.length === 0) return null;

  return {
    code: 'FX_PREFERENCE_DEVIATION',
    mode,
    baseCurrency,
    actualMismatchPct: Number(mismatches.reduce((sum, holding) => sum + holding.weightPct, 0).toFixed(2)),
    unverifiedPct: Number(unverified.reduce((sum, holding) => sum + holding.weightPct, 0).toFixed(2)),
    holdings: [...mismatches, ...unverified],
  };
}

async function loadPortfolioPolicyAssetMetadata(db, holdings) {
  const isins = Array.from(
    new Set((Array.isArray(holdings) ? holdings : []).map((holding) => normalizeIsin(holding?.isin)).filter(Boolean))
  );
  if (!isins.length || typeof db?.collection !== 'function') return new Map();
  const collection = db.collection('universe_assets');
  if (typeof collection?.find !== 'function') return new Map();
  const rows = await collection
    .find(
      { $or: [{ _id: { $in: isins } }, { isin: { $in: isins } }] },
      { projection: { _id: 1, isin: 1, k: 1, type: 1, assetClass: 1, quoteCurrency: 1, hedged: 1, hedgeTo: 1 } }
    )
    .toArray();
  return new Map(
    (Array.isArray(rows) ? rows : []).map((row) => [normalizeIsin(row?.isin || row?._id), row]).filter(([isin]) => isin)
  );
}

function buildLimitViolation({ code, actualPct, allowedPct, ...details }) {
  const actual = finiteNumber(actualPct);
  const allowed = finiteNumber(allowedPct);
  if (actual === null || allowed === null || actual <= allowed + 0.01) return null;
  return { code, ...details, actualPct: actual, allowedPct: allowed };
}

function buildAggregateBudgetViolations(holdings, budgets) {
  const weightsByBudget = {};
  for (const holding of Array.isArray(holdings) ? holdings : []) {
    const budgetGroup = getCandidateBudgetGroup(holding);
    const weight = finiteNumber(holding?.weightPct ?? holding?.weight);
    if (!budgetGroup || weight === null || weight <= 0) continue;
    weightsByBudget[budgetGroup] = Number(weightsByBudget[budgetGroup] || 0) + weight;
  }

  return Object.entries(weightsByBudget)
    .map(([budgetGroup, actualPct]) =>
      buildLimitViolation({
        code: 'AGGREGATE_BUDGET_EXCEEDED',
        budgetGroup,
        actualPct,
        allowedPct: budgets?.[budgetGroup],
      })
    )
    .filter(Boolean);
}

function buildPortfolioPolicyAlignmentReview({ proposal, riskProfileResult, portfolioInput, assetMetadataByIsin } = {}) {
  const allocation =
    proposal?.asset_allocation && typeof proposal.asset_allocation === 'object' ? proposal.asset_allocation : {};
  const constructionPolicy = riskProfileResult?.constructionPolicy || {};
  const limits = constructionPolicy.limits || {};
  const budgets = constructionPolicy.budgets || {};
  const violations = [
    buildLimitViolation({
      code: 'EQUITY_LIMIT_EXCEEDED',
      actualPct: allocation.equities,
      allowedPct: limits.maxEquityPct,
    }),
    buildLimitViolation({
      code: 'COMMODITIES_LIMIT_EXCEEDED',
      actualPct: allocation.commodities,
      allowedPct: limits.maxCommoditiesPct,
    }),
    ...buildAggregateBudgetViolations(proposal?.holdings, budgets),
  ].filter(Boolean);

  const preferenceDeviations = [];
  const equityPct = finiteNumber(allocation.equities);
  const allEquityRequested = normalizeText(portfolioInput?.riskUsage) === 'all_equity';
  if (allEquityRequested && equityPct !== null && equityPct < 99.99) {
    preferenceDeviations.push({
      code: 'ALL_EQUITY_PREFERENCE_NOT_MET',
      actualPct: equityPct,
      expectedPct: 100,
    });
  }
  const fxPreferenceDeviation = buildFxPreferenceDeviation({
    holdings: proposal?.holdings,
    portfolioInput,
    assetMetadataByIsin,
  });
  if (fxPreferenceDeviation) preferenceDeviations.push(fxPreferenceDeviation);

  const assessed =
    finiteNumber(limits.maxEquityPct) !== null ||
    finiteNumber(limits.maxCommoditiesPct) !== null ||
    Object.values(budgets).some((value) => finiteNumber(value) !== null) ||
    allEquityRequested;
  const outsidePolicy = violations.length > 0 || preferenceDeviations.length > 0;
  let status = 'not_assessed';
  if (outsidePolicy) status = 'outside_policy';
  else if (assessed) status = 'aligned';

  return {
    version: 1,
    status,
    assessmentMode: 'disclosure_only',
    holdingsModified: false,
    violations,
    preferenceDeviations,
  };
}

module.exports = {
  buildFxPreferenceDeviation,
  buildPortfolioPolicyAlignmentReview,
  loadPortfolioPolicyAssetMetadata,
};
