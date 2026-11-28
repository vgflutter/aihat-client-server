jest.mock('./eodhdClient', () => ({ eodhdGet: jest.fn() }));

const { eodhdGet } = require('./eodhdClient');
const { computeWalletSnapshot, fxRateToBase, getFxRate, normalizeWeightVector } = require('./walletPerformance');

describe('wallet performance EODHD FX quote', () => {
  beforeEach(() => eodhdGet.mockReset());

  test('returns one without calling the provider for the same currency', async () => {
    await expect(fxRateToBase('EUR', 'EUR')).resolves.toBe(1);
    expect(eodhdGet).not.toHaveBeenCalled();
  });

  test('normalizes a mixed percentage vector without inflating a 0.65% cash row', () => {
    const weights = normalizeWeightVector([99.35, 0.65]);
    expect(weights[0]).toBeCloseTo(0.9935, 8);
    expect(weights[1]).toBeCloseTo(0.0065, 8);
  });

  test('excludes reconstructed bank bookkeeping from performance', async () => {
    const result = await computeWalletSnapshot({
      doc: {
        portfolioInput: { amount: 1000, baseCurrency: 'EUR' },
        result: {
          holdings: [
            {
              weight: 100,
              symbol: 'FUND.EUFUND',
              qty: 1000,
              m: { px: 1, ccy: 'EUR', ex: 'BANK_DOCUMENT', asOf: '2026-07-29' },
              calc: { targetBase: 1000 },
            },
          ],
        },
      },
      now: new Date('2026-07-31T00:00:00.000Z'),
      symbolToSnapshot: async () => ({ px: 78.96, ccy: 'EUR' }),
      fxRateToBase: async () => 1,
    });

    expect(result.wallet).toEqual(expect.objectContaining({ thenBase: 0, nowBase: 0, coverageWeight: 0 }));
    expect(result.wallet.retPctBase).toBeNull();
  });

  test('uses the direct real-time FOREX pair', async () => {
    eodhdGet.mockResolvedValue({ close: 0.81 });

    await expect(fxRateToBase('USD', 'CHF')).resolves.toBe(0.81);
    expect(eodhdGet).toHaveBeenCalledWith('/real-time/USDCHF.FOREX');
  });

  test('uses and inverts the reverse pair when the direct pair is unavailable', async () => {
    eodhdGet.mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce({ close: 1.25 });

    await expect(fxRateToBase('USD', 'CHF')).resolves.toBe(0.8);
    expect(eodhdGet.mock.calls).toEqual([['/real-time/USDCHF.FOREX'], ['/real-time/CHFUSD.FOREX']]);
  });

  test('returns null when neither direction is available', async () => {
    eodhdGet.mockRejectedValue(new Error('unavailable'));

    await expect(fxRateToBase('USD', 'CHF')).resolves.toBeNull();
    expect(eodhdGet).toHaveBeenCalledTimes(2);
  });

  test('returns the existing getFxRate shape using the direct EODHD pair', async () => {
    eodhdGet.mockResolvedValue({ close: 0.81, timestamp: 1720000000 });

    await expect(getFxRate('USD', 'CHF', {})).resolves.toEqual({
      pair: 'USD_CHF',
      rate: 0.81,
      asOf: '2024-07-03T09:46:40.000Z',
    });
    expect(eodhdGet).toHaveBeenCalledWith('/real-time/USDCHF.FOREX');
  });

  test('inverts the reverse EODHD pair when the direct pair has no usable quote', async () => {
    eodhdGet.mockResolvedValueOnce({ close: null }).mockResolvedValueOnce({ close: 1.25, timestamp: 1720000000 });

    await expect(getFxRate('USD', 'CHF', {})).resolves.toEqual({
      pair: 'USD_CHF',
      rate: 0.8,
      asOf: '2024-07-03T09:46:40.000Z',
    });
    expect(eodhdGet.mock.calls).toEqual([['/real-time/USDCHF.FOREX'], ['/real-time/CHFUSD.FOREX']]);
  });

  test('reuses the existing FX cache without another EODHD call', async () => {
    const cache = {
      USD_CHF: { pair: 'USD_CHF', rate: 0.82, asOf: '2026-07-21T00:00:00.000Z' },
    };

    await expect(getFxRate('USD', 'CHF', cache)).resolves.toBe(cache.USD_CHF);
    expect(eodhdGet).not.toHaveBeenCalled();
  });

  test('keeps same-currency conversion provider-free', async () => {
    await expect(getFxRate('EUR', 'EUR', {})).resolves.toEqual({
      pair: 'EUR_EUR',
      rate: 1,
      asOf: null,
    });
    expect(eodhdGet).not.toHaveBeenCalled();
  });

  test('throws the existing controlled error when neither EODHD direction has a usable quote', async () => {
    eodhdGet.mockResolvedValue({ close: null });

    await expect(getFxRate('USD', 'CHF', {})).rejects.toThrow('FX not available for USD_CHF (nor CHF_USD)');
    expect(eodhdGet.mock.calls).toEqual([['/real-time/USDCHF.FOREX'], ['/real-time/CHFUSD.FOREX']]);
  });
});
