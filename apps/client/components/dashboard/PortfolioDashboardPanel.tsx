"use client";

import Link from "next/link";
import { Check, CopySimple, Info } from "@phosphor-icons/react";
import { useEffect, useMemo, useState } from "react";
import BrandProgressBar from "@/components/BrandProgressBar";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import MarketProfileCard, {
  type MarketProfile,
} from "@/components/market/MarketProfileCard";
import InstrumentRowsTable, {
  type InstrumentTableBadge,
  type InstrumentTableRow,
} from "@/components/portfolio/InstrumentRowsTable";
import { BRAND, UI_CLS, primaryBtnStyle } from "@/lib/brand";
import { copyPlainTextToClipboard } from "@/lib/browser/clipboard";
import { historicalPositionResult, historicalRangeStart, positionValues } from "@/lib/portfolio/performance-values";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import type {
  PerformanceDataMethod,
  PortfolioPerformance,
  PortfolioPerformanceSeries,
} from "@/types/performance";

type PortfolioAllocation = {
  equities?: number;
  bonds?: number;
  commodities?: number;
  cash?: number;
};

type DashboardPortfolio = {
  summary?: string;
  summary_en?: string;
  createdAt?: string | null;
  updatedAt?: string | null;
  asset_allocation?: PortfolioAllocation | null;
  holdings?: {
    name: string;
    isin: string;
    weight: number;
    assetClass?: string | null;
    categoryId?: string | null;
  }[] | null;
};

type PortfolioDashboardPanelProps = {
  portfolio: DashboardPortfolio;
  portfolioId?: string | null;
  performanceSummary: {
    base: string;
    investedAmount: number | null;
    currentValue: number | null;
    pnlPct: number | null;
    pnlValue: number | null;
    updatedAt: string | null;
    coverageWeight: number | null;
    dataMethod?: PerformanceDataMethod | null;
    holdingsCount: number;
  };
  showHeaderActions?: boolean;
  showTableLink?: boolean;
  showProposalSummary?: boolean;
  contextNote?: string | null;
  contextLinkHref?: string | null;
  contextLinkLabel?: string | null;
  periodicPlan?: PeriodicContributionPlan | null;
  tableLimit?: number | null;
  onOpenAsset?: (input: DashboardAssetSheetInput) => void;
};

type PeriodicContributionFrequency = "monthly" | "quarterly" | "yearly";

type PeriodicContributionPlan = {
  amount?: number | null;
  frequency?: PeriodicContributionFrequency | "none" | null;
  currency?: string | null;
  initialAmount?: number | null;
};

type ChartMode = "real" | "simulation";
type DashboardInstrumentCategory =
  | "equities"
  | "bonds"
  | "commodities"
  | "crypto"
  | "cash";

const RANGE_OPTIONS = [
  { key: "1W", label: "1W" },
  { key: "1M", label: "1M" },
  { key: "YTD", label: "YTD" },
  { key: "1A", label: "1A" },
  { key: "3A", label: "3A" },
  { key: "5A", label: "5A" },
] as const;

type DashboardRange = (typeof RANGE_OPTIONS)[number]["key"];

type RangeSnapshotHolding = {
  symbol?: string | null;
  weight?: number | null;
  return_pct?: number | null;
};

type RangeSnapshotResponse = {
  base?: string | null;
  snapshot?: {
    startDate?: string | null;
    endDate?: string | null;
    notional_base_used?: number | null;
    wallet_today_if_bought_then?: number | null;
    portfolio_change_pct?: number | null;
    coverage_weight_pct?: number | null;
    holdings?: RangeSnapshotHolding[] | null;
  } | null;
  warnings?: string[] | null;
};

type RangeSnapshotState = {
  range: DashboardRange;
  mode: ChartMode;
  payload: RangeSnapshotResponse | null;
};

type DashboardAssetSheetInput = {
  symbol?: string | null;
  isin?: string | null;
  name?: string | null;
  weight?: number | null;
  amount?: number | null;
};

type AssetHistoryPoint = {
  date: string;
  close: number;
  volume: number | null;
  perfPct: number;
  index100: number;
};

type AssetHistoryResponse = {
  asOf: string;
  symbol: string;
  adj: "dividend" | "light" | "full";
  points: AssetHistoryPoint[];
};

type AssetDrawerState = {
  loading: boolean;
  assetKey?: string | null;
  profile?: MarketProfile | null;
  profileError?: { error?: string; message?: string } | null;
  profileStatus?: number | null;
  history?: AssetHistoryResponse | null;
  historyError?: { error?: string; message?: string } | null;
  historyStatus?: number | null;
};

const ALLOCATION_SEGMENTS = [
  { key: "equities", color: BRAND.blue },
  { key: "bonds", color: BRAND.green },
  { key: "commodities", color: BRAND.orange },
  { key: "crypto", color: BRAND.purple },
  { key: "cash", color: BRAND.cyan },
] as const;

function localeCode(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function fmtMoney(
  value: number | null | undefined,
  currency: string,
  locale: UiLocale,
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return new Intl.NumberFormat(localeCode(locale), {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(value);
}

function fmtSignedMoney(
  value: number | null | undefined,
  currency: string,
  locale: UiLocale,
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const formatted = fmtMoney(Math.abs(value), currency, locale);
  if (formatted === "—") return formatted;
  return `${value > 0 ? "+" : value < 0 ? "-" : ""}${formatted}`;
}

function fmtPct(value: number | null | undefined, locale: UiLocale) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const sign = value > 0 ? "+" : value < 0 ? "" : "";
  return `${sign}${value.toLocaleString(localeCode(locale), {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}%`;
}

function assetRangePerformancePct(points: AssetHistoryPoint[]) {
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;

  if (
    Number.isFinite(first.index100) &&
    Number.isFinite(last.index100) &&
    first.index100 !== 0
  ) {
    return (last.index100 / first.index100 - 1) * 100;
  }

  if (
    Number.isFinite(first.close) &&
    Number.isFinite(last.close) &&
    first.close !== 0
  ) {
    return (last.close / first.close - 1) * 100;
  }

  return null;
}

function AssetSparkline({ values }: { values: number[] }) {
  const safeValues = values.filter((value) => Number.isFinite(value));
  if (safeValues.length < 2) return null;

  const width = 640;
  const height = 120;
  const pad = 6;
  const min = Math.min(...safeValues);
  const max = Math.max(...safeValues);
  const span = max - min || 1;

  const points = safeValues.map((value, index) => {
    const x = pad + (index * (width - pad * 2)) / (safeValues.length - 1);
    const y = pad + (height - pad * 2) * (1 - (value - min) / span);
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full">
      <polyline
        points={points.join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        className="text-[var(--brand-green)]"
      />
    </svg>
  );
}

function dashboardCategoryFromAssetClass(
  assetClass?: string | null,
  categoryId?: string | null,
): DashboardInstrumentCategory | null {
  if ((categoryId ?? "").trim().toUpperCase() === "ALT_CRYPTO_ETP_SAT") {
    return "crypto";
  }
  const value = (assetClass ?? "").trim().toLowerCase();
  if (value === "equity" || value === "equities" || value === "stock" || value === "stocks") {
    return "equities";
  }
  if (value === "bond" || value === "bonds" || value === "fixed_income" || value === "fixed income") {
    return "bonds";
  }
  if (value === "commodity" || value === "commodities") {
    return "commodities";
  }
  if (value === "cash" || value === "liquidity" || value === "money_market" || value === "money market") {
    return "cash";
  }
  return null;
}

function inferDashboardInstrumentCategory(
  name?: string | null,
  assetClass?: string | null,
  categoryId?: string | null,
): DashboardInstrumentCategory {
  const assetClassCategory = dashboardCategoryFromAssetClass(assetClass, categoryId);
  if (assetClassCategory) return assetClassCategory;

  const value = (name ?? "").toLowerCase();
  if (
    value.includes("overnight") ||
    value.includes("money market") ||
    value.includes("cash") ||
    value.includes("rate swap")
  ) {
    return "cash";
  }
  if (
    value.includes("gold") ||
    value.includes("commodity") ||
    value.includes("commodities")
  ) {
    return "commodities";
  }
  if (
    value.includes("bond") ||
    value.includes("aggregate") ||
    value.includes("govt") ||
    /\bcorp\b|corporate/.test(value) ||
    value.includes("hedged") ||
    value.includes("0-3yr") ||
    value.includes("inflation linked")
  ) {
    return "bonds";
  }
  return "equities";
}

function categoryColor(category: DashboardInstrumentCategory) {
  if (category === "equities") return BRAND.blue;
  if (category === "bonds") return BRAND.green;
  if (category === "commodities") return BRAND.orange;
  if (category === "crypto") return BRAND.purple;
  return BRAND.cyan;
}

function tableBadge(label: string, color: string, showDot = false): InstrumentTableBadge {
  return {
    label,
    color,
    background: `${color}18`,
    showDot,
  };
}

function needLabelForCategory(
  category: DashboardInstrumentCategory,
  locale: UiLocale,
) {
  if (category === "equities") return locale === "it" ? "Crescita" : "Growth";
  if (category === "bonds") return locale === "it" ? "Stabilita" : "Stability";
  if (category === "commodities") {
    return locale === "it" ? "Diversificazione" : "Diversification";
  }
  if (category === "crypto") return "Satellite";
  return locale === "it" ? "Liquidita" : "Liquidity";
}

function simulatedInitialTitle(range: DashboardRange, locale: UiLocale) {
  if (locale === "en") {
    if (range === "1W") return "If you had invested 1 week ago";
    if (range === "1M") return "If you had invested 1 month ago";
    if (range === "YTD") return "If you had invested at year start";
    if (range === "1A") return "If you had invested 1 year ago";
    if (range === "3A") return "If you had invested 3 years ago";
    return "If you had invested 5 years ago";
  }

  if (range === "1W") return "Se avessi investito 1 settimana fa";
  if (range === "1M") return "Se avessi investito 1 mese fa";
  if (range === "YTD") return "Se avessi investito a inizio anno";
  if (range === "1A") return "Se avessi investito 1 anno fa";
  if (range === "3A") return "Se avessi investito 3 anni fa";
  return "Se avessi investito 5 anni fa";
}

function fmtMetaDate(value: string | null | undefined, locale: UiLocale) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat(localeCode(locale), {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(parsed);
}

function ymd(value: Date) {
  return value.toISOString().slice(0, 10);
}

function validDate(value: string | null | undefined) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function subtractMonths(value: Date, months: number) {
  return new Date(value.getFullYear(), value.getMonth() - months, value.getDate());
}

function subtractYears(value: Date, years: number) {
  return new Date(value.getFullYear() - years, value.getMonth(), value.getDate());
}

function addContributionInterval(
  value: Date,
  frequency: PeriodicContributionFrequency,
) {
  const next = new Date(value);
  if (frequency === "monthly") {
    next.setMonth(next.getMonth() + 1);
    return next;
  }
  if (frequency === "quarterly") {
    next.setMonth(next.getMonth() + 3);
    return next;
  }
  next.setFullYear(next.getFullYear() + 1);
  return next;
}

function resolveRangeStartDate(
  range: DashboardRange,
  mode: ChartMode,
  createdAt: string | null | undefined,
) {
  const created = validDate(createdAt);
  const requestedStart = historicalRangeStart(range);

  if (mode === "real" && created) {
    return ymd(created);
  }

  return ymd(requestedStart);
}

function rangeCoveringDate(value: string | null | undefined): DashboardRange {
  const created = validDate(value);
  if (!created) return "5A";

  const now = new Date();
  if (created >= subtractMonths(now, 1)) return "1M";
  if (created >= new Date(now.getFullYear(), 0, 1)) return "YTD";
  if (created >= subtractYears(now, 1)) return "1A";
  if (created >= subtractYears(now, 3)) return "3A";
  return "5A";
}

function realOriginLabel(locale: UiLocale) {
  return locale === "it" ? "Origine" : "Origin";
}

function filterRealSeriesFromOrigin(
  series: PortfolioPerformanceSeries | null,
  createdAt: string | null | undefined,
): PortfolioPerformanceSeries | null {
  if (!series) return null;
  const created = validDate(createdAt);
  if (!created || !Array.isArray(series.points)) return series;

  const originDay = ymd(created);
  const filteredPoints = series.points.filter((point) => {
    const day = typeof point.date === "string" ? point.date.slice(0, 10) : "";
    return day >= originDay;
  });

  return {
    ...series,
    range: "ORIGIN",
    points: filteredPoints.length ? filteredPoints : series.points.slice(-1),
  };
}

function fmtAxisValue(value: number, currency: string) {
  const symbol =
    currency === "EUR"
      ? "€"
      : currency === "USD"
        ? "$"
        : currency === "GBP"
          ? "£"
          : currency === "CHF"
            ? "CHF "
            : `${currency} `;

  if (Math.abs(value) >= 1000) {
    return `${symbol}${Math.round(value / 1000)}k`;
  }
  return `${symbol}${Math.round(value)}`;
}

function fmtChartDate(
  value: string,
  locale: UiLocale,
  options?: { includeYear?: boolean; compactYear?: boolean },
) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  if (options?.includeYear) {
    const month = new Intl.DateTimeFormat(localeCode(locale), {
      month: "short",
    }).format(parsed);
    const year = new Intl.DateTimeFormat(localeCode(locale), {
      year: options.compactYear ? "2-digit" : "numeric",
    }).format(parsed);
    const monthLabel = month.charAt(0).toUpperCase() + month.slice(1);
    return `${monthLabel} ${options.compactYear && locale === "it" ? `20${year}` : year}`;
  }
  return new Intl.DateTimeFormat(localeCode(locale), {
    day: "numeric",
    month: "short",
  }).format(parsed);
}

function chartGeometry(
  points: PortfolioPerformanceSeries["points"],
  locale: UiLocale = "it",
) {
  const values = points
    .map((point) => point.value)
    .filter((value): value is number => typeof value === "number" && Number.isFinite(value));
  const width = 960;
  const height = 236;
  const left = 54;
  const right = 18;
  const top = 18;
  const bottom = 40;
  const innerWidth = width - left - right;
  const innerHeight = height - top - bottom;

  if (values.length < 2) {
    return {
      width,
      height,
      axisTicks: [] as number[],
      xMarks: [] as { index: number; label: string }[],
      linePath: "",
      areaPath: "",
      min: 0,
      max: 0,
      left,
      right,
      top,
      bottom,
      innerWidth,
      innerHeight,
    };
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = rawMax - rawMin;
  const pad = spread > 0 ? spread * 0.14 : Math.max(rawMax * 0.04, 1);
  const min = rawMin - pad;
  const max = rawMax + pad;
  const scaleX = (index: number) =>
    left + (index / Math.max(points.length - 1, 1)) * innerWidth;
  const scaleY = (value: number) =>
    top + ((max - value) / Math.max(max - min, 1)) * innerHeight;

  const drawPoints = points
    .map((point, index) => {
      const safeValue =
        typeof point.value === "number" && Number.isFinite(point.value)
          ? point.value
          : values[Math.max(index - 1, 0)] ?? values[0];
      return {
        x: scaleX(index),
        y: scaleY(safeValue),
      };
    })
    .filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));

  const linePath = buildSmoothPath(drawPoints);

  const first = drawPoints[0];
  const last = drawPoints[drawPoints.length - 1];
  const areaPath = `${linePath} L ${last.x} ${top + innerHeight} L ${first.x} ${top + innerHeight} Z`;

  const axisTicks = Array.from({ length: 4 }, (_, index) => {
    const ratio = index / 3;
    return max - ratio * (max - min);
  });

  const markIndexes = [0, 0.33, 0.66, 1].map((ratio) =>
    Math.min(points.length - 1, Math.round((points.length - 1) * ratio)),
  );
  const deduped = Array.from(new Set(markIndexes));
  const firstPointDate = points[0]?.date ? new Date(points[0].date) : null;
  const lastPointDate = points[points.length - 1]?.date
    ? new Date(points[points.length - 1].date)
    : null;
  const spanDays =
    firstPointDate &&
    lastPointDate &&
    !Number.isNaN(firstPointDate.getTime()) &&
    !Number.isNaN(lastPointDate.getTime())
      ? Math.abs(lastPointDate.getTime() - firstPointDate.getTime()) / 86400000
      : 0;
  const includeYear = spanDays > 366;

  const xMarks = deduped.map((index) => ({
    index,
    label: fmtChartDate(points[index]?.date ?? "", locale, {
      includeYear,
      compactYear: true,
    }),
  }));

  return {
    width,
    height,
    axisTicks,
    xMarks,
    linePath,
    areaPath,
    min,
    max,
    left,
    right,
    top,
    bottom,
    innerWidth,
    innerHeight,
  };
}

function buildSmoothPath(points: { x: number; y: number }[]) {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

  let path = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const current = points[i];
    const next = points[i + 1];
    const controlX = current.x + (next.x - current.x) / 2;
    path += ` C ${controlX} ${current.y}, ${controlX} ${next.y}, ${next.x} ${next.y}`;
  }
  return path;
}

function normalizedPeriodicPlan(
  plan: PeriodicContributionPlan | null | undefined,
  baseCurrency: string,
) {
  if (!plan) return null;
  const amount =
    typeof plan.amount === "number" && Number.isFinite(plan.amount)
      ? plan.amount
      : null;
  const frequency = plan.frequency;
  const currency =
    typeof plan.currency === "string" ? plan.currency.trim().toUpperCase() : null;

  if (!amount || amount <= 0) return null;
  if (
    frequency !== "monthly" &&
    frequency !== "quarterly" &&
    frequency !== "yearly"
  ) {
    return null;
  }
  if (currency && currency !== baseCurrency) return null;

  return {
    amount,
    frequency,
    currency: baseCurrency,
    initialAmount:
      typeof plan.initialAmount === "number" && Number.isFinite(plan.initialAmount)
        ? plan.initialAmount
        : null,
  };
}

function frequencyLabel(
  frequency: PeriodicContributionFrequency,
  locale: UiLocale,
) {
  if (locale === "en") {
    if (frequency === "monthly") return "month";
    if (frequency === "quarterly") return "quarter";
    return "year";
  }

  if (frequency === "monthly") return "mese";
  if (frequency === "quarterly") return "trimestre";
  return "anno";
}

function buildPeriodicContributionSimulation({
  points,
  plan,
  fallbackInitialAmount,
}: {
  points: PortfolioPerformanceSeries["points"];
  plan: NonNullable<ReturnType<typeof normalizedPeriodicPlan>>;
  fallbackInitialAmount: number | null | undefined;
}) {
  const validPoints = points
    .map((point) => {
      const date = validDate(point.date);
      return date &&
        typeof point.value === "number" &&
        Number.isFinite(point.value) &&
        point.value > 0
        ? { date: point.date, parsedDate: date, value: point.value }
        : null;
    })
    .filter((point): point is NonNullable<typeof point> => !!point);

  if (validPoints.length < 2) return null;

  const first = validPoints[0];
  const initialAmount =
    plan.initialAmount && plan.initialAmount > 0
      ? plan.initialAmount
      : typeof fallbackInitialAmount === "number" && fallbackInitialAmount > 0
        ? fallbackInitialAmount
        : first.value;
  if (!Number.isFinite(initialAmount) || initialAmount <= 0) return null;

  let nextContributionDate = addContributionInterval(
    first.parsedDate,
    plan.frequency,
  );
  let contributionCount = 0;
  let capitalPaid = initialAmount;
  let units = initialAmount;
  const firstIndexValue = first.value;

  const simulationPoints = validPoints.map((point, index) => {
    const indexValue = point.value / firstIndexValue;
    if (index > 0) {
      while (point.parsedDate >= nextContributionDate) {
        units += plan.amount / indexValue;
        capitalPaid += plan.amount;
        contributionCount += 1;
        nextContributionDate = addContributionInterval(
          nextContributionDate,
          plan.frequency,
        );
      }
    }

    return {
      date: point.date,
      value: units * indexValue,
      capitalPaid,
      contributionCount,
    };
  });

  const last = simulationPoints[simulationPoints.length - 1];
  const gain = last.value - last.capitalPaid;
  const returnPct = last.capitalPaid > 0 ? (gain / last.capitalPaid) * 100 : null;

  return {
    points: simulationPoints,
    initialAmount,
    contributionCount,
    totalContributions: contributionCount * plan.amount,
    capitalPaid: last.capitalPaid,
    value: last.value,
    gain,
    returnPct,
  };
}

function dualLineGeometry(
  points: Array<{ date: string; value: number; capitalPaid: number }>,
  locale: UiLocale,
) {
  const values = points.flatMap((point) => [point.value, point.capitalPaid]);
  const width = 760;
  const height = 164;
  const left = 54;
  const right = 18;
  const top = 18;
  const bottom = 34;
  const innerWidth = width - left - right;
  const innerHeight = height - top - bottom;

  if (points.length < 2 || values.length < 2) {
    return {
      width,
      height,
      axisTicks: [] as number[],
      xMarks: [] as { index: number; label: string }[],
      valuePath: "",
      capitalPath: "",
      min: 0,
      max: 0,
      left,
      right,
      top,
      bottom,
      innerWidth,
      innerHeight,
    };
  }

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const spread = rawMax - rawMin;
  const pad = spread > 0 ? spread * 0.12 : Math.max(rawMax * 0.04, 1);
  const min = rawMin - pad;
  const max = rawMax + pad;
  const scaleX = (index: number) =>
    left + (index / Math.max(points.length - 1, 1)) * innerWidth;
  const scaleY = (value: number) =>
    top + ((max - value) / Math.max(max - min, 1)) * innerHeight;

  const valuePath = buildSmoothPath(
    points.map((point, index) => ({
      x: scaleX(index),
      y: scaleY(point.value),
    })),
  );
  const capitalPath = buildSmoothPath(
    points.map((point, index) => ({
      x: scaleX(index),
      y: scaleY(point.capitalPaid),
    })),
  );

  const axisTicks = Array.from({ length: 3 }, (_, index) => {
    const ratio = index / 2;
    return max - ratio * (max - min);
  });
  const markIndexes = [0, 0.5, 1].map((ratio) =>
    Math.min(points.length - 1, Math.round((points.length - 1) * ratio)),
  );
  const xMarks = Array.from(new Set(markIndexes)).map((index) => ({
    index,
    label: fmtChartDate(points[index]?.date ?? "", locale, {
      includeYear: true,
      compactYear: true,
    }),
  }));

  return {
    width,
    height,
    axisTicks,
    xMarks,
    valuePath,
    capitalPath,
    min,
    max,
    left,
    right,
    top,
    bottom,
    innerWidth,
    innerHeight,
  };
}

export default function PortfolioDashboardPanel({
  portfolio,
  portfolioId = null,
  performanceSummary,
  showHeaderActions = true,
  showTableLink = true,
  showProposalSummary = true,
  contextNote = null,
  contextLinkHref = null,
  contextLinkLabel = null,
  periodicPlan = null,
  tableLimit = 3,
  onOpenAsset,
}: PortfolioDashboardPanelProps) {
  const { locale, copy } = useUiLocale();
  const panelCopy = copy.dashboard.portfolioPanel;
  const [range, setRange] =
    useState<(typeof RANGE_OPTIONS)[number]["key"]>("YTD");
  const [mode, setMode] = useState<ChartMode>("real");
  const [series, setSeries] = useState<PortfolioPerformanceSeries | null>(null);
  const [seriesLoading, setSeriesLoading] = useState(true);
  const [assets, setAssets] = useState<PortfolioPerformance["items"]>([]);
  const [assetsLoading, setAssetsLoading] = useState(true);
  const [rangeSnapshot, setRangeSnapshot] =
    useState<RangeSnapshotState | null>(null);
  const [selectedAsset, setSelectedAsset] =
    useState<DashboardAssetSheetInput | null>(null);
  const selectedPortfolioId =
    typeof portfolioId === "string" && portfolioId && portfolioId !== "current"
      ? portfolioId
      : null;
  const openAssetSheet: (input: DashboardAssetSheetInput) => void =
    onOpenAsset ?? setSelectedAsset;
  const contributionPlan = useMemo(
    () => normalizedPeriodicPlan(periodicPlan, series?.base || performanceSummary.base),
    [periodicPlan, series?.base, performanceSummary.base],
  );

  useEffect(() => {
    setSelectedAsset(null);
  }, [selectedPortfolioId]);

  useEffect(() => {
    let cancelled = false;

    async function loadAssets() {
      try {
        setAssetsLoading(true);
        setAssets([]);
        const params = new URLSearchParams({ baseCurrency: performanceSummary.base });
        if (selectedPortfolioId) params.set("portfolioId", selectedPortfolioId);
        const query = params.toString();
        const response = await fetch(
          `/api/bff/portfolio/performance/assets${query ? `?${query}` : ""}`,
          { cache: "no-store" },
        );
        const payload = response.ok ? await response.json() : null;
        if (!cancelled) setAssets(payload?.items ?? []);
      } catch {
        if (!cancelled) setAssets([]);
      } finally {
        if (!cancelled) setAssetsLoading(false);
      }
    }

    loadAssets();
    return () => {
      cancelled = true;
    };
  }, [selectedPortfolioId, performanceSummary.base, performanceSummary.updatedAt, portfolio.updatedAt]);

  useEffect(() => {
    let cancelled = false;

    async function loadSeries() {
      try {
        setSeriesLoading(true);
        setSeries(null);
        const effectiveRange =
          mode === "real" ? rangeCoveringDate(portfolio.createdAt) : range;
        const params = new URLSearchParams({ range: effectiveRange, mode });
        if (selectedPortfolioId) params.set("portfolioId", selectedPortfolioId);
        const response = await fetch(
          `/api/bff/portfolio/performance/series?${params.toString()}`,
          {
            cache: "no-store",
          },
        );
        const payload = response.ok ? await response.json() : null;
        if (!cancelled) {
          setSeries(payload);
        }
      } catch {
        if (!cancelled) {
          setSeries(null);
        }
      } finally {
        if (!cancelled) {
          setSeriesLoading(false);
        }
      }
    }

    loadSeries();
    return () => {
      cancelled = true;
    };
  }, [range, mode, portfolio.createdAt, portfolio.updatedAt, selectedPortfolioId]);

  useEffect(() => {
    let cancelled = false;
    const start = resolveRangeStartDate(range, mode, portfolio.createdAt);

    async function loadRangeSnapshot() {
      setRangeSnapshot({ range, mode, payload: null });
      try {
        const params = new URLSearchParams({ start });
        if (selectedPortfolioId) params.set("portfolioId", selectedPortfolioId);
        const response = await fetch(
          `/api/bff/portfolio/performance/snapshot?${params.toString()}`,
          { cache: "no-store" },
        );
        const payload = response.ok
          ? ((await response.json()) as RangeSnapshotResponse)
          : null;
        if (!cancelled) {
          setRangeSnapshot({ range, mode, payload });
        }
      } catch {
        if (!cancelled) {
          setRangeSnapshot({ range, mode, payload: null });
        }
      }
    }

    loadRangeSnapshot();
    return () => {
      cancelled = true;
    };
  }, [range, mode, portfolio.createdAt, portfolio.updatedAt, selectedPortfolioId]);

  const allocation = portfolio.asset_allocation ?? {};
  const cryptoAllocation = (portfolio.holdings ?? []).reduce((sum, holding) => {
    const categoryId = (holding.categoryId ?? "").trim().toUpperCase();
    return categoryId === "ALT_CRYPTO_ETP_SAT"
      ? sum + Math.max(0, Number(holding.weight) || 0)
      : sum;
  }, 0);
  const allocationSegments = ALLOCATION_SEGMENTS.map((segment) => ({
    ...segment,
    label: panelCopy.allocation[segment.key],
    value:
      segment.key === "crypto"
        ? cryptoAllocation
        : segment.key === "commodities"
          ? Math.max(0, Number(allocation.commodities ?? 0) - cryptoAllocation)
          : typeof allocation[segment.key] === "number" && Number.isFinite(allocation[segment.key])
            ? Math.max(0, allocation[segment.key] as number)
            : 0,
  })).filter((segment) => segment.value > 0);

  const currentRangeSnapshot =
    rangeSnapshot?.range === range && rangeSnapshot.mode === mode
      ? rangeSnapshot.payload
      : null;
  const historicalCurrency = currentRangeSnapshot?.base || series?.base || performanceSummary.base;

  const activeRangeLabel =
    mode === "real"
      ? realOriginLabel(locale)
      : range === "1A" && locale === "en"
        ? "1Y"
        : range === "3A" && locale === "en"
        ? "3Y"
        : range === "5A" && locale === "en"
          ? "5Y"
          : RANGE_OPTIONS.find((option) => option.key === range)?.label ?? range;

  const tableRows = useMemo(() => {
    const assetByIsin = new Map(
      (assets ?? []).map((item) => [item?.isin ?? "__", item]),
    );
    const rangeHoldingBySymbol = new Map(
      (currentRangeSnapshot?.snapshot?.holdings ?? [])
        .filter((holding) => holding?.symbol)
        .map((holding) => [
          String(holding.symbol).toUpperCase(),
          holding,
        ]),
    );

    const sortedHoldings = (portfolio.holdings ?? [])
      .slice()
      .sort((a, b) => b.weight - a.weight);
    const visibleHoldings =
      tableLimit == null ? sortedHoldings : sortedHoldings.slice(0, tableLimit);

    return visibleHoldings
      .map((holding) => {
        const asset = assetByIsin.get(holding.isin) ?? null;
        const rangeHolding =
          asset?.symbol != null
            ? rangeHoldingBySymbol.get(String(asset.symbol).toUpperCase())
            : null;
        const { currentValue, investedValue } = positionValues(asset?.valuation, performanceSummary.base);
        const historical = historicalPositionResult(currentRangeSnapshot?.snapshot?.notional_base_used, rangeHolding);
        return {
          isin: holding.isin,
          name: holding.name,
          category: inferDashboardInstrumentCategory(holding.name, holding.assetClass, holding.categoryId),
          weight: holding.weight,
          symbol: asset?.symbol ?? null,
          investedValue,
          value: currentValue,
          gain: historical.gain,
          retPctLocal: historical.returnPct,
        };
      });
  }, [
    assets,
    currentRangeSnapshot?.snapshot?.holdings,
    currentRangeSnapshot?.snapshot?.notional_base_used,
    tableLimit,
    performanceSummary.base,
    portfolio.holdings,
  ]);

  const summaryText =
    portfolio.summary_en?.trim() ||
    portfolio.summary?.trim() ||
    panelCopy.fallbackSummary;

  const visibleSeries = useMemo(
    () =>
      mode === "real"
        ? filterRealSeriesFromOrigin(series, portfolio.createdAt)
        : series,
    [mode, portfolio.createdAt, series],
  );
  const chart = useMemo(
    () => chartGeometry(visibleSeries?.points ?? [], locale),
    [locale, visibleSeries?.points],
  );
  const visibleSeriesPointCount = visibleSeries?.points?.length ?? 0;
  const validSeriesPointCount = useMemo(
    () =>
      (visibleSeries?.points ?? []).filter(
        (point) => typeof point.value === "number" && Number.isFinite(point.value),
      ).length,
    [visibleSeries?.points],
  );
  const hasTrendData = validSeriesPointCount >= 2;
  const rangePerformance = useMemo(() => {
    const points = visibleSeries?.points ?? [];
    if (points.length < 2) return null;

    const first = points.find(
      (point) => typeof point.value === "number" && Number.isFinite(point.value),
    );
    const last = [...points]
      .reverse()
      .find(
        (point) => typeof point.value === "number" && Number.isFinite(point.value),
      );

    if (!first || !last || typeof first.value !== "number" || typeof last.value !== "number") {
      return null;
    }

    const deltaValue = last.value - first.value;
    const deltaPct = first.value !== 0 ? (deltaValue / first.value) * 100 : null;

    return {
      startValue: first.value,
      endValue: last.value,
      deltaValue,
      deltaPct,
    };
  }, [visibleSeries?.points]);
  const hasLoadedRangePerformance = !seriesLoading && rangePerformance != null;
  const showPeriodDetails = mode === "real" || hasLoadedRangePerformance;
  const periodEndValue =
    hasLoadedRangePerformance
      ? rangePerformance.endValue
      : mode === "real"
        ? performanceSummary.currentValue
        : null;
  const periodDeltaValue =
    hasLoadedRangePerformance ? rangePerformance.deltaValue : null;
  const periodDeltaPct =
    hasLoadedRangePerformance ? rangePerformance.deltaPct : null;
  const periodTone =
    typeof periodDeltaPct !== "number"
      ? "default"
      : periodDeltaPct < 0
        ? "rose"
        : "green";
  const currentReturnTone =
    typeof performanceSummary.pnlPct === "number" &&
    performanceSummary.pnlPct < 0
      ? "rose"
      : "green";
  const periodPerformanceColor =
    periodTone === "rose"
      ? BRAND.rose
      : periodTone === "green"
        ? BRAND.green
        : BRAND.textMuted;
  const periodicSimulation = useMemo(
    () =>
      contributionPlan
        ? buildPeriodicContributionSimulation({
            points: series?.points ?? [],
            plan: contributionPlan,
            fallbackInitialAmount: rangePerformance?.startValue ?? null,
          })
        : null,
    [contributionPlan, rangePerformance?.startValue, series?.points],
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-col gap-2.5 xl:flex-row xl:items-start xl:justify-between">
        <div className="min-w-0">
          <h2 className={UI_CLS.cardTitle}>
            {panelCopy.title}
          </h2>
          <p className={`mt-0.5 ${UI_CLS.cardBodyTight}`}>
            {panelCopy.subtitle}
          </p>
          {contextNote ? (
            <p className="mt-1 text-[11.5px] leading-5 text-[var(--brand-text-dim)]">
              {contextNote}
              {contextLinkHref && contextLinkLabel ? (
                <>
                  {" "}
                  <Link
                    href={contextLinkHref}
                    className="font-semibold text-[var(--brand-blue)] transition hover:opacity-85"
                  >
                    {contextLinkLabel}
                  </Link>
                </>
              ) : null}
            </p>
          ) : null}
        </div>

        {showHeaderActions ? (
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[10.5px] font-extrabold"
            style={{
              borderColor: "rgba(0,212,138,.22)",
              backgroundColor: "rgba(0,212,138,.10)",
              color: BRAND.green,
            }}
          >
            <span className="h-2.5 w-2.5 rounded-full bg-current" />
            {panelCopy.saved}
          </span>

          <Link
            href="/portfolio/proposal"
            className="inline-flex items-center justify-center gap-2 rounded-full border px-4 py-1.5 text-[10.5px] font-extrabold transition hover:translate-y-[-1px]"
            style={{
              ...primaryBtnStyle(),
              boxShadow: "none",
              borderColor: "rgba(0,212,138,.14)",
            }}
          >
            {panelCopy.viewProposal}
            <span aria-hidden>→</span>
          </Link>
        </div>
        ) : null}
      </div>

      <div className="grid gap-1 rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-2.5 py-1 text-[10px] text-[var(--brand-text-muted)] lg:grid-cols-3 lg:gap-0">
        <MetaPair
          label={panelCopy.meta.base}
          value={performanceSummary.base || "—"}
        />
        <MetaPair
          label={panelCopy.meta.updated}
          value={fmtMetaDate(performanceSummary.updatedAt, locale)}
        />
        <MetaPair
          label={panelCopy.meta.created}
          value={fmtMetaDate(portfolio.createdAt, locale)}
        />
      </div>

      {showPeriodDetails ? (
      <div className="grid gap-1.5 rounded-[16px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-3 py-2 md:grid-cols-3 md:gap-0">
        {mode === "simulation" ? (
          <>
            <MetricBlock
              title={simulatedInitialTitle(range, locale)}
              value={fmtMoney(
                rangePerformance?.startValue ?? null,
                historicalCurrency,
                locale,
              )}
              note={panelCopy.metrics.initialCapital}
            />
            <MetricBlock
              title={panelCopy.metrics.simulatedValue}
              value={fmtMoney(periodEndValue, historicalCurrency, locale)}
              tone="green"
            />
            <MetricBlock
              title={panelCopy.metrics.simulatedReturn}
              value={fmtPct(periodDeltaPct, locale)}
              note={fmtSignedMoney(
                periodDeltaValue,
                historicalCurrency,
                locale,
              )}
              tone={periodTone}
              noteTone={periodTone}
            />
          </>
        ) : (
          <>
            <MetricBlock
              title={panelCopy.metrics.invested}
              value={fmtMoney(
                performanceSummary.investedAmount,
                performanceSummary.base,
                locale,
              )}
            />
            <MetricBlock
              title={panelCopy.metrics.currentValue}
              value={fmtMoney(
                performanceSummary.currentValue,
                performanceSummary.base,
                locale,
              )}
            />
            <MetricBlock
              title={panelCopy.metrics.return}
              value={fmtPct(performanceSummary.pnlPct, locale)}
              note={fmtSignedMoney(
                performanceSummary.pnlValue,
                performanceSummary.base,
                locale,
              )}
              tone={currentReturnTone}
              noteTone={currentReturnTone}
            />
          </>
        )}
      </div>
      ) : null}

      <div>
        <div className="flex flex-col gap-2.5 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className={UI_CLS.cardEyebrow}>
                {panelCopy.trend.title}
              </div>
              {mode === "real" && hasLoadedRangePerformance ? (
                <span
                  className="inline-flex items-center rounded-full border px-2 py-0.5 text-[9.5px] font-extrabold uppercase tracking-[0.10em]"
                  style={{
                    borderColor: `${periodPerformanceColor}44`,
                    backgroundColor: `${periodPerformanceColor}14`,
                    color: periodPerformanceColor,
                  }}
                >
                  {activeRangeLabel} · {fmtPct(periodDeltaPct, locale)} ·{" "}
                  {fmtSignedMoney(
                    periodDeltaValue,
                    historicalCurrency,
                    locale,
                  )}
                </span>
              ) : null}
            </div>
            <div className="mt-2 flex flex-wrap gap-1">
              {RANGE_OPTIONS.map((option) => {
                const active = option.key === range;
                return (
                  <button
                    key={option.key}
                    type="button"
                    onClick={() => setRange(option.key)}
                    className="min-w-[2.4rem] rounded-[9px] border px-2 py-1.5 text-[10px] font-extrabold transition"
                    style={{
                      borderColor: active
                        ? "rgba(0,212,138,.22)"
                        : "rgba(45,50,69,.9)",
                      backgroundColor: active
                        ? "rgba(0,212,138,.10)"
                        : "transparent",
                      color: active ? BRAND.green : BRAND.textMuted,
                    }}
                  >
                    {option.key === "1A" && locale === "en"
                      ? "1Y"
                      : option.key === "3A" && locale === "en"
                        ? "3Y"
                      : option.key === "5A" && locale === "en"
                        ? "5Y"
                      : option.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap gap-1 rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-1">
            <button
              type="button"
              onClick={() => setMode("real")}
              className="rounded-[10px] border px-3 py-1.5 text-[10.5px] font-extrabold transition"
              style={{
                borderColor:
                  mode === "real"
                    ? "rgba(0,212,138,.22)"
                    : "transparent",
                backgroundColor:
                  mode === "real"
                    ? "rgba(0,212,138,.10)"
                    : "transparent",
                color: mode === "real" ? BRAND.green : BRAND.textMuted,
              }}
            >
              {panelCopy.trend.realMode}
            </button>
            <button
              type="button"
              onClick={() => setMode("simulation")}
              className="rounded-[10px] border px-3 py-1.5 text-[10.5px] font-extrabold transition"
              style={{
                borderColor:
                  mode === "simulation"
                    ? "rgba(79,142,247,.22)"
                    : "transparent",
                backgroundColor:
                  mode === "simulation"
                    ? "rgba(79,142,247,.10)"
                    : "transparent",
                color: mode === "simulation" ? BRAND.blue : BRAND.textMuted,
              }}
            >
              {panelCopy.trend.simulationMode}
            </button>
          </div>
        </div>

        {showPeriodDetails ? (
          <p className="mt-3 text-[11px] font-semibold leading-relaxed text-[var(--brand-text-muted)]">
            {mode === "simulation"
              ? panelCopy.trend.simulationNote
              : panelCopy.trend.creationEstimateNote}
          </p>
        ) : null}
        {showPeriodDetails && series?.dataMethod?.fxIncluded === false ? (
          <p className="mt-1 text-[11px] font-semibold leading-relaxed text-[var(--brand-text-muted)]">
            {panelCopy.trend.fxNote}
          </p>
        ) : null}

        <div className="mt-2.5 overflow-hidden rounded-[16px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.64)] px-2 py-2 sm:px-2.5">
          {seriesLoading ? (
            <div className="flex h-[206px] flex-col items-center justify-center gap-3 px-6 text-center text-[12px] text-[var(--brand-text-muted)]">
              <span>{panelCopy.trend.loading}</span>
              <BrandProgressBar
                size="sm"
                className="w-full max-w-[240px]"
                label={panelCopy.trend.loading}
              />
            </div>
          ) : !hasTrendData ? (
            <div role="status" className="flex items-start gap-2.5 px-2 py-2 text-left sm:px-3 sm:py-3">
              <Info size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-[var(--brand-text-muted)]" />
              <div>
                <p className="text-[12px] font-semibold leading-5 text-[var(--brand-text)]">
                  {mode === "simulation"
                    ? panelCopy.trend.simulationEmptyTitle
                    : panelCopy.trend.emptyTitle}
                </p>
                {mode === "real" ? (
                  <p className="mt-1 max-w-[520px] text-[11px] font-semibold leading-relaxed text-[var(--brand-text-muted)]">
                    {panelCopy.trend.emptyBody}
                  </p>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <svg
                viewBox={`0 0 ${chart.width} ${chart.height}`}
                className="min-w-[820px]"
                aria-label={panelCopy.trend.chartAria}
              >
                <defs>
                  <linearGradient id="portfolioAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(0,212,138,.28)" />
                    <stop offset="100%" stopColor="rgba(0,212,138,0.02)" />
                  </linearGradient>
                </defs>

                {chart.axisTicks.map((tick) => {
                  const y =
                    chart.top +
                    ((chart.max - tick) / Math.max(chart.max - chart.min, 1)) *
                      chart.innerHeight;
                  return (
                    <g key={`tick-${tick}`}>
                      <line
                        x1={chart.left}
                        y1={y}
                        x2={chart.width - chart.right}
                        y2={y}
                        stroke="rgba(122,132,156,.14)"
                        strokeWidth="1"
                      />
                      <text
                        x={8}
                        y={y + 5}
                        fill={BRAND.textDim}
                        fontSize="10"
                        fontWeight="700"
                      >
                        {fmtAxisValue(tick, historicalCurrency)}
                      </text>
                    </g>
                  );
                })}

                <path d={chart.areaPath} fill="url(#portfolioAreaFill)" />
                <path
                  d={chart.linePath}
                  fill="none"
                  stroke={BRAND.green}
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {chart.xMarks.map((mark) => {
                  const x =
                    chart.left +
                    (mark.index / Math.max(visibleSeriesPointCount - 1, 1)) *
                      chart.innerWidth;
                  return (
                    <text
                      key={`${mark.index}-${mark.label}`}
                      x={x}
                      y={chart.height - 6}
                      textAnchor={mark.index === 0 ? "start" : mark.index === visibleSeriesPointCount - 1 ? "end" : "middle"}
                      fill={BRAND.textDim}
                      fontSize="10"
                      fontWeight="700"
                    >
                      {mark.label}
                    </text>
                  );
                })}
              </svg>
            </div>
          )}
        </div>

        {mode === "simulation" && contributionPlan && (seriesLoading || hasTrendData) ? (
          <PeriodicContributionSimulationCard
            plan={contributionPlan}
            simulation={periodicSimulation}
            loading={seriesLoading}
            currency={historicalCurrency}
            locale={locale}
            activeRangeLabel={activeRangeLabel}
            copy={panelCopy.periodic}
          />
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex overflow-hidden rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card2)]">
          {allocationSegments.map((segment) => (
            <div
              key={segment.key}
              className="h-[7px]"
              style={{
                width: `${segment.value}%`,
                backgroundColor: segment.color,
              }}
            />
          ))}
        </div>

        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10.5px] text-[var(--brand-text-muted)]">
          {allocationSegments.map((segment) => (
            <div key={`legend-${segment.key}`} className="inline-flex items-center gap-2">
              <span
                className="h-2.5 w-2.5 rounded-[3px]"
                style={{ backgroundColor: segment.color }}
              />
              <span>
                {segment.label}{" "}
                <strong className="text-[var(--brand-text)]">
                  {segment.value.toFixed(0)}%
                </strong>
              </span>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-[16px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.72)] px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className={UI_CLS.cardEyebrow}>
            {panelCopy.table.title}
          </div>
          {showTableLink ? (
            <Link
              href="/portfolio/proposal?tab=performance"
              className={`${UI_CLS.cardLink} text-[11px]`}
            >
              {panelCopy.table.showAll}
            </Link>
          ) : null}
        </div>

        <InstrumentRowsTable
          className="mt-3"
          columns={{
            name: panelCopy.table.instrument,
            composition: panelCopy.table.composition,
            need: panelCopy.table.need,
            investedAmount: panelCopy.table.investedAmount,
          }}
          rows={tableRows.map<InstrumentTableRow>((row) => {
            const rowTone =
              typeof row.retPctLocal !== "number"
                ? BRAND.text
                : row.retPctLocal < 0
                  ? BRAND.rose
                  : BRAND.green;
            return {
              id: row.isin,
              name: row.name,
              subtitle: row.symbol ?? row.isin,
              compositionBadges: [
                tableBadge(
                  panelCopy.allocation[row.category],
                  categoryColor(row.category),
                  true,
                ),
              ],
              compositionValue: `${row.weight.toFixed(0)}%`,
              needBadge: tableBadge(
                needLabelForCategory(row.category, locale),
                BRAND.textMuted,
              ),
              investedAmount: fmtMoney(
                row.investedValue,
                performanceSummary.base,
                locale,
              ),
              extraMetrics: [
                {
                  label: panelCopy.table.currentValue,
                  value: fmtMoney(row.value, performanceSummary.base, locale),
                },
                ...(showPeriodDetails ? [{
                  label: `${panelCopy.table.gain} ${activeRangeLabel}`,
                  value: fmtSignedMoney(
                    row.gain,
                    historicalCurrency,
                    locale,
                  ),
                  accent: rowTone,
                },
                {
                  label: `${panelCopy.table.return} ${activeRangeLabel}`,
                  value: fmtPct(row.retPctLocal, locale),
                  accent: rowTone,
                }] : []),
              ],
              actionLabel: panelCopy.table.openSheet,
              href: null,
              onOpen: () =>
                openAssetSheet({
                  symbol: row.symbol,
                  isin: row.isin,
                  name: row.name,
                  weight: row.weight,
                  amount: row.value,
                }),
            };
          })}
          emptyLabel={panelCopy.table.empty}
          loadingLabel={panelCopy.table.loading}
          loading={assetsLoading}
        />
        {showPeriodDetails ? (
          <p className="mt-2 text-[11px] leading-relaxed text-[var(--brand-text-muted)]">
            {panelCopy.table.performanceNote}
          </p>
        ) : null}
      </div>

      {showProposalSummary ? (
      <div className="rounded-[16px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.72)] px-4 py-3.5">
        <div className={UI_CLS.cardEyebrow}>
          {panelCopy.proposal}
        </div>
        <p className={`mt-2 ${UI_CLS.cardBodyTight}`}>
          {summaryText}
        </p>
      </div>
      ) : null}

      {!onOpenAsset ? (
        <DashboardAssetDrawer
          asset={selectedAsset}
          baseCurrency={performanceSummary.base}
          locale={locale}
          onClose={() => setSelectedAsset(null)}
        />
      ) : null}
    </div>
  );
}

function DashboardAssetDrawer({
  asset,
  baseCurrency,
  locale,
  onClose,
}: {
  asset: DashboardAssetSheetInput | null;
  baseCurrency: string;
  locale: UiLocale;
  onClose: () => void;
}) {
  const { copy } = useUiLocale();
  const assetCopy = copy.assetDetail;
  const [marketState, setMarketState] = useState<AssetDrawerState>({
    loading: false,
  });
  const assetKey = asset ? `${asset.symbol ?? ""}:${asset.isin ?? ""}` : null;
  const hasAssetIdentifier =
    !!asset?.symbol?.trim() || !!asset?.isin?.trim();

  useEffect(() => {
    if (!asset) return;

    const controller = new AbortController();
    const symbol = asset.symbol?.trim() || null;
    const isin = asset.isin?.trim() || null;

    if (!symbol && !isin) return;

    const params = new URLSearchParams();
    if (symbol) params.set("symbol", symbol);
    else if (isin) params.set("isin", isin);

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
          assetKey,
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
        const message = error instanceof Error ? error.message : String(error);
        setMarketState({
          loading: false,
          assetKey,
          profile: null,
          profileError: { error: "FETCH_FAILED", message },
          history: null,
          historyError: { error: "FETCH_FAILED", message },
        });
      });

    return () => controller.abort();
  }, [asset, assetKey]);

  if (!asset) return null;

  const resolvedMarketState: AssetDrawerState = hasAssetIdentifier
    ? marketState
    : {
        loading: false,
        assetKey,
        profile: null,
        profileError: { error: "MISSING_IDENTIFIER" },
        history: null,
        historyError: { error: "MISSING_IDENTIFIER" },
      };
  const isLoading =
    hasAssetIdentifier &&
    (resolvedMarketState.loading || resolvedMarketState.assetKey !== assetKey);
  const points = resolvedMarketState.history?.points ?? [];
  const firstPoint = points[0];
  const lastPoint = points[points.length - 1];
  const performancePct = assetRangePerformancePct(points);

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-end bg-black/65 backdrop-blur-sm"
      onClick={onClose}
    >
      <aside
        className="flex h-dvh w-full max-w-[720px] flex-col border-l border-[var(--brand-line)] bg-[var(--brand-bg-card)]"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-5 py-4">
          <div>
            <div className={UI_CLS.cardEyebrow}>{assetCopy.title}</div>
            <div className="mt-1 truncate text-[13px] font-semibold text-[var(--brand-text-muted)]">
              {asset.name ?? asset.symbol ?? asset.isin ?? "—"}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-[6px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)] transition hover:text-[var(--brand-text)]"
            aria-label={assetCopy.back}
          >
            x
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-5">
          <section className="rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.72)] p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <CopyableMetaPair
                key={`isin:${asset.isin ?? ""}`}
                label="ISIN"
                value={asset.isin ?? "—"}
                copyLabel={assetCopy.copyIsin}
                copiedLabel={assetCopy.copied}
                copyFailedLabel={assetCopy.copyFailed}
              />
              <CopyableMetaPair
                key={`ticker:${asset.symbol ?? ""}`}
                label="Ticker"
                value={asset.symbol ?? "—"}
                copyLabel={assetCopy.copyTicker}
                copiedLabel={assetCopy.copied}
                copyFailedLabel={assetCopy.copyFailed}
              />
              <MetaPair
                label={locale === "it" ? "Peso" : "Weight"}
                value={
                  typeof asset.weight === "number"
                    ? `${asset.weight.toFixed(1)}%`
                    : "—"
                }
              />
            </div>
            {typeof asset.amount === "number" ? (
              <div className="mt-3">
                <MetaPair
                  label={locale === "it" ? "Valore nel portafoglio" : "Portfolio value"}
                  value={fmtMoney(asset.amount, baseCurrency, locale)}
                />
              </div>
            ) : null}
          </section>

          {isLoading ? (
            <section className="space-y-3 rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.72)] p-4">
              <div className={UI_CLS.cardBodyTight}>
                {locale === "it" ? "Carico la scheda asset..." : "Loading asset sheet..."}
              </div>
              <BrandProgressBar
                size="sm"
                label={locale === "it" ? "Carico la scheda asset" : "Loading asset sheet"}
              />
            </section>
          ) : null}

          {!isLoading && resolvedMarketState.profile ? (
            <MarketProfileCard
              item={resolvedMarketState.profile}
              showRaw={false}
              title={assetCopy.marketProfile}
            />
          ) : null}

          {!isLoading && !resolvedMarketState.profile ? (
            <section className="rounded-[14px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.07)] p-4 text-[12.5px] leading-6 text-[var(--brand-text-muted)]">
              <strong className="text-[var(--brand-rose)]">
                {assetCopy.loadFailed}
              </strong>{" "}
              {resolvedMarketState.profileError?.error ?? "UNKNOWN"}
              {typeof resolvedMarketState.profileStatus === "number"
                ? ` (HTTP ${resolvedMarketState.profileStatus})`
                : ""}
              {resolvedMarketState.profileError?.message
                ? ` - ${resolvedMarketState.profileError.message}`
                : ""}
            </section>
          ) : null}

          {!isLoading ? (
            <section className="rounded-[14px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.72)] p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className={UI_CLS.cardTitle}>
                    {assetCopy.priceTrend}
                  </div>
                  <div className="mt-1 text-[12px] text-[var(--brand-text-dim)]">
                    {resolvedMarketState.history
                      ? `${resolvedMarketState.history.adj} - ${points.length} ${assetCopy.points} - ${assetCopy.asOf} ${resolvedMarketState.history.asOf}`
                      : `${assetCopy.chartUnavailable}: ${resolvedMarketState.historyError?.error ?? "UNKNOWN"}${
                          typeof resolvedMarketState.historyStatus === "number"
                            ? ` (HTTP ${resolvedMarketState.historyStatus})`
                            : ""
                        }`}
                  </div>
                </div>
                {lastPoint ? (
                  <div className="text-left sm:text-right">
                    <div className="text-[12px] text-[var(--brand-text-muted)]">
                      {assetCopy.lastClose}
                    </div>
                    <div className="mt-1 text-[22px] font-extrabold leading-none text-[var(--brand-text)]">
                      {lastPoint.close.toFixed(2)}
                    </div>
                    {performancePct != null ? (
                      <div
                        className="mt-2 text-[13px] font-bold"
                        style={{
                          color:
                            performancePct >= 0 ? BRAND.green : BRAND.rose,
                        }}
                      >
                        {fmtPct(performancePct, locale)}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {resolvedMarketState.history ? (
                <div className="mt-4 rounded-[12px] bg-[var(--brand-bg-card2)] px-4 py-5 text-[var(--brand-text)]">
                  <AssetSparkline values={points.map((point) => point.index100)} />
                  <div className="mt-3 flex justify-between text-[12px] text-[var(--brand-text-dim)]">
                    <span>{firstPoint?.date ?? ""}</span>
                    <span>{lastPoint?.date ?? ""}</span>
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      </aside>
    </div>
  );
}

function MetaPair({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="flex items-center gap-1.5 border-[var(--brand-line)] lg:border-r lg:px-2 first:lg:pl-0 last:lg:border-r-0 last:lg:pr-0">
      <span className="text-[10px] text-[var(--brand-text-dim)]">{label}</span>
      <span
        className="text-[12px] font-extrabold"
        style={{ color: accent ?? BRAND.text }}
      >
        {value}
      </span>
    </div>
  );
}

function CopyableMetaPair({
  label,
  value,
  copyLabel,
  copiedLabel,
  copyFailedLabel,
}: {
  label: string;
  value: string;
  copyLabel: string;
  copiedLabel: string;
  copyFailedLabel: string;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">(
    "idle",
  );
  const canCopy = value.trim().length > 0 && value !== "—";

  useEffect(() => {
    if (copyState === "idle") return;
    const timeout = window.setTimeout(() => setCopyState("idle"), 1800);
    return () => window.clearTimeout(timeout);
  }, [copyState]);

  if (!canCopy) return <MetaPair label={label} value="—" />;

  const feedback =
    copyState === "copied"
      ? copiedLabel
      : copyState === "failed"
        ? copyFailedLabel
        : null;

  return (
    <div className="flex min-w-0 items-center gap-1.5 border-[var(--brand-line)] lg:border-r lg:px-2 first:lg:pl-0 last:lg:border-r-0 last:lg:pr-0">
      <span className="text-[10px] text-[var(--brand-text-dim)]">{label}</span>
      <button
        type="button"
        onClick={async () => {
          const copied = await copyPlainTextToClipboard(value);
          setCopyState(copied ? "copied" : "failed");
        }}
        className="group inline-flex min-w-0 items-center gap-1 rounded-[5px] px-1 py-0.5 text-[12px] font-extrabold text-[var(--brand-text)] transition hover:bg-[rgba(255,255,255,.055)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-blue)]"
        aria-label={`${copyLabel}: ${value}`}
        title={copyLabel}
      >
        <span className="truncate">{value}</span>
        {copyState === "copied" ? (
          <Check
            aria-hidden="true"
            size={12}
            weight="bold"
            className="shrink-0 text-[var(--brand-green)]"
          />
        ) : (
          <CopySimple
            aria-hidden="true"
            size={12}
            weight="bold"
            className="shrink-0 text-[var(--brand-text-dim)] transition group-hover:text-[var(--brand-text-muted)]"
          />
        )}
      </button>
      {feedback ? (
        <span
          className={`text-[9px] font-semibold ${
            copyState === "copied"
              ? "text-[var(--brand-green)]"
              : "text-[var(--brand-rose)]"
          }`}
          role="status"
          aria-live="polite"
        >
          {feedback}
        </span>
      ) : null}
    </div>
  );
}

function PeriodicContributionSimulationCard({
  plan,
  simulation,
  loading,
  currency,
  locale,
  activeRangeLabel,
  copy,
}: {
  plan: NonNullable<ReturnType<typeof normalizedPeriodicPlan>>;
  simulation: ReturnType<typeof buildPeriodicContributionSimulation>;
  loading: boolean;
  currency: string;
  locale: UiLocale;
  activeRangeLabel: string;
  copy: {
    title: string;
    subtitle: string;
    planLabel: string;
    contributions: string;
    paidCapital: string;
    simulatedValue: string;
    simulatedReturn: string;
    valueLine: string;
    capitalLine: string;
    noContributions: string;
    loading: string;
  };
}) {
  const chart = useMemo(
    () => dualLineGeometry(simulation?.points ?? [], locale),
    [locale, simulation?.points],
  );
  const hasChart = !!simulation && simulation.points.length >= 2;
  const hasContributions =
    typeof simulation?.contributionCount === "number" &&
    simulation.contributionCount > 0;
  const returnTone =
    typeof simulation?.returnPct === "number" && simulation.returnPct < 0
      ? "rose"
      : "green";
  const planLabel = `${fmtMoney(plan.amount, currency, locale)} / ${frequencyLabel(
    plan.frequency,
    locale,
  )}`;

  return (
    <section className="mt-3 rounded-[16px] border border-[rgba(45,212,191,.16)] bg-[rgba(13,15,20,.68)] p-3.5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className={UI_CLS.cardEyebrow}>{copy.title}</div>
          <p className={`mt-1.5 ${UI_CLS.cardBodyTight}`}>{copy.subtitle}</p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[rgba(45,212,191,.22)] bg-[rgba(45,212,191,.10)] px-3 py-1 text-[10.5px] font-extrabold text-[var(--brand-green)]">
          <span className="h-1.5 w-1.5 rounded-full bg-current" />
          {copy.planLabel}: {planLabel}
        </span>
      </div>

      {loading ? (
        <div className="mt-3 flex h-[104px] flex-col items-center justify-center gap-3 rounded-[12px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.56)] px-5 text-center text-[11.5px] font-semibold text-[var(--brand-text-muted)]">
          <span>{copy.loading}</span>
          <BrandProgressBar
            size="sm"
            className="w-full max-w-[220px]"
            label={copy.loading}
          />
        </div>
      ) : !simulation || !hasContributions ? (
        <div className="mt-3 rounded-[12px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.56)] px-4 py-3 text-[11.5px] font-semibold leading-5 text-[var(--brand-text-muted)]">
          {copy.noContributions}
        </div>
      ) : (
        <>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <PacMetric
              label={`${copy.contributions} ${activeRangeLabel}`}
              value={fmtMoney(
                simulation.totalContributions,
                currency,
                locale,
              )}
            />
            <PacMetric
              label={copy.paidCapital}
              value={fmtMoney(simulation.capitalPaid, currency, locale)}
            />
            <PacMetric
              label={copy.simulatedValue}
              value={fmtMoney(simulation.value, currency, locale)}
              accent={BRAND.green}
            />
            <PacMetric
              label={copy.simulatedReturn}
              value={fmtPct(simulation.returnPct, locale)}
              note={fmtSignedMoney(simulation.gain, currency, locale)}
              accent={returnTone === "rose" ? BRAND.rose : BRAND.green}
            />
          </div>

          {hasChart ? (
            <div className="mt-3 overflow-hidden rounded-[12px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.56)] px-2 py-2">
              <div className="mb-2 flex flex-wrap gap-3 px-1 text-[10.5px] font-bold text-[var(--brand-text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-3 rounded-full bg-[var(--brand-green)]" />
                  {copy.valueLine}
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-1.5 w-3 rounded-full bg-[var(--brand-text-dim)]" />
                  {copy.capitalLine}
                </span>
              </div>

              <div className="overflow-x-auto">
                <svg
                  viewBox={`0 0 ${chart.width} ${chart.height}`}
                  className="min-w-[680px]"
                  aria-label={copy.title}
                >
                  {chart.axisTicks.map((tick) => {
                    const y =
                      chart.top +
                      ((chart.max - tick) / Math.max(chart.max - chart.min, 1)) *
                        chart.innerHeight;
                    return (
                      <g key={`pac-tick-${tick}`}>
                        <line
                          x1={chart.left}
                          y1={y}
                          x2={chart.width - chart.right}
                          y2={y}
                          stroke="rgba(122,132,156,.12)"
                          strokeWidth="1"
                        />
                        <text
                          x={8}
                          y={y + 4}
                          fill={BRAND.textDim}
                          fontSize="10"
                          fontWeight="700"
                        >
                          {fmtAxisValue(tick, currency)}
                        </text>
                      </g>
                    );
                  })}

                  <path
                    d={chart.capitalPath}
                    fill="none"
                    stroke={BRAND.textDim}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeDasharray="6 7"
                  />
                  <path
                    d={chart.valuePath}
                    fill="none"
                    stroke={BRAND.green}
                    strokeWidth="2.4"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {chart.xMarks.map((mark) => {
                    const x =
                      chart.left +
                      (mark.index / Math.max((simulation.points.length ?? 1) - 1, 1)) *
                        chart.innerWidth;
                    return (
                      <text
                        key={`pac-${mark.index}-${mark.label}`}
                        x={x}
                        y={chart.height - 7}
                        textAnchor={
                          mark.index === 0
                            ? "start"
                            : mark.index === simulation.points.length - 1
                              ? "end"
                              : "middle"
                        }
                        fill={BRAND.textDim}
                        fontSize="10"
                        fontWeight="700"
                      >
                        {mark.label}
                      </text>
                    );
                  })}
                </svg>
              </div>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

function PacMetric({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string;
  note?: string;
  accent?: string;
}) {
  return (
    <div className="rounded-[10px] border border-[var(--brand-line)] bg-[rgba(19,22,30,.74)] px-3 py-2.5">
      <div className={UI_CLS.cardMetricLabel}>{label}</div>
      <div
        className="mt-1.5 text-[15px] font-extrabold leading-none tracking-[-0.03em]"
        style={{ color: accent ?? BRAND.text }}
      >
        {value}
      </div>
      {note ? (
        <div className="mt-1 text-[10.5px] font-semibold" style={{ color: accent }}>
          {note}
        </div>
      ) : null}
    </div>
  );
}

function MetricBlock({
  title,
  value,
  note,
  tone = "default",
  noteTone = "default",
}: {
  title: string;
  value: string;
  note?: string;
  tone?: "default" | "green" | "rose";
  noteTone?: "default" | "green" | "rose";
}) {
  const valueColor =
    tone === "green" ? BRAND.green : tone === "rose" ? BRAND.rose : BRAND.text;
  const noteColor =
    noteTone === "green"
      ? BRAND.green
      : noteTone === "rose"
        ? BRAND.rose
        : BRAND.textMuted;

  return (
    <div className="border-[var(--brand-line)] px-2 py-1 xl:border-r xl:px-4 xl:py-1.25 last:border-r-0 first:pl-0 last:pr-0">
      <div className={UI_CLS.cardMetricNote}>
        {title}
      </div>
      <div
        className="mt-0.75 text-[18px] font-extrabold tracking-[-0.04em] xl:text-[20px]"
        style={{ color: valueColor }}
      >
        {value}
      </div>
      {note ? (
        <div className="mt-0.25 text-[10.5px]" style={{ color: noteColor }}>
          {note}
        </div>
      ) : null}
    </div>
  );
}
