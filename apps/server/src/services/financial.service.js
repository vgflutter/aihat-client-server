require('dotenv').config();

const logger = require('../config/logger');
const { eodhdGet } = require('../utils/eodhdClient');

function latestRowsByCode(payload, mapRow) {
  const latestByCode = new Map();
  const rows = Array.isArray(payload?.data) ? payload.data : [];

  rows.forEach((row) => {
    const code = typeof row?.code === 'string' ? row.code.trim() : '';
    const date = typeof row?.date === 'string' ? row.date.trim() : '';
    const rawRate = row?.rate;
    let rate = Number.NaN;
    if (typeof rawRate === 'number') rate = rawRate;
    if (typeof rawRate === 'string' && rawRate.trim()) rate = Number(rawRate);
    if (!code || !date || !Number.isFinite(rate)) return;

    const current = latestByCode.get(code);
    if (!current || date > current.date) {
      latestByCode.set(code, mapRow(row, { code, date, rate }));
    }
  });

  return [...latestByCode.values()].sort((left, right) => left.code.localeCompare(right.code));
}

function latestRateDate(referenceRates, policyRates) {
  return [...referenceRates, ...policyRates].reduce(
    (latest, row) => (!latest || row.date > latest ? row.date : latest),
    null
  );
}

function normalizeInterestRates(referencePayload, policyPayload) {
  const referenceRates = latestRowsByCode(referencePayload, (row, normalized) => ({
    code: normalized.code,
    currency: typeof row.currency === 'string' ? row.currency : null,
    rateType: typeof row.rate_type === 'string' ? row.rate_type : null,
    rate: normalized.rate,
    date: normalized.date,
    source: typeof row.source === 'string' ? row.source : null,
  }));
  const policyRates = latestRowsByCode(policyPayload, (row, normalized) => ({
    code: normalized.code,
    country: typeof row.country === 'string' ? row.country : null,
    centralBank: typeof row.central_bank === 'string' ? row.central_bank : null,
    rate: normalized.rate,
    date: normalized.date,
    source: typeof row.source === 'string' ? row.source : null,
  }));

  if (!referenceRates.length || !policyRates.length) return null;

  return {
    provider: 'eodhd',
    asOf: latestRateDate(referenceRates, policyRates),
    coverage: {
      referenceCurrencies: [...new Set(referenceRates.map((row) => row.currency).filter(Boolean))].sort(),
      policyCountries: [...new Set(policyRates.map((row) => row.country).filter(Boolean))].sort(),
    },
    referenceRates,
    policyRates,
  };
}

class FinancialDataService {
  constructor() {
    if (FinancialDataService.instance) return FinancialDataService.instance;

    if (!process.env.EODHD_API_TOKEN) {
      const error = new Error('EODHD_API_TOKEN is not configured');
      error.code = 'EODHD_TOKEN_MISSING';
      throw error;
    }

    this.ratePageLimit = 100;
    FinancialDataService.instance = this;
    return this;
  }

  async getInterestRates() {
    try {
      const [referencePayload, policyPayload] = await Promise.all([
        eodhdGet('/rates/reference-rates', { 'page[limit]': this.ratePageLimit }),
        eodhdGet('/rates/policy-rates', { 'page[limit]': this.ratePageLimit }),
      ]);

      return normalizeInterestRates(referencePayload, policyPayload);
    } catch (error) {
      logger.error('EODHD interest rates unavailable: %j', {
        provider: 'eodhd',
        status: error?.status || null,
        errorCode: error?.code || 'EODHD_INTEREST_RATES_FAILED',
        errorType: error?.name || 'Error',
      });
      return null;
    }
  }

  static getInstance() {
    if (!FinancialDataService.instance) {
      FinancialDataService.instance = new FinancialDataService();
    }
    return FinancialDataService.instance;
  }
}

module.exports = FinancialDataService;
