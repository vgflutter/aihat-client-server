const { hasValidPortfolioIsinCheckDigit, hasValidPortfolioIsinShape, normalizePortfolioIsin } = require('./portfolioIsin');

describe('portfolio ISIN normalization', () => {
  test.each([
    [' ie00b4l5 y983 ', 'IE00B4L5Y983'],
    ['IE00 BFWV DX39', 'IE00BFWVDX39'],
    ['', ''],
    [null, ''],
    [123, ''],
  ])('normalizes %p without changing the historical whitespace behavior', (input, expected) => {
    expect(normalizePortfolioIsin(input)).toBe(expected);
  });
});

describe('portfolio ISIN validation', () => {
  test.each(['IE00B4L5Y983', 'US0378331005', 'IE00BFWVDX39', 'IE000YU9K6K2', 'IE00BGV5VN51'])(
    'accepts valid ISIN %s',
    (isin) => {
      expect(hasValidPortfolioIsinShape(isin)).toBe(true);
      expect(hasValidPortfolioIsinCheckDigit(isin)).toBe(true);
    }
  );

  test.each([
    ['DE0006289389', true],
    ['US0378331004', true],
    ['INVALID', false],
    ['IE00 B4L5Y983', false],
    ['', false],
  ])('rejects invalid ISIN %s while preserving shape result %s', (isin, expectedShape) => {
    expect(hasValidPortfolioIsinShape(isin)).toBe(expectedShape);
    expect(hasValidPortfolioIsinCheckDigit(isin)).toBe(false);
  });
});
