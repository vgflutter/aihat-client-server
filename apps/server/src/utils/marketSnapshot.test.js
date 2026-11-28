jest.mock('./eodhdClient', () => ({ eodhdGet: jest.fn() }));
jest.mock('../config/logger', () => ({ warn: jest.fn() }));

const { eodhdGet } = require('./eodhdClient');
const logger = require('../config/logger');
const { symbolToSnapshot } = require('./marketSnapshot');

describe('marketSnapshot EODHD', () => {
  beforeEach(() => jest.clearAllMocks());

  test('uses General currency and real-time close', async () => {
    eodhdGet.mockResolvedValueOnce({ CurrencyCode: 'GBP', Exchange: 'LSE' }).mockResolvedValueOnce({ close: 25.5 });

    await expect(symbolToSnapshot('example.lse')).resolves.toEqual({
      px: 25.5,
      ccy: 'GBP',
      ex: 'LSE',
      priceSource: 'eodhd_realtime',
      priceAsOf: null,
    });
    expect(eodhdGet).toHaveBeenCalledTimes(2);
  });

  test('returns null when EODHD cannot provide a valid price', async () => {
    eodhdGet.mockResolvedValueOnce({ CurrencyCode: 'EUR' }).mockResolvedValueOnce({ close: null }).mockResolvedValueOnce([]);

    await expect(symbolToSnapshot('EXAMPLE.XETRA')).resolves.toBeNull();
    expect(eodhdGet).toHaveBeenCalledTimes(3);
  });

  test('uses and logs a recent EOD close when real-time price is unavailable', async () => {
    eodhdGet
      .mockResolvedValueOnce({ CurrencyCode: 'EUR', Exchange: 'XETRA' })
      .mockResolvedValueOnce({ close: 'NA' })
      .mockResolvedValueOnce([
        { date: '2026-08-08', close: 52.9 },
        { date: '2026-08-10', adjusted_close: 53.57 },
      ]);

    await expect(
      symbolToSnapshot('BITC.XETRA', {
        traceId: 'imp-ac-test',
        now: new Date('2026-08-11T12:00:00.000Z'),
      })
    ).resolves.toEqual({
      px: 53.57,
      ccy: 'EUR',
      ex: 'XETRA',
      priceSource: 'eodhd_eod_fallback',
      priceAsOf: '2026-08-10',
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('event=eod_fallback'),
      'imp-ac-test',
      'n/a',
      'BITC.XETRA',
      'realtime_close_unavailable',
      'NA',
      '2026-08-10',
      53.57
    );
  });

  test('rejects an EOD fallback older than the freshness limit', async () => {
    eodhdGet
      .mockResolvedValueOnce({ CurrencyCode: 'EUR', Exchange: 'XETRA' })
      .mockResolvedValueOnce({ close: null })
      .mockResolvedValueOnce([{ date: '2026-08-01', close: 51.2 }]);

    await expect(symbolToSnapshot('BITC.XETRA', { now: new Date('2026-08-11T12:00:00.000Z') })).resolves.toBeNull();
  });
});
