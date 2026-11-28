"use client";

import { useEffect, useMemo, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import {
  fetchPortfolioLiquidityAnalysis,
  type PortfolioLiquidityAnalysisResponse,
  type VolHolding,
} from "@/services/portfolioService";
import { useUiCopy, useUiLocale } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";
import type { UiLocale } from "@/lib/i18n/ui-copy";

type ProposalHoldingInput = {
  name?: string | null;
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

const BUCKET_COLORS: Record<string, string> = {
  "High Liquidity": "#0ea5e9",
  "Medium Liquidity": "#14b8a6",
  "Low Liquidity": "#f59e0b",
};

function pct(x?: number | null) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "—";
  return `${x.toFixed(1)}%`;
}

function moneyCompact(n?: number | null, locale: UiLocale = "it") {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
}

function buildPie(rows: Array<{ weight: number; color: string }>) {
  if (!rows.length) return "conic-gradient(#e2e8f0 0% 100%)";
  const total = rows.reduce((acc, x) => acc + x.weight, 0);
  if (!(total > 0)) return "conic-gradient(#e2e8f0 0% 100%)";

  let start = 0;
  const chunks: string[] = [];
  for (const row of rows) {
    const slice = (row.weight / total) * 100;
    const end = Math.min(100, start + slice);
    chunks.push(`${row.color} ${start}% ${end}%`);
    start = end;
    if (start >= 100) break;
  }
  if (start < 100) chunks.push(`#e2e8f0 ${start}% 100%`);
  return `conic-gradient(${chunks.join(", ")})`;
}

export default function ProposalLiquidityAnalysisCard({
  initialCurrentLiquidity,
  proposalHoldings,
  onOpenAsset,
}: {
  initialCurrentLiquidity: PortfolioLiquidityAnalysisResponse | null;
  proposalHoldings: ProposalHoldingInput[] | null;
  onOpenAsset?: (asset: {
    symbol?: string | null;
    isin?: string | null;
    name?: string | null;
    weight?: number | null;
  }) => void;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const { locale } = useUiLocale();
  const [proposalLiquidity, setProposalLiquidity] =
    useState<PortfolioLiquidityAnalysisResponse | null>(null);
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
        setProposalLiquidity(null);
        return;
      }

      try {
        setLoading(true);
        setError(null);
        const v = await fetchPortfolioLiquidityAnalysis({
          holdings: holdingsOverride,
        });
        if (!alive) return;
        setProposalLiquidity(v);
      } catch {
        if (!alive) return;
        setError(copy.liquidity.fallbackError);
      } finally {
        if (!alive) return;
        setLoading(false);
      }
    }

    run();
    return () => {
      alive = false;
    };
  }, [copy, holdingsOverride]);

  const active = proposalLiquidity ?? initialCurrentLiquidity;

  const bucketRows = useMemo(() => {
    const rows = Array.isArray(active?.byBucket) ? active.byBucket : [];
    return rows.map((r) => ({
      ...r,
      color: BUCKET_COLORS[r.bucket] ?? "#64748b",
    }));
  }, [active]);

  const pieBg = useMemo(
    () => buildPie(bucketRows.map((x) => ({ weight: x.weight, color: x.color }))),
    [bucketRows],
  );

  const symbolRows = useMemo(() => {
    const rows = Array.isArray(active?.bySymbol) ? active.bySymbol : [];
    return rows.slice().sort((a, b) => b.weight - a.weight);
  }, [active]);

  const nameBySymbol = useMemo(() => {
    const map = new Map<string, string>();
    if (!Array.isArray(proposalHoldings)) return map;

    proposalHoldings.forEach((holding) => {
      const symbol = (holding.symbol ?? holding.ticker ?? "").trim().toUpperCase();
      const name = typeof holding.name === "string" ? holding.name.trim() : "";
      if (symbol && name && !map.has(symbol)) {
        map.set(symbol, name);
      }
    });

    return map;
  }, [proposalHoldings]);

  return (
    <div className="w-full min-w-0 max-w-full rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3 shadow-[0_2px_8px_rgba(0,0,0,.28)] sm:p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-2">
          <div className="min-w-0">
            <div className="text-sm font-medium text-[var(--brand-text-muted)]">
              {copy.common.riskSnapshot}
            </div>
            <div className="break-words text-lg font-semibold text-[var(--brand-text)]">
              {copy.liquidity.title}
            </div>
          </div>
          <ProposalChartTooltip text={copy.liquidity.tooltip} />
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

      <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 md:grid-cols-3">
        {hasIncompleteCoverage(active?.coveragePct) ? (
          <div className="min-w-0 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
            <div className="text-xs font-medium text-[var(--brand-text-muted)]">
              {copy.liquidity.coverage}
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

        <div className="min-w-0 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-2">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.liquidity.buckets}
          </div>
          <div className="mt-3 space-y-2">
            {bucketRows.length ? (
              bucketRows.map((r) => (
                <div key={r.bucket} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-sm text-[var(--brand-text)]">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: r.color }}
                    />
                    <span className="min-w-0 break-words font-medium">{r.bucket}</span>
                  </div>
                  <div className="shrink-0 text-[var(--brand-text-muted)]">
                    {r.holdings} {copy.liquidity.instrumentsSuffix}
                  </div>
                  <div className="shrink-0 font-semibold">{pct(r.weight)}</div>
                </div>
              ))
            ) : (
              <div className="text-sm text-[var(--brand-text-muted)]">
                {copy.liquidity.bucketUnavailable}
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0 rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.liquidity.perInstrument}
          </div>

          <div className="mt-3 min-w-0 overflow-hidden rounded-xl border border-[var(--brand-line)]">
            <div
              className="hidden gap-x-6 bg-[rgba(26,30,42,.96)] px-3 py-2 text-xs font-medium text-[var(--brand-text-muted)] md:grid"
              style={{
                gridTemplateColumns:
                  "minmax(0,1fr) minmax(72px,auto) minmax(120px,auto) minmax(170px,auto) minmax(132px,auto)",
              }}
            >
              <div>{copy.common.instrument}</div>
              <div className="text-right">{copy.common.weight}</div>
              <div className="text-right">{copy.common.bucket}</div>
              <div className="text-right">
                {copy.liquidity.averageDailyTurnover}
              </div>
              <div className="text-right">{/* action col */}</div>
            </div>

            <div className="divide-y divide-[var(--brand-line)]">
              {symbolRows.length ? (
                symbolRows.map((r) => {
                  const assetName = nameBySymbol.get(r.symbol.toUpperCase()) ?? null;
                  const openAsset = () =>
                    onOpenAsset?.({
                      symbol: r.symbol,
                      name: assetName,
                      weight: r.weight,
                    });

                  return (
                  <div key={r.symbol}>
                    <div
                      className="hidden items-center gap-x-6 px-3 py-2 text-sm text-[var(--brand-text)] md:grid"
                      style={{
                        gridTemplateColumns:
                          "minmax(0,1fr) minmax(72px,auto) minmax(120px,auto) minmax(170px,auto) minmax(132px,auto)",
                      }}
                    >
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={openAsset}
                          className="group block text-left hover:underline"
                          title={`${copy.common.openSheet} ${r.symbol}`}
                        >
                          {assetName ? (
                            <div className="truncate font-medium text-[var(--brand-text)]">
                              {assetName}
                            </div>
                          ) : null}
                          <div className="truncate font-mono text-xs text-[var(--brand-text-dim)]">
                            {r.symbol}
                          </div>
                        </button>
                      </div>
                      <div className="text-right text-[var(--brand-text-muted)]">{pct(r.weight)}</div>
                      <div className="text-right font-medium">{r.bucket}</div>
                      <div className="text-right font-medium">
                        {moneyCompact(r.averageDailyTurnover, locale)}{" "}
                        {r.currency ?? ""}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={openAsset}
                          className="inline-flex items-center rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-1.5 text-xs font-extrabold text-[var(--brand-text)] transition hover:bg-[var(--brand-bg-card2)]"
                        >
                          {copy.common.openSheet}
                        </button>
                      </div>
                    </div>

                    <div className="px-3 py-3 md:hidden">
                      <div className="flex min-w-0 items-start justify-between gap-3">
                        <button
                          type="button"
                          onClick={openAsset}
                          className="min-w-0 flex-1 text-left hover:underline"
                          title={`${copy.common.openSheet} ${r.symbol}`}
                        >
                          {assetName ? (
                            <div className="truncate font-medium text-[var(--brand-text)]">
                              {assetName}
                            </div>
                          ) : null}
                          <div className="truncate font-mono text-xs text-[var(--brand-text-dim)]">
                            {r.symbol}
                          </div>
                        </button>
                        <div className="max-w-[42%] shrink-0 break-words text-right text-sm font-medium">{r.bucket}</div>
                      </div>
                      <div className="mt-2 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1 text-xs text-[var(--brand-text-muted)]">
                        <div className="flex items-center justify-between gap-3">
                          <span>{copy.common.weight}</span>
                          <span>{pct(r.weight)}</span>
                        </div>
                        <div className="flex min-w-0 items-start justify-between gap-3">
                          <span className="min-w-0 break-words">{copy.liquidity.averageDailyTurnover}</span>
                          <span className="shrink-0 text-right font-medium text-[var(--brand-text)]">
                            {moneyCompact(r.averageDailyTurnover, locale)}{" "}
                            {r.currency ?? ""}
                          </span>
                        </div>
                      </div>
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          onClick={openAsset}
                          className="inline-flex items-center rounded-2xl border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-1.5 text-xs font-extrabold text-[var(--brand-text)] transition hover:bg-[var(--brand-bg-card2)]"
                        >
                          {copy.common.openSheet}
                        </button>
                      </div>
                    </div>
                  </div>
                )})
              ) : (
                <div className="px-3 py-3 text-sm text-[var(--brand-text-muted)]">
                  {copy.liquidity.perInstrumentUnavailable}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
