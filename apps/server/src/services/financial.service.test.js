jest.mock('../config/logger', () => ({ error: jest.fn() }));
jest.mock('../utils/eodhdClient', () => ({ eodhdGet: jest.fn() }));

const logger = require('../config/logger');
const { eodhdGet } = require('../utils/eodhdClient');
const FinancialDataService = require('./financial.service');

function referencePayload() {
  return {
    data: [
      { date: '2026-07-17', code: 'SOFR', currency: 'USD', rate_type: 'overnight', rate: 3.61, source: 'NY_FED' },
      { date: '2026-07-18', code: 'SOFR', currency: 'USD', rate_type: 'overnight', rate: 3.63, source: 'NY_FED' },
      { date: '2026-07-17', code: 'ESTR', currency: 'EUR', rate_type: 'overnight', rate: 1.92, source: 'ECB' },
      { date: '2026-07-16', code: 'SONIA', currency: 'GBP', rate_type: 'overnight', rate: 3.85, source: 'BOE' },
      { date: '2026-07-18', code: 'INVALID', currency: 'CHF', rate: null },
    ],
  };
}

function policyPayload() {
  return {
    data: [
      { date: '2026-07-20', code: 'ECB_DFR', country: 'EU', central_bank: 'ECB', rate: 2, source: 'ECB' },
      {
        date: '2026-07-20',
        code: 'FED_TARGET_UPPER',
        country: 'US',
        central_bank: 'FED',
        rate: 3.75,
        source: 'FRED',
      },
      { date: '2026-07-17', code: 'BOE_BANK_RATE', country: 'GB', central_bank: 'BOE', rate: 3.5, source: 'BOE' },
    ],
  };
}

describe('FinancialDataService EODHD interest rates', () => {
  const originalToken = process.env.EODHD_API_TOKEN;

  beforeEach(() => {
    process.env.EODHD_API_TOKEN = 'test-token';
    FinancialDataService.instance = null;
    eodhdGet.mockReset();
    logger.error.mockReset();
  });

  afterAll(() => {
    if (originalToken === undefined) delete process.env.EODHD_API_TOKEN;
    else process.env.EODHD_API_TOKEN = originalToken;
  });

  test('fails fast with a controlled code when EODHD is not configured', () => {
    delete process.env.EODHD_API_TOKEN;

    expect(() => FinancialDataService.getInstance()).toThrow(expect.objectContaining({ code: 'EODHD_TOKEN_MISSING' }));
    expect(eodhdGet).not.toHaveBeenCalled();
  });

  test('loads reference and policy rates and keeps only the latest valid row for every code', async () => {
    eodhdGet.mockResolvedValueOnce(referencePayload()).mockResolvedValueOnce(policyPayload());

    const result = await FinancialDataService.getInstance().getInterestRates();

    expect(eodhdGet.mock.calls).toEqual([
      ['/rates/reference-rates', { 'page[limit]': 100 }],
      ['/rates/policy-rates', { 'page[limit]': 100 }],
    ]);
    expect(result).toEqual({
      provider: 'eodhd',
      asOf: '2026-07-20',
      coverage: {
        referenceCurrencies: ['EUR', 'GBP', 'USD'],
        policyCountries: ['EU', 'GB', 'US'],
      },
      referenceRates: [
        { code: 'ESTR', currency: 'EUR', rateType: 'overnight', rate: 1.92, date: '2026-07-17', source: 'ECB' },
        { code: 'SOFR', currency: 'USD', rateType: 'overnight', rate: 3.63, date: '2026-07-18', source: 'NY_FED' },
        { code: 'SONIA', currency: 'GBP', rateType: 'overnight', rate: 3.85, date: '2026-07-16', source: 'BOE' },
      ],
      policyRates: [
        { code: 'BOE_BANK_RATE', country: 'GB', centralBank: 'BOE', rate: 3.5, date: '2026-07-17', source: 'BOE' },
        { code: 'ECB_DFR', country: 'EU', centralBank: 'ECB', rate: 2, date: '2026-07-20', source: 'ECB' },
        {
          code: 'FED_TARGET_UPPER',
          country: 'US',
          centralBank: 'FED',
          rate: 3.75,
          date: '2026-07-20',
          source: 'FRED',
        },
      ],
    });
  });

  test('returns null when either required EODHD rate family is empty', async () => {
    eodhdGet.mockResolvedValueOnce(referencePayload()).mockResolvedValueOnce({ data: [] });

    await expect(FinancialDataService.getInstance().getInterestRates()).resolves.toBeNull();
  });

  test('returns null and logs sanitized metadata when EODHD is unavailable', async () => {
    const error = Object.assign(new Error('request failed with secret payload'), {
      code: 'EODHD_HTTP_ERROR',
      status: 503,
    });
    eodhdGet.mockRejectedValue(error);

    await expect(FinancialDataService.getInstance().getInterestRates()).resolves.toBeNull();
    expect(logger.error).toHaveBeenCalledWith('EODHD interest rates unavailable: %j', {
      provider: 'eodhd',
      status: 503,
      errorCode: 'EODHD_HTTP_ERROR',
      errorType: 'Error',
    });
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret payload');
  });
});
