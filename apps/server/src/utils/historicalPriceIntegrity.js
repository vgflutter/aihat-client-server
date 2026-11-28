// A near-100x jump can be a quote-unit change or a real extreme event. Do not
// rescale it heuristically: callers exclude the ambiguous measurement window.
function isAmbiguousQuoteUnitRatio(ratio) {
  return Number.isFinite(ratio) && ((ratio >= 80 && ratio <= 125) || (ratio >= 1 / 125 && ratio <= 1 / 80));
}

function createHistoricalPriceError(code, message, details = {}) {
  const error = new Error(message);
  error.code = code;
  error.details = details;
  return error;
}

// Callers supply the actual measurement window, in ascending date order and
// before downsampling. The current quote unit cannot certify a mixed history.
function assertHistoricalPriceWindow(bars, symbol) {
  if (new Set(bars.map((bar) => bar.priceField)).size > 1) {
    throw createHistoricalPriceError(
      'PORTFOLIO_HISTORY_INCONSISTENT_PRICE_BASIS',
      `Adjusted and unadjusted historical prices cannot be mixed for ${symbol}.`,
      { symbol }
    );
  }
  for (let index = 1; index < bars.length; index += 1) {
    const ratio = bars[index].close / bars[index - 1].close;
    if (isAmbiguousQuoteUnitRatio(ratio)) {
      const date = bars[index].date || new Date(bars[index].time * 1000).toISOString().slice(0, 10);
      throw createHistoricalPriceError(
        'PORTFOLIO_HISTORY_INCOHERENT_PRICE_UNITS',
        `Historical price series contains an ambiguous near-100x discontinuity for ${symbol}.`,
        { symbol, date, priceRatio: ratio }
      );
    }
  }
}

module.exports = { isAmbiguousQuoteUnitRatio, createHistoricalPriceError, assertHistoricalPriceWindow };
