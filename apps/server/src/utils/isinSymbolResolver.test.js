const logger = require('../config/logger');
const { buildSymbolHintsByIsin, isinListToSymbolMap } = require('./isinSymbolResolver');

function mockDb(rows) {
  const toArray = jest.fn().mockResolvedValue(rows);
  const find = jest.fn(() => ({ toArray }));
  const collection = jest.fn(() => ({ find }));
  return { db: { collection }, collection, find, toArray };
}

describe('isinSymbolResolver', () => {
  const originalToken = process.env.EODHD_API_TOKEN;
  const OriginalAbortController = global.AbortController;

  beforeEach(() => {
    process.env.EODHD_API_TOKEN = 'test-token';
    global.fetch = jest.fn();
    global.AbortController = class AbortController {
      constructor() {
        this.signal = {};
      }

      abort() {
        this.signal.aborted = true;
      }
    };
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    global.AbortController = OriginalAbortController;
    if (originalToken === undefined) delete process.env.EODHD_API_TOKEN;
    else process.env.EODHD_API_TOKEN = originalToken;
  });

  test('uses a symbol already saved on the holding without database or provider calls', async () => {
    const mongo = mockDb([]);
    const hints = buildSymbolHintsByIsin([{ isin: 'US0378331005', symbol: 'AAPL.US', priceCcy: 'USD', k: 'STOCK' }]);

    const result = await isinListToSymbolMap(['US0378331005'], {
      db: mongo.db,
      symbolHintsByIsin: hints,
    });

    expect(result).toEqual({ US0378331005: 'AAPL.US' });
    expect(mongo.collection).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('uses universe_assets before EODHD', async () => {
    const mongo = mockDb([
      { _id: 'IE00B4L5Y983', isin: 'IE00B4L5Y983', symbol: 'IWDA.LSE', quoteCurrency: 'USD', k: 'ETF_EQ' },
    ]);

    const result = await isinListToSymbolMap(['IE00B4L5Y983'], { db: mongo.db });

    expect(result).toEqual({ IE00B4L5Y983: 'IWDA.LSE' });
    expect(mongo.collection).toHaveBeenCalledWith('universe_assets');
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('resolves a genuinely external fund with EODHD and prefers an exact European listing', async () => {
    const mongo = mockDb([]);
    global.fetch
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [
            { symbol: 'TEST.US', isin: 'IE0000000001' },
            { symbol: 'TEST.LSE', isin: 'IE0000000001' },
          ],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ PrimaryTicker: 'TEST.US', ISIN: 'IE0000000001', CurrencyCode: 'USD', Type: 'ETF' }),
      });

    const hints = buildSymbolHintsByIsin([{ isin: 'IE0000000001', currency: 'GBP', k: 'ETF_EQ' }]);
    const result = await isinListToSymbolMap(['IE0000000001'], {
      db: mongo.db,
      symbolHintsByIsin: hints,
    });

    expect(result.IE0000000001).toBe('TEST.LSE');
    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(String(global.fetch.mock.calls[0][0])).toContain('/id-mapping?');
    expect(global.fetch.mock.calls.some(([url]) => String(url).includes('/search/'))).toBe(false);
    expect(global.fetch.mock.calls.every(([url]) => String(url).startsWith('https://eodhd.com/api/'))).toBe(true);
  });

  test('does not ask EODHD for alternatives when Mongo already has a symbol', async () => {
    const mongo = mockDb([{ isin: 'IE0000000002', symbol: 'LOCAL.LSE', quoteCurrency: 'GBP', k: 'ETF_EQ' }]);

    const localOnly = await isinListToSymbolMap(['IE0000000002'], { db: mongo.db });
    expect(localOnly).toEqual({ IE0000000002: 'LOCAL.LSE' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test('logs only sanitized provider metadata when EODHD resolution fails', async () => {
    const mongo = mockDb([]);
    const warning = jest.spyOn(logger, 'warn').mockImplementation(() => {});
    global.fetch.mockRejectedValue(new Error('network failure with secret test-token'));

    const result = await isinListToSymbolMap(['IE0000000003'], { db: mongo.db });

    expect(result).toEqual({ IE0000000003: null });
    expect(warning).toHaveBeenCalledWith('isin_symbol_resolution_failed', {
      provider: 'eodhd',
      status: null,
      errorCode: 'EODHD_SYMBOL_RESOLUTION_FAILED',
      errorType: 'Error',
    });
    expect(JSON.stringify(warning.mock.calls)).not.toContain('test-token');
  });
});
