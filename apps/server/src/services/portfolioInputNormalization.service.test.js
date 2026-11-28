const {
  allocationSum,
  getPortfolioInputQualityIssue,
  sanitizePortfolioInput,
} = require('./portfolioInputNormalization.service');

describe('portfolio input normalization helpers', () => {
  test('sums the four supported allocation buckets', () => {
    expect(allocationSum({ equities: 55, bonds: 30, commodities: 5, cash: 10 })).toBe(100);
    expect(allocationSum(null)).toBeNull();
  });

  test('requires a three-letter base currency before checking the amount', () => {
    expect(getPortfolioInputQualityIssue({ amount: 10000 })).toEqual({
      code: 'PORTFOLIO_BASE_CURRENCY_REQUIRED',
      message: 'A valid 3-letter base currency is required before building a portfolio.',
    });
  });

  test('requires a positive amount when the base currency is valid', () => {
    expect(getPortfolioInputQualityIssue({ baseCurrency: 'eur', amount: 0 })).toEqual({
      code: 'PORTFOLIO_AMOUNT_REQUIRED',
      message: 'A positive portfolio amount is required before building a portfolio.',
    });
    expect(getPortfolioInputQualityIssue({ baseCurrency: 'eur', amount: '10000' })).toBeNull();
  });

  test('keeps only supported input fields and exact 100% allocations', () => {
    expect(
      sanitizePortfolioInput({
        amount: '10000',
        baseCurrency: 'eur',
        objective: 'growth',
        geos: ['global', 'europe', 'global', 'unsupported'],
        allocation: { equities: 60, bonds: 30, commodities: 5, cash: 5 },
        ignored: 'remove-me',
      })
    ).toEqual({
      amount: 10000,
      baseCurrency: 'EUR',
      objective: 'growth',
      geos: ['global', 'europe'],
      allocation: { equities: 60, bonds: 30, commodities: 5, cash: 5 },
    });

    expect(sanitizePortfolioInput({ allocation: { equities: 60, bonds: 30, commodities: 5, cash: 4 } })).not.toHaveProperty(
      'allocation'
    );
  });
});
