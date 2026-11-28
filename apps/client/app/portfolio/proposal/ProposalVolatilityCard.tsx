"use client";

import { useEffect, useMemo, useState } from "react";
import ProposalChartTooltip from "./ProposalChartTooltip";
import {
  fetchPortfolioVolatility,
  type PortfolioVolatilityResponse,
  type VolatilityBand,
  type VolHolding,
} from "@/services/portfolioService";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";

type ProposalHoldingInput = {
  name?: string | null;
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

const HIGH_VOL_THRESHOLD = 0.2; // 20%

function pct(x?: number | null) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "—";
  return `${(x * 100).toFixed(1)}%`;
}

function pctW(x?: number | null) {
  if (typeof x !== "number" || !Number.isFinite(x)) return "—";
  return `${(x * 100).toFixed(0)}%`;
}

function shortLabel(s: string, max = 14) {
  if (s.length <= max) return s;
  return `${s.slice(0, max - 1)}…`;
}

function inferVolatilityBand(
  labels: {
    low: string;
    normal: string;
    high: string;
    very_high: string;
  },
  portfolioVolAnnualizedDiag?: number | null,
): VolatilityBand | null {
  if (
    typeof portfolioVolAnnualizedDiag !== "number" ||
    !Number.isFinite(portfolioVolAnnualizedDiag)
  ) {
    return null;
  }

  if (portfolioVolAnnualizedDiag < 0.08) {
    return { code: "low", label: labels.low };
  }
  if (portfolioVolAnnualizedDiag < 0.15) {
    return { code: "normal", label: labels.normal };
  }
  if (portfolioVolAnnualizedDiag < 0.25) {
    return { code: "high", label: labels.high };
  }
  return { code: "very_high", label: labels.very_high };
}

function resolveVolatilityBand(
  value: PortfolioVolatilityResponse | null,
  labels: {
    low: string;
    normal: string;
    high: string;
    very_high: string;
  },
): VolatilityBand | null {
  if (value?.volatilityBand && value.volatilityBand.label) {
    const label =
      value.volatilityBand.code &&
      value.volatilityBand.code in labels
        ? labels[value.volatilityBand.code as keyof typeof labels]
        : value.volatilityBand.label;
    return { ...value.volatilityBand, label: label ?? value.volatilityBand.label };
  }
  return inferVolatilityBand(labels, value?.portfolioVolAnnualizedDiag);
}

function bandClass(code?: string) {
  if (code === "low") {
    return "border-[rgba(0,212,138,.28)] bg-[rgba(0,212,138,.10)] text-[#00d48a]";
  }
  if (code === "normal") {
    return "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)]";
  }
  if (code === "high") {
    return "border-[rgba(251,191,36,.28)] bg-[rgba(251,191,36,.10)] text-[#fbbf24]";
  }
  if (code === "very_high") {
    return "border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.10)] text-[#f87171]";
  }
  return "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)]";
}

export default function ProposalVolatilityCard({
  initialCurrentVol,
  proposalHoldings,
  onOpenAsset,
}: {
  initialCurrentVol: PortfolioVolatilityResponse | null;
  proposalHoldings: ProposalHoldingInput[] | null;
  onOpenAsset?: (asset: {
    symbol?: string | null;
    isin?: string | null;
    name?: string | null;
    weight?: number | null;
  }) => void;
}) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const [proposalVol, setProposalVol] =
    useState<PortfolioVolatilityResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // ticker-only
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
      if (holdingsOverride.length < 2) {
        setProposalVol(null);
        return;
      }

      try {
        setLoading(true);
        setError(null);

        const v = await fetchPortfolioVolatility({
          periodLength: 252,
          annualizationDays: 252,
          holdings: holdingsOverride,
        });

        if (!alive) return;
        setProposalVol(v);
      } catch {
        if (!alive) return;
        setError(copy.volatility.fallbackError);
      } finally {
        if (!alive) return;
        setLoading(false);
      }
    }

    run();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdingsOverride]);

  const curr = initialCurrentVol;
  const prop = proposalVol;
  const active = prop ?? curr;
  const activeP = active?.portfolioVolAnnualizedDiag ?? null;
  const activeBand = resolveVolatilityBand(active, copy.volatility.bands);

  const proposalRows = useMemo(() => {
    const m = prop?.assetsBySymbol ?? {};
    return Object.entries(m)
      .map(([symbol, v]) => ({
        symbol,
        weight: v?.weight ?? null,
        vol: v?.volAnnualized ?? null,
      }))
      .sort((a, b) => {
        const av = typeof a.vol === "number" ? a.vol : -1;
        const bv = typeof b.vol === "number" ? b.vol : -1;
        return bv - av;
      });
  }, [prop]);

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

  const highVolRows = useMemo(() => {
    const m = active?.assetsBySymbol ?? {};
    return Object.entries(m)
      .map(([symbol, v]) => ({
        symbol,
        vol: v?.volAnnualized ?? null,
      }))
      .filter(
        (x) =>
          typeof x.vol === "number" &&
          Number.isFinite(x.vol) &&
          x.vol >= HIGH_VOL_THRESHOLD,
      )
      .sort((a, b) => (b.vol as number) - (a.vol as number));
  }, [active]);

  const highVolMax = useMemo(() => {
    if (!highVolRows.length) return HIGH_VOL_THRESHOLD;
    const m = Math.max(...highVolRows.map((x) => x.vol as number));
    return Math.max(m * 1.12, HIGH_VOL_THRESHOLD * 1.2);
  }, [highVolRows]);

  const highVolTicks = useMemo(
    () => [
      { bottom: "0%", label: pct(0) },
      { bottom: "25%", label: pct(highVolMax * 0.25) },
      { bottom: "50%", label: pct(highVolMax * 0.5) },
      { bottom: "75%", label: pct(highVolMax * 0.75) },
      { bottom: "100%", label: pct(highVolMax) },
    ],
    [highVolMax],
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
            {copy.volatility.title}
          </div>
          <div className="mt-1 text-xs text-[var(--brand-text-dim)]">
            {copy.volatility.subtitlePrefix} {curr?.periodLength ?? 252}
            {copy.volatility.subtitleJoin}
            {curr?.annualizationDays ?? 252}
          </div>
          </div>
          <ProposalChartTooltip text={copy.volatility.tooltip} />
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
        <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
          <div className="text-xs font-medium text-[var(--brand-text-muted)]">
            {copy.volatility.portfolioVolatility}
          </div>
          <div className="mt-1 text-3xl font-semibold text-[var(--brand-text)]">{pct(activeP)}</div>
          <div className="mt-2 text-xs text-[var(--brand-text-dim)]">
            {copy.volatility.profile}:{" "}
            <span
              className={`inline-flex rounded-full border px-2 py-0.5 font-medium ${bandClass(activeBand?.code)}`}
            >
              {activeBand?.label ?? "—"}
            </span>
          </div>
        </div>

        {/* Per-asset table */}
        <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
          <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
            <div className="text-xs font-medium text-[var(--brand-text-muted)]">
              {copy.volatility.perInstrument}
            </div>
            <div className="text-xs text-[var(--brand-text-dim)]">
              {copy.common.read}: {prop?.okSymbols?.length ?? 0} ·{" "}
              {copy.common.unavailable}:{" "}
              {prop?.skipped?.length ?? 0}
            </div>
          </div>

          <div className="mt-3 overflow-hidden rounded-xl border border-[var(--brand-line)]">
            <div
              className="hidden gap-x-6 bg-[rgba(26,30,42,.96)] px-3 py-2 text-xs font-medium text-[var(--brand-text-muted)] md:grid"
              style={{
                gridTemplateColumns:
                  "minmax(0,1fr) minmax(72px,auto) minmax(84px,auto) minmax(132px,auto)",
              }}
            >
              <div>{copy.common.instrument}</div>
              <div className="text-right">{copy.common.weight}</div>
              <div className="text-right">{copy.volatility.volAnn}</div>
              <div className="text-right">{/* action col */}</div>
            </div>

            <div className="divide-y divide-[var(--brand-line)]">
              {proposalRows.length ? (
                proposalRows.map((r) => {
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
                          "minmax(0,1fr) minmax(72px,auto) minmax(84px,auto) minmax(132px,auto)",
                      }}
                    >
                      <div className="min-w-0">
                        <button
                          type="button"
                          onClick={openAsset}
                          className="block text-left hover:underline"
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
                      <div className="text-right text-[var(--brand-text-muted)]">
                        {pctW(r.weight)}
                      </div>
                      <div className="text-right font-medium">{pct(r.vol)}</div>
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
                        <div className="text-right text-sm font-medium">
                          {pct(r.vol)}
                        </div>
                      </div>
                      <div className="mt-2 flex items-center justify-between text-xs text-[var(--brand-text-muted)]">
                        <span>{copy.common.weight}</span>
                        <span>{pctW(r.weight)}</span>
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
                  {copy.volatility.unavailableByInstrument}
                </div>
              )}
            </div>
          </div>

          <div className="mt-3 text-xs text-[var(--brand-text-muted)]">
            {copy.volatility.diag}:{" "}
            <span className="font-medium text-[var(--brand-text)]">
              {pct(active?.portfolioVolAnnualizedDiag)}
            </span>
          </div>

          {prop?.skipped?.length ? (
            <div className="mt-3 rounded-xl border border-[rgba(251,191,36,.28)] bg-[rgba(251,191,36,.10)] p-3 text-xs text-[#fbbf24]">
              {copy.volatility.skipped}:{" "}
              <span className="font-medium">
                {prop.skipped.map((x) => x.symbol).join(", ")}
              </span>
            </div>
          ) : null}
        </div>

        <div className="rounded-xl border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 md:col-span-3">
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-medium text-[var(--brand-text-muted)]">
              {copy.volatility.mostVolatile}
            </div>
            <span className="rounded-md bg-[rgba(248,113,113,.16)] px-2 py-1 text-xs font-semibold text-[#f87171]">
              {copy.volatility.threshold} {(HIGH_VOL_THRESHOLD * 100).toFixed(0)}%
            </span>
          </div>

          <p className="mt-2 text-xs text-[var(--brand-text-muted)]">
            {copy.volatility.thresholdDescription}
          </p>

          {highVolRows.length ? (
            <>
              <div className="mt-3 space-y-3 md:hidden">
                {highVolRows.map((row) => {
                  const widthPct = Math.max(
                    8,
                    (((row.vol as number) - HIGH_VOL_THRESHOLD) /
                      Math.max(highVolMax - HIGH_VOL_THRESHOLD, 0.01)) *
                      100,
                  );

                  return (
                    <div
                      key={`mobile-hv-${row.symbol}`}
                      className="rounded-xl border border-[var(--brand-line)] bg-[rgba(26,30,42,.92)] p-3"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          {nameBySymbol.get(row.symbol.toUpperCase()) ? (
                            <div className="truncate text-sm font-medium text-[var(--brand-text)]">
                              {nameBySymbol.get(row.symbol.toUpperCase())}
                            </div>
                          ) : null}
                          <div className="truncate font-mono text-xs text-[var(--brand-text-dim)]">
                            {row.symbol}
                          </div>
                        </div>
                        <div className="text-xs font-semibold text-[var(--brand-text-muted)]">
                          {pct(row.vol)}
                        </div>
                      </div>
                      <div className="mt-2 h-2.5 w-full rounded-full bg-[var(--brand-line)]">
                        <div
                          className="h-2.5 rounded-full bg-orange-500"
                          style={{ width: `${Math.min(100, widthPct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-3 hidden md:block">
                <div className="relative ml-10 h-60 border-b border-l border-[var(--brand-line)] px-3 pt-4">
                  <div className="absolute -left-10 bottom-0 top-4 w-9 text-[11px] text-[var(--brand-text-dim)]">
                    {highVolTicks.map((tick) => (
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

                  <div
                    className="absolute inset-x-0 border-t-2 border-dashed border-red-400"
                    style={{
                      bottom: `${Math.max(
                        0,
                        Math.min(100, (HIGH_VOL_THRESHOLD / highVolMax) * 100),
                      )}%`,
                    }}
                  />

                  <div className="absolute inset-x-0 bottom-0 top-4 px-2">
                    <div className="flex h-full items-end gap-3">
                      {highVolRows.map((row) => {
                        const barHeightPct = Math.max(
                          6,
                          ((row.vol as number) / highVolMax) * 100,
                        );
                        return (
                          <div
                            key={row.symbol}
                            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end"
                          >
                            <div className="mb-1 text-[11px] font-semibold text-[var(--brand-text-muted)]">
                              {pct(row.vol)}
                            </div>
                            <div
                              className="w-8 max-w-full rounded-t-md bg-orange-500"
                              style={{ height: `${barHeightPct}%` }}
                              title={`${nameBySymbol.get(row.symbol.toUpperCase()) ?? row.symbol} (${row.symbol}): ${pct(row.vol)}`}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-2 ml-10 flex gap-3 px-3">
                  {highVolRows.map((row) => (
                    <div
                      key={`hv-${row.symbol}`}
                      className="min-w-0 flex-1 text-center text-xs font-medium text-[var(--brand-text-muted)]"
                      title={`${nameBySymbol.get(row.symbol.toUpperCase()) ?? row.symbol} (${row.symbol})`}
                    >
                      {shortLabel(row.symbol)}
                    </div>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <div className="mt-3 rounded-xl border border-[rgba(0,212,138,.28)] bg-[rgba(0,212,138,.10)] p-3 text-sm text-[#00d48a]">
              {copy.volatility.noHighVolatility}{" "}
              {(HIGH_VOL_THRESHOLD * 100).toFixed(0)}%.
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
