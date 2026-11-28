const { listUniverseCatalog } = require('./universeCatalog.service');

function cursor(rows) {
  return {
    sort: jest.fn().mockReturnThis(),
    toArray: jest.fn(async () => rows),
  };
}

describe('universeCatalog.service', () => {
  test('returns every enabled asset once while preserving all enabled memberships', async () => {
    const membershipCursor = cursor([
      {
        isin: 'IE0000000001',
        categoryId: 'EQ_ALL_WORLD_CORE',
        rank: 1,
        riskLabel: 'medium',
      },
      {
        isin: 'IE0000000001',
        categoryId: 'EQ_FACTOR_QUALITY_TILT',
        rank: 3,
        riskLabel: 'medium',
      },
      {
        isin: 'IE0000000002',
        categoryId: 'BD_GOV_SHORT_CORE',
        rank: 1,
        riskLabel: 'low',
      },
    ]);
    const assetCursor = cursor([
      {
        _id: 'IE0000000001',
        isin: 'IE0000000001',
        symbol: 'WORLD.XETRA',
        k: 'ETF_EQ',
        l: ' World\nETF ',
        x: 4,
        quoteCurrency: 'EUR',
        fundMetrics: { annualCostPct: 0.2 },
      },
      {
        _id: 'IE0000000002',
        isin: 'IE0000000002',
        symbol: 'BOND.XETRA',
        k: 'ETF_BD',
        l: 'Short bond',
        x: 1,
        quoteCurrency: 'EUR',
      },
    ]);
    const taxonomy = {
      categories: [
        { id: 'EQ_ALL_WORLD_CORE', name: 'All world', assetClass: 'equity', role: 'core' },
        { id: 'EQ_FACTOR_QUALITY_TILT', name: 'Quality', assetClass: 'equity', role: 'tilt' },
        { id: 'BD_GOV_SHORT_CORE', name: 'Short government', assetClass: 'bonds', role: 'core' },
      ],
    };
    const collections = {
      universe_memberships: {
        find: jest.fn(() => membershipCursor),
      },
      universe_assets: {
        find: jest.fn(() => assetCursor),
      },
      universe_sets: {
        findOne: jest.fn(async () => taxonomy),
      },
    };
    const db = {
      collection: jest.fn((name) => collections[name]),
    };

    const result = await listUniverseCatalog({ db });

    expect(collections.universe_memberships.find).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true }),
      expect.any(Object)
    );
    expect(collections.universe_assets.find).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: { $ne: false },
        disabled: { $ne: true },
      }),
      expect.any(Object)
    );
    expect(result.count).toBe(2);
    expect(result.membershipCount).toBe(3);
    expect(result.assets[1]).toEqual(
      expect.objectContaining({
        isin: 'IE0000000001',
        name: 'World ETF',
        annualCostPct: 0.2,
        memberships: [
          expect.objectContaining({ categoryId: 'EQ_ALL_WORLD_CORE', rank: 1 }),
          expect.objectContaining({ categoryId: 'EQ_FACTOR_QUALITY_TILT', rank: 3 }),
        ],
      })
    );
  });

  test('returns an empty catalog without querying assets when no membership is enabled', async () => {
    const membershipCursor = cursor([]);
    const collections = {
      universe_memberships: {
        find: jest.fn(() => membershipCursor),
      },
      universe_sets: {
        findOne: jest.fn(async () => ({ categories: [] })),
      },
    };
    const db = {
      collection: jest.fn((name) => collections[name]),
    };

    await expect(listUniverseCatalog({ db })).resolves.toEqual(
      expect.objectContaining({
        count: 0,
        membershipCount: 0,
        assets: [],
      })
    );
    expect(db.collection).not.toHaveBeenCalledWith('universe_assets');
  });

  test('adds only unexpired cached last-close prices when explicitly requested', async () => {
    const membershipCursor = cursor([
      {
        isin: 'IE0000000001',
        categoryId: 'EQ_ALL_WORLD_CORE',
        rank: 1,
        riskLabel: 'medium',
      },
    ]);
    const assetCursor = cursor([
      {
        _id: 'IE0000000001',
        isin: 'IE0000000001',
        symbol: 'WORLD.XETRA',
        k: 'ETF_EQ',
        l: 'World ETF',
        quoteCurrency: 'EUR',
      },
    ]);
    const priceCursor = cursor([
      {
        pathname: '/eod/WORLD.XETRA',
        payloadJson: '123.45',
        fetchedAt: new Date('2026-07-28T08:00:00.000Z'),
      },
    ]);
    const collections = {
      universe_memberships: { find: jest.fn(() => membershipCursor) },
      universe_assets: { find: jest.fn(() => assetCursor) },
      universe_sets: {
        findOne: jest.fn(async () => ({
          categories: [
            {
              id: 'EQ_ALL_WORLD_CORE',
              name: 'All world',
              assetClass: 'equity',
              role: 'core',
            },
          ],
        })),
      },
      market_data_cache: { find: jest.fn(() => priceCursor) },
    };
    const db = { collection: jest.fn((name) => collections[name]) };

    const result = await listUniverseCatalog({
      db,
      includeMarketPrices: true,
    });

    expect(collections.market_data_cache.find).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'last_close',
        pathname: { $in: ['/eod/WORLD.XETRA'] },
      }),
      expect.any(Object)
    );
    expect(result.assets[0]).toEqual(
      expect.objectContaining({
        symbol: 'WORLD.XETRA',
        price: 123.45,
      })
    );
  });
});
