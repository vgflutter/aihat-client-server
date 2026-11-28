function parsePositiveNumber(value, { allowZero = false } = {}) {
  const parsed = Number(typeof value === 'string' ? value.replace(/[,%]/g, '').trim() : value);
  if (!Number.isFinite(parsed)) return null;
  if (allowZero ? parsed < 0 : parsed <= 0) return null;
  return parsed;
}

/**
 * EODHD espone Ongoing_Charge gia' in punti percentuali:
 * "0.2000" significa 0,20%, non 20%.
 *
 * NetExpenseRatio e' invece una frazione decimale. Lo usiamo soltanto
 * quando Ongoing_Charge non e' disponibile.
 */
function normalizeAnnualFundCostPct(etfData = {}) {
  const ongoingChargePct = parsePositiveNumber(etfData?.Ongoing_Charge);
  if (ongoingChargePct != null) return ongoingChargePct;

  const netExpenseRatio = parsePositiveNumber(etfData?.NetExpenseRatio);
  if (netExpenseRatio != null) return netExpenseRatio * 100;

  return null;
}

function normalizeEodhdFundMetrics(etfData) {
  if (!etfData || typeof etfData !== 'object' || Array.isArray(etfData)) return null;

  const annualCostPct = normalizeAnnualFundCostPct(etfData);
  if (annualCostPct == null) return null;

  return {
    annualCostPct,
  };
}

module.exports = {
  normalizeAnnualFundCostPct,
  normalizeEodhdFundMetrics,
  parsePositiveNumber,
};
