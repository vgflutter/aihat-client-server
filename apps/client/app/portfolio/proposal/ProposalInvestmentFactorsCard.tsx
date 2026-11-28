"use client";

import { useMemo } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";

const FACTOR_ORDER = [
  "growth",
  "value",
  "quality",
  "smallCap",
  "income",
] as const;

const FACTOR_COLORS: Record<string, string> = {
  growth: "#0ea5e9",
  value: "#f59e0b",
  quality: "#14b8a6",
  smallCap: "#ef4444",
  income: "#64748b",
};

type FactorRow = {
  key: string;
  label: string;
  color: string;
  weight: number;
};

type NormalizedFactors = {
  model: string | null;
  rows: FactorRow[];
  pieBackground: string;
  coveragePct: number | null;
  matchedHoldings: number | null;
  skippedCount: number;
};

function toRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function factorRank(key: string) {
  const idx = FACTOR_ORDER.indexOf(key as (typeof FACTOR_ORDER)[number]);
  return idx === -1 ? FACTOR_ORDER.length : idx;
}

function formatFactorPct(value: number) {
  const rounded = Number(value.toFixed(1));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function buildPie(rows: FactorRow[]) {
  if (!rows.length) return "conic-gradient(#e2e8f0 0% 100%)";

  let start = 0;
  const slices: string[] = [];
  for (const row of rows) {
    const end = Math.min(100, start + row.weight);
    slices.push(`${row.color} ${start}% ${end}%`);
    start = end;
  }

  if (start < 100) slices.push(`#e2e8f0 ${start}% 100%`);
  return `conic-gradient(${slices.join(", ")})`;
}

function formatSummaryPct(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function normalizeFactors(
  input: unknown,
  labels: Record<string, string>,
): NormalizedFactors {
  const record = toRecord(input);
  const model =
    typeof record?.model === "string" && record.model.trim()
      ? record.model.trim()
      : null;
  const coveragePct =
    typeof record?.coveragePct === "number" && Number.isFinite(record.coveragePct)
      ? record.coveragePct
      : null;
  const matchedHoldings =
    typeof record?.matchedHoldings === "number" &&
    Number.isFinite(record.matchedHoldings)
      ? record.matchedHoldings
      : null;
  const skipped = Array.isArray(record?.skipped) ? record.skipped : [];
  const rawFactors = Array.isArray(record?.factors) ? record.factors : [];

  const parsed = rawFactors
    .map((item) => {
      const row = toRecord(item);
      const key =
        typeof row?.key === "string" && row.key.trim() ? row.key.trim() : null;
      const label =
        typeof row?.label === "string" && row.label.trim()
          ? row.label.trim()
          : null;
      const weight =
        typeof row?.weight === "number" && Number.isFinite(row.weight)
          ? Math.max(0, row.weight)
          : null;

      if (!key || weight === null || weight <= 0) return null;
      return { key, label, weight };
    })
    .filter((row): row is { key: string; label: string | null; weight: number } =>
      Boolean(row),
    );

  const total = parsed.reduce((acc, row) => acc + row.weight, 0);
  if (!(total > 0)) {
    return {
      model,
      rows: [] as FactorRow[],
      pieBackground: buildPie([]),
      coveragePct,
      matchedHoldings,
      skippedCount: skipped.length,
    };
  }

  const rows = parsed
    .map((row) => ({
      key: row.key,
      label: labels[row.key] ?? row.label ?? row.key,
      color: FACTOR_COLORS[row.key] ?? "#94a3b8",
      weight: (row.weight / total) * 100,
    }))
    .sort((a, b) => {
      const rankDiff = factorRank(a.key) - factorRank(b.key);
      return rankDiff !== 0 ? rankDiff : b.weight - a.weight;
    });

  return {
    model,
    rows,
    pieBackground: buildPie(rows),
    coveragePct,
    matchedHoldings,
    skippedCount: skipped.length,
  };
}

export default function ProposalInvestmentFactorsCard({
  initialCurrentInvestmentFactors,
}: {
  initialCurrentInvestmentFactors: unknown;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const { rows, pieBackground, coveragePct, matchedHoldings, skippedCount } =
    useMemo(
      () =>
        normalizeFactors(
          initialCurrentInvestmentFactors,
          copy.investmentFactors.factorLabels,
        ),
      [copy.investmentFactors.factorLabels, initialCurrentInvestmentFactors],
    );

  return (
    <div className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
            {copy.investmentFactors.title}
          </div>
          <div className="text-sm font-medium text-[var(--brand-text-muted)]">
            {copy.investmentFactors.subtitle}
          </div>
        </div>
        <ProposalChartTooltip text={copy.investmentFactors.tooltip} />
      </div>

      {rows.length ? (
        <>
          <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
            {hasIncompleteCoverage(coveragePct) ? (
              <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
                <div className="text-xs font-medium text-[var(--brand-text-muted)]">
                  {copy.investmentFactors.coverage}
                </div>
                <div className="mt-1 text-3xl font-semibold text-[var(--brand-text)]">
                  {formatSummaryPct(coveragePct)}
                </div>
                <div className="mt-2 text-xs text-[var(--brand-text-dim)]">
                  {copy.common.mapped}: {matchedHoldings ?? "—"} ·{" "}
                  {copy.common.unavailable}: {skippedCount}
                </div>
              </div>
            ) : null}

            <div className="min-w-0 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-1">
              <div
                className="mx-auto mt-1 aspect-square w-full max-w-48 rounded-full"
                style={{ background: pieBackground }}
                aria-label={copy.investmentFactors.ariaLabel}
                role="img"
              />
            </div>

            <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-2">
              <div className="text-xs font-medium text-[var(--brand-text-muted)]">
                {copy.investmentFactors.breakdown}
              </div>
              <div className="mt-3 space-y-2">
                {rows.map((row) => (
                  <div
                    key={row.key}
                    className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-sm"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: row.color }}
                      />
                      <span className="min-w-0 break-words font-medium text-[var(--brand-text)]">
                        {row.label}
                      </span>
                    </div>
                    <div className="font-semibold text-[var(--brand-text)]">
                      {formatFactorPct(row.weight)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : (
        <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-sm text-[var(--brand-text-muted)]">
          {copy.investmentFactors.unavailable}
        </div>
      )}
    </div>
  );
}
