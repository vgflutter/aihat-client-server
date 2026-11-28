jest.mock('./eodhdClient', () => ({ eodhdGet: jest.fn() }));

const { eodhdGet } = require('./eodhdClient');
const { classifyProviderAsset, fetchHistoricalAvailability, fetchSecurityProfile } = require('./marketDataResolver');

describe('marketDataResolver EODHD profile and history', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('builds the lightweight operational profile only from EODHD General and real-time', async () => {
    eodhdGet
      .mockResolvedValueOnce({
        Name: 'Example UCITS ETF',
        Type: 'ETF',
        Exchange: 'LSE',
        CurrencyCode: 'USD',
        CountryName: 'Ireland',
        ISIN: 'IE00B4L5Y983',
        Sector: 'Broad Equity',
        Industry: 'Exchange Traded Fund',
        Description: 'Example description',
      })
      .mockResolvedValueOnce({ close: 123.45, timestamp: 1_700_000_000, volume: 10_000 });

    const profile = await fetchSecurityProfile('IWDA.LSE');

    expect(profile).toEqual(
      expect.objectContaining({
        symbol: 'IWDA.LSE',
        name: 'Example UCITS ETF',
        price: 123.45,
        currency: 'USD',
        exchange: 'LSE',
        isin: 'IE00B4L5Y983',
        isEtf: true,
        isFund: true,
      })
    );
    expect(eodhdGet).toHaveBeenNthCalledWith(1, '/v1.1/fundamentals/IWDA.LSE', { filter: 'General' });
    expect(eodhdGet).toHaveBeenNthCalledWith(2, '/real-time/IWDA.LSE');
  });

  test('maps detailed ETF fields from EODHD fundamentals without inventing stock data', async () => {
    eodhdGet
      .mockResolvedValueOnce({
        General: {
          Name: 'HSBC MSCI World UCITS ETF',
          Type: 'ETF',
          Exchange: 'LSE',
          CurrencyCode: 'USD',
          CountryName: 'UK',
          Category: 'Global Large-Cap Blend Equity',
          Description: 'NA',
        },
        Technicals: {
          Beta: 0.99,
          '52WeekHigh': 49.1566,
          '52WeekLow': 39.8835,
        },
        ETF_Data: {
          ISIN: 'IE00B4X9L533',
          Company_Name: 'HSBC Investment Funds (Luxembourg) S.A.',
          Company_URL: 'https://www.assetmanagement.hsbc.com',
          Domicile: 'Ireland',
          Index_Name: 'Morningstar Global TME NR USD',
          Yield: '1.180000',
          Dividend_Paying_Frequency: 'Quarterly',
          Inception_Date: '2010-12-08',
          Ongoing_Charge: '0.1500',
          TotalAssets: '11042020000.00',
          Holdings_Count: 48,
        },
      })
      .mockResolvedValueOnce({ close: 48.495, change: -0.0038, change_p: -0.0078, volume: 3538 });

    const profile = await fetchSecurityProfile('HMWD.LSE', { includeDetails: true });

    expect(profile).toEqual(
      expect.objectContaining({
        isin: 'IE00B4X9L533',
        range: '39.8835-49.1566',
        beta: 0.99,
        description: null,
        issuerName: 'HSBC Investment Funds (Luxembourg) S.A.',
        website: 'https://www.assetmanagement.hsbc.com',
        country: 'Ireland',
        domicile: 'Ireland',
        benchmarkIndex: 'Morningstar Global TME NR USD',
        totalAssets: 11042020000,
        dividendYield: 1.18,
        dividendFrequency: 'Quarterly',
        inceptionDate: '2010-12-08',
        ongoingChargePct: 0.15,
        holdingsCount: 48,
        fundCategory: 'Global Large-Cap Blend Equity',
        isEtf: true,
        isFund: true,
      })
    );
    expect(eodhdGet).toHaveBeenNthCalledWith(1, '/v1.1/fundamentals/HMWD.LSE');
    expect(eodhdGet).toHaveBeenNthCalledWith(2, '/real-time/HMWD.LSE');
  });

  test('normalizes EODHD stock ratios and technical metrics for the frontend', async () => {
    eodhdGet
      .mockResolvedValueOnce({
        General: {
          Name: 'Apple Inc',
          Type: 'Common Stock',
          Exchange: 'NASDAQ',
          CurrencyCode: 'USD',
          ISIN: 'US0378331005',
        },
        Highlights: {
          DividendShare: 1.04,
          DividendYield: 0.0031,
          EarningsShare: 8.07,
          PERatio: 40.4696,
          ProfitMargin: 0.2715,
          ReturnOnEquityTTM: 1.4147,
        },
        Technicals: {
          Beta: 1.097,
          '52WeekHigh': 334.99,
          '52WeekLow': 200.7038,
          '50DayMA': 302.6484,
          '200DayMA': 274.2156,
        },
      })
      .mockResolvedValueOnce({ close: 326.59, change: 1.25, change_p: 0.38, volume: 1_000_000 });

    const profile = await fetchSecurityProfile('AAPL.US', { includeDetails: true });

    expect(profile).toEqual(
      expect.objectContaining({
        dividendYield: 0.31,
        earningsPerShare: 8.07,
        peRatio: 40.4696,
        returnOnEquityPct: 141.47,
        movingAverage50: 302.6484,
        movingAverage200: 274.2156,
        isEtf: false,
      })
    );
    expect(profile.profitMarginPct).toBeCloseTo(27.15, 10);
  });

  test('fails closed when neither real-time nor recent EOD price is available', async () => {
    eodhdGet
      .mockResolvedValueOnce({ Name: 'Example', CurrencyCode: 'EUR' })
      .mockResolvedValueOnce({ close: null })
      .mockResolvedValueOnce([]);

    const profile = await fetchSecurityProfile('EXAMPLE.XETRA');

    expect(profile).toBeNull();
  });

  test('keeps provider fundamentals and uses a recent EOD fallback price', async () => {
    eodhdGet
      .mockResolvedValueOnce({
        Name: 'CoinShares Physical Bitcoin (BTC) EUR',
        Type: 'ETF',
        Exchange: 'XETRA',
        CurrencyCode: 'EUR',
      })
      .mockResolvedValueOnce({ close: 'NA' })
      .mockResolvedValueOnce([{ date: '2026-08-10', close: 53.57 }]);

    const profile = await fetchSecurityProfile('BITC.XETRA', {
      traceId: 'imp-ac-test',
      now: new Date('2026-08-11T12:00:00.000Z'),
    });

    expect(profile).toEqual(
      expect.objectContaining({
        name: 'CoinShares Physical Bitcoin (BTC) EUR',
        price: 53.57,
        currency: 'EUR',
        priceSource: 'eodhd_eod_fallback',
        priceAsOf: '2026-08-10',
        priceFallbackUsed: true,
      })
    );
  });

  test('classifies an external Bitcoin ETP inline without universe membership', () => {
    expect(
      classifyProviderAsset({
        isin: 'GB00BLD4ZL17',
        symbol: 'BITC.XETRA',
        profile: {
          name: 'CoinShares Physical Bitcoin (BTC) EUR',
          type: 'ETF',
          isEtf: true,
        },
        etfMetadata: null,
      })
    ).toEqual({
      assetClass: 'alternatives',
      categoryId: 'ALT_CRYPTO_ETP_SAT',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'high',
    });
  });

  test('classifies a provider company profile as a single stock rather than a generic equity fund', () => {
    expect(
      classifyProviderAsset({
        isin: 'US22160K1051',
        symbol: 'COST.US',
        profile: {
          name: 'Costco Wholesale Corp',
          type: 'Common Stock',
          sector: 'Consumer Defensive',
          isEtf: false,
          isFund: false,
        },
        etfMetadata: null,
      })
    ).toEqual({
      assetClass: 'equity',
      categoryId: 'PROVIDER_FALLBACK_SINGLE_STOCK',
      classificationSource: 'provider_inferred',
      classificationConfidence: 'high',
    });
  });

  test('validates history directly through EODHD without a provider fallback', async () => {
    eodhdGet.mockResolvedValueOnce([
      { date: '2026-07-17', close: 100, adjusted_close: 99 },
      { date: '2026-07-18', close: 101, adjusted_close: 100 },
    ]);

    const result = await fetchHistoricalAvailability('IWDA.LSE');

    expect(result).toEqual({
      available: true,
      source: 'eodhd',
      points: 2,
      earliestDate: '2026-07-17',
      latestDate: '2026-07-18',
      error: null,
    });
    expect(eodhdGet).toHaveBeenCalledTimes(1);
  });

  test('returns an EODHD-only history error without trying another provider', async () => {
    const error = new Error('provider down');
    error.code = 'EODHD_HTTP_ERROR';
    eodhdGet.mockRejectedValueOnce(error);

    const result = await fetchHistoricalAvailability('IWDA.LSE');

    expect(result).toEqual({
      available: false,
      source: 'eodhd',
      points: 0,
      earliestDate: null,
      latestDate: null,
      error: 'EODHD_HTTP_ERROR',
    });
  });
});
