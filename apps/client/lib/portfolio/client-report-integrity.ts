type ReportHolding = {
  weight?: unknown;
  amount?: unknown;
  amountBase?: unknown;
  calc?: {
    targetBase?: unknown;
  } | null;
};

type PerformanceSummary = {
  investedAmount?: unknown;
  currentValue?: unknown;
  pnlPct?: unknown;
  pnlValue?: unknown;
  coverageWeight?: unknown;
  updatedAt?: unknown;
  dataMethod?: {
    mode?: unknown;
    source?: unknown;
    coverage?: unknown;
  } | null;
};

function finiteNumber(value: unknown) {
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function holdingAmount(holding: ReportHolding) {
  return (
    finiteNumber(holding.amountBase) ??
    finiteNumber(holding.amount) ??
    finiteNumber(holding.calc?.targetBase)
  );
}

function normalizedWeightsPct(holdings: ReportHolding[]) {
  const weights = holdings.map((holding) => finiteNumber(holding.weight));
  if (weights.some((weight) => weight == null || weight < 0)) return null;
  const numericWeights = weights as number[];
  const total = numericWeights.reduce((sum, weight) => sum + weight, 0);
  if (!(total > 0)) return null;
  return numericWeights.map((weight) => (weight / total) * 100);
}

export type ReportWeightValidation = {
  valid: boolean;
  issues: Array<{
    index: number;
    reportedWeightPct: number | null;
    amountWeightPct: number | null;
    differencePct: number | null;
    reason: "missing_amount" | "weight_amount_mismatch";
  }>;
};

export function validateReportHoldingWeights(
  holdings: ReportHolding[],
  totalAmount: unknown,
  tolerancePct = 0.02,
): ReportWeightValidation {
  const total = finiteNumber(totalAmount);
  const weights = normalizedWeightsPct(holdings);
  if (!(total != null && total > 0) || !weights || holdings.length === 0) {
    return {
      valid: false,
      issues: [
        {
          index: -1,
          reportedWeightPct: null,
          amountWeightPct: null,
          differencePct: null,
          reason: "missing_amount",
        },
      ],
    };
  }

  const issues: ReportWeightValidation["issues"] = [];
  holdings.forEach((holding, index) => {
    const amount = holdingAmount(holding);
    if (amount == null || amount < 0) {
      issues.push({
        index,
        reportedWeightPct: weights[index] ?? null,
        amountWeightPct: null,
        differencePct: null,
        reason: "missing_amount",
      });
      return;
    }
    const amountWeightPct = (amount / total) * 100;
    const differencePct = Math.abs(weights[index] - amountWeightPct);
    if (differencePct > tolerancePct) {
      issues.push({
        index,
        reportedWeightPct: weights[index],
        amountWeightPct,
        differencePct,
        reason: "weight_amount_mismatch",
      });
    }
  });

  return { valid: issues.length === 0, issues };
}

export function isPerformanceShareable(
  summary: PerformanceSummary | null | undefined,
  { imported = false, minimumCoveragePct = 90 } = {},
) {
  if (!summary || imported) return false;
  const investedAmount = finiteNumber(summary.investedAmount);
  const currentValue = finiteNumber(summary.currentValue);
  const pnlPct = finiteNumber(summary.pnlPct);
  const pnlValue = finiteNumber(summary.pnlValue);
  const coverage =
    finiteNumber(summary.coverageWeight) ??
    finiteNumber(summary.dataMethod?.coverage);
  const updatedAt =
    typeof summary.updatedAt === "string" ? new Date(summary.updatedAt) : null;

  return Boolean(
    investedAmount != null &&
      investedAmount > 0 &&
      currentValue != null &&
      currentValue >= 0 &&
      pnlPct != null &&
      pnlValue != null &&
      coverage != null &&
      coverage >= minimumCoveragePct &&
      updatedAt &&
      !Number.isNaN(updatedAt.getTime()) &&
      summary.dataMethod?.mode === "real" &&
      summary.dataMethod?.source === "provider_quotes",
  );
}

export function hasCompleteProductCostCoverage(
  productCost: Record<string, unknown> | null | undefined,
  minimumCoveragePct = 90,
) {
  const annualRatePct = finiteNumber(productCost?.annualRatePct);
  const coveragePct = finiteNumber(productCost?.coveragePct);
  return Boolean(
    annualRatePct != null &&
      annualRatePct >= 0 &&
      coveragePct != null &&
      coveragePct >= minimumCoveragePct,
  );
}
