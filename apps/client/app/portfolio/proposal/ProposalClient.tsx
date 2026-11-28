"use client";

import InternalPageFrame from "@/components/InternalPageFrame";
import PortfolioDataSourcesNote from "@/components/portfolio/PortfolioDataSourcesNote";
import BrandProgressBar from "@/components/BrandProgressBar";
import InstrumentRowsTable, {
  type InstrumentTableBadge,
  type InstrumentTableRow,
} from "@/components/portfolio/InstrumentRowsTable";
import PortfolioDashboardPanel from "@/components/dashboard/PortfolioDashboardPanel";
import PrintReportButton from "@/components/PrintReportButton";
import ConfirmModal from "@/components/ConfirmModal";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { MarketProfile } from "@/components/market/MarketProfileCard";
import type {
  PortfolioDocDTO,
  PortfolioExecution,
  PortfolioHolding,
  PortfolioListItemDTO,
  PortfolioPolicyAlignmentReview,
  PortfolioPreferenceAlignmentReview,
  PortfolioSourceImportReview,
} from "@/types/portfolio";
import type { PerformanceDataMethod } from "@/types/performance";
import {
  BRAND,
  PROPOSAL_CLS,
  UI_CLS,
  primaryBtnStyle,
} from "@/lib/brand";
import ProposalAssistantCard from "./ProposalAssistantCard";
import ImportedPortfolioDiffCard from "./ImportedPortfolioDiffCard";
import ProposalLegacyChartsSection from "./ProposalLegacyChartsSection";
import PortfolioBrokerPrintReport from "./PortfolioBrokerPrintReport";
import { useUiCopy, useUiLocale } from "@/components/i18n/UiLocaleProvider";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import type {
  PortfolioGeographicAllocationResponse,
  PortfolioLiquidityAnalysisResponse,
  PortfolioSectorAllocationResponse,
  PortfolioVolatilityResponse,
} from "@/services/portfolioService";
import {
  aiArtifactStatusFromRemote,
  type AiArtifactStatus,
  type RemoteAiArtifactAvailability,
  type RemoteAiArtifactStatus,
} from "@/lib/portfolio/ai-artifacts";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { hasIncompleteCoverage } from "@/lib/portfolio/coverage";
import { portfolioDisplayAllocation, formatDisplayWeight } from "@/lib/portfolio/display-allocation";
import { getPortfolioPreferenceThemeLabel } from "@/lib/portfolio/preference-themes";
import {
  hasCompleteProductCostCoverage,
  isPerformanceShareable,
} from "@/lib/portfolio/client-report-integrity";

export type ProposalTabKey =
  | "composition"
  | "instruments"
  | "performance"
  | "analysis";

type Props = {
  data: PortfolioDocDTO;
  isPremium: boolean;
  initialCurrentVol: PortfolioVolatilityResponse | null;
  initialCurrentGeo: PortfolioGeographicAllocationResponse | null;
  initialCurrentLiquidity: PortfolioLiquidityAnalysisResponse | null;
  initialCurrentSector: PortfolioSectorAllocationResponse | null;
  initialCurrentInvestmentFactors: unknown;
  initialCurrentMacroExposure: unknown;
  initialTab?: ProposalTabKey;
  performanceSummary?: {
    base: string;
    investedAmount: number | null;
    currentValue: number | null;
    pnlPct: number | null;
    pnlValue: number | null;
    updatedAt: string | null;
    coverageWeight: number | null;
    holdingsCount: number;
    dataMethod?: PerformanceDataMethod | null;
  } | null;
  periodicPlan?: {
    amount: number;
    frequency: "monthly" | "quarterly" | "yearly";
    currency: string | null;
    initialAmount: number | null;
  } | null;
  proposalHoldings: Array<{
    name?: string | null;
    symbol?: string | null;
    ticker?: string | null;
    weight: number;
  }> | null;
  portfolioHealthCheck?: PortfolioHealthCheckPayload | null;
  profileChangeNotice?: {
    profileUpdatedAt: string;
    portfolioUpdatedAt: string;
  } | null;
  portfolioList?: PortfolioListItemDTO[];
  portfolioLimitReached?: boolean;
};

type PieSlice = {
  key: string;
  label: string;
  value: number;
  color: string;
  description?: string;
};

type BreakdownRow = {
  label: string;
  value: number;
  color: string;
};

type DisplayHolding = PortfolioHolding & {
  symbol?: string | null;
  amount?: number;
  displayWeightPct?: number | null;
  href?: string | null;
};

type InstrumentCategory =
  | "Azioni"
  | "Obbligazioni"
  | "Materie prime"
  | "Multi-asset"
  | "Crypto"
  | "Prodotti strutturati"
  | "Liquidita";

type InstrumentTone = "blue" | "green" | "amber" | "purple" | "orange";

type AiSnapshotsStatusPayload = {
  portfolioFingerprint?: string | null;
  availability?: {
    diagnosis?: RemoteAiArtifactAvailability | null;
    rebalance?: RemoteAiArtifactAvailability | null;
  } | null;
  artifacts?: {
    diagnosis?: RemoteAiArtifactStatus | null;
    rebalance?: RemoteAiArtifactStatus | null;
  } | null;
};

export type PortfolioHealthCheckPayload = {
  score?: number | null;
  status?: "healthy" | "watch" | "attention" | "critical" | string | null;
  source?: string | null;
  engine?: string | null;
  checkIntervalDays?: number | null;
  primaryAction?: "diagnosis" | "rebalance" | string | null;
  primaryDriver?: HealthCheckDriver | null;
  drivers?: HealthCheckDriver[] | null;
  lastCheckedAt?: string | null;
  nextCheckAt?: string | null;
  fromCache?: boolean;
};

type HealthCheckDriver = {
  type?: "positive" | "negative" | string | null;
  code?: string | null;
  impact?: number | null;
  action?: "diagnosis" | "rebalance" | string | null;
  metric?: Record<string, unknown> | null;
};

type InstrumentTag = {
  label: string;
  tone: InstrumentTone;
};

type ApiErr = { error: string; message?: string };

type HistoryPoint = {
  date: string;
  close: number;
  volume: number | null;
  perfPct: number;
  index100: number;
};

type HistoryOk = {
  asOf: string;
  symbol: string;
  adj: "dividend" | "light" | "full";
  points: HistoryPoint[];
};

type DrawerMarketState = {
  loading: boolean;
  assetKey?: string | null;
  profile?: MarketProfile | null;
  profileError?: ApiErr | null;
  profileStatus?: number;
  history?: HistoryOk | null;
  historyError?: ApiErr | null;
  historyStatus?: number;
};

type UiCopy = ReturnType<typeof useUiCopy>;
type ProposalCopy = UiCopy["portfolioProposal"];

type OpenAssetSheetInput = {
  symbol?: string | null;
  isin?: string | null;
  name?: string | null;
  weight?: number | null;
};

const PIE_COLORS = [
  "#4f8ef7",
  "#00d48a",
  "#fbbf24",
  "#a78bfa",
  "#f97316",
  "#2dd4bf",
  "#f87171",
  "#94a3b8",
];

const CATEGORY_COLORS: Record<InstrumentCategory, string> = {
  Azioni: "#4f8ef7",
  Obbligazioni: "#00d48a",
  "Materie prime": "#fbbf24",
  "Multi-asset": "#2dd4bf",
  Crypto: "#f97316",
  "Prodotti strutturati": "#f87171",
  Liquidita: "#a78bfa",
};

const NEED_COLORS: Record<string, string> = {
  Crescita: "#f97316",
  Risparmio: "#4f8ef7",
  "Integrazione del reddito": "#a78bfa",
};

function pct(value?: number | null, digits = 0) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

function numericLocale(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function formatWholeAmount(value?: number | null, locale: UiLocale = "it") {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value);
  return new Intl.NumberFormat(numericLocale(locale), {
    maximumFractionDigits: 0,
  }).format(rounded);
}

function normalizeCurrencyCode(value: unknown) {
  const currency = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function moneyPrecise(
  value?: number | null,
  currency?: string | null,
  locale: UiLocale = "it",
) {
  if (typeof value !== "number" || !Number.isFinite(value) || !currency) {
    return "—";
  }
  const formatted = new Intl.NumberFormat(numericLocale(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return `${currency} ${formatted}`;
}

const isFiniteNumber = (n: unknown): n is number =>
  typeof n === "number" && Number.isFinite(n);

const fmtFixed = (n: unknown, digits = 2) =>
  isFiniteNumber(n) ? n.toFixed(digits) : "—";

const fmtInt = (n: unknown) =>
  isFiniteNumber(n) ? String(Math.round(n)) : "—";

function plusFixed(n: unknown, digits = 2) {
  if (!isFiniteNumber(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}`;
}

function plusPct(n: unknown, digits = 2) {
  if (!isFiniteNumber(n)) return "—";
  return `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;
}

function rangePerformancePct(points: HistoryPoint[]) {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;

  if (
    isFiniteNumber(first.index100) &&
    isFiniteNumber(last.index100) &&
    first.index100 !== 0
  ) {
    return (last.index100 / first.index100 - 1) * 100;
  }

  if (
    isFiniteNumber(first.close) &&
    isFiniteNumber(last.close) &&
    first.close !== 0
  ) {
    return (last.close / first.close - 1) * 100;
  }

  return null;
}

function inferDistributionCode(
  item: MarketProfile,
): "accumulating" | "distributing" | null {
  if (item.distributionPolicy && item.distributionPolicy !== "unknown") {
    return item.distributionPolicy;
  }

  const name = String(item.companyName || "").toUpperCase();
  if (/\bACC\b/.test(name) || /\b1C\b/.test(name)) return "accumulating";
  if (/\bDIST\b/.test(name) || /\bDIS\b/.test(name) || /\b1D\b/.test(name)) {
    return "distributing";
  }

  return null;
}

function addressLine(item: MarketProfile) {
  return [item.address, item.city, item.state, item.zip]
    .filter(Boolean)
    .join(", ");
}

function rangeParts(range?: string | null) {
  if (!range) return null;
  const parts = range
    .split("-")
    .map((part) => Number(part.trim()))
    .filter((part) => Number.isFinite(part));
  if (parts.length < 2) return null;
  return { min: parts[0], max: parts[1] };
}

function printPercent(value: unknown, locale: UiLocale, fraction = false) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const normalized = fraction ? value * 100 : value;
  return `${normalized.toLocaleString(locale === "it" ? "it-IT" : "en-GB", {
    maximumFractionDigits: 1,
  })}%`;
}

function inferIssuer(name?: string | null) {
  const value = (name ?? "").toLowerCase();
  if (value.includes("ishares")) return "iShares (BlackRock)";
  if (value.includes("vanguard")) return "Vanguard";
  if (value.includes("xtrackers")) return "DWS / Xtrackers";
  if (value.includes("invesco")) return "Invesco";
  if (value.includes("amundi")) return "Amundi";
  if (value.includes("ubs")) return "UBS";
  return null;
}

function categoryFromAssetClass(
  assetClass?: string | null,
  categoryId?: string | null,
  productType?: string | null,
): InstrumentCategory | null {
  const normalizedProductType = (productType ?? "").trim().toLowerCase();
  if (
    ["certificate", "certificates", "structured note", "structured product"].includes(
      normalizedProductType,
    )
  ) {
    return "Prodotti strutturati";
  }
  if ((categoryId ?? "").trim().toUpperCase() === "ALT_CRYPTO_ETP_SAT") {
    return "Crypto";
  }
  const value = (assetClass ?? "").trim().toLowerCase();
  if (value === "structured_products" || value === "structured products") {
    return "Prodotti strutturati";
  }
  if (value === "equity" || value === "equities" || value === "stock" || value === "stocks") {
    return "Azioni";
  }
  if (value === "bond" || value === "bonds" || value === "fixed_income" || value === "fixed income") {
    return "Obbligazioni";
  }
  if (value === "commodity" || value === "commodities") {
    return "Materie prime";
  }
  if (value === "cash" || value === "liquidity" || value === "money_market" || value === "money market") {
    return "Liquidita";
  }
  return null;
}

function inferInstrumentCategory(
  name?: string | null,
  assetClass?: string | null,
  categoryId?: string | null,
  productType?: string | null,
): InstrumentCategory {
  const assetClassCategory = categoryFromAssetClass(
    assetClass,
    categoryId,
    productType,
  );
  if (
    assetClassCategory === "Prodotti strutturati" ||
    assetClassCategory === "Crypto" ||
    assetClassCategory === "Liquidita"
  ) {
    return assetClassCategory;
  }

  const value = (name ?? "").toLowerCase();
  if (
    value.includes("multi-asset") ||
    value.includes("multi asset") ||
    value.includes("multi trends")
  ) {
    return "Multi-asset";
  }
  if (
    value.includes("overnight") ||
    value.includes("money market") ||
    value.includes("cash") ||
    value.includes("rate swap")
  ) {
    return "Liquidita";
  }
  if (
    value.includes("gold") ||
    value.includes("commodity") ||
    value.includes("commodities")
  ) {
    return "Materie prime";
  }
  if (
    value.includes("bond") ||
    value.includes("obbligaz") ||
    value.includes("aggregate") ||
    value.includes("govt") ||
    value.includes("credit") ||
    value.includes("fixed maturity") ||
    value.includes("high yield") ||
    value.includes("capital securities") ||
    value.includes("financial debt") ||
    value.includes("short-term") ||
    /\bcorp\b|corporate/.test(value) ||
    value.includes("hedged") ||
    value.includes("0-3yr") ||
    value.includes("inflation linked")
  ) {
    return "Obbligazioni";
  }
  if (assetClassCategory) return assetClassCategory;
  return "Azioni";
}

function allocationHasPositiveValues(allocation: Record<string, unknown>) {
  return (
    Number(allocation.equities ?? 0) > 0 ||
    Number(allocation.bonds ?? 0) > 0 ||
    Number(allocation.commodities ?? 0) > 0 ||
    Number(allocation.cash ?? 0) > 0 ||
    Number(allocation.structured_products ?? 0) > 0
  );
}

function allocationFromHoldings(holdings: PortfolioHolding[]) {
  const totals = {
    equities: 0,
    bonds: 0,
    commodities: 0,
    cash: 0,
    structured_products: 0,
  };

  holdings.forEach((holding) => {
    const weight = Number(holding.weight ?? 0);
    if (!(weight > 0)) return;

    const category = inferInstrumentCategory(
      holding.name,
      holding.assetClass,
      holding.categoryId,
      holding.productType,
    );
    if (category === "Obbligazioni") totals.bonds += weight;
    else if (category === "Prodotti strutturati") {
      totals.structured_products += weight;
    }
    else if (category === "Materie prime" || category === "Crypto") {
      // Il contratto API mantiene le quattro asset class storiche: la crypto
      // resta nel bucket tecnico commodities, ma viene mostrata separatamente.
      totals.commodities += weight;
    }
    else if (category === "Liquidita") totals.cash += weight;
    else totals.equities += weight;
  });

  return totals;
}

function normalizeProposalWarnings(value: unknown, narrative: string) {
  if (!Array.isArray(value)) return [];

  const visibleNarrative = narrative.replace(/\s+/g, " ").trim().toLowerCase();
  const seen = new Set<string>();
  const warnings: string[] = [];

  for (const item of value) {
    if (typeof item !== "string") continue;
    const warning = item.replace(/\s+/g, " ").trim();
    const normalized = warning.toLowerCase();
    if (!warning || seen.has(normalized) || visibleNarrative.includes(normalized)) {
      continue;
    }
    if (/\b(k|cat|qc|h|ht|x|mw)\s*=|ETF_EQ|ETF_BD|ETF_CM|ETF_MM|CASH_|EQ_|BD_|CM_/i.test(warning)) {
      continue;
    }
    seen.add(normalized);
    warnings.push(warning);
    if (warnings.length >= 3) break;
  }

  return warnings;
}

function ensureRequiredProposalWarning(warnings: string[], requiredWarning: string) {
  const normalizedRequired = requiredWarning.replace(/\s+/g, " ").trim().toLowerCase();
  const remaining = warnings.filter(
    (warning) => warning.replace(/\s+/g, " ").trim().toLowerCase() !== normalizedRequired,
  );
  return [requiredWarning, ...remaining].slice(0, 3);
}

function sanitizeCustomerFacingNarrative(value: string, locale: UiLocale) {
  const normalized = value.replace(/\s+/g, " ").trim();
  if (!normalized) return "";

  const internalDirectEditNarratives = [
    /sono stati aggiornati strumenti e budget senza chiedere una nuova costruzione ai:?\s*i pesi finali derivano dai nuovi importi target\.?/gi,
    /instruments and budgets were updated without requesting a new ai construction:?\s*the final weights derive from the new target amounts\.?/gi,
  ];

  const replacement =
    locale === "it"
      ? "Strumenti e importi sono stati aggiornati secondo le tue indicazioni."
      : "Instruments and amounts were updated according to your instructions.";

  return internalDirectEditNarratives
    .reduce((text, pattern) => text.replace(pattern, replacement), normalized)
    .trim();
}

function categoryLabel(category: InstrumentCategory, copy: ProposalCopy) {
  if (category === "Multi-asset") return "Multi-asset";
  return copy.composition.categories[category]?.label ?? category;
}

function categoryDescription(category: InstrumentCategory, copy: ProposalCopy) {
  if (category === "Multi-asset") {
    return "Strumenti che combinano più classi di attivo; il dettaglio economico richiede look-through.";
  }
  return copy.composition.categories[category]?.description;
}

function needLabel(need: string, copy: ProposalCopy) {
  return (
    copy.composition.needs[need as keyof typeof copy.composition.needs]
      ?.label ?? need
  );
}

function needDescription(need: string, copy: ProposalCopy) {
  return copy.composition.needs[need as keyof typeof copy.composition.needs]
    ?.description;
}

function compositionTagsForHolding(
  holding: DisplayHolding,
  copy: ProposalCopy,
): InstrumentTag[] {
  const name = holding.name.toLowerCase();
  const category = inferInstrumentCategory(
    holding.name,
    holding.assetClass,
    holding.categoryId,
    holding.productType,
  );
  const baseTone: Record<InstrumentCategory, InstrumentTone> = {
    Azioni: "blue",
    Obbligazioni: "green",
    "Materie prime": "amber",
    "Multi-asset": "green",
    Crypto: "orange",
    "Prodotti strutturati": "orange",
    Liquidita: "purple",
  };
  const tags: InstrumentTag[] = [
    { label: categoryLabel(category, copy), tone: baseTone[category] },
  ];

  if (name.includes("hedged")) tags.push({ label: "EUR Hedged", tone: "blue" });
  if (/\bcorp\b|corporate/.test(name))
    tags.push({ label: copy.instruments.tags.corporate, tone: "purple" });
  if (name.includes("inflation"))
    tags.push({ label: copy.instruments.tags.inflation, tone: "amber" });

  return tags;
}

function needTagForCategory(
  category: InstrumentCategory,
  copy: ProposalCopy,
): InstrumentTag {
  if (category === "Obbligazioni") {
    return { label: needLabel("Risparmio", copy), tone: "blue" };
  }
  if (
    category === "Materie prime" ||
    category === "Multi-asset" ||
    category === "Liquidita"
  ) {
    return {
      label: needLabel("Integrazione del reddito", copy),
      tone: "purple",
    };
  }
  if (category === "Prodotti strutturati") {
    return { label: needLabel("Risparmio", copy), tone: "amber" };
  }
  return { label: needLabel("Crescita", copy), tone: "orange" };
}

function tagStyle(tone: InstrumentTone) {
  const byTone: Record<InstrumentTone, { color: string; background: string }> =
    {
      blue: { color: BRAND.blue, background: "rgba(79,142,247,.12)" },
      green: { color: BRAND.green, background: "rgba(0,212,138,.12)" },
      amber: { color: BRAND.orange, background: "rgba(251,191,36,.13)" },
      purple: { color: BRAND.purple, background: "rgba(167,139,250,.14)" },
      orange: { color: "#fb923c", background: "rgba(249,115,22,.14)" },
    };

  return byTone[tone];
}

function tableBadgeFromTag(
  tag: InstrumentTag,
  showDot = false,
): InstrumentTableBadge {
  const style = tagStyle(tag.tone);
  return {
    label: tag.label,
    color: style.color,
    background: style.background,
    showDot,
  };
}

function donutValueStyle(value: string) {
  const digits = value.replace(/\D/g, "").length;

  if (digits <= 4) {
    return {
      fontSize: "38px",
      letterSpacing: "-0.05em",
      lineHeight: "0.9",
      fontVariantNumeric: "tabular-nums",
    };
  }

  if (digits <= 6) {
    return {
      fontSize: "27px",
      letterSpacing: "-0.05em",
      lineHeight: "0.92",
      fontVariantNumeric: "tabular-nums",
    };
  }

  if (digits <= 7) {
    return {
      fontSize: "22px",
      letterSpacing: "-0.04em",
      lineHeight: "0.92",
      fontVariantNumeric: "tabular-nums",
    };
  }

  return {
    fontSize: "18px",
    letterSpacing: "-0.03em",
    lineHeight: "0.95",
    fontVariantNumeric: "tabular-nums",
  };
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
      total: 0,
      rows: [] as Array<PieSlice & { slicePct: number }>,
      gradient: "conic-gradient(#232738 0% 100%)",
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

  if (start < 100) slices.push(`#232738 ${start}% 100%`);

  return {
    total,
    rows: rowsWithPct,
    gradient: `conic-gradient(${slices.join(", ")})`,
  };
}

function ProposalCard({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={`${PROPOSAL_CLS.card} ${className}`}>{children}</div>;
}

function PortfolioPacPlanCard({
  plan,
  baseCurrency,
  copy,
  locale,
}: {
  plan: Props["periodicPlan"];
  baseCurrency: string | null;
  copy: ProposalCopy["performance"]["pacPlan"];
  locale: UiLocale;
}) {
  if (
    !plan ||
    typeof plan.amount !== "number" ||
    !Number.isFinite(plan.amount) ||
    plan.amount <= 0
  ) {
    return null;
  }

  if (
    plan.frequency !== "monthly" &&
    plan.frequency !== "quarterly" &&
    plan.frequency !== "yearly"
  ) {
    return null;
  }

  const currency = normalizeCurrencyCode(plan.currency) ?? baseCurrency;
  if (!currency) return null;

  const frequencyLabel = copy.frequency[plan.frequency];
  const contribution = `${moneyPrecise(plan.amount, currency, locale)} / ${frequencyLabel}`;

  return (
    <div className="rounded-[12px] border border-[rgba(45,212,191,.16)] bg-[rgba(13,15,20,.68)] px-3.5 py-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between">
        <div className={UI_CLS.cardEyebrow}>{copy.title}</div>
        <Link
          href="/investor"
          className="w-fit text-[11px] font-bold leading-5 text-[var(--brand-blue)] transition hover:opacity-85"
        >
          {copy.edit}
        </Link>
      </div>

      <div className="mt-3 rounded-[10px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.66)] px-3 py-2.5">
        <div className={UI_CLS.cardMetricLabel}>{copy.periodicContribution}</div>
        <div className="mt-1.5 text-[14px] font-extrabold leading-none text-[var(--brand-text)]">
          {contribution}
        </div>
      </div>
    </div>
  );
}

function PortfolioProductCostPanel({
  productCost,
  copy,
  locale,
}: {
  productCost: Record<string, unknown> | null;
  copy: ProposalCopy["composition"]["productCost"];
  locale: UiLocale;
}) {
  const annualRatePct = isFiniteNumber(productCost?.annualRatePct)
    ? productCost.annualRatePct
    : null;
  const annualAmount = isFiniteNumber(productCost?.annualAmount)
    ? productCost.annualAmount
    : null;
  const coveragePct = isFiniteNumber(productCost?.coveragePct)
    ? productCost.coveragePct
    : null;
  const currency = normalizeCurrencyCode(productCost?.currency);
  const incompleteCoverage = hasIncompleteCoverage(coveragePct);

  return (
    <div className="max-w-2xl">
      <div className={UI_CLS.cardTitle}>
        {incompleteCoverage
          ? locale === "it"
            ? "Costo noto sulle sole posizioni coperte"
            : "Known cost on covered positions only"
          : copy.title}
      </div>
      {annualRatePct != null ? (
        <>
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-3">
              <div className={UI_CLS.cardMetricLabel}>{copy.annualRate}</div>
              <div className="mt-2 text-xl font-extrabold text-[var(--brand-text)]">
                {pct(annualRatePct, 2)}
              </div>
            </div>
            <div className="rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-3">
              <div className={UI_CLS.cardMetricLabel}>{copy.annualAmount}</div>
              <div className="mt-2 text-xl font-extrabold text-[var(--brand-text)]">
                {moneyPrecise(annualAmount, currency, locale)}
              </div>
            </div>
          </div>
          {incompleteCoverage ? (
            <div className="mt-3 rounded-[9px] border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.08)] px-3 py-2.5 text-xs font-bold leading-5 text-[var(--brand-text-muted)]">
              {copy.coverage}: {pct(coveragePct, 0)}. {locale === "it"
                ? "Il costo complessivo del portafoglio non è stimabile con affidabilità."
                : "The portfolio's total cost cannot be estimated reliably."}
            </div>
          ) : null}
        </>
      ) : (
        <p className="mt-3 text-sm text-[var(--brand-text-muted)]">
          {copy.unavailable}
        </p>
      )}
      <p className="mt-3 text-xs leading-5 text-[var(--brand-text-muted)]">
        {copy.note}
      </p>
    </div>
  );
}

function SectionTip({ children }: { children: ReactNode }) {
  return (
    <div className={PROPOSAL_CLS.infoStrip}>
      <div className="flex items-start gap-2">
        <span className="text-sm" aria-hidden>
          💡
        </span>
        <div>{children}</div>
      </div>
    </div>
  );
}

function PremiumBadge(_props: { label: string }) { return null; }

function LockedAdvancedAction({
  label,
  description,
  title,
  premiumLabel,
}: {
  label: string;
  description?: string;
  title: string;
  premiumLabel: string;
}) {
  return (
    <span
      className="flex min-h-[104px] flex-col justify-between gap-4 rounded-[8px] border px-4 py-4 text-[13px] font-bold"
      style={{
        borderColor: BRAND.line,
        backgroundColor: "rgba(13,15,20,.44)",
        color: "rgba(232,236,244,.52)",
      }}
      aria-disabled="true"
      title={title}
    >
      <span className="min-w-0">
        <span className="block">{label}</span>
        {description ? (
          <span className="mt-1 block text-[11px] font-semibold leading-snug text-[var(--brand-text-dim)]">
            {description}
          </span>
        ) : null}
      </span>
      <span className="flex items-center justify-between gap-3">
        <PremiumBadge label={premiumLabel} />
        <span className="text-base leading-none" aria-hidden>
          →
        </span>
      </span>
    </span>
  );
}

function AdvancedAction({
  href,
  label,
  description,
  status,
  copy,
  onClick,
}: {
  href: string;
  label: string;
  description?: string;
  status?: AiArtifactStatus<unknown> | null;
  copy: ProposalCopy["actions"];
  onClick?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const isCached = !!status?.isFresh;
  const days = String(status?.daysRemaining ?? 0);
  const isRebalance = href.includes("rebalance");
  const cachedTitle = isRebalance
    ? copy.rebalanceSavedTitle
    : copy.diagnosisSavedTitle;
  const cachedBody = (
    isRebalance ? copy.rebalanceSavedBody : copy.diagnosisSavedBody
  ).replace("{days}", days);

  return (
    <Link
      href={href}
      onClick={onClick}
      title={isCached ? copy.cachedTooltip : undefined}
      className={[
        "group flex min-h-[104px] flex-col justify-between gap-4 rounded-[8px] border px-4 py-4 no-underline transition",
        isCached
          ? "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text)] hover:border-[rgba(0,212,138,.34)]"
          : "border-[var(--brand-line)] bg-[rgba(13,15,20,.44)] text-[var(--brand-text)] hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-bg-card2)]",
      ].join(" ")}
    >
      <span className="min-w-0 flex-1">
        {isCached ? (
          <span className="mb-3 inline-flex rounded-full border border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.10)] px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-green)]">
            {copy.savedState}
          </span>
        ) : null}
        <span className="block text-[14px] font-extrabold leading-tight">
          {isCached ? cachedTitle : label}
        </span>
        {isCached ? (
          <span className="mt-3 block text-[11.5px] font-semibold leading-snug text-[var(--brand-text-dim)]">
            {cachedBody}
          </span>
        ) : description ? (
          <span className="mt-3 block text-[11.5px] font-semibold leading-snug text-[var(--brand-text-dim)]">
            {description}
          </span>
        ) : null}
      </span>
      {isCached ? (
        <span className="ml-auto inline-flex w-fit items-center justify-center rounded-[6px] border border-[var(--brand-line-strong)] bg-[rgba(13,15,20,.42)] px-3 py-1.5 text-[11px] font-extrabold text-[var(--brand-text)] transition group-hover:border-[rgba(0,212,138,.36)]">
          {copy.openSaved}
        </span>
      ) : (
        <span className="ml-auto text-base leading-none text-[var(--brand-text-dim)] transition group-hover:text-[var(--brand-green)]" aria-hidden>
          →
        </span>
      )}
    </Link>
  );
}

function normalizeRiskLabel(
  raw: unknown,
  copy: ProposalCopy,
  fallbackVol?: number | null,
) {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (value === "conservative") {
    return {
      level: "conservative" as const,
      label: copy.composition.riskLabels.conservative,
      color: BRAND.green,
    };
  }
  if (value === "balanced") {
    return {
      level: "balanced" as const,
      label: copy.composition.riskLabels.balanced,
      color: BRAND.orange,
    };
  }
  if (value === "aggressive") {
    return {
      level: "aggressive" as const,
      label: copy.composition.riskLabels.aggressive,
      color: BRAND.rose,
    };
  }
  if (typeof fallbackVol === "number" && Number.isFinite(fallbackVol)) {
    if (fallbackVol < 0.08)
      return {
        level: "conservative" as const,
        label: copy.composition.riskLabels.conservative,
        color: BRAND.green,
      };
    if (fallbackVol < 0.15)
      return {
        level: "balanced" as const,
        label: copy.composition.riskLabels.balanced,
        color: BRAND.orange,
      };
    return {
      level: "aggressive" as const,
      label: copy.composition.riskLabels.aggressive,
      color: BRAND.rose,
    };
  }
  return {
    level: "balanced" as const,
    label: copy.composition.riskLabels.balanced,
    color: BRAND.orange,
  };
}

function normalizeHealthScore(value: unknown) {
  const score = typeof value === "number" && Number.isFinite(value) ? value : 0;
  return Math.max(0, Math.min(100, Math.round(score)));
}

function healthTone(status: PortfolioHealthCheckPayload["status"], score: number) {
  const normalized = typeof status === "string" ? status : "";
  if (normalized === "healthy" || score >= 80) {
    return { color: BRAND.green };
  }
  if (normalized === "watch" || score >= 65) {
    return { color: BRAND.blue };
  }
  if (normalized === "attention" || score >= 50) {
    return { color: BRAND.orange };
  }
  return { color: BRAND.rose };
}

function healthStatusKey(
  status: PortfolioHealthCheckPayload["status"],
  score: number,
) {
  const normalized = typeof status === "string" ? status : "";
  if (normalized === "healthy" || score >= 80) return "healthy" as const;
  if (normalized === "watch" || score >= 65) return "watch" as const;
  if (normalized === "attention" || score >= 50)
    return "attention" as const;
  return "critical" as const;
}

function healthDriverLabel(
  driver: HealthCheckDriver | null | undefined,
  copy: ProposalCopy["healthCheck"],
) {
  const code = typeof driver?.code === "string" ? driver.code : "";
  const labels = copy.drivers as Record<string, string>;
  return labels[code] ?? labels.portfolio_ok;
}

function healthDriverTitle(
  driver: HealthCheckDriver | null | undefined,
  copy: ProposalCopy["healthCheck"],
) {
  const code = typeof driver?.code === "string" ? driver.code : "";
  const labels = copy.driverTitles as Record<string, string>;
  return labels[code] ?? copy.findingLabel;
}

function healthDate(value: string | null | undefined, locale: UiLocale) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-US", {
    day: "2-digit",
    month: "short",
  })
    .format(date)
    .replace(/\./g, "");
}

function PortfolioHealthCheckCard({
  health,
  copy,
  compositionCopy,
  riskMeta,
  locale,
  isPremium,
  diagnosisHref,
  rebalanceHref,
  onDiagnosisClick,
  onRebalanceClick,
}: {
  health: PortfolioHealthCheckPayload | null;
  copy: ProposalCopy["healthCheck"];
  compositionCopy: ProposalCopy["composition"];
  riskMeta: ReturnType<typeof normalizeRiskLabel>;
  locale: UiLocale;
  isPremium: boolean;
  diagnosisHref: string;
  rebalanceHref: string;
  onDiagnosisClick: (event: MouseEvent<HTMLAnchorElement>) => void;
  onRebalanceClick: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const riskLevels = [
    {
      key: "conservative" as const,
      label: compositionCopy.lowRisk,
      color: BRAND.green,
    },
    {
      key: "balanced" as const,
      label: compositionCopy.riskLabels.balanced,
      color: BRAND.orange,
    },
    {
      key: "aggressive" as const,
      label: compositionCopy.highRisk,
      color: BRAND.rose,
    },
  ];
  const riskBlock = (
    <div className="mt-5 rounded-[10px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.32)] px-4 py-4">
      <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]">
        {copy.riskTitle}
      </div>
      <div className="mt-4 grid grid-cols-3 gap-1.5">
        {riskLevels.map((level) => {
          const active = riskMeta.level === level.key;
          return (
            <div
              key={level.key}
              className="rounded-[7px] border px-1.5 py-2 text-center text-[9px] font-extrabold uppercase tracking-[0.08em]"
              style={{
                borderColor: active ? level.color : "var(--brand-line)",
                backgroundColor: active
                  ? `${level.color}1f`
                  : "rgba(255,255,255,.02)",
                color: active ? level.color : "var(--brand-text-dim)",
              }}
            >
              {level.label}
            </div>
          );
        })}
      </div>
      <p className="mt-3 text-[10.5px] font-semibold leading-4 text-[var(--brand-text-dim)]">
        {copy.riskHelp}
      </p>
    </div>
  );

  if (!health) {
    return (
      <ProposalCard className="p-5">
        <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-muted)]">
          {copy.kicker}
        </div>
        <div className="mt-1 text-[14px] font-extrabold text-[var(--brand-text)]">
          {copy.unavailableTitle}
        </div>
        <p className="mt-2 text-[11px] font-semibold leading-5 text-[var(--brand-text-muted)]">
          {copy.unavailableBody}
        </p>
        {riskBlock}
      </ProposalCard>
    );
  }

  const score = normalizeHealthScore(health.score);
  const tone = healthTone(health.status, score);
  const statusKey = healthStatusKey(health.status, score);
  const status = copy.status[statusKey];
  const primaryDriver =
    health.primaryDriver ??
    (Array.isArray(health.drivers) ? health.drivers[0] : null) ??
    null;
  const negativeDrivers = Array.isArray(health.drivers)
    ? health.drivers.filter((driver) => driver?.type === "negative")
    : primaryDriver?.type === "negative"
      ? [primaryDriver]
      : [];
  const findingSummary =
    negativeDrivers.length === 0
      ? copy.findings.none
      : negativeDrivers.length === 1
        ? copy.findings.one
        : copy.findings.many.replace(
            "{count}",
            String(negativeDrivers.length),
          );
  const action =
    health.primaryAction === "rebalance" ||
    primaryDriver?.action === "rebalance"
      ? "rebalance"
      : "diagnosis";
  const actionHref = action === "rebalance" ? rebalanceHref : diagnosisHref;
  const actionLabel =
    action === "rebalance" ? copy.actions.rebalance : copy.actions.diagnosis;
  const checkInterval =
    typeof health.checkIntervalDays === "number" && health.checkIntervalDays > 0
      ? String(health.checkIntervalDays)
      : "15";

  return (
    <ProposalCard className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-muted)]">
            {copy.kicker}
          </div>
          <h3 className="mt-2 text-[17px] font-extrabold leading-tight text-[var(--brand-text)]">
            {copy.title}
          </h3>
        </div>
        <div
          className="shrink-0 text-right"
          aria-label={`${copy.scoreAria} ${score}`}
        >
          <div className="text-[30px] font-black leading-none text-[var(--brand-text)]">
            {score}
          </div>
          <div className="mt-1 text-[9px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
            /100
          </div>
        </div>
      </div>

      <div className="mt-5 h-2 overflow-hidden rounded-full bg-[rgba(255,255,255,.08)]">
        <div
          className="h-full rounded-full transition-[width]"
          style={{ width: `${score}%`, backgroundColor: tone.color }}
        />
      </div>

      <div className="mt-4">
        <p className="text-[13px] font-extrabold" style={{ color: tone.color }}>
          {status}
        </p>
        <p className="mt-1 text-[12px] font-semibold leading-5 text-[var(--brand-text-muted)]">
          {copy.statusSummary[statusKey]} {findingSummary}
        </p>
      </div>

      {negativeDrivers.length > 0 ? (
        <div className="mt-5 rounded-[10px] border border-amber-400/25 bg-amber-400/[.07] px-4 py-3.5">
          <p className="text-[9px] font-extrabold uppercase tracking-[0.14em] text-amber-300">
            {copy.findingLabel}
          </p>
          <h4 className="mt-1.5 text-[13px] font-extrabold text-[var(--brand-text)]">
            {healthDriverTitle(primaryDriver, copy)}
          </h4>
          <p className="mt-1 text-[11.5px] font-semibold leading-5 text-[var(--brand-text-muted)]">
            {healthDriverLabel(primaryDriver, copy)}
          </p>
        </div>
      ) : null}

      {riskBlock}

      <div className="mt-4 border-t border-[var(--brand-line)] pt-4">
        <div className="grid grid-cols-2 gap-3 text-[10.5px] font-bold text-[var(--brand-text-dim)]">
          <span>
            {copy.lastCheck}<br />
            <strong className="mt-0.5 inline-block text-[var(--brand-text-muted)]">
              {healthDate(health.lastCheckedAt, locale)}
            </strong>
          </span>
          <span className="text-right">
            {copy.nextCheck}<br />
            <strong className="mt-0.5 inline-block text-[var(--brand-text-muted)]">
              {healthDate(health.nextCheckAt, locale)}
            </strong>
          </span>
        </div>
        <p className="mt-3 text-[10px] font-semibold leading-4 text-[var(--brand-text-dim)]">
          {copy.everyDays.replace("{days}", checkInterval)}
        </p>
      </div>

      <div className="mt-5">
        {isPremium ? (
          <Link
            href={actionHref}
            onClick={
              action === "rebalance" ? onRebalanceClick : onDiagnosisClick
            }
            className="inline-flex w-full items-center justify-center rounded-[8px] border border-[var(--brand-line-strong)] bg-[rgba(13,15,20,.32)] px-3 py-2.5 text-[13px] font-extrabold text-[var(--brand-text)] no-underline transition hover:border-[rgba(0,212,138,.36)] hover:text-[var(--brand-green)]"
          >
            {actionLabel}
          </Link>
        ) : (
          <span
            className="inline-flex w-full items-center justify-center gap-2 rounded-[8px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.36)] px-3 py-2 text-[12px] font-extrabold text-[var(--brand-text-muted)]"
            title={copy.lockedTitle}
          >
            {actionLabel}
            <PremiumBadge label={copy.premiumBadge} />
          </span>
        )}
      </div>
    </ProposalCard>
  );
}

function formatNoticeDate(value: string, locale: UiLocale) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-US", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  })
    .format(date)
    .replace(/\./g, "");
}

function portfolioOriginLabel(item: PortfolioListItemDTO, locale: UiLocale) {
  const method = item.portfolioMeta?.importMethod;
  if (method === "generic_file") {
    return locale === "it" ? "File importato" : "Imported file";
  }
  if (method === "manual_isin") {
    return locale === "it" ? "ISIN manuali" : "Manual ISINs";
  }
  if (method === "csv" || method === "pdf") return method.toUpperCase();
  if (item.portfolioMeta?.origin === "imported") {
    return locale === "it" ? "Importato" : "Imported";
  }
  return locale === "it" ? "Proposta" : "Proposal";
}

function portfolioDisplayTitle(
  item: PortfolioListItemDTO,
  index: number,
  locale: UiLocale,
) {
  if (item.portfolioMeta?.origin === "imported") {
    return locale === "it" ? "Portafoglio importato" : "Imported portfolio";
  }
  return locale === "it"
    ? `Portafoglio ${index + 1}`
    : `Portfolio ${index + 1}`;
}

function portfolioAmountLabel(item: PortfolioListItemDTO, locale: UiLocale) {
  const input =
    item.portfolioInput && typeof item.portfolioInput === "object"
      ? (item.portfolioInput as Record<string, unknown>)
      : null;
  const amount =
    typeof input?.amount === "number"
      ? input.amount
      : typeof input?.initialAmount === "number"
        ? input.initialAmount
        : null;
  const currency = normalizeCurrencyCode(input?.baseCurrency);
  return moneyPrecise(amount, currency, locale);
}

function portfolioMenuMetaLabel(item: PortfolioListItemDTO, locale: UiLocale) {
  const holdingsCount = Array.isArray(item.portfolioResult?.holdings)
    ? item.portfolioResult.holdings.length
    : 0;
  const instruments = locale === "it" ? "strumenti" : "instruments";
  return `${portfolioAmountLabel(
    item,
    locale,
  )} · ${portfolioOriginLabel(item, locale)} · ${holdingsCount} ${instruments}`;
}

function PortfolioHeaderSwitcher({
  portfolios,
  selectedPortfolioId,
  locale,
  isSwitching,
  portfolioHref,
  onSelect,
}: {
  portfolios: PortfolioListItemDTO[];
  selectedPortfolioId: string | null;
  locale: UiLocale;
  isSwitching: boolean;
  portfolioHref: (portfolioId: string) => string;
  onSelect: (portfolioId: string) => void;
}) {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    function handlePointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setIsOpen(false);
    }

    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  if (portfolios.length < 2) return null;

  const selectedPortfolio =
    portfolios.find((item) => item.id === selectedPortfolioId) ??
    portfolios.find((item) => item.isDefault === true) ??
    portfolios[0];
  const label = locale === "it" ? "Portafoglio" : "Portfolio";
  const loadingLabel = locale === "it" ? "Carico..." : "Loading...";
  const countTitle =
    locale === "it"
      ? `${portfolios.length} portafogli`
      : `${portfolios.length} portfolios`;

  function selectPortfolio(portfolioId: string) {
    setIsOpen(false);
    onSelect(portfolioId);
  }

  return (
    <div
      ref={menuRef}
      className="relative flex w-full min-w-0 flex-col items-end gap-1 sm:w-auto"
    >
      <button
        type="button"
        disabled={isSwitching}
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="group flex min-h-9 w-full items-center gap-2 rounded-[9px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-2.5 py-1.5 text-left shadow-[0_8px_24px_rgba(0,0,0,.16)] transition hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-bg-card)] disabled:cursor-wait disabled:opacity-80 sm:w-[300px]"
      >
        <span
          className={[
            "h-2 w-2 shrink-0 rounded-full",
            isSwitching
              ? "animate-pulse bg-[var(--brand-orange)]"
              : "bg-[var(--brand-green)]",
          ].join(" ")}
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[11.5px] font-extrabold leading-tight text-[var(--brand-text)]">
            {portfolioDisplayTitle(
              selectedPortfolio,
              portfolios.findIndex((item) => item.id === selectedPortfolio.id),
              locale,
            )}
          </span>
          <span className="mt-0.5 block truncate text-[10px] font-semibold leading-tight text-[var(--brand-text-muted)]">
            {isSwitching
              ? loadingLabel
              : portfolioAmountLabel(selectedPortfolio, locale)}{" "}
            · {portfolioOriginLabel(selectedPortfolio, locale)}
          </span>
        </span>
        <span
          className="hidden shrink-0 rounded-full border border-[var(--brand-line)] bg-[rgba(255,255,255,.035)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--brand-text-muted)] lg:inline-flex"
          title={countTitle}
          aria-label={countTitle}
        >
          {portfolios.length}
        </span>
        <span className="relative flex h-4 w-5 shrink-0 items-center justify-end">
          {isSwitching ? (
            <BrandProgressBar size="xs" className="w-5" />
          ) : (
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className={[
                "h-4 w-4 text-[var(--brand-text-muted)] transition",
                isOpen ? "rotate-180" : "rotate-0",
              ].join(" ")}
              aria-hidden
            >
              <path
                d="M5 8l5 5 5-5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          )}
        </span>
      </button>

      {isOpen ? (
        <div
          role="menu"
          className="absolute left-0 right-0 top-[calc(100%+6px)] z-[80] max-h-[70vh] overflow-hidden rounded-[10px] border border-[var(--brand-line)] bg-[rgba(15,18,26,.98)] p-1 shadow-[0_22px_70px_rgba(0,0,0,.45)] backdrop-blur sm:left-auto sm:w-[360px]"
        >
          <div className="px-2 py-0.5 text-[8.5px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]">
            {label}
          </div>
          <div className="max-h-[280px] overflow-y-auto pr-0.5">
            {portfolios.map((item, index) => {
              const isSelected = item.id === selectedPortfolio.id;
              const href = portfolioHref(item.id);
              return (
                <Link
                  key={item.id}
                  href={href}
                  role="menuitemradio"
                  aria-checked={isSelected}
                  aria-disabled={isSelected || isSwitching}
                  onClick={(event) => {
                    if (isSelected || isSwitching) {
                      event.preventDefault();
                      return;
                    }
                    selectPortfolio(item.id);
                  }}
                  className={[
                    "flex w-full items-center gap-2 rounded-[8px] px-2 py-1.5 text-left transition",
                    isSelected
                      ? "bg-[rgba(0,212,138,.10)] text-[var(--brand-text)]"
                      : "text-[var(--brand-text-muted)] hover:bg-[rgba(255,255,255,.055)] hover:text-[var(--brand-text)]",
                    isSelected || isSwitching
                      ? "cursor-default"
                      : "cursor-pointer",
                  ].join(" ")}
                >
                  <span
                    className={[
                      "h-2 w-2 shrink-0 rounded-full",
                      isSelected
                        ? "bg-[var(--brand-green)]"
                        : "bg-[var(--brand-text-dim)]",
                    ].join(" ")}
                    aria-hidden
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[11.5px] font-extrabold">
                      {portfolioDisplayTitle(item, index, locale)}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-[var(--brand-text-muted)]">
                      {portfolioMenuMetaLabel(item, locale)}
                    </span>
                  </span>
                  {isSelected ? (
                    <svg
                      viewBox="0 0 20 20"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      className="h-3.5 w-3.5 shrink-0 text-[var(--brand-green)]"
                      aria-hidden
                    >
                      <path
                        d="M5 10.5l3 3 7-7"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  ) : null}
                </Link>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PortfolioSwitchLoader({ locale }: { locale: UiLocale }) {
  const label =
    locale === "it"
      ? "Carico il portafoglio selezionato..."
      : "Loading selected portfolio...";

  return (
    <div className="mb-3 overflow-hidden rounded-[10px] border border-[rgba(0,212,138,.18)] bg-[rgba(0,212,138,.045)] px-3 py-2.5">
      <div className="text-[12.5px] font-bold text-[var(--brand-text)]">
        <span>{label}</span>
      </div>
      <BrandProgressBar size="xs" className="mt-2" label={label} />
    </div>
  );
}

function NewPortfolioAction({
  portfolioLimitReached,
  isPremium,
  hasMultiplePortfolios,
  portfolioCount,
  portfolioLimit,
  locale,
  label,
  mobile = false,
}: {
  portfolioLimitReached: boolean;
  isPremium: boolean;
  hasMultiplePortfolios: boolean;
  portfolioCount: number;
  portfolioLimit: number;
  locale: UiLocale;
  label: string;
  mobile?: boolean;
}) {
  const widthClass = mobile ? "w-full" : "";

  if (!portfolioLimitReached) {
    return (
      <Link
        href="/portfolio/create?mode=new"
        className={`inline-flex items-center justify-center gap-2 rounded-[12px] px-4.5 py-2 text-[13.5px] font-bold text-[#071224] transition hover:bg-[#00bf7c] ${widthClass}`}
        style={primaryBtnStyle()}
      >
        + {label}
      </Link>
    );
  }

  if (!isPremium) {
    return (
      <Link
        href="/portfolio/create?mode=new"
        className={`inline-flex items-center justify-center gap-2 rounded-[12px] border border-[rgba(0,212,138,.28)] bg-[rgba(0,212,138,.08)] px-4 py-2 text-[13px] font-extrabold text-[var(--brand-green)] transition hover:bg-[rgba(0,212,138,.14)] ${widthClass}`}
      >
        + {label} · Premium
      </Link>
    );
  }

  if (!hasMultiplePortfolios) {
    return (
      <span
        className={`inline-flex items-center justify-center rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-4 py-2 text-[13px] font-extrabold text-[var(--brand-text-muted)] ${widthClass}`}
      >
        {portfolioCount}/{portfolioLimit}{" "}
        {locale === "it" ? "portafogli" : "portfolios"}
      </span>
    );
  }

  return null;
}

export default function ProposalClient({
  data,
  isPremium,
  initialCurrentVol,
  initialCurrentGeo,
  initialCurrentLiquidity,
  initialCurrentSector,
  initialCurrentInvestmentFactors,
  initialCurrentMacroExposure,
  initialTab = "composition",
  performanceSummary,
  periodicPlan = null,
  proposalHoldings,
  portfolioHealthCheck = null,
  profileChangeNotice,
  portfolioList = [],
  portfolioLimitReached = false,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const uiCopy = useUiCopy();
  const copy = uiCopy.portfolioProposal;
  const analysisCopy = uiCopy.portfolioAnalysis;
  const rebalanceCopy = uiCopy.portfolioRebalance;
  const { locale } = useUiLocale();
  const [activeTab, setActiveTab] = useState<ProposalTabKey>(initialTab);
  const [compositionMode, setCompositionMode] = useState<
    "categorie" | "bisogni" | "costi"
  >("categorie");
  const mobileTabsRef = useRef<HTMLDivElement | null>(null);
  const mobileTabButtonRefs = useRef<
    Partial<Record<ProposalTabKey, HTMLButtonElement | null>>
  >({});
  const mobileTabsScrollFrameRef = useRef<number | null>(null);
  const mobileProgrammaticTabRef = useRef<ProposalTabKey | null>(null);
  const tabContentRef = useRef<HTMLDivElement | null>(null);
  const previousAnimatedTabRef = useRef<ProposalTabKey>(initialTab);
  const [resetting, setResetting] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isDiagnosisModalOpen, setIsDiagnosisModalOpen] = useState(false);
  const [isRebalanceModalOpen, setIsRebalanceModalOpen] = useState(false);
  const [isCheckingDiagnosisStatus, setIsCheckingDiagnosisStatus] =
    useState(false);
  const [isCheckingRebalanceStatus, setIsCheckingRebalanceStatus] =
    useState(false);
  const [isWhyOpen, setIsWhyOpen] = useState(true);
  const [
    dismissedPolicyAlignmentPortfolioId,
    setDismissedPolicyAlignmentPortfolioId,
  ] = useState<string | null>(null);
  const [selectedHolding, setSelectedHolding] = useState<DisplayHolding | null>(
    null,
  );
  const [healthCheck, setHealthCheck] =
    useState<PortfolioHealthCheckPayload | null>(portfolioHealthCheck);
  const [switchingPortfolioId, setSwitchingPortfolioId] = useState<
    string | null
  >(null);

  const result = data.portfolioResult as Record<string, unknown> | null;
  const policyAlignmentReview: PortfolioPolicyAlignmentReview | null =
    data.portfolioResult?.policyAlignmentReview ?? null;
  const sourceImportReview: PortfolioSourceImportReview | null =
    data.portfolioResult?.sourceImportReview ?? null;
  const preferenceAlignmentReview: PortfolioPreferenceAlignmentReview | null =
    data.portfolioResult?.preferenceAlignmentReview ?? null;
  const productCost =
    result?.productCost &&
    typeof result.productCost === "object" &&
    !Array.isArray(result.productCost)
      ? (result.productCost as Record<string, unknown>)
      : null;
  const portfolioInputRecord = useMemo(
    () =>
      data.portfolioInput && typeof data.portfolioInput === "object"
        ? (data.portfolioInput as Record<string, unknown>)
        : null,
    [data.portfolioInput],
  );
  const visiblePortfolioList = useMemo<PortfolioListItemDTO[]>(() => {
    const list = portfolioList.filter(
      (item) =>
        typeof item.id === "string" &&
        item.id.length > 0 &&
        item.portfolioState === "valid" &&
        !!item.portfolioResult,
    );

    if (list.length) return list;

    if (data.portfolioState !== "valid" || !data.portfolioResult) return [];
    return [
      {
        id: data.portfolioId ?? "current",
        isDefault: data.defaultPortfolioId === data.portfolioId,
        portfolioInput: data.portfolioInput,
        portfolioMeta: data.portfolioMeta,
        portfolioState: "valid",
        portfolioDataIssue: data.portfolioDataIssue,
        portfolioResult: data.portfolioResult,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
      },
    ];
  }, [
    data.createdAt,
    data.defaultPortfolioId,
    data.portfolioDataIssue,
    data.portfolioId,
    data.portfolioInput,
    data.portfolioMeta,
    data.portfolioResult,
    data.portfolioState,
    data.updatedAt,
    portfolioList,
  ]);
  const portfolioLimit =
    typeof data.portfolioLimit === "number"
      ? data.portfolioLimit
      : Math.max(2, visiblePortfolioList.length);
  const selectedPortfolioId =
    data.portfolioId ??
    visiblePortfolioList.find((item) => item.isDefault === true)?.id ??
    visiblePortfolioList[0]?.id ??
    null;
  const selectedPortfolioQuery =
    selectedPortfolioId && selectedPortfolioId !== "current"
      ? `?portfolioId=${encodeURIComponent(selectedPortfolioId)}`
      : "";
  const portfolioScopedHref = (path: string) =>
    `${path}${selectedPortfolioQuery}`;
  const rebalanceHref = portfolioScopedHref("/portfolio/rebalance");
  const confirmedRecentRebalanceHref = `${rebalanceHref}${
    rebalanceHref.includes("?") ? "&" : "?"
  }recentConfirmed=1`;
  const diagnosisHref = portfolioScopedHref("/portfolio/analysis");
  const portfolioProposalHref = (portfolioId: string) => {
    const params = new URLSearchParams({ portfolioId });
    if (activeTab !== "composition") params.set("tab", activeTab);
    return `/portfolio/proposal?${params.toString()}`;
  };
  const hasMultiplePortfolios = visiblePortfolioList.length > 1;
  const isPortfolioSwitching =
    !!switchingPortfolioId && selectedPortfolioId !== switchingPortfolioId;
  const showPolicyAlignmentNotice =
    data.portfolioMeta?.origin === "imported" &&
    data.portfolioMeta?.importMode === "as_imported" &&
    policyAlignmentReview?.status === "outside_policy" &&
    dismissedPolicyAlignmentPortfolioId !== (selectedPortfolioId ?? "current");
  const showSourceImportDiff =
    data.portfolioMeta?.origin === "imported" &&
    data.portfolioMeta?.importMode !== "as_imported" &&
    !!sourceImportReview &&
    (sourceImportReview.excludedHoldings.length > 0 ||
      (sourceImportReview.addedHoldings?.length ?? 0) > 0);
  const preferenceDeviations =
    preferenceAlignmentReview?.deviations?.filter(
      (deviation) =>
        deviation.code === "EXPLICIT_PREFERENCE_NOT_REPRESENTED",
    ) ?? [];
  const fxPreferenceDeviation =
    policyAlignmentReview?.preferenceDeviations?.find(
      (deviation) => deviation.code === "FX_PREFERENCE_DEVIATION",
    ) ?? null;

  useEffect(() => {
    setHealthCheck(portfolioHealthCheck);
  }, [portfolioHealthCheck]);

  useEffect(() => {
    if (!switchingPortfolioId) return;

    const targetStillExists = visiblePortfolioList.some(
      (item) => item.id === switchingPortfolioId,
    );
    if (selectedPortfolioId === switchingPortfolioId || !targetStillExists) {
      setSwitchingPortfolioId(null);
    }
  }, [selectedPortfolioId, switchingPortfolioId, visiblePortfolioList]);

  useEffect(() => {
    if (!switchingPortfolioId) return;

    const timeoutId = window.setTimeout(() => {
      setSwitchingPortfolioId(null);
    }, 8000);
    return () => window.clearTimeout(timeoutId);
  }, [switchingPortfolioId]);
  const holdings = useMemo<PortfolioHolding[]>(
    () =>
      Array.isArray(result?.holdings)
        ? (result.holdings as PortfolioHolding[])
        : [],
    [result],
  );
  const execution = useMemo<PortfolioExecution | null>(() => {
    if (!result?.execution || typeof result.execution !== "object") return null;
    return result.execution as PortfolioExecution;
  }, [result]);
  const executionByIsin = useMemo(() => {
    const rows = new Map<string, PortfolioExecution["holdings"][number]>();
    execution?.holdings?.forEach((holding) => {
      const isin = String(holding.isin ?? "").trim().toUpperCase();
      if (isin) rows.set(isin, holding);
    });
    return rows;
  }, [execution]);
  const allocation = useMemo<Record<string, unknown>>(
    () => {
      const rawAllocation =
        result?.asset_allocation && typeof result.asset_allocation === "object"
          ? (result.asset_allocation as Record<string, unknown>)
          : {};

      if (allocationHasPositiveValues(rawAllocation)) {
        return rawAllocation;
      }

      return allocationFromHoldings(holdings);
    },
    [holdings, result],
  );
  const resultError =
    result?.error && typeof result.error === "object"
      ? (result.error as Record<string, unknown>)
      : null;
  const resultErrorMessage =
    typeof resultError?.message === "string"
      ? resultError.message
      : result?.error
        ? JSON.stringify(result.error)
        : null;
  const performancePortfolio = useMemo(
    () => ({
      summary: typeof result?.summary === "string" ? result.summary : undefined,
      summary_en:
        typeof result?.summary_en === "string" ? result.summary_en : undefined,
      createdAt: data.createdAt ?? null,
      updatedAt: data.updatedAt ?? null,
      asset_allocation: allocation,
      holdings,
    }),
    [
      allocation,
      data.createdAt,
      data.updatedAt,
      holdings,
      result?.summary,
      result?.summary_en,
    ],
  );
  const [aiActionStatus, setAiActionStatus] = useState<{
    diagnosis: AiArtifactStatus<unknown> | null;
    rebalance: AiArtifactStatus<unknown> | null;
  }>({ diagnosis: null, rebalance: null });
  const [aiActionAvailability, setAiActionAvailability] = useState<{
    diagnosis: RemoteAiArtifactAvailability | null;
    rebalance: RemoteAiArtifactAvailability | null;
  }>({ diagnosis: null, rebalance: null });
  const isRecentRebalanceRecommendation =
    aiActionAvailability.rebalance?.isRecommended === false &&
    !aiActionStatus.rebalance?.isFresh;

  function handleDiagnosisAction(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (isCheckingDiagnosisStatus) return;

    void (async () => {
      setIsCheckingDiagnosisStatus(true);
      try {
        const response = await fetch(
          `/api/bff/portfolio/ai-snapshots/status${selectedPortfolioQuery}`,
          { cache: "no-store" },
        ).catch(() => null);
        const payload = response?.ok
          ? ((await response.json().catch(() => null)) as
              | AiSnapshotsStatusPayload
              | null)
          : null;
        const remoteDiagnosis = aiArtifactStatusFromRemote<unknown>(
          "diagnosis",
          payload?.artifacts?.diagnosis,
        );

        setAiActionAvailability({
          diagnosis: payload?.availability?.diagnosis ?? null,
          rebalance: payload?.availability?.rebalance ?? null,
        });
        setAiActionStatus((current) => ({
          ...current,
          diagnosis: remoteDiagnosis,
        }));

        if (remoteDiagnosis?.isFresh) {
          router.push(diagnosisHref);
          return;
        }

        if (payload?.availability?.diagnosis?.isAvailable === false) {
          return;
        }

        setIsDiagnosisModalOpen(true);
      } finally {
        setIsCheckingDiagnosisStatus(false);
      }
    })();
  }

  function handleRebalanceAction(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    if (isCheckingRebalanceStatus) return;

    void (async () => {
      setIsCheckingRebalanceStatus(true);
      try {
        const response = await fetch(
          `/api/bff/portfolio/ai-snapshots/status${selectedPortfolioQuery}`,
          { cache: "no-store" },
        ).catch(() => null);
        const payload = response?.ok
          ? ((await response.json().catch(() => null)) as
              | AiSnapshotsStatusPayload
              | null)
          : null;
        const remoteRebalance = aiArtifactStatusFromRemote<unknown>(
          "rebalance",
          payload?.artifacts?.rebalance,
        );

        setAiActionAvailability({
          diagnosis: payload?.availability?.diagnosis ?? null,
          rebalance: payload?.availability?.rebalance ?? null,
        });
        setAiActionStatus((current) => ({
          ...current,
          rebalance: remoteRebalance,
        }));

        if (remoteRebalance?.isFresh) {
          router.push(rebalanceHref);
          return;
        }

        setIsRebalanceModalOpen(true);
      } finally {
        setIsCheckingRebalanceStatus(false);
      }
    })();
  }

  useEffect(() => {
    let cancelled = false;

    if (!isPremium) {
      setAiActionStatus({ diagnosis: null, rebalance: null });
      setAiActionAvailability({ diagnosis: null, rebalance: null });
      return () => {
        cancelled = true;
      };
    }

    const refreshAiActionStatus = async () => {
      const response = await fetch(
        `/api/bff/portfolio/ai-snapshots/status${selectedPortfolioQuery}`,
        {
          cache: "no-store",
        },
      ).catch(() => null);
      if (!response?.ok || cancelled) return;

      const payload = (await response
        .json()
        .catch(() => null)) as AiSnapshotsStatusPayload | null;
      if (cancelled) return;

      const remoteDiagnosis = aiArtifactStatusFromRemote<unknown>(
        "diagnosis",
        payload?.artifacts?.diagnosis,
      );
      const remoteRebalance = aiArtifactStatusFromRemote<unknown>(
        "rebalance",
        payload?.artifacts?.rebalance,
      );

      setAiActionStatus({
        diagnosis: remoteDiagnosis,
        rebalance: remoteRebalance,
      });
      setAiActionAvailability({
        diagnosis: payload?.availability?.diagnosis ?? null,
        rebalance: payload?.availability?.rebalance ?? null,
      });
    };

    void refreshAiActionStatus();

    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshAiActionStatus();
      }
    };
    const refreshWhenFocused = () => {
      void refreshAiActionStatus();
    };

    document.addEventListener("visibilitychange", refreshWhenVisible);
    window.addEventListener("focus", refreshWhenFocused);
    window.addEventListener("pageshow", refreshWhenFocused);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      window.removeEventListener("focus", refreshWhenFocused);
      window.removeEventListener("pageshow", refreshWhenFocused);
    };
  }, [isPremium, pathname, selectedPortfolioQuery]);

  const baseCurrency = normalizeCurrencyCode(
    portfolioInputRecord?.baseCurrency,
  );
  const baseCurrencyDataIssue =
    locale === "it"
      ? "Valuta base mancante nel portafoglio. Correggi o rigenera il portafoglio prima di leggere performance, importi e analisi valutarie."
      : "Portfolio base currency is missing. Fix or regenerate the portfolio before reading performance, amounts, and currency analysis.";

  function handleSelectPortfolio(portfolioId: string) {
    if (!portfolioId || portfolioId === "current" || isPortfolioSwitching)
      return;
    if (portfolioId === selectedPortfolioId) return;

    setSwitchingPortfolioId(portfolioId);
  }

  const initialAmount = useMemo(() => {
    const value =
      portfolioInputRecord?.amount ?? portfolioInputRecord?.initialAmount;
    return typeof value === "number" ? value : undefined;
  }, [portfolioInputRecord]);

  const hasResult =
    !!result &&
    !result?.error &&
    Array.isArray(holdings) &&
    holdings.length > 0;

  const weightDisplay = useMemo(
    () => portfolioDisplayAllocation(holdings, execution, initialAmount),
    [holdings, execution, initialAmount],
  );
  const residualCash = weightDisplay.residualAmount !== null && weightDisplay.residualAmount > 0
    ? { amount: weightDisplay.residualAmount, weight: weightDisplay.residualWeight ?? 0 }
    : null;

  const displayHoldings = useMemo<DisplayHolding[]>(() => {
    return holdings.map((holding, index) => {
      const proposalHolding = proposalHoldings?.[index];
      const executionHolding = executionByIsin.get(
        String(holding.isin ?? "").trim().toUpperCase(),
      );
      const symbol = proposalHolding?.symbol ?? proposalHolding?.ticker ?? null;
      return {
        ...holding,
        symbol,
        displayWeightPct: weightDisplay.weights[index],
        amount:
          typeof executionHolding?.investedAmountBase === "number"
            ? executionHolding.investedAmountBase
            : typeof holding.amountBase === "number"
            ? holding.amountBase
            : typeof holding.amount === "number"
              ? holding.amount
              : typeof holding.calc?.targetBase === "number"
                ? holding.calc.targetBase
                : typeof initialAmount === "number"
                  ? initialAmount * (holding.weight / 100)
                  : undefined,
        href: null,
      };
    });
  }, [executionByIsin, holdings, initialAmount, proposalHoldings, weightDisplay]);

  const importedPortfolio = data.portfolioMeta?.origin === "imported";
  const shareablePerformance = isPerformanceShareable(performanceSummary, {
    imported: importedPortfolio,
  })
    ? performanceSummary
    : null;
  const shareableProductCost = hasCompleteProductCostCoverage(productCost)
    ? productCost
    : null;
  const productCostCoverage = isFiniteNumber(productCost?.coveragePct)
    ? productCost.coveragePct
    : null;
  const printLimitations = [
    locale === "it"
      ? "Il documento descrive esclusivamente il portafoglio importato e non il patrimonio complessivo del cliente."
      : "This document describes only the imported portfolio, not the client's total wealth.",
    locale === "it"
      ? "I certificati sono classificati come prodotti strutturati; payoff, barriere, emittente, scadenza e condizioni di uscita richiedono la documentazione contrattuale."
      : "Certificates are classified as structured products; payoff, barriers, issuer, maturity and exit terms require the contractual documentation.",
    locale === "it"
      ? "Preferenze ESG, fabbisogno di reddito, profilo e orizzonte non sono dedotti dal solo documento bancario."
      : "ESG preferences, income needs, profile and horizon are not inferred from the bank document alone.",
    portfolioInputRecord?.riskUsage === "capital_protection"
      ? copy.narrative.capitalProtectionWarning
      : null,
    productCost && !shareableProductCost
      ? locale === "it"
        ? `Il costo complessivo non è stimabile con affidabilità: copertura dei dati di costo ${printPercent(
            productCostCoverage,
            locale,
          )}.`
        : `Total cost cannot be estimated reliably: cost-data coverage ${printPercent(
            productCostCoverage,
            locale,
          )}.`
      : null,
    performanceSummary && !shareablePerformance
      ? locale === "it"
        ? "La performance non è riportata perché manca una base storica verificabile o la copertura è insufficiente."
        : "Performance is omitted because the historical baseline is not verifiable or coverage is insufficient."
      : null,
  ].filter((value): value is string => Boolean(value));

  const proposalTabs = useMemo<Array<[ProposalTabKey, string]>>(
    () => [
      ["composition", copy.tabs.composition],
      ["instruments", copy.tabs.instruments],
      ["performance", copy.tabs.performance],
      ["analysis", copy.tabs.analysis],
    ],
    [
      copy.tabs.analysis,
      copy.tabs.composition,
      copy.tabs.instruments,
      copy.tabs.performance,
    ],
  );

  const scrollMobileTabIntoView = (
    key: ProposalTabKey,
    behavior: ScrollBehavior,
  ) => {
    const container = mobileTabsRef.current;
    const button = mobileTabButtonRefs.current[key];
    if (!container || !button) return;
    const containerRect = container.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();

    container.scrollTo({
      left: container.scrollLeft + buttonRect.left - containerRect.left,
      behavior,
    });
  };

  const handleMobileTabSelect = (key: ProposalTabKey) => {
    mobileProgrammaticTabRef.current = key;
    setActiveTab(key);
    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollMobileTabIntoView(key, prefersReducedMotion ? "auto" : "smooth");
  };

  const handleMobileTabsScroll = () => {
    const container = mobileTabsRef.current;
    if (!container) return;

    if (mobileTabsScrollFrameRef.current != null) {
      cancelAnimationFrame(mobileTabsScrollFrameRef.current);
    }

    mobileTabsScrollFrameRef.current = requestAnimationFrame(() => {
      const nearest = proposalTabs.reduce<{
        key: ProposalTabKey;
        distance: number;
      } | null>((current, [key]) => {
        const button = mobileTabButtonRefs.current[key];
        if (!button) return current;
        const containerRect = container.getBoundingClientRect();
        const buttonRect = button.getBoundingClientRect();
        const targetLeft =
          container.scrollLeft + buttonRect.left - containerRect.left;
        const distance = Math.abs(targetLeft - container.scrollLeft);
        if (!current || distance < current.distance) return { key, distance };
        return current;
      }, null);

      if (nearest?.key === mobileProgrammaticTabRef.current) {
        mobileProgrammaticTabRef.current = null;
        return;
      }
      if (mobileProgrammaticTabRef.current) return;

      if (nearest && nearest.key !== activeTab) {
        setActiveTab(nearest.key);
      }
    });
  };

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      scrollMobileTabIntoView(initialTab, "auto");
    });

    return () => {
      cancelAnimationFrame(frame);
      if (mobileTabsScrollFrameRef.current != null) {
        cancelAnimationFrame(mobileTabsScrollFrameRef.current);
      }
    };
  }, [initialTab]);

  useEffect(() => {
    const previousTab = previousAnimatedTabRef.current;
    previousAnimatedTabRef.current = activeTab;
    if (previousTab === activeTab || typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 767px)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const content = tabContentRef.current;
    if (!content) return;
    const previousIndex = proposalTabs.findIndex(([key]) => key === previousTab);
    const activeIndex = proposalTabs.findIndex(([key]) => key === activeTab);
    const direction = activeIndex >= previousIndex ? 1 : -1;

    const animation = content.animate(
      [
        { opacity: 0.45, transform: `translateX(${direction * 12}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 200, easing: "ease-out" },
    );

    return () => animation.cancel();
  }, [activeTab, proposalTabs]);

  const holdingLookup = useMemo(() => {
    const bySymbol = new Map<string, DisplayHolding>();
    const byIsin = new Map<string, DisplayHolding>();
    const byName = new Map<string, DisplayHolding>();

    for (const holding of displayHoldings) {
      if (holding.symbol) bySymbol.set(holding.symbol.toUpperCase(), holding);
      if (holding.isin) byIsin.set(holding.isin.toUpperCase(), holding);
      if (holding.name) byName.set(holding.name.toLowerCase(), holding);
    }

    return { bySymbol, byIsin, byName };
  }, [displayHoldings]);

  function openAssetSheet(asset: OpenAssetSheetInput) {
    const symbol = asset.symbol?.trim() || null;
    const isin = asset.isin?.trim() || null;
    const name = asset.name?.trim() || null;
    const matched =
      (symbol ? holdingLookup.bySymbol.get(symbol.toUpperCase()) : null) ??
      (isin ? holdingLookup.byIsin.get(isin.toUpperCase()) : null) ??
      (name ? holdingLookup.byName.get(name.toLowerCase()) : null) ??
      null;

    if (matched) {
      setSelectedHolding(matched);
      return;
    }

    setSelectedHolding({
      isin: isin ?? symbol ?? "UNKNOWN",
      name: name ?? symbol ?? isin ?? copy.instruments.fallbackName,
      weight:
        typeof asset.weight === "number" && Number.isFinite(asset.weight)
          ? asset.weight
          : 0,
      symbol,
      amount:
        typeof initialAmount === "number" &&
        typeof asset.weight === "number" &&
        Number.isFinite(asset.weight)
          ? initialAmount *
            (asset.weight > 1 ? asset.weight / 100 : asset.weight)
          : undefined,
      href: null,
    });
  }

  const displayAllocation = useMemo(() => {
    if (weightDisplay.totalWeight === null) return allocation;
    const rows = displayHoldings.map((holding) => ({ ...holding, weight: holding.displayWeightPct ?? 0 }));
    const values = allocationFromHoldings(rows);
    values.cash += weightDisplay.residualWeight ?? 0;
    return values;
  }, [allocation, displayHoldings, weightDisplay]);

  const compositionCategories = useMemo<PieSlice[]>(() => {
    const crypto = displayHoldings.reduce((sum, holding) => {
      const categoryId = (holding.categoryId ?? "").trim().toUpperCase();
      return categoryId === "ALT_CRYPTO_ETP_SAT"
        ? sum + Math.max(0, Number(holding.displayWeightPct ?? holding.weight) || 0)
        : sum;
    }, 0);
    const rows = [
      {
        key: "equities",
        category: "Azioni" as InstrumentCategory,
        value: Number(displayAllocation?.equities ?? 0),
      },
      {
        key: "bonds",
        category: "Obbligazioni" as InstrumentCategory,
        value: Number(displayAllocation?.bonds ?? 0),
      },
      {
        key: "commodities",
        category: "Materie prime" as InstrumentCategory,
        value: Math.max(0, Number(displayAllocation?.commodities ?? 0) - crypto),
      },
      {
        key: "crypto",
        category: "Crypto" as InstrumentCategory,
        value: crypto,
      },
      {
        key: "cash",
        category: "Liquidita" as InstrumentCategory,
        value: Number(displayAllocation?.cash ?? 0),
      },
      {
        key: "structured_products",
        category: "Prodotti strutturati" as InstrumentCategory,
        value: Number(displayAllocation?.structured_products ?? 0),
      },
    ];

    return rows
      .filter((row) => row.value > 0)
      .map((row) => ({
        key: row.key,
        label: categoryLabel(row.category, copy),
        value: row.value,
        color: CATEGORY_COLORS[row.category] ?? PIE_COLORS[0],
        description: categoryDescription(row.category, copy),
      }));
  }, [copy, displayAllocation, displayHoldings]);

  const printInstrumentCategories = useMemo<PieSlice[]>(() => {
    const order: InstrumentCategory[] = [
      "Prodotti strutturati",
      "Obbligazioni",
      "Multi-asset",
      "Azioni",
      "Materie prime",
      "Crypto",
      "Liquidita",
    ];
    const totals = new Map<InstrumentCategory, number>();
    for (const holding of displayHoldings) {
      const weight = Number(holding.displayWeightPct ?? holding.weight);
      if (!Number.isFinite(weight) || weight < 0) continue;
      const category = inferInstrumentCategory(
        holding.name,
        holding.assetClass,
        holding.categoryId,
        holding.productType,
      );
      totals.set(category, (totals.get(category) ?? 0) + weight);
    }
    totals.set("Liquidita", (totals.get("Liquidita") ?? 0) + (weightDisplay.residualWeight ?? 0));
    const totalWeight = Array.from(totals.values()).reduce(
      (sum, weight) => sum + weight,
      0,
    );
    if (!(totalWeight > 0)) return [];

    return order.flatMap((category) => {
      const rawValue = totals.get(category) ?? 0;
      if (!(rawValue > 0)) return [];
      return [
        {
          key: category,
          label: categoryLabel(category, copy),
          value: rawValue,
          color: CATEGORY_COLORS[category],
          description: categoryDescription(category, copy),
        },
      ];
    });
  }, [copy, displayHoldings, weightDisplay]);

  const compositionNeeds = useMemo<PieSlice[]>(() => {
    const crypto = displayHoldings.reduce((sum, holding) => {
      const categoryId = (holding.categoryId ?? "").trim().toUpperCase();
      return categoryId === "ALT_CRYPTO_ETP_SAT"
        ? sum + Math.max(0, Number(holding.displayWeightPct ?? holding.weight) || 0)
        : sum;
    }, 0);
    const growth = Number(displayAllocation?.equities ?? 0) + crypto;
    const saving = Number(displayAllocation?.bonds ?? 0);
    const income =
      Math.max(0, Number(displayAllocation?.commodities ?? 0) - crypto) +
      Number(displayAllocation?.cash ?? 0) +
      Number(displayAllocation?.structured_products ?? 0);

    const rows = [
      { key: "growth", need: "Crescita", value: growth },
      { key: "saving", need: "Risparmio", value: saving },
      {
        key: "income",
        need: "Integrazione del reddito",
        value: income,
      },
    ];

    return rows
      .filter((row) => row.value > 0)
      .map((row) => ({
        key: row.key,
        label: needLabel(row.need, copy),
        value: row.value,
        color: NEED_COLORS[row.need] ?? PIE_COLORS[0],
        description: needDescription(row.need, copy),
      }));
  }, [copy, displayAllocation, displayHoldings]);

  const activeCompositionRows =
    compositionMode === "categorie" ? compositionCategories : compositionNeeds;
  const compositionPie = useMemo(
    () => buildPie(activeCompositionRows),
    [activeCompositionRows],
  );

  const riskMeta = useMemo(
    () =>
      normalizeRiskLabel(
        portfolioInputRecord?.risk,
        copy,
        typeof initialCurrentVol?.portfolioVolAnnualizedDiag === "number"
          ? initialCurrentVol.portfolioVolAnnualizedDiag
          : null,
      ),
    [copy, initialCurrentVol, portfolioInputRecord],
  );

  const geographicRows = useMemo<BreakdownRow[]>(() => {
    const rows = Array.isArray(initialCurrentGeo?.byRegion)
      ? initialCurrentGeo.byRegion
      : [];
    return rows.slice(0, 6).map((row, index) => {
      const item =
        row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      return {
        label: typeof item.region === "string" ? item.region : "—",
        value: Number(item.weight ?? 0),
        color: PIE_COLORS[index % PIE_COLORS.length],
      };
    });
  }, [initialCurrentGeo]);

  const sectorRows = useMemo<BreakdownRow[]>(() => {
    const rows = Array.isArray(initialCurrentSector?.bySector)
      ? initialCurrentSector.bySector
      : [];
    return rows.slice(0, 6).map((row, index) => {
      const item =
        row && typeof row === "object" ? (row as Record<string, unknown>) : {};
      return {
        label: typeof item.sector === "string" ? item.sector : "—",
        value: Number(item.weight ?? 0),
        color: PIE_COLORS[index % PIE_COLORS.length],
      };
    });
  }, [initialCurrentSector]);

  const proposalNarrative = useMemo(() => {
    const summary =
      typeof result?.summary_en === "string" ? result.summary_en.trim() : "";
    const strategy =
      typeof result?.strategy_en === "string" ? result.strategy_en.trim() : "";
    const manualChangesPendingReview =
      result?.manual_changes_pending_review === true;

    const explanation = manualChangesPendingReview
      ? copy.narrative.manualChangesExplanation
      : sanitizeCustomerFacingNarrative(
          strategy || summary || copy.narrative.strategyFallback,
          locale,
        );

    let warnings = normalizeProposalWarnings(result?.warnings, explanation);
    if (portfolioInputRecord?.riskUsage === "capital_protection") {
      warnings = ensureRequiredProposalWarning(
        warnings,
        copy.narrative.capitalProtectionWarning,
      );
    }

    return {
      explanation,
      manualChangesPendingReview,
      warnings,
    };
  }, [copy, locale, portfolioInputRecord, result]);

  const compositionCenterValue = useMemo(
    () => formatWholeAmount(weightDisplay.capital ?? initialAmount, locale),
    [initialAmount, locale, weightDisplay.capital],
  );

  async function handleResetPortfolio() {
    setResetting(true);
    setSwitchingPortfolioId(null);
    try {
      const deletePath =
        selectedPortfolioId && selectedPortfolioId !== "current"
          ? `/api/bff/portfolio?portfolioId=${encodeURIComponent(selectedPortfolioId)}`
          : "/api/bff/portfolio";
      const response = await fetch(deletePath, { method: "DELETE" });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        return;
      }
      clearProposalPageCache();
      const nextCount =
        payload && typeof payload === "object" && "portfolioCount" in payload
          ? Number(payload.portfolioCount)
          : 0;
      const nextPortfolioId =
        payload &&
        typeof payload === "object" &&
        "nextPortfolioId" in payload &&
        typeof payload.nextPortfolioId === "string" &&
        /^[0-9a-fA-F]{24}$/.test(payload.nextPortfolioId)
          ? payload.nextPortfolioId
          : null;
      router.replace(
        nextCount > 0
          ? nextPortfolioId
            ? `/portfolio/proposal?portfolioId=${encodeURIComponent(nextPortfolioId)}`
            : "/portfolio/proposal"
          : "/dashboard",
      );
      router.refresh();
    } finally {
      setResetting(false);
      setIsDeleteModalOpen(false);
    }
  }

  if (!hasResult) {
    return (
      <InternalPageFrame
        active="portfolio"
        portfolioLocked={false}
        padded={false}
        headerTitle={copy.header.title}
        headerSubtitle={copy.header.subtitle}
      >
        <ProposalCard className="mx-auto max-w-3xl p-6">
          <h1 className="text-2xl font-extrabold tracking-tight">
            {copy.header.unavailableTitle}
          </h1>
          <p className="mt-3 text-sm leading-6 text-[var(--brand-text-muted)]">
            {copy.header.unavailableBody}
          </p>
          {resultErrorMessage ? (
            <p className="mt-3 text-sm text-[var(--brand-rose)]">
              {copy.header.errorPrefix}: {resultErrorMessage}
            </p>
          ) : null}
          <div className="mt-5">
            <Link href="/portfolio" className={PROPOSAL_CLS.outlineBtn}>
              {copy.header.backToPortfolio}
            </Link>
          </div>
        </ProposalCard>
      </InternalPageFrame>
    );
  }

  return (
    <InternalPageFrame
      active="portfolio"
      portfolioLocked={false}
      padded={false}
      headerTitle={copy.header.title}
      headerSubtitle={copy.header.subtitle}
      headerActions={
        <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
          {hasMultiplePortfolios ? (
            <PortfolioHeaderSwitcher
              portfolios={visiblePortfolioList}
              selectedPortfolioId={selectedPortfolioId}
              locale={locale}
              isSwitching={isPortfolioSwitching}
              portfolioHref={portfolioProposalHref}
              onSelect={handleSelectPortfolio}
            />
          ) : null}
          <NewPortfolioAction
            portfolioLimitReached={portfolioLimitReached}
            isPremium={isPremium}
            hasMultiplePortfolios={hasMultiplePortfolios}
            portfolioCount={visiblePortfolioList.length}
            portfolioLimit={portfolioLimit}
            locale={locale}
            label={copy.header.newProposal}
          />
        </div>
      }
      mobileHeaderContext={
        hasMultiplePortfolios ? (
          <PortfolioHeaderSwitcher
            portfolios={visiblePortfolioList}
            selectedPortfolioId={selectedPortfolioId}
            locale={locale}
            isSwitching={isPortfolioSwitching}
            portfolioHref={portfolioProposalHref}
            onSelect={handleSelectPortfolio}
          />
        ) : undefined
      }
      mobileHeaderActions={
        <div className="w-full">
          <NewPortfolioAction
            portfolioLimitReached={portfolioLimitReached}
            isPremium={isPremium}
            hasMultiplePortfolios={hasMultiplePortfolios}
            portfolioCount={visiblePortfolioList.length}
            portfolioLimit={portfolioLimit}
            locale={locale}
            label={copy.header.newProposal}
            mobile
          />
        </div>
      }
    >
      {baseCurrency ? (
        <PortfolioBrokerPrintReport
          locale={locale}
          portfolioId={selectedPortfolioId ?? data.portfolioId}
          baseCurrency={baseCurrency}
          totalAmount={weightDisplay.capital ?? initialAmount}
          residualCash={residualCash}
          totalWeight={weightDisplay.totalWeight}
          updatedAt={data.updatedAt ?? data.createdAt}
          holdings={displayHoldings.map((holding) => ({
            ...holding,
            category: categoryLabel(
              inferInstrumentCategory(
                holding.name,
                holding.assetClass,
                holding.categoryId,
                holding.productType,
              ),
              copy,
            ),
          }))}
          allocationRows={printInstrumentCategories.map(({ key, label, value }) => ({
            key,
            label,
            value,
          }))}
          productCost={shareableProductCost}
          execution={execution}
          limitations={printLimitations}
          sections={[
            {
              title:
                locale === "it"
                  ? "Origine e criterio di ricostruzione"
                  : "Source and reconstruction method",
              value: {
                summary:
                  locale === "it"
                    ? importedPortfolio
                      ? "Documento bancario importato"
                      : "Portafoglio salvato in unmatt"
                    : importedPortfolio
                      ? "Imported bank document"
                      : "Portfolio saved in unmatt",
                notes:
                  locale === "it"
                    ? "Per ogni posizione il peso è stato verificato rispetto all'importo e al totale del portafoglio."
                    : "For every position, weight was checked against its amount and the portfolio total.",
              },
            },
            {
              title:
                locale === "it"
                  ? "Performance del portafoglio"
                  : "Portfolio performance",
              value: shareablePerformance
                ? {
                    invested_capital: moneyPrecise(
                      shareablePerformance.investedAmount,
                      shareablePerformance.base,
                      locale,
                    ),
                    current_value: moneyPrecise(
                      shareablePerformance.currentValue,
                      shareablePerformance.base,
                      locale,
                    ),
                    performance_pct: printPercent(
                      shareablePerformance.pnlPct,
                      locale,
                    ),
                    performance_amount: moneyPrecise(
                      shareablePerformance.pnlValue,
                      shareablePerformance.base,
                      locale,
                    ),
                    data_coverage: printPercent(
                      shareablePerformance.coverageWeight,
                      locale,
                    ),
                  }
                : null,
            },
          ]}
        />
      ) : null}

      <div className="print-report-screen">
      {isPortfolioSwitching ? <PortfolioSwitchLoader locale={locale} /> : null}

      {profileChangeNotice ? (
        <ProposalCard className="mb-4 overflow-hidden px-0 py-0">
          <div className="border-l-[4px] border-l-[var(--brand-orange)] px-5 py-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
              <div>
                <div className={UI_CLS.cardTitle}>
                  {copy.profileChangedNotice.title}
                </div>
                <p className={`mt-2 ${UI_CLS.contentText}`}>
                  {copy.profileChangedNotice.body}
                </p>
                <div className="mt-3 flex flex-wrap gap-2 text-xs font-bold text-[var(--brand-text-muted)]">
                  <span className="rounded-full border border-[var(--brand-line)] px-3 py-1">
                    {copy.profileChangedNotice.profileUpdatedAt}:{" "}
                    {formatNoticeDate(
                      profileChangeNotice.profileUpdatedAt,
                      locale,
                    )}
                  </span>
                  <span className="rounded-full border border-[var(--brand-line)] px-3 py-1">
                    {copy.profileChangedNotice.portfolioUpdatedAt}:{" "}
                    {formatNoticeDate(
                      profileChangeNotice.portfolioUpdatedAt,
                      locale,
                    )}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </ProposalCard>
      ) : null}

      {preferenceDeviations.length > 0 ? (
        <ProposalCard className="mb-4 overflow-hidden px-0 py-0">
          <div className="border-l-[4px] border-l-[var(--brand-blue)] px-5 py-4">
            <div className={UI_CLS.cardTitle}>
              {copy.preferenceAlignmentNotice.title}
            </div>
            <p className={`mt-2 ${UI_CLS.contentText}`}>
              {copy.preferenceAlignmentNotice.body}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {preferenceDeviations.map((deviation, index) => (
                <span
                  key={`${deviation.tag}-${index}`}
                  className="rounded-full border border-[var(--brand-line)] px-3 py-1 text-xs font-bold text-[var(--brand-text-muted)]"
                >
                  {getPortfolioPreferenceThemeLabel(deviation.tag, locale)} ·{" "}
                  {deviation.reasonCode ===
                  "NO_ELIGIBLE_CANDIDATE_AFTER_RULES"
                    ? copy.preferenceAlignmentNotice.blocked
                    : copy.preferenceAlignmentNotice.notSelected}
                </span>
              ))}
            </div>
          </div>
        </ProposalCard>
      ) : null}

      {showPolicyAlignmentNotice ? (
        <ProposalCard className="mb-4 overflow-hidden px-0 py-0">
          <div className="border-l-[4px] border-l-[var(--brand-orange)] px-5 py-4">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <div className={UI_CLS.cardTitle}>
                  {copy.policyAlignmentNotice.title}
                </div>
                <p className={`mt-2 ${UI_CLS.contentText}`}>
                  {copy.policyAlignmentNotice.body}
                </p>
                {fxPreferenceDeviation ? (
                  <p className={`mt-2 ${UI_CLS.contentText}`}>
                    {copy.policyAlignmentNotice.fxBody}{" "}
                    {pct(fxPreferenceDeviation.actualMismatchPct, 2)}
                    {typeof fxPreferenceDeviation.unverifiedPct === "number" &&
                    fxPreferenceDeviation.unverifiedPct > 0
                      ? ` · ${copy.policyAlignmentNotice.fxUnverified} ${pct(
                          fxPreferenceDeviation.unverifiedPct,
                          2,
                        )}`
                      : ""}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() =>
                    setDismissedPolicyAlignmentPortfolioId(
                      selectedPortfolioId ?? "current",
                    )
                  }
                  className={PROPOSAL_CLS.outlineBtn}
                >
                  {copy.policyAlignmentNotice.keep}
                </button>
                <Link href={rebalanceHref} className={PROPOSAL_CLS.primaryBtn}>
                  {copy.policyAlignmentNotice.improve}
                </Link>
              </div>
            </div>
          </div>
        </ProposalCard>
      ) : null}

      <div className="mb-6">
        <ProposalCard className="overflow-hidden px-0 py-0">
          <div className="border-l-[4px] border-l-[var(--brand-blue)] px-5 py-3.5">
            <button
              type="button"
              onClick={() => setIsWhyOpen((open) => !open)}
              aria-expanded={isWhyOpen}
              className="flex w-full cursor-pointer items-center justify-between gap-3 text-left outline-none"
            >
              <div className={UI_CLS.cardTitle}>{copy.narrative.whyTitle}</div>
              <ChevronBadge open={isWhyOpen} />
            </button>
            <div
              className={[
                "grid transition-[grid-template-rows] duration-300 ease-out",
                isWhyOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
              ].join(" ")}
            >
              <div className="overflow-hidden">
                <div
                  className={[
                    "mt-3 max-w-none transition duration-300 ease-out",
                    isWhyOpen
                      ? "translate-y-0 opacity-100"
                      : "translate-y-[-4px] opacity-0",
                    UI_CLS.contentTextLarge,
                  ].join(" ")}
                >
                  {proposalNarrative.explanation}
                </div>
                {proposalNarrative.manualChangesPendingReview ? (
                  <div
                    role="note"
                    className="mt-4 rounded-[10px] border border-[rgba(79,142,247,.28)] bg-[rgba(79,142,247,.09)] px-3.5 py-3"
                  >
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--brand-blue)]">
                      {copy.narrative.manualChangesTitle}
                    </div>
                    <p className="mt-2 text-[13px] leading-5 text-[var(--brand-text-muted)]">
                      {copy.narrative.manualChangesBody}
                    </p>
                  </div>
                ) : null}
                {proposalNarrative.warnings.length > 0 ? (
                  <div
                    role="note"
                    aria-label={copy.narrative.warningsTitle}
                    className="mt-4 rounded-[10px] border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.08)] px-3.5 py-3"
                  >
                    <div className="text-[11px] font-extrabold uppercase tracking-[0.08em] text-[var(--brand-orange)]">
                      {copy.narrative.warningsTitle}
                    </div>
                    <ul className="mt-2 space-y-1.5 text-[13px] leading-5 text-[var(--brand-text-muted)]">
                      {proposalNarrative.warnings.map((warning) => (
                        <li key={warning} className="flex items-start gap-2">
                          <span
                            aria-hidden
                            className="mt-[0.45rem] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-orange)]"
                          />
                          <span>{warning}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </ProposalCard>
      </div>

      {showSourceImportDiff && sourceImportReview ? (
        <div className="mb-6">
          <ImportedPortfolioDiffCard
            review={sourceImportReview}
            proposalHoldings={displayHoldings}
            baseCurrency={baseCurrency}
            locale={locale}
          />
        </div>
      ) : null}

      <div className="print-hide md:hidden">
        <div
          ref={mobileTabsRef}
          onScroll={handleMobileTabsScroll}
          onPointerDown={() => {
            mobileProgrammaticTabRef.current = null;
          }}
          className="scrollbar-none mb-3 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4"
        >
          {proposalTabs.map(([key, label]) => {
            const isActive = activeTab === key;
            return (
              <button
                key={key}
                ref={(node) => {
                  mobileTabButtonRefs.current[key] = node;
                }}
                type="button"
                onClick={() => handleMobileTabSelect(key)}
                aria-current={isActive ? "page" : undefined}
                className="min-w-[74%] snap-start rounded-[18px] border px-4 py-4 text-left transition duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.98]"
                style={{
                  borderColor: isActive ? "rgba(0,212,138,.38)" : BRAND.line,
                  background: isActive
                    ? "linear-gradient(135deg,rgba(0,212,138,.13),rgba(19,22,30,.96))"
                    : "rgba(19,22,30,.92)",
                  boxShadow: isActive ? "0 14px 34px rgba(0,0,0,.28)" : "none",
                }}
              >
                <span
                  className="block text-[18px] font-extrabold leading-tight tracking-[-0.02em]"
                  style={{ color: isActive ? BRAND.text : BRAND.textMuted }}
                >
                  {label}
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex justify-center gap-1.5 pb-4 pt-1">
          {proposalTabs.map(([key]) => (
            <span
              key={`dot-${key}`}
              className="h-1.5 rounded-full transition-all"
              style={{
                width: activeTab === key ? 18 : 6,
                backgroundColor:
                  activeTab === key ? BRAND.green : BRAND.lineStrong,
              }}
            />
          ))}
        </div>
      </div>

      <div className={`${PROPOSAL_CLS.tabRow} print-hide hidden md:flex`}>
        {proposalTabs.map(([key, label]) => {
          const isActive = activeTab === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={[
                PROPOSAL_CLS.tab,
                isActive ? PROPOSAL_CLS.tabActive : PROPOSAL_CLS.tabIdle,
              ].join(" ")}
            >
              {label}
            </button>
          );
        })}
      </div>

      <div ref={tabContentRef} className="w-full min-w-0 max-w-full">
        {activeTab === "composition" ? (
          <div className="space-y-4">
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <ProposalCard className="p-4 sm:p-5 lg:p-6">
              <div className="print-hide mb-5 inline-flex overflow-hidden rounded-[8px] border border-[var(--brand-line)]">
                <button
                  type="button"
                  onClick={() => setCompositionMode("categorie")}
                  className="px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.06em] transition"
                  style={{
                    backgroundColor:
                      compositionMode === "categorie"
                        ? BRAND.bgCard2
                        : "transparent",
                    color:
                      compositionMode === "categorie"
                        ? BRAND.text
                        : BRAND.textMuted,
                  }}
                >
                  {copy.composition.categoriesToggle}
                </button>
                <button
                  type="button"
                  onClick={() => setCompositionMode("bisogni")}
                  className="px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.06em] transition"
                  style={{
                    backgroundColor:
                      compositionMode === "bisogni"
                        ? BRAND.bgCard2
                        : "transparent",
                    color:
                      compositionMode === "bisogni"
                        ? BRAND.text
                        : BRAND.textMuted,
                  }}
                >
                  {copy.composition.needsToggle}
                </button>
                {productCost ? (
                  <button
                    type="button"
                    onClick={() => setCompositionMode("costi")}
                    className="px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.06em] transition"
                    style={{
                      backgroundColor:
                        compositionMode === "costi"
                          ? BRAND.bgCard2
                          : "transparent",
                      color:
                        compositionMode === "costi"
                          ? BRAND.text
                          : BRAND.textMuted,
                    }}
                  >
                    {copy.composition.costsToggle}
                  </button>
                ) : null}
              </div>

              {compositionMode === "costi" ? (
                <PortfolioProductCostPanel
                  productCost={productCost}
                  copy={copy.composition.productCost}
                  locale={locale}
                />
              ) : (
                <div className="flex flex-col gap-8 xl:flex-row xl:items-center">
                  <div className="mx-auto shrink-0 text-center">
                    <div
                      className="relative h-[200px] w-[200px] rounded-full"
                      style={{ background: compositionPie.gradient }}
                    >
                      <div
                        className="absolute inset-[20%] rounded-full"
                        style={{ backgroundColor: BRAND.bgCard }}
                      />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <div className="print-light-on-dark text-[18px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text)]">
                          {baseCurrency}
                        </div>
                      </div>
                    </div>
                    <div
                      className="mt-4 whitespace-nowrap font-extrabold leading-none text-[var(--brand-text)]"
                      style={donutValueStyle(compositionCenterValue)}
                    >
                      {compositionCenterValue}
                    </div>
                    <div className="mt-2 text-[11px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-muted)]">
                      {copy.composition.totalValue}
                    </div>
                  </div>

                  <div className="flex-1 space-y-4">
                    {activeCompositionRows.map((row) => (
                      <div
                        key={row.key}
                        className="border-b border-[var(--brand-line)] pb-4 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: row.color }}
                          />
                          <div className="text-sm font-bold text-[var(--brand-text)]">
                            {row.label} ({formatDisplayWeight(row.value, locale)})
                          </div>
                        </div>
                        {row.description ? (
                          <div className="mt-1 text-xs leading-6 text-[var(--brand-text-muted)]">
                            {row.description}
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </ProposalCard>

            <div>
              <PortfolioHealthCheckCard
                health={healthCheck}
                copy={copy.healthCheck}
                compositionCopy={copy.composition}
                riskMeta={riskMeta}
                locale={locale}
                isPremium={isPremium}
                diagnosisHref={diagnosisHref}
                rebalanceHref={rebalanceHref}
                onDiagnosisClick={handleDiagnosisAction}
                onRebalanceClick={handleRebalanceAction}
              />
            </div>
          </div>

          <SectionTip>
            {copy.composition.mainTipBefore}{" "}
            <strong className="text-[var(--brand-text)]">
              {copy.composition.mainTipStrong}
            </strong>{" "}
            {copy.composition.mainTipAfter}
          </SectionTip>
          {execution?.complete ? (
            <SectionTip>{copy.instruments.executionNote}</SectionTip>
          ) : null}

          <div className="grid gap-4 xl:grid-cols-2">
            <ProposalCard className="p-5">
              <div className={UI_CLS.cardTitle}>
                {copy.composition.geographicTitle}
              </div>
              <div className="mt-1 text-xs text-[var(--brand-text-muted)]">
                {copy.composition.geographicSubtitle}
              </div>
              <PortfolioDataSourcesNote sources={initialCurrentGeo?.dataSources} />
              <div className="mt-6 space-y-4">
                {geographicRows.map((row) => (
                  <BarRow
                    key={row.label}
                    row={row}
                    max={geographicRows[0]?.value ?? 100}
                  />
                ))}
              </div>
            </ProposalCard>

            <ProposalCard className="p-5">
              <div className={UI_CLS.cardTitle}>
                {copy.composition.sectorTitle}
              </div>
              <div className="mt-1 text-xs text-[var(--brand-text-muted)]">
                {copy.composition.sectorSubtitle}
              </div>
              <PortfolioDataSourcesNote sources={initialCurrentSector?.dataSources} />
              <div className="mt-6 space-y-4">
                {sectorRows.map((row) => (
                  <BarRow
                    key={row.label}
                    row={row}
                    max={sectorRows[0]?.value ?? 100}
                  />
                ))}
              </div>
            </ProposalCard>
          </div>

          <SectionTip>{copy.composition.readingTip}</SectionTip>
          </div>
        ) : null}

        {activeTab === "instruments" ? (
          <div className="space-y-4">
          <SectionTip>
            {copy.instruments.tipBefore}{" "}
            <strong className="text-[var(--brand-text)]">
              {copy.instruments.tipStrong}
            </strong>{" "}
            {copy.instruments.tipAfter}
          </SectionTip>

          <InstrumentRowsTable
            columns={{
              name: copy.instruments.columns.name,
              composition: copy.instruments.columns.composition,
              need: copy.instruments.columns.need,
              investedAmount: copy.instruments.columns.investedAmount,
            }}
            rows={[...displayHoldings.map<InstrumentTableRow>((holding) => {
              const compositionTags = compositionTagsForHolding(holding, copy);
              const category = inferInstrumentCategory(
                holding.name,
                holding.assetClass,
                holding.categoryId,
                holding.productType,
              );
              const needTag = needTagForCategory(category, copy);

              return {
                id: `${holding.isin}-${holding.name}`,
                name: holding.name,
                subtitle: inferIssuer(holding.name),
                compositionBadges: compositionTags.map((tag) =>
                  tableBadgeFromTag(tag, true),
                ),
                compositionValue: `${copy.instruments.weight} ${formatDisplayWeight(holding.displayWeightPct, locale)}`,
                needBadge: tableBadgeFromTag(needTag),
                investedAmount:
                  typeof holding.amount === "number"
                    ? moneyPrecise(holding.amount, baseCurrency, locale)
                    : "—",
                actionLabel: copy.instruments.openSheet,
                onOpen: () => setSelectedHolding(holding),
              };
            }), ...(residualCash ? [{
              id: "remaining-cash", name: copy.instruments.residualCash,
              subtitle: copy.instruments.residualCashHelp,
              compositionBadges: [tableBadgeFromTag({ label: categoryLabel("Liquidita", copy), tone: "purple" }, true)],
              compositionValue: `${copy.instruments.weight} ${formatDisplayWeight(residualCash.weight, locale)}`,
              investedAmount: moneyPrecise(residualCash.amount, baseCurrency, locale),
              actionLabel: "",
            }] : [])]}
            emptyLabel={copy.instruments.fallbackName}
          />
          {weightDisplay.totalWeight !== null ? (
            <div className="flex justify-end border-t border-[var(--brand-line)] px-3 pt-3 text-sm font-bold text-[var(--brand-text)]">
              {copy.instruments.totalWeight}: {formatDisplayWeight(weightDisplay.totalWeight, locale)}
            </div>
          ) : null}
          <p className="text-xs leading-5 text-[var(--brand-text-muted)]">
            {weightDisplay.totalWeight === null ? copy.instruments.weightUnavailable : copy.instruments.weightHelp}
          </p>
          </div>
        ) : null}

        {activeTab === "performance" ? (
          <div className="space-y-4">
          {!baseCurrency ? (
            <ProposalCard className="p-5">
              <h2 className={UI_CLS.cardTitle}>{copy.performance.title}</h2>
              <p className={`mt-2 ${UI_CLS.cardBody}`}>
                {baseCurrencyDataIssue}
              </p>
            </ProposalCard>
          ) : performanceSummary ? (
            <PortfolioDashboardPanel
              portfolio={performancePortfolio}
              portfolioId={selectedPortfolioId}
              performanceSummary={performanceSummary}
              showHeaderActions={false}
              showTableLink={false}
              showProposalSummary={false}
              periodicPlan={periodicPlan}
              tableLimit={null}
              onOpenAsset={openAssetSheet}
            />
          ) : (
            <ProposalCard className="p-5">
              <h2 className={UI_CLS.cardTitle}>{copy.performance.title}</h2>
              <p className={`mt-2 ${UI_CLS.cardBody}`}>
                {copy.performance.unavailable}
              </p>
            </ProposalCard>
          )}
          <PortfolioPacPlanCard
            plan={periodicPlan}
            baseCurrency={baseCurrency}
            copy={copy.performance.pacPlan}
            locale={locale}
          />
          </div>
        ) : null}

        {activeTab === "analysis" ? (
          baseCurrency ? (
            <ProposalLegacyChartsSection
              holdings={holdings}
              allocation={allocation}
              baseCurrency={baseCurrency}
              initialAmount={initialAmount}
              initialCurrentVol={initialCurrentVol}
              initialCurrentGeo={initialCurrentGeo}
              initialCurrentLiquidity={initialCurrentLiquidity}
              initialCurrentSector={initialCurrentSector}
              initialCurrentInvestmentFactors={initialCurrentInvestmentFactors}
              initialCurrentMacroExposure={initialCurrentMacroExposure}
              proposalHoldings={proposalHoldings}
              selectedPortfolioId={selectedPortfolioId}
              onOpenAsset={openAssetSheet}
            />
          ) : (
            <ProposalCard className="p-5">
              <h2 className={UI_CLS.cardTitle}>
                {locale === "it"
                  ? "Analisi non disponibile"
                  : "Analysis unavailable"}
              </h2>
              <p className={`mt-2 ${UI_CLS.cardBody}`}>
                {baseCurrencyDataIssue}
              </p>
            </ProposalCard>
          )
        ) : null}
      </div>

      <div className="print-hide mt-6">
        <div className="rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-[14px] font-extrabold leading-tight text-[var(--brand-text)]">
                {copy.actions.advancedTitle}
              </div>
              <p className="mt-2 text-[12px] font-semibold leading-5 text-[var(--brand-text-muted)]">
                {copy.actions.advancedBody}
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {isPremium ? (
              <AdvancedAction
                href={portfolioScopedHref("/portfolio/adapt")}
                label={copy.actions.adapt}
                description={copy.actions.adaptBody}
                status={null}
                copy={copy.actions}
              />
            ) : (
              <LockedAdvancedAction
                label={copy.actions.adapt}
                description={copy.actions.adaptBody}
                title={copy.actions.lockedTitle}
                premiumLabel={copy.actions.premiumBadge}
              />
            )}
            {isPremium ? (
              <AdvancedAction
                href={rebalanceHref}
                label={copy.actions.rebalance}
                description={copy.actions.rebalanceAvailabilityBody}
                status={aiActionStatus.rebalance}
                copy={copy.actions}
                onClick={handleRebalanceAction}
              />
            ) : (
              <LockedAdvancedAction
                label={copy.actions.rebalance}
                description={copy.actions.rebalanceBody}
                title={copy.actions.lockedTitle}
                premiumLabel={copy.actions.premiumBadge}
              />
            )}
            {isPremium ? (
              <AdvancedAction
                href={diagnosisHref}
                label={copy.actions.analysis}
                description={copy.actions.diagnosisAvailabilityBody}
                status={aiActionStatus.diagnosis}
                copy={copy.actions}
                onClick={handleDiagnosisAction}
              />
            ) : (
              <LockedAdvancedAction
                label={copy.actions.analysis}
                description={copy.actions.analysisBody}
                title={copy.actions.lockedTitle}
                premiumLabel={copy.actions.premiumBadge}
              />
            )}
          </div>
        </div>
      </div>

      <div className="print-hide mt-5 rounded-[14px] border border-[rgba(79,142,247,.24)] bg-[linear-gradient(135deg,rgba(79,142,247,.10),rgba(19,22,30,.94))] p-5 sm:flex sm:items-center sm:justify-between sm:gap-6">
        <div>
          <div className="text-[15px] font-extrabold leading-tight text-[var(--brand-text)]">
            {copy.actions.printTitle}
          </div>
          <p className="mt-2 max-w-2xl text-[12px] font-semibold leading-5 text-[var(--brand-text-muted)]">
            {copy.actions.printBody}
          </p>
        </div>
        <PrintReportButton
          disabled={!baseCurrency}
          label={copy.actions.printAction}
          reportName="portfolio-proposal"
          className="mt-4 !h-11 shrink-0 !rounded-[9px] !border-[rgba(79,142,247,.34)] !bg-[rgba(79,142,247,.13)] !px-4 !text-[13px] !font-extrabold !text-[var(--brand-blue)] sm:mt-0"
        />
      </div>

      <div className="print-hide mt-5 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setIsDeleteModalOpen(true)}
          disabled={resetting}
          className={PROPOSAL_CLS.dangerBtn}
          style={{
            minWidth: "220px",
            borderColor: "rgba(248,113,113,.30)",
            color: BRAND.rose,
            backgroundColor: "transparent",
          }}
        >
          {resetting
            ? copy.actions.resetDeleting
            : hasMultiplePortfolios
              ? copy.actions.resetCurrent
              : copy.actions.reset}
        </button>
      </div>

      {baseCurrency ? (
        <HoldingDrawer
          holding={selectedHolding}
          baseCurrency={baseCurrency}
          locale={locale}
          onClose={() => setSelectedHolding(null)}
        />
      ) : null}
      <ConfirmModal
        open={isDeleteModalOpen}
        title={
          hasMultiplePortfolios
            ? copy.actions.resetConfirmMultiple
            : copy.actions.resetConfirm
        }
        cancelLabel={copy.actions.resetCancel}
        confirmLabel={copy.actions.resetProceed}
        busy={resetting}
        tone="danger"
        onCancel={() => setIsDeleteModalOpen(false)}
        onConfirm={() => void handleResetPortfolio()}
      />
      <ConfirmModal
        open={isDiagnosisModalOpen}
        eyebrow={analysisCopy.confirm.eyebrow}
        title={analysisCopy.confirm.title}
        body={analysisCopy.confirm.body}
        cancelLabel={analysisCopy.confirm.cancel}
        confirmLabel={analysisCopy.confirm.start}
        onCancel={() => setIsDiagnosisModalOpen(false)}
        onConfirm={() => {
          setIsDiagnosisModalOpen(false);
          router.push(diagnosisHref);
        }}
      />
      {isRebalanceModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 px-4 backdrop-blur-sm">
          <div className="w-full max-w-[560px] rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-6 shadow-[0_28px_100px_rgba(0,0,0,.62)]">
            <div className={UI_CLS.cardEyebrow}>
              {rebalanceCopy.page.eyebrow}
            </div>
            <h3 className="mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--brand-text)]">
              {isRecentRebalanceRecommendation
                ? rebalanceCopy.recentPortfolio.title
                : rebalanceCopy.page.title}
            </h3>
            <p className="mt-5 text-[13.5px] font-semibold leading-7 text-[var(--brand-text-muted)]">
              {isRecentRebalanceRecommendation
                ? rebalanceCopy.recentPortfolio.body.replace(
                    "{date}",
                    healthDate(
                      aiActionAvailability.rebalance?.recommendedAt,
                      locale,
                    ),
                  )
                : rebalanceCopy.page.intro}
            </p>

            {!isRecentRebalanceRecommendation ? (
              <section className="mt-5 rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-4 py-4">
              <p className={UI_CLS.cardEyebrow}>
                {rebalanceCopy.page.explainerTitle}
              </p>
              <p className={`mt-3 ${UI_CLS.contentText}`}>
                {rebalanceCopy.page.explainerBody}
              </p>
            </section>
            ) : null}

            <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-[var(--brand-line)] pt-5">
              <button
                type="button"
                onClick={() => setIsRebalanceModalOpen(false)}
                className={PROPOSAL_CLS.outlineBtn}
              >
                {isRecentRebalanceRecommendation
                  ? rebalanceCopy.recentPortfolio.back
                  : rebalanceCopy.page.close}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsRebalanceModalOpen(false);
                  router.push(
                    isRecentRebalanceRecommendation
                      ? confirmedRecentRebalanceHref
                      : rebalanceHref,
                  );
                }}
                className="inline-flex min-w-[180px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold text-[#071224] transition"
                style={primaryBtnStyle()}
              >
                {isRecentRebalanceRecommendation
                  ? rebalanceCopy.recentPortfolio.continue
                  : rebalanceCopy.page.startAnalysis}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      <div className="print-hide">
        <ProposalAssistantCard
          key={selectedPortfolioId ?? "current"}
          portfolioId={selectedPortfolioId}
        />
      </div>
      </div>
    </InternalPageFrame>
  );
}

function BarRow({ row, max }: { row: BreakdownRow; max: number }) {
  const width = max > 0 ? Math.max(12, (row.value / max) * 100) : 0;
  return (
    <div className="grid grid-cols-[110px_1fr] items-center gap-4">
      <div className="text-[12px] text-[var(--brand-text-muted)]">
        {row.label}
      </div>
      <div className="flex items-center gap-3">
        <div className="h-3 flex-1 rounded-full bg-[var(--brand-bg-card2)]">
          <div
            className="h-3 rounded-full"
            style={{
              width: `${Math.min(100, width)}%`,
              backgroundColor: row.color,
            }}
          />
        </div>
        <div className="min-w-[48px] text-right text-xs font-bold text-[var(--brand-text)]">
          {pct(row.value, 0)}
        </div>
      </div>
    </div>
  );
}

function InstrumentBadge({
  tag,
  showDot = false,
}: {
  tag: InstrumentTag;
  showDot?: boolean;
}) {
  const style = tagStyle(tag.tone);
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold leading-none"
      style={{
        color: style.color,
        backgroundColor: style.background,
      }}
    >
      {showDot ? (
        <span
          className="h-1.5 w-1.5 rounded-full"
          style={{ backgroundColor: style.color }}
          aria-hidden
        />
      ) : null}
      {tag.label}
    </span>
  );
}

function AssetSparkline({ values }: { values: number[] }) {
  if (values.length < 2) return null;

  const width = 640;
  const height = 150;
  const pad = 6;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const points = values.map((value, index) => {
    const x = pad + (index * (width - pad * 2)) / (values.length - 1);
    const y = pad + (height - pad * 2) * (1 - (value - min) / span);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function DrawerStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="border-r border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-3 last:border-r-0">
      <div className="text-center text-[9px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
        {label}
      </div>
      <div className="mt-2 text-center text-[12.5px] font-bold leading-5 text-[var(--brand-text)]">
        {value}
      </div>
    </div>
  );
}

function DrawerInfoBox({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
      <div className={UI_CLS.cardEyebrow}>{title}</div>
      <div className="mt-2 space-y-1 text-[12.5px] leading-5 text-[var(--brand-text-muted)]">
        {children}
      </div>
    </div>
  );
}

function InfoLine({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <span className="font-bold text-[var(--brand-text)]">{label}:</span>{" "}
      {value || "—"}
    </div>
  );
}

function DrawerLoadingState({ copy }: { copy: ProposalCopy }) {
  return (
    <div
      className="rounded-[18px] border p-4"
      style={{
        borderColor: "rgba(79,142,247,.22)",
        background:
          "linear-gradient(135deg, rgba(79,142,247,.10), rgba(0,212,138,.06))",
      }}
    >
      <div className="flex items-center gap-3">
        <span
          className="h-2.5 w-2.5 animate-pulse rounded-full"
          style={{ backgroundColor: BRAND.green }}
          aria-hidden
        />
        <div className="text-[12px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-green)]">
          {copy.drawer.loading}
        </div>
      </div>
      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((item) => (
          <div
            key={item}
            className="h-20 animate-pulse rounded-[14px] bg-[rgba(255,255,255,.055)]"
          />
        ))}
      </div>
      <div className="mt-4 h-[180px] animate-pulse rounded-[18px] bg-[rgba(255,255,255,.045)]" />
      <div className="mt-4 space-y-2">
        <div className="h-3 w-4/5 animate-pulse rounded-full bg-[rgba(255,255,255,.07)]" />
        <div className="h-3 w-2/3 animate-pulse rounded-full bg-[rgba(255,255,255,.06)]" />
      </div>
    </div>
  );
}

function yesNo(value: boolean | undefined, copy: ProposalCopy) {
  if (value === undefined) return "—";
  return value ? copy.drawer.yes : copy.drawer.no;
}

function ChevronBadge({ open }: { open: boolean }) {
  return (
    <span
      className={[
        "print-hide inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card)] text-[var(--brand-text-dim)] transition duration-300 ease-out",
        open ? "rotate-180" : "rotate-0",
      ].join(" ")}
    >
      <svg
        viewBox="0 0 20 20"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        className="h-4 w-4"
      >
        <path d="M5 8l5 5 5-5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

function HoldingDrawer({
  holding,
  baseCurrency,
  locale,
  onClose,
}: {
  holding: DisplayHolding | null;
  baseCurrency: string;
  locale: UiLocale;
  onClose: () => void;
}) {
  const copy = useUiCopy().portfolioProposal;
  const [marketState, setMarketState] = useState<DrawerMarketState>({
    loading: false,
  });
  const holdingKey = holding
    ? `${holding.symbol ?? ""}:${holding.isin ?? ""}`
    : null;

  useEffect(() => {
    if (!holding) return;

    const controller = new AbortController();
    const params = new URLSearchParams();
    if (holding.symbol) params.set("symbol", holding.symbol);
    else params.set("isin", holding.isin);

    const historyParams = new URLSearchParams(params);
    historyParams.set("adj", "dividend");
    historyParams.set("maxPoints", "450");

    Promise.all([
      fetch(`/api/bff/market/profile?${params.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      }),
      fetch(`/api/bff/market/history?${historyParams.toString()}`, {
        cache: "no-store",
        signal: controller.signal,
      }),
    ])
      .then(async ([profileRes, historyRes]) => {
        const profileJson = await profileRes.json().catch(() => null);
        const historyJson = await historyRes.json().catch(() => null);
        const profileOk = profileRes.ok && !!profileJson?.item;
        const historyOk = historyRes.ok && Array.isArray(historyJson?.points);

        setMarketState({
          loading: false,
          assetKey: holdingKey,
          profile: profileOk ? profileJson.item : null,
          profileError: profileOk ? null : profileJson,
          profileStatus: profileRes.status,
          history: historyOk ? historyJson : null,
          historyError: historyOk ? null : historyJson,
          historyStatus: historyRes.status,
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setMarketState({
          loading: false,
          assetKey: holdingKey,
          profile: null,
          profileError: {
            error: "FETCH_FAILED",
            message: error instanceof Error ? error.message : String(error),
          },
          history: null,
          historyError: {
            error: "FETCH_FAILED",
            message: error instanceof Error ? error.message : String(error),
          },
        });
      });

    return () => controller.abort();
  }, [holding, holdingKey]);

  if (!holding) return null;

  const isMarketLoading =
    marketState.loading ||
    (!!holdingKey && marketState.assetKey !== holdingKey);
  const item = marketState.profile;
  const history = marketState.history;
  const points = history?.points ?? [];
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const historyPerf = rangePerformancePct(points);
  const range = rangeParts(item?.range);
  const rangePosition =
    item?.price && range
      ? Math.max(
          0,
          Math.min(
            100,
            ((item.price - range.min) / (range.max - range.min || 1)) * 100,
          ),
        )
      : null;
  const distribution = item ? inferDistributionCode(item) : null;
  const isEtf = item?.isEtf === true;
  const compositionTags = compositionTagsForHolding(holding, copy);
  const category = inferInstrumentCategory(
    holding.name,
    holding.assetClass,
    holding.categoryId,
    holding.productType,
  );
  const needTag = needTagForCategory(category, copy);
  const profileName = item?.companyName || holding.name;
  const profileIssuer = item?.issuerName || inferIssuer(profileName);
  const exchangeLine = [
    item?.exchangeFullName || item?.exchange,
    item?.currency,
  ]
    .filter(Boolean)
    .join(" • ");

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-dvh w-full max-w-[700px] flex-col border-l border-[var(--brand-line)] bg-[var(--brand-bg-card)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-5 py-4">
          <div className="text-[13.5px] font-bold text-[var(--brand-text-muted)]">
            {copy.drawer.detailTitle}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)]"
            aria-label={copy.drawer.close}
          >
            x
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-6">
          <div className="space-y-5">
            <section>
              <div className="flex items-start gap-3">
                {item?.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={item.image}
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] object-contain p-1"
                    loading="lazy"
                  />
                ) : null}
                <div className="min-w-0">
                  <div className="text-[11px] text-[var(--brand-text-dim)]">
                    {profileIssuer}
                  </div>
                  <div className="mt-2 text-[18px] font-extrabold leading-tight text-[var(--brand-text)]">
                    {profileName}
                  </div>
                  <div className="mt-2 text-xs leading-5 text-[var(--brand-text-muted)]">
                    {copy.drawer.isin}{" "}
                    <span className="font-mono">
                      {item?.isin ?? holding.isin}
                    </span>
                    {"  |  "}
                    {copy.drawer.ticker}{" "}
                    <span className="font-mono">
                      {item?.symbol ?? holding.symbol ?? "—"}
                    </span>
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {distribution ? (
                  <InstrumentBadge
                    tag={{
                      label:
                        distribution === "accumulating"
                          ? copy.drawer.accumulation
                          : copy.drawer.distribution,
                      tone: "green",
                    }}
                  />
                ) : null}
                {item?.isEtf ? (
                  <InstrumentBadge tag={{ label: "ETF", tone: "blue" }} />
                ) : null}
                {compositionTags.map((tag) => (
                  <InstrumentBadge key={tag.label} tag={tag} showDot />
                ))}
              </div>
              {exchangeLine ? (
                <div className="mt-2 text-[12px] text-[var(--brand-text-dim)]">
                  {exchangeLine}
                </div>
              ) : null}
              {item?.website ? (
                <div className="mt-1 truncate text-[11px] text-[var(--brand-text-dim)]">
                  {item.website}
                </div>
              ) : null}
            </section>

            {isMarketLoading ? <DrawerLoadingState copy={copy} /> : null}

            {item ? (
              <>
                <div className="grid overflow-hidden rounded-[8px] border border-[var(--brand-line)] sm:grid-cols-5">
                  <DrawerStat
                    label={copy.drawer.range}
                    value={item.range ?? "—"}
                  />
                  <DrawerStat
                    label={copy.drawer.beta}
                    value={fmtFixed(item.beta, 3)}
                  />
                  <DrawerStat
                    label={
                      isEtf ? copy.drawer.fundAssets : copy.drawer.marketCap
                    }
                    value={
                      isEtf
                        ? item.totalAssets != null
                          ? `${item.currency ? `${item.currency} ` : ""}${formatWholeAmount(item.totalAssets, locale)}`
                          : "—"
                        : fmtInt(item.marketCap)
                    }
                  />
                  <DrawerStat
                    label={
                      isEtf
                        ? copy.drawer.distributionYield
                        : copy.drawer.lastDividend
                    }
                    value={
                      isEtf
                        ? pct(item.dividendYield, 2)
                        : fmtFixed(item.lastDividend, 4)
                    }
                  />
                  <DrawerStat
                    label={isEtf ? copy.drawer.launchDate : "IPO"}
                    value={item.ipoDate ?? "—"}
                  />
                </div>

                <section className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="text-[22px] font-extrabold leading-none tracking-[-0.03em] text-[var(--brand-text)]">
                        {item.currency ? `${item.currency} ` : ""}
                        {fmtFixed(item.price, 2)}
                      </div>
                      <div
                        className="mt-2 text-[12px] font-bold"
                        style={{
                          color:
                            (item.change ?? 0) >= 0 ? BRAND.green : BRAND.rose,
                        }}
                      >
                        {plusFixed(item.change, 2)}{" "}
                        {plusPct(item.changePercentage, 2)}
                      </div>
                    </div>
                    <div className="text-right text-[11px] text-[var(--brand-text-dim)]">
                      {item.exchangeFullName || item.exchange || "—"}
                    </div>
                  </div>
                  {range ? (
                    <div className="mt-4">
                      <div className="flex items-center gap-2 text-[11px] text-[var(--brand-text-dim)]">
                        <span>{fmtFixed(range.min, 2)}</span>
                        <div className="relative h-1.5 flex-1 rounded-full bg-[var(--brand-line)]">
                          <div
                            className="h-1.5 rounded-full"
                            style={{
                              width: `${rangePosition ?? 0}%`,
                              backgroundColor: BRAND.orange,
                            }}
                          />
                        </div>
                        <span>{fmtFixed(range.max, 2)}</span>
                      </div>
                      <div className="mt-2 text-[11px] text-[var(--brand-text-dim)]">
                        {copy.drawer.minMax52}
                      </div>
                    </div>
                  ) : null}
                </section>

                {item.description ? (
                  <section>
                    <div className={UI_CLS.cardEyebrow}>
                      {copy.drawer.description}
                    </div>
                    <div className="mt-3 border-t border-[var(--brand-line)] pt-3 text-[12.5px] leading-6 text-[var(--brand-text-muted)]">
                      {item.description}
                    </div>
                  </section>
                ) : null}

                <section>
                  <div className={UI_CLS.cardEyebrow}>
                    {copy.drawer.categories}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2 border-t border-[var(--brand-line)] pt-3">
                    <InstrumentBadge tag={needTag} />
                    {compositionTags.map((tag) => (
                      <InstrumentBadge key={tag.label} tag={tag} />
                    ))}
                    {item.sector ? (
                      <InstrumentBadge
                        tag={{ label: item.sector, tone: "purple" }}
                      />
                    ) : null}
                    {item.industry ? (
                      <InstrumentBadge
                        tag={{ label: item.industry, tone: "purple" }}
                      />
                    ) : null}
                    {item.fundCategory ? (
                      <InstrumentBadge
                        tag={{ label: item.fundCategory, tone: "purple" }}
                      />
                    ) : null}
                    {item.country ? (
                      <InstrumentBadge
                        tag={{ label: item.country, tone: "blue" }}
                      />
                    ) : null}
                  </div>
                </section>

                <DrawerInfoBox title={copy.drawer.profileTitle}>
                  <InfoLine
                    label={
                      isEtf ? copy.drawer.issuer : copy.drawer.companyName
                    }
                    value={
                      isEtf
                        ? item.issuerName ?? "—"
                        : item.companyName ?? "—"
                    }
                  />
                  <InfoLine
                    label={copy.drawer.symbol}
                    value={item.symbol ?? "—"}
                  />
                  <InfoLine
                    label={copy.drawer.currency}
                    value={item.currency ?? "—"}
                  />
                  {isEtf ? (
                    <>
                      <InfoLine
                        label={copy.drawer.benchmark}
                        value={item.benchmarkIndex ?? "—"}
                      />
                      <InfoLine
                        label={copy.drawer.distributionFrequency}
                        value={item.dividendFrequency ?? "—"}
                      />
                    </>
                  ) : (
                    <>
                      <InfoLine label="CEO" value={item.ceo ?? "—"} />
                      <InfoLine
                        label={copy.drawer.distributionPolicy}
                        value={item.distributionPolicy ?? distribution ?? "—"}
                      />
                    </>
                  )}
                  <InfoLine
                    label={copy.drawer.exchangeCode}
                    value={item.exchange ?? "—"}
                  />
                  <InfoLine
                    label={copy.drawer.exchangeFullName}
                    value={item.exchangeFullName ?? "—"}
                  />
                  {item.website ? (
                    <InfoLine
                      label={copy.drawer.website}
                      value={item.website}
                    />
                  ) : null}
                </DrawerInfoBox>

                <div className="grid gap-3 sm:grid-cols-2">
                  <DrawerInfoBox title={copy.drawer.identifiersTitle}>
                    <InfoLine
                      label={copy.drawer.isin}
                      value={item.isin ?? holding.isin}
                    />
                    {!isEtf ? (
                      <>
                        <InfoLine label="CUSIP" value={item.cusip ?? "—"} />
                        <InfoLine label="CIK" value={item.cik ?? "—"} />
                      </>
                    ) : (
                      <InfoLine
                        label={copy.drawer.domicile}
                        value={item.domicile ?? "—"}
                      />
                    )}
                    <InfoLine
                      label={copy.drawer.exchange}
                      value={item.exchangeFullName || item.exchange || "—"}
                    />
                  </DrawerInfoBox>

                  <DrawerInfoBox title={copy.drawer.factsTitle}>
                    <InfoLine
                      label={copy.drawer.volume}
                      value={fmtInt(item.volume)}
                    />
                    {isEtf ? (
                      <>
                        <InfoLine
                          label={copy.drawer.holdingsCount}
                          value={formatWholeAmount(item.holdingsCount, locale)}
                        />
                        <InfoLine
                          label={copy.drawer.ongoingCharge}
                          value={pct(item.ongoingChargePct, 2)}
                        />
                      </>
                    ) : (
                      <>
                        <InfoLine
                          label={copy.drawer.peRatio}
                          value={fmtFixed(item.peRatio, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.earningsPerShare}
                          value={fmtFixed(item.earningsPerShare, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.dividendYield}
                          value={pct(item.dividendYield, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.profitMargin}
                          value={pct(item.profitMarginPct, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.returnOnEquity}
                          value={pct(item.returnOnEquityPct, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.movingAverage50}
                          value={fmtFixed(item.movingAverage50, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.movingAverage200}
                          value={fmtFixed(item.movingAverage200, 2)}
                        />
                        <InfoLine
                          label={copy.drawer.employees}
                          value={item.fullTimeEmployees ?? "—"}
                        />
                      </>
                    )}
                  </DrawerInfoBox>
                </div>

                <DrawerInfoBox title={copy.drawer.classificationTitle}>
                  {isEtf ? (
                    <InfoLine
                      label={copy.drawer.fundCategory}
                      value={item.fundCategory ?? "—"}
                    />
                  ) : (
                    <>
                      <InfoLine
                        label={copy.drawer.sector}
                        value={item.sector ?? "—"}
                      />
                      <InfoLine
                        label={copy.drawer.industry}
                        value={item.industry ?? "—"}
                      />
                    </>
                  )}
                  <InfoLine
                    label={copy.drawer.country}
                    value={item.country ?? "—"}
                  />
                  <InfoLine
                    label={copy.drawer.isEtf}
                    value={yesNo(item.isEtf, copy)}
                  />
                  <InfoLine
                    label={copy.drawer.isFund}
                    value={yesNo(item.isFund, copy)}
                  />
                  {!isEtf ? (
                    <>
                      <InfoLine
                        label={copy.drawer.isAdr}
                        value={yesNo(item.isAdr, copy)}
                      />
                      <InfoLine
                        label={copy.drawer.activelyTrading}
                        value={yesNo(item.isActivelyTrading, copy)}
                      />
                    </>
                  ) : null}
                </DrawerInfoBox>

                {!isEtf ? (
                  <DrawerInfoBox title={copy.drawer.locationTitle}>
                    <InfoLine
                      label={copy.drawer.address}
                      value={item.address ?? "—"}
                    />
                    <InfoLine
                      label={copy.drawer.city}
                      value={item.city ?? "—"}
                    />
                    <InfoLine
                      label={copy.drawer.state}
                      value={item.state ?? "—"}
                    />
                    <InfoLine label={copy.drawer.zip} value={item.zip ?? "—"} />
                    <InfoLine
                      label={copy.drawer.fullAddress}
                      value={addressLine(item) || "—"}
                    />
                    <InfoLine
                      label={copy.drawer.phone}
                      value={item.phone ?? "—"}
                    />
                    <InfoLine
                      label={copy.drawer.website}
                      value={item.website ?? "—"}
                    />
                  </DrawerInfoBox>
                ) : null}
              </>
            ) : !isMarketLoading ? (
              <section className="rounded-[10px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.07)] px-4 py-4 text-[12.5px] leading-6 text-[var(--brand-text-muted)]">
                <strong className="text-[var(--brand-rose)]">
                  {copy.drawer.profileUnavailable}
                </strong>
              </section>
            ) : null}

            {!isMarketLoading ? (
              <section className="py-1">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="text-[18px] font-extrabold leading-tight text-[var(--brand-text)]">
                      {copy.drawer.priceTrend}
                    </div>
                    <div className="mt-2 text-[12.5px] leading-5 text-[var(--brand-text-dim)]">
                      {history
                        ? `${history.adj} • ${points.length} ${copy.drawer.points} • ${copy.drawer.asOf} ${history.asOf}`
                        : copy.drawer.priceTrendFallback}
                    </div>
                  </div>
                  {lastPoint ? (
                    <div className="text-right">
                      <div className="text-[12.5px] leading-5 text-[var(--brand-text-muted)]">
                        {copy.drawer.lastClose}
                      </div>
                      <div className="mt-1 text-[24px] font-extrabold leading-none tracking-[-0.04em] text-[var(--brand-text)]">
                        {fmtFixed(lastPoint.close, 2)}
                      </div>
                      {historyPerf != null ? (
                        <>
                          <div className="mt-2 text-[10px] font-bold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                            {copy.drawer.periodPerformance}
                          </div>
                          <div
                            className="mt-1 text-[13px] font-bold"
                            style={{
                              color:
                                historyPerf >= 0 ? BRAND.green : BRAND.rose,
                            }}
                          >
                            {plusPct(historyPerf, 2)}
                          </div>
                          {firstPoint?.date && lastPoint.date ? (
                            <div className="mt-1 text-[11px] text-[var(--brand-text-dim)]">
                              {copy.drawer.periodPerformanceFrom}{" "}
                              {firstPoint.date}{" "}
                              {copy.drawer.periodPerformanceTo} {lastPoint.date}
                            </div>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>

                {history ? (
                  <div className="mt-5 rounded-[18px] bg-[var(--brand-bg-card2)] px-4 py-5 text-[var(--brand-text)]">
                    <AssetSparkline
                      values={points.map((point) => point.index100)}
                    />
                    <div className="mt-3 flex justify-between text-[12px] text-[var(--brand-text-dim)]">
                      <span>{firstPoint?.date ?? ""}</span>
                      <span>{lastPoint?.date ?? ""}</span>
                    </div>
                  </div>
                ) : !isMarketLoading ? (
                  <div className="mt-3 text-[12px] text-[var(--brand-text-muted)]">
                    {copy.drawer.chartUnavailable}
                  </div>
                ) : null}
              </section>
            ) : null}

            <section
              className="rounded-[10px] border p-4"
              style={{
                borderColor: "rgba(0,212,138,.18)",
                background:
                  "linear-gradient(135deg, rgba(0,212,138,.08), rgba(79,142,247,.06))",
              }}
            >
              <div className="text-[12px] font-bold text-[var(--brand-green)]">
                {copy.drawer.whyTitle}
              </div>
              <div className="mt-2 text-[12.5px] leading-6 text-[var(--brand-text-muted)]">
                <strong className="text-[var(--brand-text)]">
                  {copy.drawer.need}: {needTag.label}
                </strong>{" "}
                —{" "}
                {needDescription(
                  category === "Obbligazioni"
                    ? "Risparmio"
                    : category === "Materie prime" || category === "Liquidita"
                      ? "Integrazione del reddito"
                      : "Crescita",
                  copy,
                ) ?? copy.drawer.coherentFallback}
              </div>
              <div className="mt-4 text-[12.5px] leading-6 text-[var(--brand-text-muted)]">
                {copy.instruments.weight}:{" "}
                <strong className="text-[var(--brand-text)]">
                  {formatDisplayWeight(holding.displayWeightPct === undefined ? holding.weight : holding.displayWeightPct, locale)}
                </strong>
                {typeof holding.amount === "number" ? (
                  <>
                    {" "}
                    · {copy.drawer.amount}:{" "}
                    <strong className="text-[var(--brand-text)]">
                      {moneyPrecise(holding.amount, baseCurrency, locale)}
                    </strong>
                  </>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
