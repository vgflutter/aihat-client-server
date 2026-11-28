const { normalizeWeight } = require('../utils/walletPerformance');

const MIN_CONTRIBUTION_AMOUNT = 0.01;

function finitePositive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function normalizeCurrency(value) {
  const currency = typeof value === 'string' ? value.trim().toUpperCase() : '';
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function contributionError(code, message, status = 422, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.status = status;
  Object.assign(error, details);
  return error;
}

function allocationDriftPct(rows, valueKey, totalValue) {
  if (!(totalValue > 0)) return null;
  const absoluteDifference = rows.reduce((sum, row) => {
    const weightPct = (row[valueKey] / totalValue) * 100;
    return sum + Math.abs(weightPct - row.targetWeightPct);
  }, 0);
  return absoluteDifference / 2;
}

function projectOntoContributionSimplex(deficits, contributionAmount) {
  if (!deficits.length) return [];
  const sorted = deficits.slice().sort((left, right) => right - left);
  let cumulative = 0;
  let threshold = 0;

  for (let index = 0; index < sorted.length; index += 1) {
    cumulative += sorted[index];
    const candidate = (cumulative - contributionAmount) / (index + 1);
    if (sorted[index] - candidate > 0) threshold = candidate;
  }

  return deficits.map((deficit) => Math.max(0, deficit - threshold));
}

function roundAmountsToCurrency(rawAmounts, contributionAmount) {
  const targetCents = Math.round(contributionAmount * 100);
  const rows = rawAmounts.map((amount, index) => {
    const exactCents = Math.max(0, amount * 100);
    const floorCents = Math.floor(exactCents + 1e-9);
    return {
      index,
      cents: floorCents,
      fraction: exactCents - floorCents,
    };
  });
  let remainingCents = targetCents - rows.reduce((sum, row) => sum + row.cents, 0);

  rows
    .slice()
    .sort((left, right) => right.fraction - left.fraction || left.index - right.index)
    .forEach((row) => {
      if (remainingCents <= 0) return;
      rows[row.index].cents += 1;
      remainingCents -= 1;
    });

  if (remainingCents > 0 && rows.length) {
    rows[0].cents += remainingCents;
  }
  if (remainingCents < 0) {
    rows
      .slice()
      .sort((left, right) => left.fraction - right.fraction || right.index - left.index)
      .forEach((row) => {
        if (remainingCents >= 0 || rows[row.index].cents <= 0) return;
        rows[row.index].cents -= 1;
        remainingCents += 1;
      });
  }

  return rows.map((row) => row.cents / 100);
}

function buildContributionAllocation({ positions, contributionAmount }) {
  const currentPortfolioValue = positions.reduce((sum, position) => sum + position.currentValue, 0);
  if (!(currentPortfolioValue > 0)) {
    throw contributionError(
      'PORTFOLIO_CONTRIBUTION_CURRENT_VALUE_UNAVAILABLE',
      'The current portfolio value is not available.'
    );
  }

  const projectedPortfolioValue = currentPortfolioValue + contributionAmount;
  const deficits = positions.map(
    (position) => (position.targetWeightPct / 100) * projectedPortfolioValue - position.currentValue
  );
  const rawAmounts = projectOntoContributionSimplex(deficits, contributionAmount);
  const suggestedAmounts = roundAmountsToCurrency(rawAmounts, contributionAmount);

  const rows = positions.map((position, index) => {
    const suggestedAmount = suggestedAmounts[index];
    const projectedValue = position.currentValue + suggestedAmount;
    const currentWeightPct = (position.currentValue / currentPortfolioValue) * 100;
    const projectedWeightPct = (projectedValue / projectedPortfolioValue) * 100;
    let reason = 'no_allocation_needed';
    if (suggestedAmount > 0) reason = 'reduce_target_gap';
    else if (currentWeightPct > position.targetWeightPct) reason = 'already_overweight';

    return {
      ...position,
      currentWeightPct,
      suggestedAmount,
      projectedValue,
      projectedWeightPct,
      reason,
    };
  });

  const driftBeforePct = allocationDriftPct(rows, 'currentValue', currentPortfolioValue);
  const driftAfterPct = allocationDriftPct(rows, 'projectedValue', projectedPortfolioValue);

  return {
    currentPortfolioValue,
    projectedPortfolioValue,
    driftBeforePct,
    driftAfterPct,
    improvementPct:
      driftBeforePct > 0 && driftAfterPct != null
        ? Math.max(0, ((driftBeforePct - driftAfterPct) / driftBeforePct) * 100)
        : 0,
    unallocatedAmount: Math.max(0, contributionAmount - rows.reduce((sum, row) => sum + row.suggestedAmount, 0)),
    rows,
  };
}

async function buildPortfolioContributionPlan({ doc, contributionAmount, assetsPerformance, getFxRate, now = new Date() }) {
  const amount = finitePositive(contributionAmount);
  if (amount == null || amount < MIN_CONTRIBUTION_AMOUNT) {
    throw contributionError('INVALID_CONTRIBUTION_AMOUNT', 'contributionAmount must be a positive monetary amount.', 400);
  }

  const baseCurrency = normalizeCurrency(doc?.portfolioInput?.baseCurrency);
  if (!baseCurrency) {
    throw contributionError('PORTFOLIO_BASE_CURRENCY_REQUIRED', 'A valid portfolio base currency is required.');
  }

  const holdings = Array.isArray(doc?.result?.holdings) ? doc.result.holdings : [];
  if (!holdings.length) {
    throw contributionError('PORTFOLIO_CONTRIBUTION_HOLDINGS_REQUIRED', 'Portfolio holdings are required.');
  }

  const performanceByIsin = new Map(
    (Array.isArray(assetsPerformance?.items) ? assetsPerformance.items : [])
      .filter((item) => typeof item?.isin === 'string')
      .map((item) => [item.isin.trim().toUpperCase(), item])
  );
  const totalTargetWeight = holdings.reduce((sum, holding) => {
    const weight = normalizeWeight(holding?.weight);
    return weight != null && weight > 0 ? sum + weight : sum;
  }, 0);
  if (!(totalTargetWeight > 0)) {
    throw contributionError('PORTFOLIO_CONTRIBUTION_TARGET_REQUIRED', 'Portfolio target weights are required.');
  }

  const fxCache = {};
  const missing = [];
  const positions = [];

  for (const holding of holdings) {
    const normalizedWeight = normalizeWeight(holding?.weight);
    if (!(normalizedWeight > 0)) continue;

    const isin = typeof holding?.isin === 'string' ? holding.isin.trim().toUpperCase() : '';
    const performance = performanceByIsin.get(isin);
    const quantity = finitePositive(holding?.qty) || finitePositive(holding?.calc?.qty);
    const price = finitePositive(performance?.now?.px);
    const priceCurrency = normalizeCurrency(performance?.now?.ccy);

    if (!isin || quantity == null || price == null || !priceCurrency) {
      missing.push(isin || null);
      continue;
    }

    let fxRate = 1;
    if (priceCurrency !== baseCurrency) {
      try {
        const fx = await getFxRate(priceCurrency, baseCurrency, fxCache);
        fxRate = finitePositive(typeof fx === 'number' ? fx : fx?.rate);
      } catch {
        fxRate = null;
      }
    }

    if (fxRate == null) {
      missing.push(isin);
      continue;
    }

    positions.push({
      isin,
      name: typeof holding?.name === 'string' && holding.name.trim() ? holding.name.trim() : isin,
      symbol:
        typeof performance?.symbol === 'string' && performance.symbol.trim()
          ? performance.symbol.trim().toUpperCase()
          : null,
      targetWeightPct: (normalizedWeight / totalTargetWeight) * 100,
      currentValue: quantity * price * fxRate,
    });
  }

  const coveredTargetWeight = positions.reduce((sum, position) => sum + position.targetWeightPct, 0);
  if (missing.length || positions.length !== holdings.filter((holding) => normalizeWeight(holding?.weight) > 0).length) {
    throw contributionError(
      'PORTFOLIO_CONTRIBUTION_DATA_INCOMPLETE',
      'Current values are not available for every portfolio holding.',
      422,
      {
        coveragePct: coveredTargetWeight,
        missingIsins: missing.filter(Boolean),
      }
    );
  }

  const allocation = buildContributionAllocation({
    positions,
    contributionAmount: amount,
  });

  return {
    asOf: assetsPerformance?.asOf || now.toISOString(),
    baseCurrency,
    contributionAmount: amount,
    coveragePct: coveredTargetWeight,
    ...allocation,
  };
}

module.exports = {
  buildContributionAllocation,
  buildPortfolioContributionPlan,
  projectOntoContributionSimplex,
  roundAmountsToCurrency,
};
