jest.mock('./eodhdClient', () => ({
  eodhdGet: jest.fn(),
}));
jest.mock('./marketDataResolver', () => ({ resolvePortfolioAssetMap: jest.fn() }));

const { eodhdGet } = require('./eodhdClient');
const { resolvePortfolioAssetMap } = require('./marketDataResolver');
const {
  getEodFxRate,
  parseLastClose,
  resolvePortfolioHoldingEodPriceMap,
  resolvePortfolioOperationalAssetMap,
  resolveUniverseEodPriceMap,
  resolveImportedPortfolioOperationalAssetMap,
} = require('./portfolioOperationalPricing');

function createDb(assets) {
  return {
    collection: jest.fn((name) => {
      expect(name).toBe('universe_assets');
      return {
        find: jest.fn(() => ({
          toArray: jest.fn(async () => assets),
        })),
      };
    }),
  };
}

describe('portfolio operational EOD pricing', () => {
  beforeEach(() => {
    eodhdGet.mockReset();
    resolvePortfolioAssetMap.mockReset();
  });

  test('reads symbol and currency from Mongo and requests only the latest EOD close', async () => {
    const db = createDb([
      {
        _id: 'IE00B4L5Y983',
        isin: 'IE00B4L5Y983',
        symbol: 'IWDA.LSE',
        quoteCurrency: 'USD',
      },
      {
        _id: 'IE00B14X4S71',
        isin: 'IE00B14X4S71',
        symbol: 'IDBT.LSE',
        quoteCurrency: 'GBp',
      },
    ]);
    eodhdGet.mockResolvedValueOnce('100.5').mockResolvedValueOnce(4850);

    const result = await resolveUniverseEodPriceMap(['IE00B4L5Y983', 'IE00B14X4S71'], { db, concurrency: 2 });

    expect(eodhdGet).toHaveBeenCalledTimes(2);
    expect(eodhdGet.mock.calls).toEqual(
      expect.arrayContaining([
        ['/eod/IWDA.LSE', { filter: 'last_close' }],
        ['/eod/IDBT.LSE', { filter: 'last_close' }],
      ])
    );
    expect(eodhdGet.mock.calls.flat().join(' ')).not.toMatch(/real-time|fundamentals/);
    expect(result.get('IE00B4L5Y983')).toEqual(
      expect.objectContaining({ symbol: 'IWDA.LSE', price: 100.5, currency: 'USD' })
    );
    expect(result.get('IE00B14X4S71')).toEqual(
      expect.objectContaining({ symbol: 'IDBT.LSE', price: 48.5, currency: 'GBP' })
    );
  });

  describe('sterling quote units on London listings', () => {
    const isin = 'IE000WNEYKM1';
    const resolvePrice = async (path, { symbol = 'GBPO.LSE', quoteCurrency = 'GBP' } = {}) => {
      const asset = { _id: isin, isin, symbol, quoteCurrency };
      if (path === 'catalog') return resolveUniverseEodPriceMap([isin], { db: createDb([asset]) });
      if (path === 'saved holding') {
        return resolvePortfolioHoldingEodPriceMap([{ isin, symbol, m: { ccy: quoteCurrency } }], {
          db: createDb([asset]),
        });
      }
      resolvePortfolioAssetMap.mockResolvedValue(
        new Map([[isin, { ...asset, currency: 'GBP', assetClass: 'cash', providerStatus: 'verified' }]])
      );
      const db = {
        collection: () => ({
          find: () => ({ toArray: async () => [] }),
          findOne: async () => ({ categories: [] }),
        }),
      };
      return resolveImportedPortfolioOperationalAssetMap([isin], { db });
    };

    describe.each(['catalog', 'saved holding', 'import fallback'])('%s', (path) => {
      test.each(['GBX', 'GBp'])(
        'converts the real GBPO raw pence close with provider unit %s even when persisted metadata says GBP',
        async (providerUnit) => {
          eodhdGet.mockImplementation(async (endpoint) =>
            endpoint.startsWith('/v1.1/fundamentals/') ? { CurrencyCode: providerUnit } : 529.25
          );

          const result = await resolvePrice(path);

          expect(result.get(isin)).toMatchObject({ price: 5.2925, currency: 'GBP' });
          expect(eodhdGet).toHaveBeenCalledWith('/v1.1/fundamentals/GBPO.LSE', { filter: 'General' });
          expect(eodhdGet).toHaveBeenCalledWith('/eod/GBPO.LSE', { filter: 'last_close' });
          expect(eodhdGet.mock.calls.flat().join(' ')).not.toMatch(/real-time/);
        }
      );

      test('preserves the genuine GBP price of IGLS rather than dividing every London quote', async () => {
        eodhdGet.mockImplementation(async (endpoint) =>
          endpoint.startsWith('/v1.1/fundamentals/') ? { CurrencyCode: 'GBP' } : 125.1
        );

        const result = await resolvePrice(path, { symbol: 'IGLS.LSE' });

        expect(result.get(isin)).toMatchObject({ price: 125.1, currency: 'GBP' });
        expect(eodhdGet).toHaveBeenCalledWith('/v1.1/fundamentals/IGLS.LSE', { filter: 'General' });
      });

      test.each(['GBp', 'GBX'])('normalizes an explicitly known %s unit exactly once', async (quoteCurrency) => {
        eodhdGet.mockResolvedValue(529.25);

        const result = await resolvePrice(path, { quoteCurrency });

        expect(result.get(isin)).toMatchObject({ price: 5.2925, currency: 'GBP' });
        expect(eodhdGet).toHaveBeenCalledTimes(1);
        expect(eodhdGet).toHaveBeenCalledWith('/eod/GBPO.LSE', { filter: 'last_close' });
      });

      test.each([null, {}, { CurrencyCode: 'NA' }, { CurrencyCode: 'USD' }])(
        'leaves an ambiguous GBP quote unresolved when provider units are invalid: %j',
        async (general) => {
          eodhdGet.mockImplementation(async (endpoint) => (endpoint.startsWith('/v1.1/fundamentals/') ? general : 529.25));

          expect((await resolvePrice(path)).has(isin)).toBe(false);
        }
      );

      test('does not fall back to the unscaled GBP price when the unit lookup fails', async () => {
        eodhdGet.mockImplementation(async (endpoint) => {
          if (endpoint.startsWith('/v1.1/fundamentals/')) throw new Error('Provider unavailable');
          return 529.25;
        });

        expect((await resolvePrice(path)).has(isin)).toBe(false);
      });
    });

    test('normalizes the raw close rather than an already-normalized saved price when catalog units are explicit', async () => {
      const db = createDb([{ _id: isin, isin, symbol: 'GBPO.LSE', quoteCurrency: 'GBp' }]);
      eodhdGet.mockImplementation(async (endpoint) =>
        endpoint.startsWith('/v1.1/fundamentals/') ? { CurrencyCode: 'GBp' } : 529.25
      );

      const result = await resolvePortfolioHoldingEodPriceMap(
        [{ isin, symbol: 'GBPO.LSE', m: { px: 5.2925, ccy: 'GBP' } }],
        { db }
      );

      expect(result.get(isin)).toMatchObject({ price: 5.2925, currency: 'GBP' });
      expect(eodhdGet).toHaveBeenCalledWith('/eod/GBPO.LSE', { filter: 'last_close' });
    });

    test('does not consult provider General for a CHF listing with unavailable fundamentals', async () => {
      eodhdGet.mockImplementation(async (endpoint) =>
        endpoint.startsWith('/v1.1/fundamentals/') ? { CurrencyCode: 'NA' } : 5.0144
      );

      const result = await resolvePrice('catalog', { symbol: 'ERCH.SW', quoteCurrency: 'CHF' });

      expect(result.get(isin)).toMatchObject({ price: 5.0144, currency: 'CHF' });
      expect(eodhdGet).toHaveBeenCalledTimes(1);
    });

    test('preserves explicit GBP quotes on other exchanges without assuming London minor units', async () => {
      eodhdGet.mockResolvedValue(125.1);

      const result = await resolvePrice('catalog', { symbol: 'GBP_FUND.SW' });

      expect(result.get(isin)).toMatchObject({ price: 125.1, currency: 'GBP' });
      expect(eodhdGet).toHaveBeenCalledTimes(1);
    });
  });

  test('uses an EOD FX close and reuses the request-local cache', async () => {
    eodhdGet.mockResolvedValueOnce(0.8);
    const cache = {};

    const first = await getEodFxRate('USD', 'CHF', cache);
    const second = await getEodFxRate('USD', 'CHF', cache);

    expect(first).toEqual({ pair: 'USD_CHF', rate: 0.8, asOf: null });
    expect(second).toBe(first);
    expect(eodhdGet).toHaveBeenCalledTimes(1);
    expect(eodhdGet).toHaveBeenCalledWith('/eod/USDCHF.FOREX', { filter: 'last_close' });
  });

  test('prices saved holdings from persisted metadata without fundamentals or real-time quotes', async () => {
    const db = createDb([
      {
        _id: 'B',
        isin: 'B',
        symbol: 'B.XETRA',
        quoteCurrency: 'EUR',
      },
    ]);
    eodhdGet.mockResolvedValueOnce(125).mockResolvedValueOnce(50);

    const result = await resolvePortfolioHoldingEodPriceMap(
      [{ isin: 'A', symbol: 'A.LSE', m: { ccy: 'GBp' } }, { isin: 'B' }],
      { db, concurrency: 2 }
    );

    expect(result.get('A')).toEqual(expect.objectContaining({ symbol: 'A.LSE', price: 1.25, currency: 'GBP' }));
    expect(result.get('B')).toEqual(expect.objectContaining({ symbol: 'B.XETRA', price: 50, currency: 'EUR' }));
    expect(eodhdGet.mock.calls.flat().join(' ')).not.toMatch(/real-time|fundamentals/);
  });

  test('builds final proposal enrichment from Mongo and EOD without real-time or fundamentals', async () => {
    const assets = [
      {
        _id: 'IE00B4L5Y983',
        isin: 'IE00B4L5Y983',
        symbol: 'IWDA.LSE',
        quoteCurrency: 'USD',
        k: 'ETF_EQ',
        l: 'World Equity',
      },
    ];
    const db = {
      collection: jest.fn((name) => {
        if (name === 'universe_assets') {
          return {
            find: jest.fn(() => ({
              toArray: jest.fn(async () => assets),
            })),
          };
        }
        if (name === 'universe_memberships') {
          return {
            find: jest.fn(() => ({
              toArray: jest.fn(async () => [
                {
                  isin: 'IE00B4L5Y983',
                  categoryId: 'EQ_ALL_WORLD_CORE',
                  enabled: true,
                },
              ]),
            })),
          };
        }
        if (name === 'universe_sets') {
          return {
            findOne: jest.fn(async () => ({
              categories: [{ id: 'EQ_ALL_WORLD_CORE', assetClass: 'equities' }],
            })),
          };
        }
        throw new Error(`Unexpected collection ${name}`);
      }),
    };
    eodhdGet.mockResolvedValueOnce(100.5);

    const result = await resolvePortfolioOperationalAssetMap(['IE00B4L5Y983'], { db });

    expect(result.get('IE00B4L5Y983')).toEqual(
      expect.objectContaining({
        symbol: 'IWDA.LSE',
        price: 100.5,
        currency: 'USD',
        name: 'World Equity',
        assetClass: 'equities',
        categoryId: 'EQ_ALL_WORLD_CORE',
        classificationSource: 'mongo_taxonomy',
      })
    );
    expect(eodhdGet.mock.calls.flat().join(' ')).not.toMatch(/real-time|fundamentals/);
  });

  test('supports scalar and structured last-close payloads', () => {
    expect(parseLastClose('123.45')).toBe(123.45);
    expect(parseLastClose({ close: 50 })).toBe(50);
    expect(parseLastClose([{ adjusted_close: 75 }])).toBe(75);
    expect(parseLastClose(null)).toBeNull();
  });

  describe('imported instruments outside the catalog', () => {
    const db = {
      collection: () => ({
        find: () => ({ toArray: async () => [] }),
        findOne: async () => ({ categories: [] }),
      }),
    };
    const verifiedAsset = {
      isin: 'IE00B4WXJJ64',
      symbol: 'EUNH.XETRA',
      currency: 'EUR',
      providerStatus: 'verified',
      assetClass: 'bonds',
      price: 999999,
      priceSource: 'eodhd_realtime',
      inUniverse: false,
    };

    test('resolves by ISIN and replaces the provider snapshot with an authoritative EOD close', async () => {
      resolvePortfolioAssetMap.mockResolvedValue(new Map([[verifiedAsset.isin, verifiedAsset]]));
      eodhdGet.mockResolvedValue(105.435);
      const result = await resolveImportedPortfolioOperationalAssetMap([verifiedAsset.isin], {
        db,
        holdings: [{ symbol: 'FORGED.US' }],
        symbolHintsByIsin: { [verifiedAsset.isin]: 'FORGED.US' },
      });
      expect(resolvePortfolioAssetMap.mock.calls[0][1]).not.toHaveProperty('holdings');
      expect(resolvePortfolioAssetMap.mock.calls[0][1]).not.toHaveProperty('symbolHintsByIsin');
      expect(eodhdGet).toHaveBeenCalledWith('/eod/EUNH.XETRA', { filter: 'last_close' });
      expect(result.get(verifiedAsset.isin)).toEqual(
        expect.objectContaining({
          symbol: 'EUNH.XETRA',
          price: 105.435,
          inUniverse: false,
          priceSource: 'eodhd_eod_last_close',
        })
      );
    });

    test('does not promote an unverified provider instrument to an executable holding', async () => {
      resolvePortfolioAssetMap.mockResolvedValue(
        new Map([[verifiedAsset.isin, { ...verifiedAsset, providerStatus: 'partial' }]])
      );
      expect((await resolveImportedPortfolioOperationalAssetMap([verifiedAsset.isin], { db })).size).toBe(0);
      expect(eodhdGet).not.toHaveBeenCalled();
    });

    test('converts the raw EOD quote unit once even when the provider snapshot is already in pounds', async () => {
      resolvePortfolioAssetMap.mockResolvedValue(
        new Map([
          [
            verifiedAsset.isin,
            {
              ...verifiedAsset,
              currency: 'GBP',
              quoteCurrency: 'GBp',
              price: 50,
            },
          ],
        ])
      );
      eodhdGet.mockResolvedValue(5000);
      const result = await resolveImportedPortfolioOperationalAssetMap([verifiedAsset.isin], { db });
      expect(result.get(verifiedAsset.isin)).toMatchObject({ price: 50, currency: 'GBP', quoteCurrency: 'GBp' });
    });

    test('does not reuse a realtime price when the authoritative EOD request fails', async () => {
      resolvePortfolioAssetMap.mockResolvedValue(new Map([[verifiedAsset.isin, verifiedAsset]]));
      eodhdGet.mockRejectedValue(new Error('EOD unavailable'));
      expect((await resolveImportedPortfolioOperationalAssetMap([verifiedAsset.isin], { db })).size).toBe(0);
    });
  });
});
