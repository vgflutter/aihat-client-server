function finiteNumber(value) {
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function readFirstFinite(holding, keys) {
  for (const key of keys) {
    const value = finiteNumber(holding?.[key]);
    if (value !== null) return value;
  }
  return null;
}

function buildPortfolioWeightPctReader(holdings, { fallbackKeys = ['weight'] } = {}) {
  const rows = Array.isArray(holdings) ? holdings : [];
  const keys = Array.isArray(fallbackKeys) && fallbackKeys.length ? fallbackKeys : ['weight'];
  const totals = rows.reduce(
    (result, holding) => {
      const explicitPct = finiteNumber(holding?.weightPct);
      if (explicitPct !== null) {
        return { ...result, explicitPct: result.explicitPct + explicitPct };
      }

      const fallbackWeight = readFirstFinite(holding, keys);
      return fallbackWeight === null ? result : { ...result, fallback: result.fallback + fallbackWeight };
    },
    { explicitPct: 0, fallback: 0 }
  );
  const percentageDistance = Math.abs(100 - (totals.explicitPct + totals.fallback));
  const fractionalDistance = Math.abs(100 - (totals.explicitPct + totals.fallback * 100));
  const fallbackMultiplier = fractionalDistance < percentageDistance ? 100 : 1;

  return (holding) => {
    const explicitPct = finiteNumber(holding?.weightPct);
    if (explicitPct !== null) return explicitPct;
    const fallbackWeight = readFirstFinite(holding, keys);
    return fallbackWeight === null ? null : fallbackWeight * fallbackMultiplier;
  };
}

module.exports = {
  buildPortfolioWeightPctReader,
};
