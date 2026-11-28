const { calculatePortfolioProductCost, withPortfolioProductCost } = require('./portfolioProductCost.service');

describe('portfolio product cost', () => {
  test('calculates the weighted annual charge and amount', () => {
    const assetsByIsin = new Map([
      ['ETF1', { k: 'ETF_EQ', fundMetrics: { annualCostPct: 0.2 } }],
      ['ETF2', { k: 'ETF_BD', fundMetrics: { annualCostPct: 0.1 } }],
    ]);

    expect(
      calculatePortfolioProductCost({
        holdings: [
          { isin: 'ETF1', weight: 60 },
          { isin: 'ETF2', weight: 40 },
        ],
        assetsByIsin,
        amount: 100000,
        baseCurrency: 'eur',
      })
    ).toEqual({
      annualRatePct: 0.16,
      annualAmount: 160,
      currency: 'EUR',
      coveragePct: 100,
      coveredHoldingsCount: 2,
      totalHoldingsCount: 2,
    });
  });

  test('reports partial coverage without normalizing the known cost to 100%', () => {
    const result = calculatePortfolioProductCost({
      holdings: [
        { isin: 'KNOWN', weight: 70 },
        { isin: 'UNKNOWN', weight: 30 },
      ],
      assetsByIsin: new Map([['KNOWN', { k: 'ETF_EQ', fundMetrics: { annualCostPct: 0.2 } }]]),
      amount: 10000,
      baseCurrency: 'CHF',
    });

    expect(result).toEqual(expect.objectContaining({ annualRatePct: 0.14, annualAmount: 14, coveragePct: 70 }));
  });

  test('treats direct stocks and bonds as zero product management charge', () => {
    const result = calculatePortfolioProductCost({
      holdings: [
        { isin: 'STOCK1', weight: 50 },
        { isin: 'BOND1', weight: 50 },
      ],
      assetsByIsin: new Map([
        ['STOCK1', { k: 'STOCK' }],
        ['BOND1', { k: 'BOND' }],
      ]),
      amount: 10000,
      baseCurrency: 'USD',
    });

    expect(result).toEqual(expect.objectContaining({ annualRatePct: 0, annualAmount: 0, coveragePct: 100 }));
  });

  test('attaches the summary using user portfolio amount and currency', async () => {
    const toArray = jest.fn(async () => [{ _id: 'ETF1', k: 'ETF_EQ', fundMetrics: { annualCostPct: 0.25 } }]);
    const db = {
      collection: jest.fn(() => ({
        find: jest.fn(() => ({ toArray })),
      })),
    };
    const doc = {
      portfolioInput: { amount: 20000, baseCurrency: 'EUR' },
      result: { holdings: [{ isin: 'ETF1', weight: 100 }] },
    };

    const result = await withPortfolioProductCost(db, doc);

    expect(result.result.productCost).toEqual(
      expect.objectContaining({ annualRatePct: 0.25, annualAmount: 50, currency: 'EUR', coveragePct: 100 })
    );
  });
});
