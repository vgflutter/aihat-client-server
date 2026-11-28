"use client";

import { useMemo, useState } from "react";
import type { PortfolioHolding } from "@/types/portfolio";
import ProposalChartTooltip from "./ProposalChartTooltip";
import ProposalGeographicAllocationCard from "./ProposalGeographicAllocationCard";
import ProposalInvestmentFactorsCard from "./ProposalInvestmentFactorsCard";
import ProposalLiquidityAnalysisCard from "./ProposalLiquidityAnalysisCard";
import ProposalMacroeconomicExposureCard from "./ProposalMacroeconomicExposureCard";
import ProposalPortfolioXrayCard from "./ProposalPortfolioXrayCard";
import ProposalSectorAllocationCard from "./ProposalSectorAllocationCard";
import ProposalVolatilityCard from "./ProposalVolatilityCard";
import { BRAND, PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";
import type {
  PortfolioGeographicAllocationResponse,
  PortfolioLiquidityAnalysisResponse,
  PortfolioSectorAllocationResponse,
  PortfolioVolatilityResponse,
} from "@/services/portfolioService";

type PieSlice = {
  key: string;
  label: string;
  value: number;
  color: string;
};

type ProposalHoldingInput = {
  name?: string | null;
  symbol?: string | null;
  ticker?: string | null;
  weight: number;
};

type Props = {
  holdings: PortfolioHolding[];
  allocation: Record<string, unknown> | null | undefined;
  baseCurrency: string;
  initialAmount?: number;
  initialCurrentVol: PortfolioVolatilityResponse | null;
  initialCurrentGeo: PortfolioGeographicAllocationResponse | null;
  initialCurrentLiquidity: PortfolioLiquidityAnalysisResponse | null;
  initialCurrentSector: PortfolioSectorAllocationResponse | null;
  initialCurrentInvestmentFactors: unknown;
  initialCurrentMacroExposure: unknown;
  proposalHoldings: ProposalHoldingInput[] | null;
  selectedPortfolioId?: string | null;
  onOpenAsset?: (asset: {
    symbol?: string | null;
    isin?: string | null;
    name?: string | null;
    weight?: number | null;
  }) => void;
};

type AnalysisTab = "allocation" | "risk" | "drivers" | "complete";

type AllocationTab = "type" | "currency";

const PIE_COLORS = [
  BRAND.green,
  BRAND.blue,
  BRAND.orange,
  BRAND.purple,
  BRAND.rose,
  BRAND.cyan,
  "#fb923c",
  BRAND.textDim,
];

const ASSET_TYPE_COLORS: Record<string, string> = {
  Equities: BRAND.blue,
  Bonds: BRAND.green,
  Commodities: BRAND.orange,
  Cash: BRAND.purple,
};

const RISK_COLORS: Record<string, string> = {
  Low: BRAND.green,
  Medium: BRAND.orange,
  High: BRAND.rose,
};

function pct(n?: number | null) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return `${n.toFixed(1)}%`;
}

function formatWholeAmount(value?: number | null) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return rounded.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

function money(n: number | null | undefined, currency: string) {
  if (typeof n !== "number" || !Number.isFinite(n)) return "—";
  return `${currency} ${formatWholeAmount(n)}`;
}

function normalizeCurrencyCode(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (!cleaned) return null;
  return cleaned.length >= 3 ? cleaned.slice(0, 3) : null;
}

function getHoldingCurrency(h: PortfolioHolding): string {
  const holding = h as PortfolioHolding & {
    calc?: { priceCcy?: unknown };
    m?: { ccy?: unknown };
    currency?: unknown;
  };
  return (
    normalizeCurrencyCode(holding.calc?.priceCcy) ??
    normalizeCurrencyCode(holding.m?.ccy) ??
    normalizeCurrencyCode(holding.currency) ??
    "UNKNOWN"
  );
}

function buildPie(rows: PieSlice[]) {
  const sanitized = rows
    .map((row) => ({
      ...row,
      value: Number.isFinite(row.value) ? Math.max(0, row.value) : 0,
    }))
    .filter((row) => row.value > 0);

  const total = sanitized.reduce((acc, row) => acc + row.value, 0);
  if (!(total > 0)) {
    return {
      rows: [] as Array<PieSlice & { slicePct: number }>,
      gradient: "conic-gradient(var(--brand-line) 0% 100%)",
    };
  }

  let start = 0;
  const slices: string[] = [];
  const rowsWithPct = sanitized.map((row) => {
    const slicePct = (row.value / total) * 100;
    const end = Math.min(100, start + slicePct);
    slices.push(`${row.color} ${start}% ${end}%`);
    start = end;
    return { ...row, slicePct };
  });

  if (start < 100) slices.push(`var(--brand-line) ${start}% 100%`);
  return {
    rows: rowsWithPct,
    gradient: `conic-gradient(${slices.join(", ")})`,
  };
}

function cardBorder() {
  return "border border-[var(--brand-line)] shadow-[0_2px_8px_rgba(0,0,0,.28)]";
}

function panelClass(tone: "subtle" | "teal" | "warm" | "danger" = "subtle") {
  const base =
    "rounded-[12px] border p-4 shadow-[0_2px_8px_rgba(0,0,0,.22)]";
  if (tone === "teal") {
    return `${base} border-[rgba(0,212,138,.20)] bg-[linear-gradient(135deg,rgba(0,212,138,.08),rgba(19,22,30,.98))]`;
  }
  if (tone === "warm") {
    return `${base} border-[rgba(251,191,36,.22)] bg-[linear-gradient(135deg,rgba(251,191,36,.08),rgba(19,22,30,.98))]`;
  }
  if (tone === "danger") {
    return `${base} border-[rgba(248,113,113,.22)] bg-[linear-gradient(135deg,rgba(248,113,113,.08),rgba(19,22,30,.98))]`;
  }
  return `${base} border-[var(--brand-line)] bg-[var(--brand-bg-card2)]`;
}

function chipClass(tone: "ok" | "idle" | "danger" | "warn" = "idle") {
  const base = "rounded-full border px-2.5 py-1 text-[11px] font-bold";
  if (tone === "ok")
    return `${base} border-[rgba(0,212,138,.26)] bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]`;
  if (tone === "warn")
    return `${base} border-[rgba(251,191,36,.26)] bg-[rgba(251,191,36,.12)] text-[var(--brand-orange)]`;
  if (tone === "danger")
    return `${base} border-[rgba(248,113,113,.26)] bg-[rgba(248,113,113,.12)] text-[var(--brand-rose)]`;
  return `${base} border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)]`;
}

function SectionCard({
  title,
  tooltip,
  children,
}: {
  title: string;
  tooltip?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      className={`${cardBorder()} w-full min-w-0 max-w-full rounded-[14px] bg-[var(--brand-bg-card)] p-3 sm:p-5`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className={`${UI_CLS.cardTitle} min-w-0 break-words`}>
          {title}
        </h2>
        {tooltip ? <ProposalChartTooltip text={tooltip} /> : null}
      </div>
      <div className="mt-4 min-w-0 max-w-full">{children}</div>
    </section>
  );
}

export default function ProposalLegacyChartsSection({
  holdings,
  allocation,
  baseCurrency,
  initialAmount,
  initialCurrentVol,
  initialCurrentGeo,
  initialCurrentLiquidity,
  initialCurrentSector,
  initialCurrentInvestmentFactors,
  initialCurrentMacroExposure,
  proposalHoldings,
  selectedPortfolioId,
  onOpenAsset,
}: Props) {
  const copy = useUiCopy().portfolioProposal.analysis;
  const [activeAnalysisTab, setActiveAnalysisTab] =
    useState<AnalysisTab>("allocation");
  const [activeAllocationTab, setActiveAllocationTab] =
    useState<AllocationTab>("type");

  const assetTypeRows = useMemo<PieSlice[]>(() => {
    const eq = Number(allocation?.equities ?? 0);
    const bd = Number(allocation?.bonds ?? 0);
    const cm = Number(allocation?.commodities ?? 0);
    const cs = Number(allocation?.cash ?? 0);
    return [
      {
        key: "equities",
        label: copy.assetLabels.Equities,
        value: eq,
        color: ASSET_TYPE_COLORS.Equities,
      },
      {
        key: "bonds",
        label: copy.assetLabels.Bonds,
        value: bd,
        color: ASSET_TYPE_COLORS.Bonds,
      },
      {
        key: "commodities",
        label: copy.assetLabels.Commodities,
        value: cm,
        color: ASSET_TYPE_COLORS.Commodities,
      },
      {
        key: "cash",
        label: copy.assetLabels.Cash,
        value: cs,
        color: ASSET_TYPE_COLORS.Cash,
      },
    ].filter((row) => row.value > 0);
  }, [allocation, copy]);

  const assetTypePie = useMemo(() => buildPie(assetTypeRows), [assetTypeRows]);

  const riskAllocation = useMemo(() => {
    const bySymbol = (initialCurrentVol?.assetsBySymbol ?? {}) as Record<
      string,
      { weight?: number; volAnnualized?: number | null }
    >;
    let low = 0;
    let medium = 0;
    let high = 0;
    let covered = 0;

    for (const row of Object.values(bySymbol)) {
      const rawW = Number(row?.weight);
      const normalizedWeight = Number.isFinite(rawW)
        ? rawW > 1
          ? rawW / 100
          : rawW
        : NaN;
      const vol = row?.volAnnualized;
      if (!Number.isFinite(normalizedWeight) || normalizedWeight <= 0) continue;
      if (typeof vol !== "number" || !Number.isFinite(vol)) continue;

      covered += normalizedWeight;
      if (vol < 0.08) low += normalizedWeight;
      else if (vol < 0.15) medium += normalizedWeight;
      else high += normalizedWeight;
    }

    const rows: PieSlice[] = [
      {
        key: "low",
        label: copy.riskLabels.Low,
        value: low * 100,
        color: RISK_COLORS.Low,
      },
      {
        key: "medium",
        label: copy.riskLabels.Medium,
        value: medium * 100,
        color: RISK_COLORS.Medium,
      },
      {
        key: "high",
        label: copy.riskLabels.High,
        value: high * 100,
        color: RISK_COLORS.High,
      },
    ].filter((row) => row.value > 0);

    return { rows, coverage: covered * 100 };
  }, [copy, initialCurrentVol]);

  const riskPie = useMemo(
    () => buildPie(riskAllocation.rows),
    [riskAllocation.rows],
  );

  const currencyExposure = useMemo(() => {
    const buckets = new Map<string, { weight: number; count: number }>();

    for (const holding of holdings) {
      if (typeof holding.weight !== "number" || !Number.isFinite(holding.weight))
        continue;
      if (holding.weight <= 0) continue;

      const currency = getHoldingCurrency(holding);
      const prev = buckets.get(currency) ?? { weight: 0, count: 0 };
      prev.weight += holding.weight;
      prev.count += 1;
      buckets.set(currency, prev);
    }

    const rows = Array.from(buckets.entries())
      .map(([currency, value]) => ({
        currency,
        weight: value.weight,
        count: value.count,
        isBase: currency === baseCurrency,
      }))
      .sort((a, b) => b.weight - a.weight);

    const coverage = rows.reduce((acc, row) => acc + row.weight, 0);
    return { rows, coverage };
  }, [baseCurrency, holdings]);

  const currencyExposurePie = useMemo(() => {
    const rows = currencyExposure.rows.map((row, index) => ({
      ...row,
      color: PIE_COLORS[index % PIE_COLORS.length],
      slice: Math.max(0, Math.min(row.weight, 100)),
    }));

    let start = 0;
    const slices: string[] = [];
    for (const row of rows) {
      const end = Math.min(100, start + row.slice);
      slices.push(`${row.color} ${start}% ${end}%`);
      start = end;
      if (start >= 100) break;
    }

    if (start < 100) slices.push(`var(--brand-line) ${start}% 100%`);

    return {
      rows,
      gradient: slices.length
        ? `conic-gradient(${slices.join(", ")})`
        : "conic-gradient(var(--brand-line) 0% 100%)",
    };
  }, [currencyExposure.rows]);

  return (
    <section className="w-full min-w-0 max-w-full space-y-6">
      <div
        className={`${PROPOSAL_CLS.infoStrip} flex min-w-0 max-w-full items-start gap-2`}
      >
        <span aria-hidden>💡</span>
        <div>{copy.intro}</div>
      </div>

      <div className="flex max-w-full gap-0 overflow-x-auto border-b-2 border-[var(--brand-line)] scrollbar-none">
        {[
          { key: "allocation" as const, label: copy.tabs.allocation },
          { key: "risk" as const, label: copy.tabs.risk },
          { key: "drivers" as const, label: copy.tabs.drivers },
          { key: "complete" as const, label: copy.tabs.complete },
        ].map((tab) => {
          const active = activeAnalysisTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveAnalysisTab(tab.key)}
              className={[
                "whitespace-nowrap border-b-2 px-5 py-3 text-[13px] font-bold transition",
                active
                  ? "border-[var(--brand-green)] text-[var(--brand-text)]"
                  : "border-transparent text-[var(--brand-text-muted)] hover:text-[var(--brand-text)]",
              ].join(" ")}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeAnalysisTab === "allocation" ? (
        <div className="flex max-w-full gap-0 overflow-x-auto border-b border-[var(--brand-line)] scrollbar-none">
          {[
            { key: "type" as const, label: copy.allocationTabs.type },
            { key: "currency" as const, label: copy.allocationTabs.currency },
          ].map((tab) => {
            const active = activeAllocationTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveAllocationTab(tab.key)}
                className={[
                  "whitespace-nowrap border-b-2 px-5 py-2.5 text-[12.5px] font-bold transition",
                  active
                    ? "border-[var(--brand-green)] text-[var(--brand-text)]"
                    : "border-transparent text-[var(--brand-text-muted)] hover:text-[var(--brand-text)]",
                ].join(" ")}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {activeAnalysisTab === "complete" ||
      (activeAnalysisTab === "allocation" && activeAllocationTab === "type") ? (
      <SectionCard
        title={copy.assetType.title}
        tooltip={copy.assetType.tooltip}
      >
        <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[280px_minmax(0,1fr)] md:items-center">
          <div className="mx-auto w-full max-w-52">
            <div
              className="relative aspect-square w-full rounded-full"
              style={{ background: assetTypePie.gradient }}
              aria-label={copy.assetType.ariaLabel}
              role="img"
            >
              <div className="absolute inset-[18%] rounded-full bg-[var(--brand-bg-card)] shadow-[inset_0_1px_0_rgba(255,255,255,.04)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <div className={UI_CLS.cardEyebrow}>
                    {copy.assetType.center}
                  </div>
                  <div className="text-xl font-extrabold text-[var(--brand-text)]">
                    {pct(assetTypeRows.reduce((acc, row) => acc + row.value, 0))}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
            {assetTypeRows.length === 0 ? (
              <div className={UI_CLS.cardBodyTight}>—</div>
            ) : (
              assetTypeRows.map((row) => (
                <div
                  key={`asset-${row.key}`}
                  className="flex items-center justify-between rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                      {row.label}
                    </span>
                  </div>
                  <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                    {pct(row.value)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </SectionCard>
      ) : null}

      {activeAnalysisTab === "complete" || activeAnalysisTab === "risk" ? (
      <SectionCard
        title={copy.riskAllocation.title}
        tooltip={copy.riskAllocation.tooltip}
      >
        <div className={panelClass("subtle")}>
          <p className={UI_CLS.cardBodyTight}>
            {copy.riskAllocation.description}
          </p>
          {hasIncompleteCoverage(riskAllocation.coverage) ? (
            <p className="mt-2 text-[11px] text-[var(--brand-text-dim)]">
              {copy.common.coverageWeights}: {pct(riskAllocation.coverage)}
            </p>
          ) : null}
        </div>

        <div className="mt-4 grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 md:grid-cols-[280px_minmax(0,1fr)] md:items-center">
          <div className="mx-auto w-full max-w-52">
            <div
              className="relative aspect-square w-full rounded-full"
              style={{ background: riskPie.gradient }}
              aria-label={copy.riskAllocation.ariaLabel}
              role="img"
            >
              <div className="absolute inset-[18%] rounded-full bg-[var(--brand-bg-card)] shadow-[inset_0_1px_0_rgba(255,255,255,.04)]" />
              <div className="absolute inset-0 flex items-center justify-center">
                <div className="text-center">
                  <div className={UI_CLS.cardEyebrow}>
                    {copy.riskAllocation.center}
                  </div>
                  <div className="text-xl font-extrabold text-[var(--brand-text)]">
                    {pct(
                      riskAllocation.rows.reduce((acc, row) => acc + row.value, 0),
                    )}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-3">
            {riskAllocation.rows.length === 0 ? (
              <div className={UI_CLS.cardBodyTight}>
                {copy.riskAllocation.unavailable}
              </div>
            ) : (
              riskAllocation.rows.map((row) => (
                <div
                  key={`risk-${row.key}`}
                  className="flex items-center justify-between rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-2"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: row.color }}
                    />
                    <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                      {row.label}
                    </span>
                  </div>
                  <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                    {pct(row.value)}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </SectionCard>
      ) : null}

      {activeAnalysisTab === "complete" ||
      (activeAnalysisTab === "allocation" && activeAllocationTab === "currency") ? (
      <SectionCard
        title={copy.currency.title}
        tooltip={copy.currency.tooltip}
      >
        <div className={panelClass("subtle")}>
          <p className={UI_CLS.cardBodyTight}>
            {copy.currency.descriptionBefore}{" "}
            <span className="font-bold text-[var(--brand-text)]">
              {baseCurrency}
            </span>.
          </p>
          {hasIncompleteCoverage(currencyExposure.coverage) ? (
            <p className="mt-2 text-[11px] text-[var(--brand-text-dim)]">
              {copy.common.coverageWeights}: {pct(currencyExposure.coverage)}
            </p>
          ) : null}
        </div>

        <div className="mt-4 overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)]">
          {currencyExposure.rows.length === 0 ? (
            <div className={`p-4 ${UI_CLS.cardBodyTight}`}>—</div>
          ) : (
            <div>
              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 border-b border-[var(--brand-line)] p-4 md:grid-cols-[280px_minmax(0,1fr)] md:items-center">
                <div className="mx-auto w-full max-w-52">
                  <div
                    className="relative aspect-square w-full rounded-full"
                    style={{ background: currencyExposurePie.gradient }}
                    aria-label={copy.currency.ariaLabel}
                    role="img"
                  >
                    <div className="absolute inset-[18%] rounded-full bg-[var(--brand-bg-card)] shadow-[inset_0_1px_0_rgba(255,255,255,.04)]" />
                    <div className="absolute inset-0 flex items-center justify-center">
                      <div className="text-center">
                        <div className={UI_CLS.cardEyebrow}>
                          {copy.currency.base}
                        </div>
                        <div className="text-xl font-extrabold text-[var(--brand-text)]">
                          {baseCurrency}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 sm:grid-cols-2">
                  {currencyExposurePie.rows.map((row) => (
                    <div
                      key={`legend-${row.currency}`}
                      className="flex items-center justify-between rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-2"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                          {row.currency}
                        </span>
                        {row.isBase ? (
                          <span className={chipClass("ok")}>
                            {copy.common.base}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                        {pct(row.weight)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="hidden md:block">
                <table className="w-full table-fixed text-left text-sm">
                  <colgroup>
                    <col style={{ width: "30%" }} />
                    <col style={{ width: "16%" }} />
                    <col style={{ width: "14%" }} />
                    <col style={{ width: "40%" }} />
                  </colgroup>
                  <thead className="border-b border-[var(--brand-line)] bg-[var(--brand-bg-card2)]">
                    <tr>
                      <th className="px-4 py-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                        {copy.currency.currency}
                      </th>
                      <th className="px-4 py-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                        {copy.common.weight}
                      </th>
                      <th className="px-4 py-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                        {copy.common.holdings}
                      </th>
                      <th className="px-4 py-3 text-[11px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                        {copy.common.share}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--brand-line)]">
                    {currencyExposurePie.rows.map((row) => (
                      <tr key={row.currency} className="align-top">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-2">
                            <span
                              className="inline-block h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: row.color }}
                            />
                            <span className="font-bold text-[var(--brand-text)]">
                              {row.currency}
                            </span>
                            {row.isBase ? (
                              <span className={chipClass("ok")}>
                                {copy.common.base}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-bold text-[var(--brand-text)]">
                          {pct(row.weight)}
                        </td>
                        <td className="px-4 py-3 font-bold text-[var(--brand-text)]">
                          {row.count}
                        </td>
                        <td className="px-4 py-3">
                          <div className="h-2.5 w-full rounded-full bg-[var(--brand-line)]">
                            <div
                              className="h-2.5 rounded-full"
                              style={{
                                width: `${row.slice}%`,
                                backgroundColor: row.color,
                              }}
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 p-4 md:hidden">
                {currencyExposurePie.rows.map((row) => (
                  <div
                    key={`mobile-currency-${row.currency}`}
                    className="rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: row.color }}
                        />
                        <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                          {row.currency}
                        </span>
                        {row.isBase ? (
                          <span className={chipClass("ok")}>
                            {copy.common.base}
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[12.5px] font-bold text-[var(--brand-text)]">
                        {pct(row.weight)}
                      </span>
                    </div>

                    <div className="mt-3 h-2.5 w-full rounded-full bg-[var(--brand-line)]">
                      <div
                        className="h-2.5 rounded-full"
                        style={{
                          width: `${row.slice}%`,
                          backgroundColor: row.color,
                        }}
                      />
                    </div>

                    <div className="mt-3 flex items-center justify-between text-xs text-[var(--brand-text-muted)]">
                      <span>{copy.common.holdings}</span>
                      <span className="font-bold text-[var(--brand-text)]">{row.count}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </SectionCard>
      ) : null}

      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-6">
        {activeAnalysisTab === "complete" || activeAnalysisTab === "risk" ? (
        <ProposalLiquidityAnalysisCard
          initialCurrentLiquidity={initialCurrentLiquidity}
          proposalHoldings={proposalHoldings}
          onOpenAsset={onOpenAsset}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "allocation" ? (
        <ProposalPortfolioXrayCard
          portfolioId={selectedPortfolioId}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "allocation" ? (
        <ProposalSectorAllocationCard
          portfolioId={selectedPortfolioId}
          initialCurrentSector={initialCurrentSector}
          proposalHoldings={proposalHoldings}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "drivers" ? (
        <ProposalInvestmentFactorsCard
          initialCurrentInvestmentFactors={initialCurrentInvestmentFactors}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "drivers" ? (
        <ProposalMacroeconomicExposureCard
          initialCurrentMacroExposure={initialCurrentMacroExposure}
          proposalHoldings={proposalHoldings}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "allocation" ? (
        <ProposalGeographicAllocationCard
          portfolioId={selectedPortfolioId}
          initialCurrentGeo={initialCurrentGeo}
          proposalHoldings={proposalHoldings}
        />
        ) : null}
        {activeAnalysisTab === "complete" || activeAnalysisTab === "risk" ? (
        <ProposalVolatilityCard
          initialCurrentVol={initialCurrentVol}
          proposalHoldings={proposalHoldings}
          onOpenAsset={onOpenAsset}
        />
        ) : null}
      </div>

      {typeof initialAmount === "number" ? (
        <div className="hidden">{money(initialAmount, baseCurrency)}</div>
      ) : null}
    </section>
  );
}
