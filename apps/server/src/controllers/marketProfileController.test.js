const { buildMarketProfileItem } = require('./marketProfileController');

describe('market profile response mapping', () => {
  test('preserves detailed ETF fields exposed by the EODHD resolver', () => {
    const item = buildMarketProfileItem({
      symbol: 'HMWD.LSE',
      name: 'HSBC MSCI World UCITS ETF',
      issuerName: 'HSBC Investment Funds (Luxembourg) S.A.',
      price: 48.495,
      currency: 'USD',
      exchange: 'LSE',
      isin: 'IE00B4X9L533',
      range: '39.8835-49.1566',
      beta: 0.99,
      totalAssets: 11042020000,
      dividendYield: 1.18,
      dividendFrequency: 'Quarterly',
      domicile: 'Ireland',
      benchmarkIndex: 'Morningstar Global TME NR USD',
      ongoingChargePct: 0.15,
      holdingsCount: 48,
      fundCategory: 'Global Large-Cap Blend Equity',
      website: 'https://www.assetmanagement.hsbc.com',
      inceptionDate: '2010-12-08',
      type: 'ETF',
      isEtf: true,
      isFund: true,
      general: {},
      realtime: { change: -0.0038, change_p: -0.0078, volume: 3538 },
    });

    expect(item).toEqual(
      expect.objectContaining({
        issuerName: 'HSBC Investment Funds (Luxembourg) S.A.',
        range: '39.8835-49.1566',
        beta: 0.99,
        totalAssets: 11042020000,
        dividendYield: 1.18,
        dividendFrequency: 'Quarterly',
        domicile: 'Ireland',
        benchmarkIndex: 'Morningstar Global TME NR USD',
        ongoingChargePct: 0.15,
        holdingsCount: 48,
        fundCategory: 'Global Large-Cap Blend Equity',
        website: 'https://www.assetmanagement.hsbc.com',
        ipoDate: '2010-12-08',
        isEtf: true,
        isFund: true,
      })
    );
  });

  test('preserves normalized stock metrics exposed by EODHD', () => {
    const item = buildMarketProfileItem({
      symbol: 'AAPL.US',
      name: 'Apple Inc',
      price: 326.59,
      currency: 'USD',
      dividendYield: 0.31,
      earningsPerShare: 8.07,
      peRatio: 40.4696,
      profitMarginPct: 27.15,
      returnOnEquityPct: 141.47,
      movingAverage50: 302.6484,
      movingAverage200: 274.2156,
      type: 'Common Stock',
      general: {},
      realtime: {},
    });

    expect(item).toEqual(
      expect.objectContaining({
        dividendYield: 0.31,
        earningsPerShare: 8.07,
        peRatio: 40.4696,
        profitMarginPct: 27.15,
        returnOnEquityPct: 141.47,
        movingAverage50: 302.6484,
        movingAverage200: 274.2156,
      })
    );
  });
});
