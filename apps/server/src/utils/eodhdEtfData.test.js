jest.mock('./eodhdClient', () => ({ eodhdGet: jest.fn() }));

const { eodhdGet } = require('./eodhdClient');
const { fetchEodhdEtfData } = require('./eodhdEtfData');

describe('EODHD ETF_Data normalization', () => {
  test('normalizes regions, sectors, holdings and asset allocation', async () => {
    eodhdGet.mockResolvedValue({
      Company_Name: 'World ETF',
      Index_Name: 'World Index',
      Asset_Allocation: {
        'Stock non-US': { 'Net_Assets_%': '70' },
        'Stock US': { 'Net_Assets_%': '30' },
      },
      World_Regions: {
        'North America': { 'Equity_%': '60' },
        'Europe Developed': { 'Equity_%': '40' },
      },
      Sector_Weights: {
        Technology: { 'Equity_%': '35' },
        Healthcare: { 'Equity_%': '15' },
      },
      Holdings: {
        'AAA.US': { Name: 'AAA', Sector: 'Technology', Region: 'North America', 'Assets_%': 4.5 },
      },
    });

    const result = await fetchEodhdEtfData('world.lse');

    expect(eodhdGet).toHaveBeenCalledWith('/v1.1/fundamentals/WORLD.LSE', { filter: 'ETF_Data' });
    expect(result).toMatchObject({
      info: { name: 'World ETF', assetClass: 'Stock non-US, Stock US', category: 'World Index' },
      regionWeightings: [
        { region: 'North America', weightPct: 60 },
        { region: 'Europe Developed', weightPct: 40 },
      ],
      sectorWeightings: [
        { sector: 'Technology', weightPct: 35 },
        { sector: 'Healthcare', weightPct: 15 },
      ],
    });
    expect(result.holdings[0]).toMatchObject({
      symbol: 'AAA.US',
      name: 'AAA',
      sector: 'Technology',
      region: 'North America',
      weightPct: 4.5,
    });
  });
});
