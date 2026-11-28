const { normalizeAnnualFundCostPct, normalizeEodhdFundMetrics } = require('./eodhdFundMetrics');

describe('EODHD fund metrics normalization', () => {
  test('treats Ongoing_Charge as percentage points', () => {
    expect(normalizeAnnualFundCostPct({ Ongoing_Charge: '0.2000', NetExpenseRatio: '0.004' })).toBe(0.2);
  });

  test('uses decimal NetExpenseRatio only when ongoing charge is missing', () => {
    expect(normalizeAnnualFundCostPct({ NetExpenseRatio: '0.0012' })).toBe(0.12);
  });

  test('normalizes only the annual cost used by the portfolio engine', () => {
    expect(
      normalizeEodhdFundMetrics({
        Ongoing_Charge: '0.0700',
        TotalAssets: '149819249726.00',
        Date_Ongoing_Charge: '2025-01-27',
      })
    ).toEqual({
      annualCostPct: 0.07,
    });
  });

  test('does not create metrics when EODHD has no annual cost', () => {
    expect(normalizeEodhdFundMetrics({ Ongoing_Charge: '0', TotalAssets: '149819249726.00' })).toBeNull();
  });
});
