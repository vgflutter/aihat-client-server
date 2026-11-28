type PositionValuation = {
  base?: string | null;
  thenBase?: number | null;
  nowBase?: number | null;
};

type HistoricalHolding = {
  weight?: number | null;
  return_pct?: number | null;
};

function finite(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

// Match the API's daily UTC history, including when browser and server use
// different timezones. The real portfolio origin remains its saved timestamp.
export function historicalRangeStart(range: string, now = new Date()): Date {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const day = now.getUTCDate();
  if (range === "1W") return new Date(Date.UTC(year, month, day - 7));
  if (range === "1M") return new Date(Date.UTC(year, month - 1, day));
  if (range === "1A") return new Date(Date.UTC(year - 1, month, day));
  if (range === "3A") return new Date(Date.UTC(year - 3, month, day));
  if (range === "5A") return new Date(Date.UTC(year - 5, month, day));
  return new Date(Date.UTC(year, 0, 1));
}

export function positionValues(
  valuation: PositionValuation | null | undefined,
  displayCurrency: string,
) {
  const matchingCurrency = valuation?.base === displayCurrency;
  return {
    investedValue: matchingCurrency && finite(valuation?.thenBase) ? valuation.thenBase : null,
    currentValue: matchingCurrency && finite(valuation?.nowBase) ? valuation.nowBase : null,
  };
}

// Match the historical snapshot/series: original notional × normalized weight ×
// local return. Live position values include FX and must not enter this estimate.
export function historicalPositionResult(
  notional: number | null | undefined,
  holding: HistoricalHolding | null | undefined,
) {
  const returnPct = finite(holding?.return_pct) ? holding.return_pct : null;
  const weight = holding?.weight;
  const gain = finite(notional) && notional >= 0 && finite(weight) && weight >= 0 && weight <= 1 && returnPct !== null
    ? notional * weight * returnPct / 100
    : null;
  return { gain, returnPct };
}
