const DIAGNOSIS_FX_ANALYSIS_VERSION = 'diagnosis_fx_v2';

function normalizeCurrency(value) {
  return typeof value === 'string' && value.trim() ? value.trim().toUpperCase() : null;
}

function normalizeHoldingWeightPct(value) {
  const weight = Number(value);
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  return weight <= 1 ? weight * 100 : weight;
}

function addWeight(target, key, weight) {
  if (!key || !(weight > 0)) return;
  // This accumulator is local to buildPortfolioFxEvidence.
  // eslint-disable-next-line no-param-reassign
  target[key] = Number(((target[key] || 0) + weight).toFixed(4));
}

function getExplicitHedgeTarget(holding) {
  const stored = holding?.hedged === true ? normalizeCurrency(holding?.hedgeTo) : null;
  if (stored) return stored;

  const name = typeof holding?.name === 'string' ? holding.name.trim() : '';
  if (!name || /\bunhedged\b/i.test(name)) return null;
  const match = name.match(/\b(EUR|USD|CHF|GBP)\s+hedged\b/i);
  return match ? normalizeCurrency(match[1]) : null;
}

function buildPortfolioFxEvidence({ holdings, baseCurrency } = {}) {
  const base = normalizeCurrency(baseCurrency);
  const quoteCurrencyDistribution = {};
  const knownHedgeCurrencyDistribution = {};
  let totalWeightPct = 0;
  let explicitlyHedgedToBasePct = 0;
  let explicitlyHedgedToOtherPct = 0;
  let unresolvedUnderlyingCurrencyPct = 0;

  (Array.isArray(holdings) ? holdings : []).forEach((holding) => {
    const weightPct = normalizeHoldingWeightPct(holding?.weight);
    if (!(weightPct > 0)) return;

    totalWeightPct += weightPct;
    addWeight(
      quoteCurrencyDistribution,
      normalizeCurrency(holding?.quoteCurrency || holding?.priceCcy) || 'UNKNOWN',
      weightPct
    );

    const hedgeTo = getExplicitHedgeTarget(holding);
    if (!hedgeTo) {
      unresolvedUnderlyingCurrencyPct += weightPct;
      return;
    }

    addWeight(knownHedgeCurrencyDistribution, hedgeTo, weightPct);
    if (base && hedgeTo === base) explicitlyHedgedToBasePct += weightPct;
    else explicitlyHedgedToOtherPct += weightPct;
  });

  const denominator = totalWeightPct > 0 ? totalWeightPct : 100;
  const normalizePct = (value) => Number(Math.min(100, Math.max(0, (value / denominator) * 100)).toFixed(2));
  const unresolvedPct = normalizePct(unresolvedUnderlyingCurrencyPct);
  const knownPct = Number(Math.max(0, 100 - unresolvedPct).toFixed(2));
  const canQuantifyFxShock = totalWeightPct > 0 && unresolvedPct <= 0.01;

  return {
    methodology: DIAGNOSIS_FX_ANALYSIS_VERSION,
    base_currency: base,
    quote_currency_distribution: quoteCurrencyDistribution,
    known_hedge_currency_distribution: knownHedgeCurrencyDistribution,
    explicitly_hedged_to_base_pct: normalizePct(explicitlyHedgedToBasePct),
    explicitly_hedged_to_other_pct: normalizePct(explicitlyHedgedToOtherPct),
    unresolved_underlying_currency_pct: unresolvedPct,
    underlying_currency_lookthrough_coverage_pct: 0,
    explicit_hedge_evidence_coverage_pct: knownPct,
    evidence_status: canQuantifyFxShock ? 'explicit_hedge_complete' : 'partial',
    can_quantify_fx_shock: canQuantifyFxShock,
  };
}

module.exports = {
  DIAGNOSIS_FX_ANALYSIS_VERSION,
  buildPortfolioFxEvidence,
  getExplicitHedgeTarget,
  normalizeCurrency,
};
