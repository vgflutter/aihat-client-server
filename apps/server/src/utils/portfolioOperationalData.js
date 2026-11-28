const OPERATIONAL_HOLDING_FIELDS = new Set([
  'symbol',
  'ticker',
  'price',
  'providerPrice',
  'priceCcy',
  'm',
  'calc',
  'marketData',
  'verification',
  'qty',
  'minimumWholeShareAmount',
  'wholeShareEligible',
]);

/**
 * Require fresh operational data at import/apply without changing the allocation
 * or document classification. In particular, direct edits retain amountBase.
 */
function stripPortfolioOperationalData(proposal) {
  return {
    ...proposal,
    holdings: Array.isArray(proposal.holdings)
      ? proposal.holdings.map((holding) => {
          if (!holding || typeof holding !== 'object' || Array.isArray(holding)) return holding;
          return Object.fromEntries(Object.entries(holding).filter(([key]) => !OPERATIONAL_HOLDING_FIELDS.has(key)));
        })
      : proposal.holdings,
  };
}

module.exports = { stripPortfolioOperationalData };
