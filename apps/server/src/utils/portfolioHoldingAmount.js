/**
 * Reads saved base-currency amounts in their historical precedence order.
 * Missing values allow a fallback; an explicit zero remains authoritative.
 */
function readPortfolioHoldingAmountBase(holding) {
  const candidates = [holding?.amountBase, holding?.amount, holding?.calc?.targetBase];
  for (const candidate of candidates) {
    if (candidate == null || (typeof candidate === 'string' && !candidate.trim())) continue;
    const amount = Number(candidate);
    if (Number.isFinite(amount) && amount >= 0) return amount;
  }
  return null;
}

module.exports = { readPortfolioHoldingAmountBase };
