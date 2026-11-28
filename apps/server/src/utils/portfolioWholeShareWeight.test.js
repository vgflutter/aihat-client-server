const { calculateMinimumWholeShareWeight } = require('./portfolioWholeShareWeight');

describe('calculateMinimumWholeShareWeight', () => {
  test('ceil is applied to the unrounded percentage', () => {
    const result = calculateMinimumWholeShareWeight({ oneShareBase: 1000.2, budget: 5000 });

    expect(result.rawPct).toBeCloseTo(20.004, 6);
    expect(result.integerPct).toBe(21);
  });

  test('an exact integer percentage is not increased', () => {
    expect(calculateMinimumWholeShareWeight({ oneShareBase: 1000, budget: 5000 })).toEqual({
      rawPct: 20,
      integerPct: 20,
    });
  });
});
