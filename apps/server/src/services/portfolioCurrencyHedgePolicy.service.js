const CURRENCY_HEDGE_MODES = Object.freeze({
  DONT_KNOW: 'dont_know',
  NONE: 'none',
  BONDS_ONLY: 'bonds_only',
  REDUCE_FX_RISK: 'reduce_fx_risk',
});

/**
 * Normalizza il vecchio valore `all` nel contratto canonico best-effort.
 * `reduce_fx_risk` privilegia strumenti in valuta base o coperti quando
 * disponibili, ma non promette una copertura integrale del portafoglio.
 */
function normalizeCurrencyHedgeMode(value) {
  const mode = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (mode === 'all') return CURRENCY_HEDGE_MODES.REDUCE_FX_RISK;
  return Object.values(CURRENCY_HEDGE_MODES).includes(mode) ? mode : null;
}

module.exports = {
  CURRENCY_HEDGE_MODES,
  normalizeCurrencyHedgeMode,
};
