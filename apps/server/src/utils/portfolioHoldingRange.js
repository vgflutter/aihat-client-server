const EXECUTABLE_UNIVERSE_MIN_ROWS = 8;

function isVeryShortCapitalProtectionInput(portfolioInput) {
  return portfolioInput?.horizonBucket === 'lt_12m' && portfolioInput?.riskUsage === 'capital_protection';
}

/**
 * Regole condivise per determinare il range indicativo di holdings.
 * Usato da route portfolio, prompt sections e portfolioUniverse service.
 * Non applica proposalPolicy e non modifica pesi: restituisce solo soglie/range.
 */
function getPortfolioHoldingRangeForInput(portfolioInput) {
  const amount = Number(portfolioInput?.amount);

  if (Number.isFinite(amount)) {
    if (amount < 2000) {
      return { min: 1, max: 3, label: '1 to 3', schemaLabel: '1..3', minWeightPct: 0, mode: 'very_small' };
    }
    if (amount < 5000) {
      return { min: 1, max: 4, label: '1 to 4', schemaLabel: '1..4', minWeightPct: 0, mode: 'small' };
    }
    if (amount < 15000) {
      return { min: 1, max: 5, label: '1 to 5', schemaLabel: '1..5', minWeightPct: 0, mode: 'compact' };
    }
    if (amount < 50000) {
      return { min: 1, max: 7, label: '1 to 7', schemaLabel: '1..7', minWeightPct: 0, mode: 'standard' };
    }
  }
  return { min: 1, max: 10, label: '1 to 10', schemaLabel: '1..10', minWeightPct: 0, mode: 'large' };
}

function getEffectivePortfolioHoldingRangeForInput(portfolioInput, { feasibleMinHoldings } = {}) {
  const baseRange = getPortfolioHoldingRangeForInput(portfolioInput);
  const resolvedFeasibleMin = Number(feasibleMinHoldings);
  const min = Number.isInteger(resolvedFeasibleMin) && resolvedFeasibleMin > 0 ? resolvedFeasibleMin : baseRange.min;
  const { max } = baseRange;

  return {
    ...baseRange,
    baseMin: baseRange.min,
    baseMax: baseRange.max,
    min,
    max,
    label: `${min} to ${max}`,
    schemaLabel: `${min}..${max}`,
    adjustedForFeasibility: min !== baseRange.min,
    feasibleMinHoldings: Number.isInteger(resolvedFeasibleMin) ? resolvedFeasibleMin : null,
  };
}

/**
 * Restituisce il minimo di righe eseguibili richiesto prima di mostrare errori universe-too-small.
 */
function getMinExecutableRowsForInput(portfolioInput, context = {}) {
  const amount = Number(portfolioInput?.amount);
  const holdingRange = getEffectivePortfolioHoldingRangeForInput(portfolioInput || { amount }, context);
  return Math.max(1, Math.min(holdingRange.min, EXECUTABLE_UNIVERSE_MIN_ROWS));
}

module.exports = {
  getEffectivePortfolioHoldingRangeForInput,
  getPortfolioHoldingRangeForInput,
  getMinExecutableRowsForInput,
  isVeryShortCapitalProtectionInput,
};
