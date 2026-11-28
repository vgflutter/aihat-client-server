const { buildSymbolVolatilityMap, readSavedHoldingWeight } = require('./portfolioRoute.helpers');

describe('saved portfolio weight parsing', () => {
  test('keeps a mixed percentage vector on one scale before portfolio-level normalization', () => {
    expect(readSavedHoldingWeight(20.02)).toBe(20.02);
    expect(readSavedHoldingWeight(0.65)).toBe(0.65);
  });

  test('rejects missing and non-positive weights', () => {
    expect(readSavedHoldingWeight(null)).toBeNull();
    expect(readSavedHoldingWeight(0)).toBeNull();
    expect(readSavedHoldingWeight('not-a-number')).toBeNull();
  });
});

describe('saved portfolio evidence maps', () => {
  test('does not turn missing volatility into a real zero-volatility observation', () => {
    const result = buildSymbolVolatilityMap({
      VALID: { volAnnualized: 0.1234 },
      NULL: { volAnnualized: null },
      MISSING: {},
      STRING: { volAnnualized: '0.10' },
    });

    expect(Object.fromEntries(result)).toEqual({ VALID: 12.34 });
  });
});
