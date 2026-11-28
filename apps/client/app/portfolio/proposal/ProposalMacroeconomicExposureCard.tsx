"use client";

import { useEffect, useMemo, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import {
  fetchPortfolioMacroeconomicExposure,
  type PortfolioMacroeconomicExposureResponse,
  type VolHolding,
} from "@/services/portfolioService";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";

type ProposalHoldingInput = {
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

type ExposureRow = {
  key: string;
  label: string;
  color: string;
  weight: number;
};

const EXPOSURE_ORDER = ["cyclical", "defensive"] as const;

const EXPOSURE_LABELS: Record<string, string> = {
  cyclical: "Cyclical",
  defensive: "Defensive",
};

const EXPOSURE_COLORS: Record<string, string> = {
  cyclical: "#0ea5e9",
  defensive: "#14b8a6",
};

function toRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function formatPct(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value.toFixed(1)}%`;
}

function formatRowPct(value: number) {
  const rounded = Number(value.toFixed(1));
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function exposureRank(key: string) {
  const idx = EXPOSURE_ORDER.indexOf(key as (typeof EXPOSURE_ORDER)[number]);
  return idx === -1 ? EXPOSURE_ORDER.length : idx;
}

function normalizeExposures(input: unknown) {
  const record = toRecord(input);
  const rawRows = Array.isArray(record?.exposures) ? record.exposures : [];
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
  const model =
    typeof record?.model === "string" && record.model.trim()
      ? record.model.trim()
      : null;

  const parsed = rawRows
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
  const rows: ExposureRow[] =
    total > 0
      ? parsed
          .map((row) => ({
            key: row.key,
            label: EXPOSURE_LABELS[row.key] ?? row.label ?? row.key,
            color: EXPOSURE_COLORS[row.key] ?? "#94a3b8",
            weight: (row.weight / total) * 100,
          }))
          .sort((a, b) => {
            const rankDiff = exposureRank(a.key) - exposureRank(b.key);
            return rankDiff !== 0 ? rankDiff : b.weight - a.weight;
          })
      : [];

  let start = 0;
  const chunks: string[] = [];
  for (const row of rows) {
    const end = Math.min(100, start + row.weight);
    chunks.push(`${row.color} ${start}% ${end}%`);
    start = end;
  }
  if (start < 100) chunks.push(`#e2e8f0 ${start}% 100%`);

  return {
    model,
    rows,
    coveragePct,
    matchedHoldings,
    skippedCount: skipped.length,
    pieBackground: rows.length
      ? `conic-gradient(${chunks.join(", ")})`
      : "conic-gradient(#e2e8f0 0% 100%)",
  };
}

export default function ProposalMacroeconomicExposureCard({
  initialCurrentMacroExposure,
  proposalHoldings,
}: {
  initialCurrentMacroExposure: unknown;
  proposalHoldings: ProposalHoldingInput[] | null;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const [proposalMacro, setProposalMacro] =
    useState<PortfolioMacroeconomicExposureResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const holdingsOverride: VolHolding[] = useMemo(() => {
    if (!Array.isArray(proposalHoldings)) return [];
    return proposalHoldings
      .map((h) => ({
        symbol: (h.symbol ?? h.ticker ?? "").trim(),
        weight: h.weight,
      }))
      .filter(
        (h) =>
          h.symbol && typeof h.weight === "number" && Number.isFinite(h.weight),
      );
  }, [proposalHoldings]);

  useEffect(() => {
    let alive = true;

    async function run() {
      if (!holdingsOverride.length) {
        setProposalMacro(null);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        const value = await fetchPortfolioMacroeconomicExposure({
          holdings: holdingsOverride,
        });
        if (!alive) return;
        setProposalMacro(value);
      } catch {
        if (!alive) return;
        setError(
          initialCurrentMacroExposure
            ? null
            : copy.macro.fallbackError,
        );
      } finally {
        if (!alive) return;
        setLoading(false);
      }
    }

    run();
    return () => {
      alive = false;
    };
  }, [copy, holdingsOverride, initialCurrentMacroExposure]);

  const active = proposalMacro ?? initialCurrentMacroExposure;
  const { rows, coveragePct, matchedHoldings, skippedCount, pieBackground } =
    useMemo(() => normalizeExposures(active), [active]);

  return (
    <div className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
            {copy.macro.title}
          </div>
          <div className="text-sm font-medium text-[var(--brand-text-muted)]">
            {copy.macro.subtitle}
          </div>
        </div>

        <div className="flex min-h-6 items-center gap-2">
          {loading ? (
            <div className="text-sm text-[var(--brand-text-muted)]">
              {copy.common.updating}
            </div>
          ) : null}
          <ProposalChartTooltip text={copy.macro.tooltip} />
        </div>
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.10)] p-3 text-sm text-[#f87171]">
          {error}
        </div>
      ) : null}

      {rows.length ? (
        <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
          {hasIncompleteCoverage(coveragePct) ? (
            <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
              <div className="text-xs font-medium text-[var(--brand-text-muted)]">
                {copy.macro.coverage}
              </div>
              <div className="mt-1 text-3xl font-semibold text-[var(--brand-text)]">
                {formatPct(coveragePct)}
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
              aria-label={copy.macro.ariaLabel}
              role="img"
            />
          </div>

          <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-2">
            <div className="text-xs font-medium text-[var(--brand-text-muted)]">
              {copy.macro.breakdown}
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
                    <span className="min-w-0 break-words font-medium text-[var(--brand-text)]">{row.label}</span>
                  </div>
                  <div className="font-semibold text-[var(--brand-text)]">{formatRowPct(row.weight)}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-sm text-[var(--brand-text-muted)]">
          {copy.macro.unavailable}
        </div>
      )}
    </div>
  );
}
