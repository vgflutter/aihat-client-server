import type { PortfolioExecution, PortfolioHolding } from "@/types/portfolio";

function nonNegative(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? value
    : null;
}

/** Balance display rounding, without changing the underlying allocation. */
export function roundDisplayWeights(weights: number[]): number[] {
  const total = weights.reduce((sum, value) => sum + value, 0);
  if (!weights.length || !(total > 0) || weights.some((value) => nonNegative(value) === null)) return [];
  const units = weights.map((value) => (value / total) * 10000);
  const rounded = units.map((value) => Math.floor(value));
  const remainder = 10000 - rounded.reduce((sum, value) => sum + value, 0);
  const order = units.map((value, index) => ({ index, fraction: value - rounded[index] }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (let index = 0; index < remainder; index += 1) rounded[order[index].index] += 1;
  return rounded.map((value) => value / 100);
}

export function formatDisplayWeight(value: number | null | undefined, locale: "it" | "en") {
  if (nonNegative(value) === null) return "—";
  return `${value!.toLocaleString(locale === "it" ? "it-IT" : "en-GB", {
    maximumFractionDigits: 2,
  })}%`;
}

export function portfolioDisplayAllocation(
  holdings: PortfolioHolding[],
  execution: PortfolioExecution | null,
  referenceAmount: number | undefined,
) {
  const byIsin = new Map(execution?.holdings?.map((row) => [String(row.isin ?? "").trim().toUpperCase(), row]) ?? []);
  const rawAmounts = holdings.map((holding) => {
    const executed = byIsin.get(String(holding.isin ?? "").trim().toUpperCase())?.investedAmountBase;
    return typeof executed === "number" ? executed
      : typeof holding.amountBase === "number" ? holding.amountBase
      : typeof holding.amount === "number" ? holding.amount : null;
  });
  const amounts = rawAmounts.map(nonNegative);
  const capital = (execution?.complete ? nonNegative(execution.capitalBase) : null) ?? nonNegative(referenceAmount);
  const unavailable = {
    amounts, weights: holdings.map(() => null) as Array<number | null>,
    residualAmount: null as number | null, residualWeight: null as number | null,
    totalWeight: null as number | null, capital, basis: "unavailable" as "amounts" | "weights" | "unavailable",
  };
  if (!holdings.length || rawAmounts.some((amount) => amount !== null && nonNegative(amount) === null)) return unavailable;

  if (capital !== null && capital > 0 && amounts.every((value) => value !== null)) {
    // Use cents, just as the displayed amounts do. A genuine budget mismatch
    // must not be concealed by normalizing invested positions back to 100%.
    const capitalCents = Math.round(capital * 100);
    const amountCents = (amounts as number[]).map((value) => Math.round(value * 100));
    const investedCents = amountCents.reduce((sum, value) => sum + value, 0);
    if (capitalCents <= 0 || investedCents > capitalCents) return unavailable;
    const residualCents = capitalCents - investedCents;
    const rounded = roundDisplayWeights([...amountCents, residualCents]);
    return {
      ...unavailable, weights: rounded.slice(0, holdings.length),
      residualAmount: residualCents / 100, residualWeight: rounded[holdings.length],
      totalWeight: 100, capital: capitalCents / 100, basis: "amounts" as const,
    };
  }

  // Old records can have allocation weights without complete monetary data.
  // Only tolerate ordinary rounding of a complete 100% allocation.
  const weights = holdings.map((holding) => nonNegative(holding.weight));
  if (weights.some((weight) => weight === null)) return unavailable;
  const numericWeights = weights as number[];
  const total = numericWeights.reduce((sum, value) => sum + value, 0);
  if (Math.abs(total - 100) > 0.5) return unavailable;
  return {
    ...unavailable, weights: roundDisplayWeights(numericWeights),
    residualWeight: 0, totalWeight: 100, basis: "weights" as const,
  };
}
