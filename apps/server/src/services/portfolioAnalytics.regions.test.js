jest.mock('../utils/eodhdClient', () => ({ eodhdGet: jest.fn() }));

const { eodhdGet } = require('../utils/eodhdClient');
const { buildGeographicAllocationAnalysis } = require('./portfolioAnalytics.service');

describe('portfolio geographic allocation with EODHD regions', () => {
  beforeEach(() => eodhdGet.mockReset());

  test('uses ETF_Data World_Regions without exposing synthetic country weights', async () => {
    eodhdGet.mockImplementation(async (_path, params) => {
      if (params?.filter === 'General') return { Type: 'ETF', CountryName: 'Ireland' };
      if (params?.filter === 'ETF_Data') {
        return {
          World_Regions: {
            'North America': { 'Equity_%': '70' },
            'Europe Developed': { 'Equity_%': '30' },
          },
        };
      }
      throw new Error('unexpected provider call');
    });

    const result = await buildGeographicAllocationAnalysis({
      holdingsRaw: [{ symbol: 'WORLD.LSE', weight: 100 }],
      baseCurrency: 'EUR',
    });

    expect(result.payload).toMatchObject({
      method: 'lookthrough_eodhd_world_regions_v1',
      byRegion: [
        { region: 'North America', weight: 70 },
        { region: 'Europe Developed', weight: 30 },
      ],
      coveragePct: 100,
    });
    expect(result.payload).not.toHaveProperty('byCountry');
  });

  test('maps a stock profile country to its region', async () => {
    eodhdGet.mockImplementation(async (_path, params) => {
      if (params?.filter === 'General') return { Type: 'Common Stock', CountryName: 'USA' };
      throw new Error('unexpected provider call');
    });

    const result = await buildGeographicAllocationAnalysis({
      holdingsRaw: [{ symbol: 'AAPL.US', weight: 100 }],
      baseCurrency: 'USD',
    });

    expect(result.payload.byRegion).toEqual([{ region: 'USA', weight: 100 }]);
    expect(result.payload.coveragePct).toBe(100);
    expect(eodhdGet).toHaveBeenCalledTimes(1);
  });

  test.each([
    ['ETF', undefined],
    ['ETF', {}],
    ['ETF', { Europe: { 'Equity_%': '0' } }],
    ['Mutual Fund', undefined],
    ['ETC', undefined],
  ])('does not treat the domicile of %s as underlying geography when regions are %p', async (type, regions) => {
    eodhdGet.mockImplementation(async (_path, params) => {
      if (params?.filter === 'General') return { Type: type, CountryName: 'Ireland' };
      if (params?.filter === 'ETF_Data') return { World_Regions: regions };
      throw new Error('unexpected provider call');
    });

    const result = await buildGeographicAllocationAnalysis({
      holdingsRaw: [{ symbol: 'GLOBALBOND.LSE', weight: 100 }],
      baseCurrency: 'EUR',
    });

    expect(result.payload).toMatchObject({
      byRegion: [],
      coveragePct: 0,
      okSymbols: [],
      skipped: [
        {
          symbol: 'GLOBALBOND.LSE',
          error: 'No underlying geographic region data from ETF_Data; fund domicile is not an exposure',
        },
      ],
    });
    expect(eodhdGet).toHaveBeenCalledTimes(2);
  });

  test('keeps uncovered fund weight out of totals without renormalizing the covered portfolio share', async () => {
    eodhdGet.mockImplementation(async (path, params) => {
      if (params?.filter === 'General') {
        return path.endsWith('AAPL.US')
          ? { Type: 'Common Stock', CountryName: 'USA' }
          : { Type: 'ETF', CountryName: 'Ireland' };
      }
      if (params?.filter === 'ETF_Data') return null;
      throw new Error('unexpected provider call');
    });

    const result = await buildGeographicAllocationAnalysis({
      holdingsRaw: [
        { symbol: 'AAPL.US', weight: 70 },
        { symbol: 'GLOBALBOND.LSE', weight: 30 },
      ],
      baseCurrency: 'EUR',
    });

    expect(result.payload.byRegion).toEqual([{ region: 'USA', weight: 70 }]);
    expect(result.payload.coveragePct).toBe(70);
    expect(result.payload.okSymbols).toEqual(['AAPL.US']);
    expect(result.payload.skipped).toEqual([expect.objectContaining({ symbol: 'GLOBALBOND.LSE' })]);
    expect(eodhdGet).toHaveBeenCalledTimes(3);
  });

  test('does not fall back to fund domicile after a provider failure', async () => {
    eodhdGet.mockImplementation(async (_path, params) => {
      if (params?.filter === 'General') return { Type: 'ETF', CountryName: 'Luxembourg' };
      if (params?.filter === 'ETF_Data') throw new Error('provider unavailable');
      throw new Error('unexpected provider call');
    });

    const result = await buildGeographicAllocationAnalysis({
      holdingsRaw: [{ symbol: 'TREASURY.SW', weight: 100 }],
      baseCurrency: 'CHF',
    });

    expect(result.payload).toMatchObject({
      byRegion: [],
      coveragePct: 0,
      skipped: [{ symbol: 'TREASURY.SW', error: 'provider unavailable' }],
    });
  });
});
