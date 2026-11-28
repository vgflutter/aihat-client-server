const { buildPortfolioXrayAnalysis, companyKey, normalizeCompanyName } = require('./portfolioXray.service');

function etfData({ name, assetClass = 'Stock', holdings = [] }) {
  return {
    info: { name, assetClass, category: null },
    holdings,
    sectorWeightings: [],
    regionWeightings: [],
  };
}

describe('portfolio X-Ray analysis', () => {
  test('combines direct and indirect exposure to the same company', async () => {
    const result = await buildPortfolioXrayAnalysis({
      holdingsRaw: [
        { symbol: 'WORLD.LSE', name: 'World ETF', weight: 80 },
        { symbol: 'NVDA.US', name: 'Nvidia', weight: 20 },
      ],
      fetchEtfData: async (symbol) =>
        symbol === 'WORLD.LSE'
          ? etfData({
              name: 'World ETF',
              holdings: [
                {
                  symbol: 'NVDA.US',
                  name: 'NVIDIA Corporation',
                  assetClass: 'Stock',
                  sector: 'Technology',
                  weightPct: 6,
                },
                {
                  symbol: 'AAPL.US',
                  name: 'Apple Inc.',
                  assetClass: 'Stock',
                  sector: 'Technology',
                  weightPct: 5,
                },
              ],
            })
          : null,
      fetchGeneral: async (symbol) => (symbol === 'NVDA.US' ? { Type: 'Common Stock', Name: 'NVIDIA Corp' } : null),
    });

    expect(result.payload.companyExposures[0]).toMatchObject({
      name: 'NVIDIA Corporation',
      directPct: 20,
      viaEtfPct: 4.8,
      totalPct: 24.8,
    });
    expect(result.payload.equityPortfolioWeightPct).toBe(100);
    expect(result.payload.coveredPortfolioWeightPct).toBe(28.8);
    expect(result.payload.coveragePct).toBe(28.8);
  });

  test('computes weighted pairwise overlap from available constituent weights', async () => {
    const holdingsByEtf = {
      'WORLD.LSE': [
        { symbol: 'AAPL.US', name: 'Apple Inc', sector: 'Technology', weightPct: 6 },
        { symbol: 'MSFT.US', name: 'Microsoft Corp', sector: 'Technology', weightPct: 5 },
      ],
      'USA.LSE': [
        { symbol: 'AAPL.US', name: 'Apple Inc.', sector: 'Technology', weightPct: 8 },
        { symbol: 'MSFT.US', name: 'Microsoft Corporation', sector: 'Technology', weightPct: 7 },
        { symbol: 'AMZN.US', name: 'Amazon.com Inc', sector: 'Consumer Cyclical', weightPct: 4 },
      ],
    };
    const result = await buildPortfolioXrayAnalysis({
      holdingsRaw: [
        { symbol: 'WORLD.LSE', weight: 60 },
        { symbol: 'USA.LSE', weight: 40 },
      ],
      fetchEtfData: async (symbol) => etfData({ name: symbol, holdings: holdingsByEtf[symbol] || [] }),
      fetchGeneral: async () => null,
    });

    expect(result.payload.overlaps).toEqual([
      expect.objectContaining({
        leftSymbol: 'WORLD.LSE',
        rightSymbol: 'USA.LSE',
        overlapPct: 11,
        sharedCompanies: 2,
      }),
    ]);
  });

  test('excludes bond funds while reporting missing equity compositions in coverage', async () => {
    const result = await buildPortfolioXrayAnalysis({
      holdingsRaw: [
        { symbol: 'BOND.LSE', weight: 40 },
        { symbol: 'KNOWN.LSE', weight: 30 },
        { symbol: 'MISSING.LSE', weight: 30 },
      ],
      fetchEtfData: async (symbol) => {
        if (symbol === 'BOND.LSE') {
          return etfData({
            name: 'Bond ETF',
            assetClass: 'Bond',
            holdings: [{ symbol: 'BOND-1', name: 'Government Bond', assetClass: 'Bond', weightPct: 100 }],
          });
        }
        if (symbol === 'KNOWN.LSE') {
          return etfData({
            name: 'Equity ETF',
            holdings: [{ symbol: 'AAA.US', name: 'AAA Inc', sector: 'Technology', weightPct: 80 }],
          });
        }
        return etfData({ name: 'Missing Equity ETF', assetClass: 'Stock', holdings: [] });
      },
      fetchGeneral: async (symbol) => (symbol === 'BOND.LSE' ? { Type: 'ETF' } : null),
    });

    expect(result.payload.equityPortfolioWeightPct).toBe(60);
    expect(result.payload.coveredPortfolioWeightPct).toBe(24);
    expect(result.payload.coveragePct).toBe(40);
    expect(result.payload.skipped).toEqual(
      expect.arrayContaining([
        { symbol: 'BOND.LSE', reason: 'not_equity' },
        { symbol: 'MISSING.LSE', reason: 'equity_holdings_unavailable' },
      ])
    );
  });

  test('normalizes common company suffixes without hard-coded company names', () => {
    expect(normalizeCompanyName('NVIDIA Corporation')).toBe('nvidia');
    expect(companyKey({ name: 'NVIDIA Corp.', symbol: 'NVDA.US' })).toBe('name:nvidia');
    expect(companyKey({ name: null, symbol: 'AAPL.US' })).toBe('symbol:AAPL');
  });

  test('uses saved classifications to avoid provider calls for direct stocks and non-equity funds', async () => {
    const fetchEtfData = jest.fn();
    const fetchGeneral = jest.fn();
    const result = await buildPortfolioXrayAnalysis({
      holdingsRaw: [
        {
          symbol: 'AAPL.US',
          name: 'Apple Inc.',
          weight: 40,
          k: 'STOCK',
          assetClass: 'equities',
        },
        {
          symbol: 'BOND.LSE',
          name: 'Bond ETF',
          weight: 60,
          k: 'ETF_BD',
          categoryId: 'BD_GOV_SHORT_CORE',
        },
      ],
      fetchEtfData,
      fetchGeneral,
    });

    expect(fetchEtfData).not.toHaveBeenCalled();
    expect(fetchGeneral).not.toHaveBeenCalled();
    expect(result.payload.companyExposures).toEqual([
      expect.objectContaining({
        name: 'Apple Inc.',
        directPct: 40,
        totalPct: 40,
      }),
    ]);
    expect(result.payload.coveragePct).toBe(100);
  });
});
