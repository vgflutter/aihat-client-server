const {
  EODHD_CACHE_COLLECTION,
  EODHD_CACHE_TTLS_MS,
  buildEodhdCacheKey,
  configureEodhdCache,
  eodhdGet,
  getEodhdCachePolicy,
  resetEodhdCacheForTests,
} = require('./eodhdClient');

function createCacheDb(initialRows = []) {
  const rows = new Map(initialRows.map((row) => [row.cacheKey, { ...row }]));
  const findOne = jest.fn(async (filter) => {
    const row = rows.get(filter.cacheKey);
    if (!row) return null;
    if (!(row.expiresAt instanceof Date) || row.expiresAt <= filter.expiresAt.$gt) return null;
    return { ...row };
  });
  const updateOne = jest.fn(async (filter, update) => {
    rows.set(filter.cacheKey, { ...(rows.get(filter.cacheKey) || {}), ...update.$set });
    return { matchedCount: rows.has(filter.cacheKey) ? 1 : 0 };
  });
  const collection = jest.fn((name) => {
    expect(name).toBe(EODHD_CACHE_COLLECTION);
    return { findOne, updateOne };
  });
  return { db: { collection }, rows, findOne, updateOne };
}

function providerResponse(payload) {
  return {
    ok: true,
    status: 200,
    json: jest.fn(async () => payload),
  };
}

describe('EODHD persistent read-through cache', () => {
  const originalToken = process.env.EODHD_API_TOKEN;
  const OriginalAbortController = global.AbortController;

  beforeEach(() => {
    process.env.EODHD_API_TOKEN = 'test-token';
    global.AbortController = class AbortController {
      constructor() {
        this.signal = {};
        this.aborted = false;
      }

      abort() {
        this.aborted = true;
      }
    };
    global.fetch = jest.fn();
    resetEodhdCacheForTests();
  });

  afterEach(() => {
    resetEodhdCacheForTests();
    jest.restoreAllMocks();
    if (OriginalAbortController === undefined) delete global.AbortController;
    else global.AbortController = OriginalAbortController;
    if (originalToken === undefined) delete process.env.EODHD_API_TOKEN;
    else process.env.EODHD_API_TOKEN = originalToken;
  });

  test('uses stable cache keys independent from parameter order', () => {
    expect(buildEodhdCacheKey('/eod/IWDA.LSE', { to: '2026-07-23', from: '2026-01-01' })).toBe(
      buildEodhdCacheKey('/eod/IWDA.LSE', { from: '2026-01-01', to: '2026-07-23' })
    );
  });

  test('assigns explicit TTLs to every runtime EODHD data family', () => {
    expect(getEodhdCachePolicy('/real-time/IWDA.LSE')).toEqual({
      kind: 'real_time',
      ttlMs: EODHD_CACHE_TTLS_MS.realTime,
    });
    expect(getEodhdCachePolicy('/eod/IWDA.LSE')).toEqual({
      kind: 'history',
      ttlMs: EODHD_CACHE_TTLS_MS.history,
    });
    expect(getEodhdCachePolicy('/eod/IWDA.LSE', { filter: 'last_close' })).toEqual({
      kind: 'last_close',
      ttlMs: EODHD_CACHE_TTLS_MS.lastClose,
    });
    expect(getEodhdCachePolicy('/v1.1/fundamentals/IWDA.LSE')).toEqual({
      kind: 'fundamentals',
      ttlMs: EODHD_CACHE_TTLS_MS.fundamentals,
    });
    expect(getEodhdCachePolicy('/id-mapping')).toEqual({
      kind: 'mapping',
      ttlMs: EODHD_CACHE_TTLS_MS.mapping,
    });
    expect(getEodhdCachePolicy('/rates/reference-rates')).toEqual({
      kind: 'rates',
      ttlMs: EODHD_CACHE_TTLS_MS.rates,
    });
  });

  test('stores a provider miss and reuses the fresh Mongo value', async () => {
    const cache = createCacheDb();
    configureEodhdCache(cache.db);
    global.fetch.mockResolvedValue(providerResponse({ close: 123.45 }));

    await expect(eodhdGet('/real-time/IWDA.LSE')).resolves.toEqual({ close: 123.45 });
    await expect(eodhdGet('/real-time/IWDA.LSE')).resolves.toEqual({ close: 123.45 });

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(cache.updateOne).toHaveBeenCalledTimes(1);
    expect(cache.findOne).toHaveBeenCalledTimes(2);
  });

  test('refreshes an expired Mongo value', async () => {
    const cacheKey = buildEodhdCacheKey('/real-time/IWDA.LSE');
    const cache = createCacheDb([
      {
        provider: 'eodhd',
        cacheKey,
        payloadJson: JSON.stringify({ close: 100 }),
        expiresAt: new Date(Date.now() - 1),
      },
    ]);
    configureEodhdCache(cache.db);
    global.fetch.mockResolvedValue(providerResponse({ close: 125 }));

    await expect(eodhdGet('/real-time/IWDA.LSE')).resolves.toEqual({ close: 125 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse(cache.rows.get(cacheKey).payloadJson)).toEqual({ close: 125 });
  });

  test('deduplicates concurrent requests for the same provider key', async () => {
    const cache = createCacheDb();
    configureEodhdCache(cache.db);
    global.fetch.mockResolvedValue(providerResponse({ close: 130 }));

    const [first, second, third] = await Promise.all([
      eodhdGet('/real-time/IWDA.LSE'),
      eodhdGet('/real-time/IWDA.LSE'),
      eodhdGet('/real-time/IWDA.LSE'),
    ]);

    expect(first).toEqual({ close: 130 });
    expect(second).toEqual(first);
    expect(third).toEqual(first);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  test('keeps EODHD operational when Mongo cache reads and writes fail', async () => {
    configureEodhdCache({
      collection: jest.fn(() => ({
        findOne: jest.fn(async () => {
          throw new Error('cache read failed');
        }),
        updateOne: jest.fn(async () => {
          throw new Error('cache write failed');
        }),
      })),
    });
    global.fetch.mockResolvedValue(providerResponse({ close: 140 }));

    await expect(eodhdGet('/real-time/IWDA.LSE')).resolves.toEqual({ close: 140 });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});
