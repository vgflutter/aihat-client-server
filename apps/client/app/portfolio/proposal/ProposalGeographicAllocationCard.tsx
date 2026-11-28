"use client";

import { useEffect, useMemo, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import PortfolioDataSourcesNote from "@/components/portfolio/PortfolioDataSourcesNote";
import {
  fetchPortfolioGeographicAllocation,
  type PortfolioGeographicAllocationResponse,
  type VolHolding,
} from "@/services/portfolioService";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";

type ProposalHoldingInput = {
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

const PIE_COLORS = [
  "#0ea5e9",
  "#14b8a6",
  "#f59e0b",
  "#8b5cf6",
  "#ef4444",
  "#22c55e",
  "#f97316",
  "#64748b",
];

function pct(x?: number | null) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "—";
  return `${x.toFixed(1)}%`;
}

export default function ProposalGeographicAllocationCard({
  initialCurrentGeo,
  proposalHoldings,
  portfolioId,
}: {
  initialCurrentGeo: PortfolioGeographicAllocationResponse | null;
  proposalHoldings: ProposalHoldingInput[] | null;
  portfolioId?: string | null;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const [proposalGeo, setProposalGeo] =
    useState<PortfolioGeographicAllocationResponse | null>(null);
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
      if (holdingsOverride.length < 1) {
        setProposalGeo(null);
        return;
      }

      try {
        setLoading(true);
        setError(null);

        const v = await fetchPortfolioGeographicAllocation({
          holdings: holdingsOverride,
          portfolioId,
        });

        if (!alive) return;
        setProposalGeo(v);
      } catch {
        if (!alive) return;
        setError(copy.geography.fallbackError);
      } finally {
        if (!alive) return;
        setLoading(false);
      }
    }

    run();
    return () => {
      alive = false;
    };
  }, [copy, holdingsOverride, portfolioId]);

  const active = proposalGeo ?? initialCurrentGeo;

  const regionRows = useMemo(() => {
    const rows = Array.isArray(active?.byRegion) ? active.byRegion : [];
    return rows
      .map((r, idx) => ({
        region: r.region,
        weight: r.weight,
        color: PIE_COLORS[idx % PIE_COLORS.length],
      }))
      .sort((a, b) => b.weight - a.weight);
  }, [active]);

  const topRegions = useMemo(() => {
    const rows = Array.isArray(active?.byRegion) ? active.byRegion : [];
    return rows.slice(0, 8);
  }, [active]);

  const pieBg = useMemo(() => {
    if (!regionRows.length) return "conic-gradient(#e2e8f0 0% 100%)";

    const total = regionRows.reduce((acc, x) => acc + x.weight, 0);
    if (!(total > 0)) return "conic-gradient(#e2e8f0 0% 100%)";

    let start = 0;
    const chunks: string[] = [];
    for (const row of regionRows) {
      const slice = (row.weight / total) * 100;
      const end = Math.min(100, start + slice);
      chunks.push(`${row.color} ${start}% ${end}%`);
      start = end;
      if (start >= 100) break;
    }
    if (start < 100) chunks.push(`#e2e8f0 ${start}% 100%`);
    return `conic-gradient(${chunks.join(", ")})`;
  }, [regionRows]);

  return (
    <div className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0">
          <div className="text-sm font-medium text-[var(--brand-text-muted)]">
            {copy.common.riskSnapshot}
          </div>
          <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
            {copy.geography.title}
          </div>
          </div>
          <ProposalChartTooltip text={copy.geography.tooltip} />
        </div>

        {loading ? (
          <div className="text-sm text-[var(--brand-text-muted)]">
            {copy.common.updating}
          </div>
        ) : null}
      </div>

      {error ? (
        <div className="mt-4 rounded-xl border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.10)] p-3 text-sm text-[#f87171]">
          {error}
        </div>
      ) : null}

      <PortfolioDataSourcesNote sources={active?.dataSources} />

      <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
        {hasIncompleteCoverage(active?.coveragePct) ? (
          <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
            <div className="text-xs font-medium text-[var(--brand-text-muted)]">
              {copy.geography.coverage}
            </div>
            <div className="mt-1 text-3xl font-semibold text-[var(--brand-text)]">
              {pct(active.coveragePct)}
            </div>
            <div className="mt-2 text-xs text-[var(--brand-text-dim)]">
              {copy.common.read}: {active?.okSymbols?.length ?? 0} ·{" "}
              {copy.common.unavailable}: {active?.skipped?.length ?? 0}
            </div>
          </div>
        ) : null}

        <div className="min-w-0 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-1">
          <div className="mx-auto mt-1 aspect-square w-full max-w-48 rounded-full" style={{ background: pieBg }} />
        </div>

        <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-2">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.geography.areaBreakdown}
          </div>
          <div className="mt-3 space-y-2">
            {regionRows.length ? (
              regionRows.map((r) => (
                <div
                  key={r.region}
                  className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-sm text-[var(--brand-text)]"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="min-w-0 break-words font-medium">{r.region}</span>
                  </div>
                  <div className="font-semibold">{pct(r.weight)}</div>
                </div>
              ))
            ) : (
              <div className="text-sm text-[var(--brand-text-muted)]">
                {copy.geography.areaUnavailable}
              </div>
            )}
          </div>
        </div>

        <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.geography.topRegions}
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-[var(--brand-line)]">
            <div className="hidden grid-cols-2 bg-[rgba(26,30,42,.96)] px-3 py-2 text-xs font-medium text-[var(--brand-text-muted)] md:grid">
              <div>{copy.geography.region}</div>
              <div className="text-right">{copy.common.weight}</div>
            </div>

            <div className="divide-y divide-[var(--brand-line)]">
              {topRegions.length ? (
                topRegions.map((r) => (
                  <div key={r.region}>
                    <div className="hidden grid-cols-2 px-3 py-2 text-sm text-[var(--brand-text)] md:grid">
                      <div className="font-medium">{r.region}</div>
                      <div className="text-right font-medium">{pct(r.weight)}</div>
                    </div>

                    <div className="px-3 py-3 md:hidden">
                      <div className="flex items-start justify-between gap-3">
                        <div className="font-medium text-[var(--brand-text)]">{r.region}</div>
                        <div className="text-xs font-semibold text-[var(--brand-text-muted)]">
                          {pct(r.weight)}
                        </div>
                      </div>
                      <div className="mt-2 h-2.5 w-full rounded-full bg-[var(--brand-line)]">
                        <div
                          className="h-2.5 rounded-full bg-sky-500"
                          style={{ width: `${Math.max(8, Math.min(100, r.weight))}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="px-3 py-3 text-sm text-[var(--brand-text-muted)]">
                  {copy.geography.regionsUnavailable}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
