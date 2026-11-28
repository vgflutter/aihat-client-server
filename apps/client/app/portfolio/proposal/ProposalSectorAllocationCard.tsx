"use client";

import { useEffect, useMemo, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import PortfolioDataSourcesNote from "@/components/portfolio/PortfolioDataSourcesNote";
import {
  fetchPortfolioSectorAllocation,
  type PortfolioSectorAllocationResponse,
  type VolHolding,
} from "@/services/portfolioService";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";

type ProposalHoldingInput = {
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

function pct(x?: number | null) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "—";
  return `${x.toFixed(1)}%`;
}

function shortLabel(s: string, max = 18) {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

export default function ProposalSectorAllocationCard({
  initialCurrentSector,
  proposalHoldings,
  portfolioId,
}: {
  initialCurrentSector: PortfolioSectorAllocationResponse | null;
  proposalHoldings: ProposalHoldingInput[] | null;
  portfolioId?: string | null;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const [proposalSector, setProposalSector] =
    useState<PortfolioSectorAllocationResponse | null>(null);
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
        setProposalSector(null);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        const v = await fetchPortfolioSectorAllocation({
          holdings: holdingsOverride,
          portfolioId,
        });
        if (!alive) return;
        setProposalSector(v);
      } catch {
        if (!alive) return;
        setError(copy.sector.fallbackError);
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

  const active = proposalSector ?? initialCurrentSector;

  const sectorRows = useMemo(() => {
    const rows = Array.isArray(active?.bySector) ? active.bySector : [];
    return rows
      .slice()
      .filter((x) => typeof x.weight === "number" && x.weight > 0)
      .sort((a, b) => b.weight - a.weight);
  }, [active]);

  const displayRows = useMemo(() => {
    if (sectorRows.length <= 10) return sectorRows;
    const top = sectorRows.slice(0, 9);
    const tail = sectorRows
      .slice(9)
      .reduce((acc, x) => acc + (Number.isFinite(x.weight) ? x.weight : 0), 0);
    return [...top, { sector: "Others", weight: Number(tail.toFixed(2)) }];
  }, [sectorRows]);

  const maxWeight = useMemo(() => {
    if (!displayRows.length) return 1;
    const m = Math.max(...displayRows.map((x) => x.weight));
    return m > 0 ? m : 1;
  }, [displayRows]);

  const sectorTicks = useMemo(
    () => [
      { bottom: "0%", label: pct(0) },
      { bottom: "25%", label: pct(maxWeight * 0.25) },
      { bottom: "50%", label: pct(maxWeight * 0.5) },
      { bottom: "75%", label: pct(maxWeight * 0.75) },
      { bottom: "100%", label: pct(maxWeight) },
    ],
    [maxWeight],
  );

  return (
    <div className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0">
          <div className="text-sm font-medium text-[var(--brand-text-muted)]">
            {copy.common.riskSnapshot}
          </div>
          <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
            {copy.sector.title}
          </div>
          </div>
          <ProposalChartTooltip text={copy.sector.tooltip} />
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

      {hasIncompleteCoverage(active?.coveragePct) ? (
        <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.sector.coverage}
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

      <div className="mt-4 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4">
        <div className="text-xs font-medium text-[var(--brand-text-muted)]">
          {copy.sector.breakdown}
        </div>

        {displayRows.length ? (
          <div className="mt-3">
            <div className="space-y-3 md:hidden">
              {displayRows.map((row) => {
                const widthPct = Math.max(8, (row.weight / maxWeight) * 100);
                return (
                  <div
                    key={`mobile-sector-${row.sector}`}
                    className="rounded-xl border border-[var(--brand-line)] bg-[rgba(26,30,42,.92)] p-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 text-sm font-medium text-[var(--brand-text)]">
                        {row.sector}
                      </div>
                      <div className="text-xs font-semibold text-[var(--brand-text-muted)]">
                        {pct(row.weight)}
                      </div>
                    </div>
                    <div className="mt-2 h-2.5 w-full rounded-full bg-[var(--brand-line)]">
                      <div
                        className="h-2.5 rounded-full bg-emerald-400"
                        style={{ width: `${Math.min(100, widthPct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="hidden md:block">
              <div className="relative ml-10 h-60 border-b border-l border-[var(--brand-line)] px-3 pt-4">
                <div className="absolute -left-10 bottom-0 top-4 w-9 text-[11px] text-[var(--brand-text-dim)]">
                  {sectorTicks.map((tick) => (
                    <div
                      key={`tick-${tick.bottom}`}
                      className="absolute right-1 translate-y-1/2"
                      style={{ bottom: tick.bottom }}
                    >
                      {tick.label}
                    </div>
                  ))}
                </div>

                <div className="absolute inset-x-0 bottom-[25%] border-t border-dashed border-[var(--brand-line)]" />
                <div className="absolute inset-x-0 bottom-[50%] border-t border-dashed border-[var(--brand-line)]" />
                <div className="absolute inset-x-0 bottom-[75%] border-t border-dashed border-[var(--brand-line)]" />

                <div className="absolute inset-x-0 bottom-0 top-4 px-2">
                  <div className="flex h-full items-end gap-3">
                    {displayRows.map((row) => {
                      const barHeightPct = Math.max(
                        8,
                        (row.weight / maxWeight) * 100,
                      );
                      return (
                        <div
                          key={row.sector}
                          className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                        >
                          <div className="mb-1 text-[11px] font-semibold text-[var(--brand-text-muted)]">
                            {pct(row.weight)}
                          </div>
                          <div
                            className="w-8 max-w-full rounded-t-md bg-emerald-400"
                            style={{ height: `${barHeightPct}%` }}
                            title={`${row.sector}: ${pct(row.weight)}`}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="mt-2 ml-10 flex gap-3 px-3">
                {displayRows.map((row) => (
                  <div
                    key={`label-${row.sector}`}
                    className="min-w-0 flex-1 text-center text-xs font-medium text-[var(--brand-text-muted)]"
                    title={row.sector}
                  >
                    {shortLabel(row.sector)}
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="mt-3 text-sm text-[var(--brand-text-muted)]">
            {copy.sector.unavailable}
          </div>
        )}
      </div>
    </div>
  );
}
