const { CURRENCY_HEDGE_MODES, normalizeCurrencyHedgeMode } = require('./portfolioCurrencyHedgePolicy.service');

describe('portfolio currency hedge policy', () => {
  test('uses reduce_fx_risk as the canonical best-effort mode', () => {
    expect(normalizeCurrencyHedgeMode('reduce_fx_risk')).toBe(CURRENCY_HEDGE_MODES.REDUCE_FX_RISK);
  });

  test('normalizes the legacy all value without changing behavior', () => {
    expect(normalizeCurrencyHedgeMode('all')).toBe(CURRENCY_HEDGE_MODES.REDUCE_FX_RISK);
  });

  test('keeps the defensive-only and no-hedge contracts distinct', () => {
    expect(normalizeCurrencyHedgeMode('bonds_only')).toBe(CURRENCY_HEDGE_MODES.BONDS_ONLY);
    expect(normalizeCurrencyHedgeMode('none')).toBe(CURRENCY_HEDGE_MODES.NONE);
  });
});
