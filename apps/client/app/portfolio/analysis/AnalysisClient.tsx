"use client";

import type { ReactNode } from "react";
import { startTransition, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import {
  useUiCopy,
  useUiLocale,
} from "@/components/i18n/UiLocaleProvider";
import ProposalChartTooltip from "../proposal/ProposalChartTooltip";
import UnmattStructuredPrintReport from "@/components/portfolio/UnmattStructuredPrintReport";
import { PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import { compactNarrativeText } from "@/lib/portfolio/compact-narrative-text";
import {
  aiArtifactStatusFromRemote,
  type AiArtifact,
  type RemoteAiArtifactStatus,
} from "@/lib/portfolio/ai-artifacts";

type ScoreBlock = {
  summary?: string | null;
  portfolio_resilience_score?: number | null;
  qualitative_resilience_score?: number | null;
};

type InsightsResponse = {
  analysis_overview?: {
    summary?: string | null;
    portfolio_resilience_score?: number | null;
    qualitative_resilience_score?: number | null;
    confidence?: string | null;
  } | null;
  decision_pulse?: {
    key_strength?: string | null;
    key_risk?: string | null;
    priority_action?: string | null;
  } | null;
  risk_signals?: {
    volatility?: {
      level?: string | null;
      value_pct?: number | null;
      comment?: string | null;
    } | null;
    concentration?: {
      level?: string | null;
      value?: number | null;
      comment?: string | null;
    } | null;
    currency_risk?: {
      level?: string | null;
      fx_shock_5pct_pct?: number | null;
      comment?: string | null;
    } | null;
    equity_stress?: {
      level?: string | null;
      estimated_impact_pct?: number | null;
      estimated_impact_range?: string | null;
      comment?: string | null;
    } | null;
  } | null;
  portfolio_summary?: {
    key_strengths?: unknown[];
    key_weaknesses?: unknown[];
  } | null;
  scenario_frame?: Record<string, unknown> | null;
  recommended_actions?: unknown[];
  technical_notes?: {
    limitations?: unknown[];
    notes?: unknown[];
  } | null;
  client_report_evidence?: {
    economic_allocation?: Record<string, unknown> | null;
    economic_allocation_source?: string | null;
    standard_classification_coverage_pct?: number | null;
    outside_standard_classification_pct?: number | null;
    explicitly_structured_pct?: number | null;
    structured_is_included_in_outside_standard?: boolean | null;
    volatility_coverage_pct?: number | null;
    direct_cash_pct?: number | null;
    concentration_index?: number | null;
    concentration_method?: string | null;
    client_scores_available?: boolean | null;
  } | null;
  quantitative_analysis?: {
    correlation_matrix?: Record<string, unknown>;
    drawdown_analysis?: Record<string, unknown>;
    interest_rate_sensitivity?: Record<string, unknown>;
    monte_carlo_simulation?: Record<string, unknown>;
    beta_market_sensitivity?: Record<string, unknown>;
    black_swan_event_impact?: Record<string, unknown>;
    portfolio_concentration?: Record<string, unknown>;
    currency_risk?: {
      benchmark_deviation?: Record<string, unknown>;
      risk_warning?: string | null;
      mitigation_tips?: unknown[];
    } | null;
    final_consideration?: ScoreBlock | null;
  } | null;
  qualitative_analysis?: {
    portfolio_summary?: Record<string, unknown>;
    market_forecast_impact?: Record<string, unknown>;
    strategic_recommendations?: unknown[];
    defensive_strategies?: unknown[];
    final_consideration?: ScoreBlock | null;
  } | null;
};

type InterestRatesResponse = {
  interest_rate_analysis?: {
    asset_class_impact?: Record<
      string,
      { impact_level?: string | null; comment?: string | null }
    > | null;
    country_specific_warnings?: unknown[];
    recommendations?: unknown[];
    summary?: string | null;
  } | null;
};

type Props = {
  isPremium: boolean;
  portfolioId?: string | null;
};

type DiagnosisTab = "pulse" | "rates" | "scenarios" | "details";

const DIAGNOSIS_TAB_KEYS: DiagnosisTab[] = [
  "pulse",
  "rates",
  "scenarios",
  "details",
];

type DiagnosisArtifactValue = {
  insights: InsightsResponse;
  rates: InterestRatesResponse;
};

type AiSnapshotsStatusPayload = {
  artifacts?: {
    diagnosis?: RemoteAiArtifactStatus | null;
  } | null;
};

function pickDiagnosisRemoteSnapshot(
  insightsSnapshot: RemoteAiArtifactStatus | null | undefined,
  ratesSnapshot: RemoteAiArtifactStatus | null | undefined,
) {
  if (!insightsSnapshot) return ratesSnapshot ?? null;
  if (!ratesSnapshot) return insightsSnapshot;

  const insightsExpiresAt = insightsSnapshot.expiresAt ?? insightsSnapshot.nextAvailableAt;
  const ratesExpiresAt = ratesSnapshot.expiresAt ?? ratesSnapshot.nextAvailableAt;
  const insightsMs = insightsExpiresAt ? Date.parse(insightsExpiresAt) : NaN;
  const ratesMs = ratesExpiresAt ? Date.parse(ratesExpiresAt) : NaN;

  if (Number.isFinite(insightsMs) && Number.isFinite(ratesMs)) {
    return insightsMs <= ratesMs ? insightsSnapshot : ratesSnapshot;
  }

  return insightsSnapshot;
}

function cardBorder() {
  return "border border-[var(--brand-line)]";
}

const IMPACT_TONES: Record<
  string,
  { value: number; fill: string; text: string }
> = {
  low: { value: 34, fill: "bg-teal-500", text: "text-teal-300" },
  "low to moderate": { value: 48, fill: "bg-teal-500", text: "text-teal-300" },
  moderate: { value: 62, fill: "bg-amber-500", text: "text-amber-300" },
  "medium-low": { value: 48, fill: "bg-amber-400", text: "text-amber-300" },
  medium: { value: 62, fill: "bg-amber-500", text: "text-amber-300" },
  "moderate to high": { value: 78, fill: "bg-rose-500", text: "text-rose-300" },
  high: { value: 92, fill: "bg-rose-500", text: "text-rose-300" },
  na: { value: 0, fill: "bg-slate-500", text: "text-[var(--brand-text-dim)]" },
};

function panelClass(tone: "subtle" | "teal" | "warm" | "danger" = "subtle") {
  const base =
    "min-w-0 rounded-[14px] border p-3 sm:rounded-3xl sm:p-4";
  if (tone === "teal")
    return `${base} border-[rgba(0,212,138,.18)] bg-[linear-gradient(180deg,rgba(0,212,138,.08),rgba(26,30,42,.92))]`;
  if (tone === "warm")
    return `${base} border-[rgba(251,191,36,.18)] bg-[linear-gradient(180deg,rgba(251,191,36,.08),rgba(26,30,42,.92))]`;
  if (tone === "danger")
    return `${base} border-[rgba(248,113,113,.18)] bg-[linear-gradient(180deg,rgba(248,113,113,.08),rgba(26,30,42,.92))]`;
  return `${base} border-[var(--brand-line)] bg-[var(--brand-bg-card2)]`;
}

function chipClass(tone: "ok" | "idle" | "danger" | "warn" = "idle") {
  const base = "rounded-2xl border px-3 py-1.5 text-xs font-semibold";
  if (tone === "ok")
    return `${base} border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]`;
  if (tone === "warn")
    return `${base} border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.12)] text-[var(--brand-amber)]`;
  if (tone === "danger")
    return `${base} border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.12)] text-[var(--brand-rose)]`;
  return `${base} border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-muted)]`;
}

function confidenceChipClass(value: unknown) {
  const normalized =
    typeof value === "string" ? value.trim().toLowerCase() : "medium";
  if (normalized === "high") return chipClass("ok");
  if (normalized === "low") return chipClass("danger");
  return chipClass("warn");
}

function SectionCard({
  title,
  tooltip,
  children,
}: {
  title: string;
  tooltip?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="min-w-0 rounded-none bg-transparent p-0 sm:rounded-[26px] sm:border sm:border-[var(--brand-line)] sm:bg-[var(--brand-bg-card)] sm:p-6"
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-lg font-extrabold tracking-tight text-[var(--brand-text)]">
          {title}
        </h2>
        {tooltip ? <ProposalChartTooltip text={tooltip} /> : null}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function isMeaninglessString(value: string) {
  const normalized = value.trim().toLowerCase();
  return (
    !normalized ||
    normalized === "na" ||
    normalized === "n/a" ||
    normalized === "—" ||
    normalized === "none" ||
    normalized === "null"
  );
}

function isMeasurableRiskLevel(value: unknown) {
  if (typeof value !== "string") return false;
  const normalized = value.trim().toLowerCase();
  return ![
    "",
    "na",
    "n/a",
    "not_measurable",
    "not measurable",
    "unavailable",
  ].includes(normalized);
}

function isMeasurableRiskSignal(value: unknown) {
  return isRecord(value) && isMeasurableRiskLevel(value.level);
}

function formatRiskLevel(value: unknown, locale: "it" | "en") {
  if (typeof value !== "string") return "";
  const labels: Record<string, { it: string; en: string }> = {
    low: { it: "Basso", en: "Low" },
    moderate: { it: "Moderato", en: "Moderate" },
    medium: { it: "Moderato", en: "Moderate" },
    high: { it: "Alto", en: "High" },
  };
  return labels[value.trim().toLowerCase()]?.[locale] ?? value;
}

function hasMeaningfulValue(value: unknown): boolean {
  if (value == null) return false;
  if (typeof value === "string") return !isMeaninglessString(value);
  if (typeof value === "number") return Number.isFinite(value);
  if (typeof value === "boolean") return true;
  if (Array.isArray(value)) return value.some(hasMeaningfulValue);
  if (isRecord(value)) return Object.values(value).some(hasMeaningfulValue);
  return false;
}

function firstMeaningfulItems(items: unknown[] | null | undefined, limit = 3) {
  if (!Array.isArray(items)) return [];
  return items.filter(hasMeaningfulValue).slice(0, limit);
}

function collectMeaningfulItems(
  ...sources: Array<unknown[] | null | undefined>
) {
  return sources.flatMap((source) =>
    Array.isArray(source) ? source.filter(hasMeaningfulValue) : [],
  );
}

function uniqueMeaningfulItems(items: unknown[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const signature =
      typeof item === "string"
        ? item.trim().toLocaleLowerCase()
        : JSON.stringify(item);
    if (!signature || seen.has(signature)) return false;
    seen.add(signature);
    return true;
  });
}

function firstMeaningfulValue<T>(
  ...values: Array<T | null | undefined>
): T | null {
  return values.find(hasMeaningfulValue) ?? null;
}

function renderPrimitive(value: unknown) {
  if (value == null || value === "") return "—";
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function formatPercentMetric(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return `${value}%`;
  if (typeof value === "string" && !isMeaninglessString(value)) return value;
  return null;
}

function formatScoreOutOfTen(value: unknown) {
  if (typeof value !== "number" || Number.isNaN(value)) return null;
  const normalized = value > 10 && value <= 100 ? value / 10 : value;
  return Math.max(0, Math.min(10, Math.round(normalized * 10) / 10));
}

function truncateText(
  value: unknown,
  options: { maxChars?: number; maxSentences?: number } = {},
) {
  if (typeof value !== "string") return renderPrimitive(value);
  return compactNarrativeText(value, options);
}

function getNestedRecord(
  value: Record<string, unknown> | null | undefined,
  key: string,
) {
  const candidate = value?.[key];
  return isRecord(candidate) ? candidate : null;
}

function readFirstNumber(
  record: Record<string, unknown> | null | undefined,
  keys: string[],
) {
  for (const key of keys) {
    const value = record?.[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return null;
}

function impactMeta(value: unknown) {
  if (typeof value !== "string") return IMPACT_TONES.na;
  return IMPACT_TONES[value.trim().toLowerCase()] ?? IMPACT_TONES.na;
}

function riskSignalTone(value: unknown) {
  const fill = impactMeta(value).fill;
  if (fill === "bg-rose-500") return "danger" as const;
  if (fill === "bg-amber-500" || fill === "bg-amber-400")
    return "warm" as const;
  if (fill === "bg-teal-500") return "teal" as const;
  return "subtle" as const;
}

function scenarioMeta(key: string) {
  const normalized = key.trim().toLowerCase();
  if (normalized.includes("optim")) {
    return {
      tone: "border-[rgba(0,212,138,.18)] bg-[linear-gradient(180deg,rgba(0,212,138,.10),rgba(26,30,42,.94))]",
      chip: "border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]",
    };
  }
  if (normalized.includes("pess")) {
    return {
      tone: "border-[rgba(248,113,113,.18)] bg-[linear-gradient(180deg,rgba(248,113,113,.10),rgba(26,30,42,.94))]",
      chip: "border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.12)] text-[var(--brand-rose)]",
    };
  }
  return {
    tone: "border-[rgba(251,191,36,.18)] bg-[linear-gradient(180deg,rgba(251,191,36,.10),rgba(26,30,42,.94))]",
    chip: "border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.12)] text-[var(--brand-amber)]",
  };
}

function scoreTone(score: number | null | undefined) {
  if (typeof score !== "number" || Number.isNaN(score)) {
    return {
      color: "#94a3b8",
      ring: "rgba(148,163,184,.18)",
      chip: "border-[var(--brand-line)] bg-[var(--brand-bg-card)] text-[var(--brand-text-muted)]",
    };
  }
  if (score >= 8) {
    return {
      color: "#0f766e",
      ring: "rgba(20,184,166,.18)",
      chip: "border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]",
    };
  }
  if (score >= 6) {
    return {
      color: "#c2410c",
      ring: "rgba(245,158,11,.18)",
      chip: "border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.12)] text-[var(--brand-amber)]",
    };
  }
  return {
    color: "#be123c",
    ring: "rgba(244,63,94,.18)",
    chip: "border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.12)] text-[var(--brand-rose)]",
  };
}

function formatDetailLabel(key: string, labels: Record<string, string>) {
  return (
    labels[key] ??
    key
      .replace(/_/g, " ")
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/^./, (character) => character.toUpperCase())
  );
}

function RichValue({ value, depth = 0 }: { value: unknown; depth?: number }) {
  const detailLabels = useUiCopy().portfolioAnalysis.detailLabels as Record<
    string,
    string
  >;

  if (value == null) {
    return <span className="text-[var(--brand-text-dim)]">—</span>;
  }

  if (typeof value === "string") {
    return (
      <span className="whitespace-pre-line break-words leading-relaxed">
        {value}
      </span>
    );
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return <span>{String(value)}</span>;
  }

  if (Array.isArray(value)) {
    if (!value.length) return <span className="text-[var(--brand-text-dim)]">—</span>;
    return (
      <ul className="grid min-w-0 gap-2 text-sm text-[var(--brand-text-muted)]">
        {value.map((item, idx) => (
          <li
            key={idx}
            className="min-w-0 rounded-[12px] border border-[var(--brand-line)] bg-[rgba(255,255,255,.018)] p-3 sm:rounded-[16px] sm:p-3.5"
          >
            <RichValue value={item} depth={depth + 1} />
          </li>
        ))}
      </ul>
    );
  }

  if (isRecord(value)) {
    const entries = Object.entries(value).filter(([, nested]) =>
      hasMeaningfulValue(nested),
    );
    if (!entries.length) return <span className="text-[var(--brand-text-dim)]">—</span>;

    return (
      <dl
        className={[
          "min-w-0 divide-y divide-[var(--brand-line)]",
          depth === 0
            ? "rounded-[16px] border border-[var(--brand-line)] bg-[rgba(255,255,255,.018)] p-3.5"
            : "",
        ].join(" ")}
      >
        {entries.map(([key, nested]) => (
          <div
            key={key}
            className="min-w-0 py-2.5 first:pt-0 last:pb-0 md:grid md:grid-cols-[minmax(140px,.28fr)_minmax(0,1fr)] md:gap-4"
          >
            <dt className={`${UI_CLS.cardEyebrow} break-words`}>
              {formatDetailLabel(key, detailLabels)}
            </dt>
            <dd className={`mt-1 min-w-0 break-words md:mt-0 ${UI_CLS.cardBodyTight}`}>
              <RichValue value={nested} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    );
  }

  return <span>{JSON.stringify(value)}</span>;
}

function CompactInsightCard({
  title,
  body,
  tone,
}: {
  title: string;
  body: string;
  tone: "teal" | "danger" | "subtle";
}) {
  return (
    <div className={`${panelClass(tone)} min-h-[156px]`}>
      <p className={UI_CLS.cardEyebrow}>
        {title}
      </p>
      <p className={`mt-3 ${UI_CLS.cardBody}`}>{body}</p>
    </div>
  );
}

function SignalMiniCard({
  title,
  level,
  body,
  tone,
  metric,
}: {
  title: string;
  level: string;
  body: string;
  tone: "teal" | "warm" | "danger" | "subtle";
  metric?: string | null;
}) {
  return (
    <div className={`${panelClass(tone)} min-h-[144px]`}>
      <div className="flex items-center justify-between gap-3">
        <p className={UI_CLS.cardEyebrow}>
          {title}
        </p>
        <span className={chipClass(
          tone === "danger" ? "danger" : tone === "warm" ? "warn" : tone === "teal" ? "ok" : "idle",
        )}>
          {level}
        </span>
      </div>
      {metric ? (
        <p className="mt-3 text-[22px] font-extrabold leading-none tracking-[-0.04em] text-[var(--brand-text)]">
          {metric}
        </p>
      ) : null}
      <p className={`mt-3 ${UI_CLS.cardBody}`}>{body}</p>
    </div>
  );
}

function normalizeActionCard(item: unknown) {
  if (typeof item === "string") {
    return { action: item, rationale: "", tradeoff: "" };
  }
  if (!isRecord(item)) return null;

  const action =
    typeof item.action === "string"
      ? item.action
      : typeof item.title === "string"
        ? item.title
        : null;
  if (!action) return null;

  return {
    action,
    rationale: typeof item.rationale === "string" ? item.rationale : "",
    tradeoff: typeof item.tradeoff === "string" ? item.tradeoff : "",
  };
}

function normalizeFlagCard(item: unknown) {
  if (typeof item === "string") {
    return { title: "", body: item };
  }
  if (!isRecord(item)) return null;

  const title =
    typeof item.region === "string"
      ? item.region
      : typeof item.title === "string"
        ? item.title
        : typeof item.country === "string"
          ? item.country
          : "";
  const body =
    typeof item.comment === "string"
      ? item.comment
      : typeof item.warning === "string"
        ? item.warning
        : "";

  if (!body) return null;
  return { title, body };
}

function ActionBoard({
  items,
  emptyLabel,
}: {
  items: unknown[] | null | undefined;
  emptyLabel: string;
}) {
  const cards = (Array.isArray(items) ? items : [])
    .map(normalizeActionCard)
    .filter(Boolean)
    .slice(0, 3) as Array<{ action: string; rationale: string; tradeoff: string }>;

  if (!cards.length) {
    return <p className="text-sm text-[var(--brand-text-muted)]">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-3">
      {cards.map((card, idx) => (
        <div
          key={`${card.action}-${idx}`}
          className="min-w-0 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 sm:rounded-[24px] sm:p-5"
        >
          <div className="flex items-start gap-4">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand-blue)] text-sm font-extrabold text-white">
              {idx + 1}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-extrabold leading-relaxed text-[var(--brand-text)]">
                {truncateText(card.action, { maxChars: 220, maxSentences: 2 })}
              </p>
              {card.rationale ? (
                <p className="mt-3 text-sm leading-relaxed text-[var(--brand-text-muted)]">
                  {truncateText(card.rationale, {
                    maxChars: 180,
                    maxSentences: 2,
                  })}
                </p>
              ) : null}
              {card.tradeoff ? (
                <div className="mt-3 inline-flex max-w-full rounded-2xl border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.12)] px-3 py-2 text-xs leading-relaxed text-[var(--brand-amber)]">
                  {truncateText(card.tradeoff, {
                    maxChars: 180,
                    maxSentences: 2,
                  })}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function FlagBoard({
  items,
  emptyLabel,
  riskFlagLabel,
}: {
  items: unknown[] | null | undefined;
  emptyLabel: string;
  riskFlagLabel: string;
}) {
  const cards = (Array.isArray(items) ? items : [])
    .map(normalizeFlagCard)
    .filter(Boolean)
    .slice(0, 3) as Array<{ title: string; body: string }>;

  if (!cards.length) {
    return <p className="text-sm text-[var(--brand-text-muted)]">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-3">
      {cards.map((card, idx) => (
        <div
          key={`${card.title}-${idx}`}
          className="min-w-0 rounded-[18px] border border-[rgba(248,113,113,.18)] bg-[linear-gradient(180deg,rgba(248,113,113,.08),rgba(26,30,42,.92))] p-4 sm:rounded-[24px] sm:p-5"
        >
          <div className="flex items-center gap-3">
            <span className="inline-flex rounded-full border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.12)] px-3 py-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[var(--brand-rose)]">
              {riskFlagLabel}
            </span>
            {card.title ? (
              <span className="text-xs font-extrabold uppercase tracking-[0.18em] text-[var(--brand-text-dim)]">
                {card.title}
              </span>
            ) : null}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[var(--brand-text-muted)]">
            {truncateText(card.body, { maxChars: 220, maxSentences: 2 })}
          </p>
        </div>
      ))}
    </div>
  );
}

function ListSection({
  items,
  emptyLabel,
}: {
  items: unknown[] | null | undefined;
  emptyLabel: string;
}) {
  if (!Array.isArray(items) || !items.length) {
    return <p className="text-sm text-[var(--brand-text-muted)]">{emptyLabel}</p>;
  }

  return (
    <div className="space-y-3">
      {items.map((item, idx) => (
        <div
          key={idx}
          className="min-w-0 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-4 text-sm leading-relaxed text-[var(--brand-text-muted)] sm:rounded-3xl"
        >
          <RichValue value={item} />
        </div>
      ))}
    </div>
  );
}

function InsightListPanel({
  title,
  items,
  emptyLabel,
  tone,
}: {
  title: string;
  items: unknown[] | null | undefined;
  emptyLabel: string;
  tone: "teal" | "danger";
}) {
  const visibleItems = Array.isArray(items)
    ? items.filter(hasMeaningfulValue)
    : [];

  return (
    <section className={panelClass(tone)}>
      <p className={UI_CLS.cardEyebrow}>{title}</p>
      {visibleItems.length ? (
        <ul className="mt-4 space-y-3">
          {visibleItems.map((item, index) => (
            <li
              key={index}
              className="flex min-w-0 items-start gap-3 rounded-[14px] border border-[var(--brand-line)] bg-[rgba(255,255,255,.018)] px-4 py-3.5"
            >
              <span
                className={[
                  "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                  tone === "teal"
                    ? "bg-[var(--brand-green)]"
                    : "bg-[var(--brand-rose)]",
                ].join(" ")}
              />
              <div className="min-w-0 text-sm leading-6 text-[var(--brand-text-muted)]">
                <RichValue value={item} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-4 text-sm text-[var(--brand-text-muted)]">
          {emptyLabel}
        </p>
      )}
    </section>
  );
}

function KeyValueGrid({
  value,
}: {
  value: Record<string, unknown> | null | undefined;
}) {
  const detailLabels = useUiCopy().portfolioAnalysis.detailLabels as Record<
    string,
    string
  >;
  const entries = Object.entries(value ?? {}).filter(([, nested]) =>
    hasMeaningfulValue(nested),
  );
  if (!entries.length) {
    return <p className="text-sm text-[var(--brand-text-muted)]">—</p>;
  }

  return (
    <div className="grid min-w-0 gap-3">
      {entries.map(([key, nested]) => (
        <div
          key={key}
          className="min-w-0 rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] p-3 sm:rounded-[22px] sm:p-4"
        >
          <p className="break-words text-[11px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]">
            {formatDetailLabel(key, detailLabels)}
          </p>
          <div className="mt-2 text-sm text-[var(--brand-text-muted)]">
            <RichValue value={nested} />
          </div>
        </div>
      ))}
    </div>
  );
}

function DetailDisclosure({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details
      open={defaultOpen}
      className="group min-w-0 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] sm:rounded-[24px]"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-3 py-3.5 sm:px-5 sm:py-4">
        <span className="text-base font-extrabold tracking-tight text-[var(--brand-text)]">
          {title}
        </span>
        <span className="rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-[0.18em] text-[var(--brand-text-dim)] transition group-open:rotate-45">
          +
        </span>
      </summary>
      <div className="min-w-0 border-t border-[var(--brand-line)] px-3 py-3.5 sm:px-5 sm:py-5">
        {children}
      </div>
    </details>
  );
}

function ScoreMeter({
  label,
  hint,
  score,
  accent,
  badgeLabel,
  scaleLabels,
}: {
  label: string;
  hint: string;
  score: number | null | undefined;
  accent: "teal" | "amber";
  badgeLabel: string;
  scaleLabels: { weak: string; balanced: string; strong: string };
}) {
  const tone = scoreTone(score);
  const roundedScore = formatScoreOutOfTen(score);
  const pct = roundedScore == null ? 0 : roundedScore * 10;

  return (
    <div
      className={`rounded-[8px] border p-4 ${
        accent === "teal"
          ? "border-[rgba(79,142,247,.16)] bg-[var(--brand-bg-card2)]"
          : "border-[rgba(251,191,36,.16)] bg-[var(--brand-bg-card2)]"
      }`}
    >
      <p className="text-[9px] font-extrabold uppercase leading-tight tracking-[0.14em] text-[var(--brand-text-dim)]">
        {label}
      </p>
      <p className="mt-2 min-h-[3rem] text-[11px] font-semibold leading-5 text-[var(--brand-text-muted)]">
        {hint}
      </p>
      <span
        className={`mt-3 inline-flex rounded-full border px-2.5 py-1 text-[9px] font-extrabold uppercase tracking-[0.12em] ${tone.chip}`}
      >
        {badgeLabel}
      </span>
      <div className="mt-3 flex items-end gap-1.5">
        <span className="text-[34px] font-extrabold leading-none tracking-[-0.04em] text-[var(--brand-text)]">
          {roundedScore == null ? "—" : roundedScore}
        </span>
        <span className="pb-1 text-[13px] font-bold text-[var(--brand-text-dim)]">
          /10
        </span>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-[linear-gradient(90deg,var(--brand-rose),var(--brand-amber),var(--brand-green))]">
        <span
          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--brand-bg-card2)] bg-[var(--brand-text)]"
          style={{ left: `${Math.max(4, Math.min(96, pct))}%` }}
        />
      </div>
      <div className="mt-1.5 flex justify-between text-[8px] font-bold uppercase tracking-[0.06em] text-[var(--brand-text-dim)]">
        <span>{scaleLabels.weak}</span>
        <span>{scaleLabels.balanced}</span>
        <span>{scaleLabels.strong}</span>
      </div>
    </div>
  );
}

function SegmentedImpactBar({
  value,
  fillClass,
  labels,
}: {
  value: number;
  fillClass: string;
  labels: { low: string; mid: string; high: string };
}) {
  const clamped = Math.max(4, Math.min(96, value));
  return (
    <div>
      <div className="relative h-1.5 rounded-full bg-[var(--brand-bg-card2)]">
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-[linear-gradient(90deg,var(--brand-green),var(--brand-amber),var(--brand-rose))]"
          style={{ width: `${clamped}%` }}
        />
        <div
          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[var(--brand-bg-card)] shadow-[0_8px_16px_rgba(0,0,0,.24)]"
          style={{ left: `${clamped}%` }}
        >
          <div className={`h-full w-full rounded-full ${fillClass}`} />
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[9px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
        <span>{labels.low}</span>
        <span>{labels.mid}</span>
        <span>{labels.high}</span>
      </div>
    </div>
  );
}

export default function AnalysisClient({ isPremium, portfolioId = null }: Props) {
  const router = useRouter();
  const { copy: uiCopy, locale } = useUiLocale();
  const t = uiCopy.portfolioAnalysis;
  const proposalHref = portfolioId
    ? `/portfolio/proposal?portfolioId=${encodeURIComponent(portfolioId)}`
    : "/portfolio/proposal";
  const portfolioQuery = portfolioId
    ? `?portfolioId=${encodeURIComponent(portfolioId)}`
    : "";
  const [insights, setInsights] = useState<InsightsResponse | null>(null);
  const [rates, setRates] = useState<InterestRatesResponse | null>(null);
  const [loading, setLoading] = useState(isPremium);
  const [loadingKind, setLoadingKind] = useState<
    "checking" | "saved" | "generating" | null
  >(isPremium ? "checking" : null);
  const [error, setError] = useState<string | null>(null);
  const [artifact, setArtifact] =
    useState<AiArtifact<DiagnosisArtifactValue> | null>(null);
  const [activeTab, setActiveTab] = useState<DiagnosisTab>("pulse");
  const mobileTabsRef = useRef<HTMLDivElement | null>(null);
  const mobileTabButtonRefs = useRef<
    Partial<Record<DiagnosisTab, HTMLButtonElement | null>>
  >({});
  const mobileTabsScrollFrameRef = useRef<number | null>(null);
  const mobileProgrammaticTabRef = useRef<DiagnosisTab | null>(null);
  const tabContentRef = useRef<HTMLDivElement | null>(null);
  const previousAnimatedTabRef = useRef<DiagnosisTab>("pulse");

  const diagnosisTabs: Array<[DiagnosisTab, string]> = [
    ["pulse", t.decisionPulse],
    ["rates", t.ratePressureMap],
    ["scenarios", t.scenarioFrame],
    ["details", t.detailsTab],
  ];

  const scrollMobileTabIntoView = (
    key: DiagnosisTab,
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

  const handleMobileTabSelect = (key: DiagnosisTab) => {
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
      const nearest = DIAGNOSIS_TAB_KEYS.reduce<{
        key: DiagnosisTab;
        distance: number;
      } | null>((current, key) => {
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
    if (!isPremium || loading || error) return;
    const frame = requestAnimationFrame(() => {
      scrollMobileTabIntoView("pulse", "auto");
    });

    return () => {
      cancelAnimationFrame(frame);
      if (mobileTabsScrollFrameRef.current != null) {
        cancelAnimationFrame(mobileTabsScrollFrameRef.current);
      }
    };
  }, [error, isPremium, loading]);

  useEffect(() => {
    const previousTab = previousAnimatedTabRef.current;
    previousAnimatedTabRef.current = activeTab;
    if (previousTab === activeTab || typeof window === "undefined") return;
    if (!window.matchMedia("(max-width: 767px)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const content = tabContentRef.current;
    if (!content) return;
    const previousIndex = DIAGNOSIS_TAB_KEYS.indexOf(previousTab);
    const activeIndex = DIAGNOSIS_TAB_KEYS.indexOf(activeTab);
    const direction = activeIndex >= previousIndex ? 1 : -1;

    const animation = content.animate(
      [
        { opacity: 0.45, transform: `translateX(${direction * 12}px)` },
        { opacity: 1, transform: "translateX(0)" },
      ],
      { duration: 200, easing: "ease-out" },
    );

    return () => animation.cancel();
  }, [activeTab]);

  useEffect(() => {
    if (!isPremium) return;

    const controller = new AbortController();
    setLoading(true);
    setLoadingKind("checking");
    setError(null);

    (async () => {
      try {
        const payload = {
          ...(portfolioId ? { portfolioId } : {}),
        };
        const statusResponse = await fetch(
          `/api/bff/portfolio/ai-snapshots/status${portfolioQuery}`,
          {
            cache: "no-store",
            signal: controller.signal,
          },
        ).catch(() => null);
        const statusPayload = statusResponse?.ok
          ? ((await statusResponse.json().catch(() => null)) as
              | AiSnapshotsStatusPayload
              | null)
          : null;

        if (controller.signal.aborted) return;
        setLoadingKind(
          statusPayload?.artifacts?.diagnosis?.isFresh === true
            ? "saved"
            : "generating",
        );

        const [insightsRes, ratesRes] = await Promise.all([
          fetch("/api/bff/portfolio/insights", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }),
          fetch("/api/bff/portfolio/interest-rates-check", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(payload),
            signal: controller.signal,
          }),
        ]);

        const [insightsData, ratesData] = await Promise.all([
          insightsRes.json().catch(() => null),
          ratesRes.json().catch(() => null),
        ]);

        if (!insightsRes.ok) {
          throw new Error(t.errors.insightsFailed);
        }

        if (!ratesRes.ok) {
          throw new Error(t.errors.ratesFailed);
        }

        const artifactValue: DiagnosisArtifactValue = {
          insights: insightsData,
          rates: ratesData,
        };
        const remoteSnapshot = pickDiagnosisRemoteSnapshot(
          insightsData?.aiSnapshot,
          ratesData?.aiSnapshot,
        );
        const remoteStatus =
          aiArtifactStatusFromRemote<DiagnosisArtifactValue>(
            "diagnosis",
            remoteSnapshot,
          );
        const artifactFromRemote = remoteStatus?.artifact
          ? { ...remoteStatus.artifact, value: artifactValue }
          : null;
        startTransition(() => {
          setInsights(insightsData);
          setRates(ratesData);
          setArtifact(artifactFromRemote);
        });
      } catch (err) {
        if (!controller.signal.aborted) {
          const message =
            err instanceof Error ? err.message : t.errors.loadFailed;
          setError(message);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingKind(null);
        }
      }
    })();

    return () => controller.abort();
  }, [
    isPremium,
    portfolioId,
    portfolioQuery,
    t.errors.insightsFailed,
    t.errors.loadFailed,
    t.errors.ratesFailed,
  ]);

  const overviewBlock = insights?.analysis_overview ?? null;
  const decisionPulse = insights?.decision_pulse ?? null;
  const riskSignals = insights?.risk_signals ?? null;
  const visibleRiskSignalEntries = riskSignals
    ? Object.entries(riskSignals).filter(([, signal]) =>
        isMeasurableRiskSignal(signal),
      )
    : [];
  const visibleRiskSignals = visibleRiskSignalEntries.length
    ? Object.fromEntries(visibleRiskSignalEntries)
    : null;
  const currencyRiskIsMeasurable = isMeasurableRiskSignal(
    riskSignals?.currency_risk,
  );
  const equityStressIsMeasurable = isMeasurableRiskSignal(
    riskSignals?.equity_stress,
  );
  const reportEvidence = insights?.client_report_evidence ?? null;
  const volatilityCoverage =
    typeof reportEvidence?.volatility_coverage_pct === "number"
      ? reportEvidence.volatility_coverage_pct
      : null;
  const clientScoresAvailable =
    reportEvidence?.client_scores_available === true;
  const volatilityEvidenceComplete = volatilityCoverage === 100;
  const printableVolatilitySignal = riskSignals?.volatility
    ? {
        ...riskSignals.volatility,
        level: volatilityEvidenceComplete
          ? riskSignals.volatility.level
          : "not_measurable",
        comment: volatilityEvidenceComplete
          ? riskSignals.volatility.comment
          : volatilityCoverage == null
            ? locale === "it"
              ? "La copertura della misura non è disponibile; il giudizio sul portafoglio complessivo non è conclusivo."
              : "Measurement coverage is unavailable; the assessment for the portfolio as a whole is not conclusive."
            : locale === "it"
              ? `La misura riguarda il ${volatilityCoverage.toLocaleString("it-IT", { maximumFractionDigits: 2 })}% del peso; il giudizio sul portafoglio complessivo non è conclusivo.`
              : `The measure covers ${volatilityCoverage.toLocaleString("en-GB", { maximumFractionDigits: 2 })}% of portfolio weight; the assessment for the portfolio as a whole is not conclusive.`,
      }
    : null;
  const printableRiskSignalEntries = (
    [
      ["observed_volatility_on_covered_weight", printableVolatilitySignal],
      ["concentration", riskSignals?.concentration],
      ["currency_risk", riskSignals?.currency_risk],
      ["equity_stress", riskSignals?.equity_stress],
    ] as Array<[string, unknown]>
  ).filter((entry) => isMeasurableRiskSignal(entry[1]));
  const printableRiskSignals = printableRiskSignalEntries.length
    ? Object.fromEntries(printableRiskSignalEntries)
    : null;
  const quant = insights?.quantitative_analysis ?? null;
  const qual = insights?.qualitative_analysis ?? null;
  const rateBlock = rates?.interest_rate_analysis ?? null;
  const printableRateBlock = rateBlock
    ? {
        asset_class_impact: rateBlock.asset_class_impact,
        recommendations: rateBlock.recommendations,
        summary: rateBlock.summary,
      }
    : null;
  const rawCurrencyRisk =
    currencyRiskIsMeasurable && isRecord(quant?.currency_risk)
      ? (quant.currency_risk as Record<string, unknown>)
      : null;
  const quoteCurrencyDistribution = isRecord(
    rawCurrencyRisk?.quote_currency_distribution,
  )
    ? Object.fromEntries(
        Object.entries(rawCurrencyRisk.quote_currency_distribution).map(
          ([currency, weight]) => [currency, formatPercentMetric(weight)],
        ),
      )
    : null;
  const printableCurrencyRisk = rawCurrencyRisk
    ? {
        quote_currency_distribution: quoteCurrencyDistribution,
        evidence_status: rawCurrencyRisk.evidence_status,
        risk_level: rawCurrencyRisk.risk_level,
        risk_warning: rawCurrencyRisk.risk_warning,
      }
    : null;
  const rateImpactRows = Object.entries(rateBlock?.asset_class_impact ?? {})
    .filter(([, row]) => hasMeaningfulValue(row))
    .map(([assetClass, row]) => ({
      assetClass,
      impact: row?.impact_level ?? "NA",
      comment: row?.comment ?? null,
      ...impactMeta(row?.impact_level),
    }));

  const quantitativeScore =
    overviewBlock?.portfolio_resilience_score ??
    quant?.final_consideration?.portfolio_resilience_score ??
    null;
  const qualitativeScore =
    overviewBlock?.qualitative_resilience_score ??
    qual?.final_consideration?.qualitative_resilience_score ??
    null;

  const recommendationItems = uniqueMeaningfulItems(
    collectMeaningfulItems(
      insights?.recommended_actions,
      qual?.strategic_recommendations,
    ),
  );
  const topRecommendations = firstMeaningfulItems(recommendationItems, 3);
  const weaknessItems = uniqueMeaningfulItems(
    collectMeaningfulItems(
      Array.isArray(insights?.portfolio_summary?.key_weaknesses)
        ? (insights?.portfolio_summary?.key_weaknesses as unknown[])
        : [],
      Array.isArray(qual?.portfolio_summary?.key_weaknesses)
        ? (qual?.portfolio_summary?.key_weaknesses as unknown[])
        : [],
      currencyRiskIsMeasurable && quant?.currency_risk?.risk_warning
        ? [quant.currency_risk.risk_warning]
        : [],
    ),
  );
  const topWeaknesses = firstMeaningfulItems(weaknessItems, 3);
  const topStrengths = uniqueMeaningfulItems(
    collectMeaningfulItems(
      Array.isArray(insights?.portfolio_summary?.key_strengths)
        ? (insights?.portfolio_summary?.key_strengths as unknown[])
        : [],
      Array.isArray(qual?.portfolio_summary?.key_strengths)
        ? (qual?.portfolio_summary?.key_strengths as unknown[])
        : [],
    ),
  );
  const printableObservations = reportEvidence ? topStrengths : [];
  const formatEvidencePercent = (value: number | null | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? `${value.toLocaleString(locale === "it" ? "it-IT" : "en-GB", {
          maximumFractionDigits: 2,
        })}%`
      : "—";
  const allocationLabels: Record<string, { it: string; en: string }> = {
    Equities: { it: "Azioni", en: "Equities" },
    Bonds: { it: "Obbligazioni", en: "Bonds" },
    Commodities: { it: "Materie prime", en: "Commodities" },
    Crypto: { it: "Cripto-attività", en: "Crypto-assets" },
    Cash: { it: "Monetario", en: "Cash and money market" },
    "Structured products": {
      it: "Prodotti strutturati",
      en: "Structured products",
    },
  };
  const economicAllocationText = Object.entries(
    reportEvidence?.economic_allocation ?? {},
  )
    .filter(([, value]) => typeof value === "number" && value > 0)
    .map(([key, value]) => {
      const label = allocationLabels[key]?.[locale] ?? key;
      return `${label}: ${formatEvidencePercent(value as number)}`;
    })
    .join(" · ");
  const dataLineageRows = reportEvidence
    ? [
        {
          view:
            locale === "it"
              ? "Classificazione prevalente degli strumenti"
              : "Prevailing instrument classification",
          reported_values:
            locale === "it"
              ? "Riportata nel documento «Portafoglio attuale ricostruito»"
              : "Reported in the reconstructed-current-portfolio document",
          interpretation:
            locale === "it"
              ? "Descrive la categoria prevalente dei singoli strumenti."
              : "Describes the prevailing category of each instrument.",
        },
        {
          view:
            locale === "it"
              ? "Allocazione economica salvata"
              : "Saved economic allocation",
          reported_values: economicAllocationText || "—",
          interpretation:
            locale === "it"
              ? "Descrive la vista economica presente nel portafoglio importato."
              : "Describes the economic view stored with the imported portfolio.",
        },
        {
          view:
            locale === "it"
              ? "Copertura validata da Unmatt"
              : "Unmatt validated coverage",
          reported_values: `${formatEvidencePercent(
            reportEvidence.standard_classification_coverage_pct,
          )} · ${
            locale === "it" ? "fuori perimetro" : "outside perimeter"
          }: ${formatEvidencePercent(
            reportEvidence.outside_standard_classification_pct,
          )}`,
          interpretation:
            reportEvidence.structured_is_included_in_outside_standard
              ? locale === "it"
                ? `Il ${formatEvidencePercent(
                    reportEvidence.explicitly_structured_pct,
                  )} strutturato è compreso nella quota fuori perimetro e non va sommato.`
                : `The ${formatEvidencePercent(
                    reportEvidence.explicitly_structured_pct,
                  )} structured allocation is included in the outside-perimeter share and must not be added to it.`
              : locale === "it"
                ? "Indica la quota validata posizione per posizione."
                : "Shows the share validated holding by holding.",
        },
        {
          view:
            locale === "it"
              ? "Concentrazione per macro-categorie"
              : "Macro-category concentration",
          reported_values:
            typeof reportEvidence.concentration_index === "number"
              ? `${reportEvidence.concentration_index.toLocaleString(
                  locale === "it" ? "it-IT" : "en-GB",
                  { maximumFractionDigits: 1 },
                )}/100`
              : "—",
          interpretation:
            locale === "it"
              ? "Indice HHI calcolato sull’allocazione economica salvata; valori elevati indicano dipendenza da poche macro-categorie."
              : "HHI calculated on the saved economic allocation; higher values indicate greater dependence on a few macro-categories.",
        },
      ]
    : [];
  const assessmentSummaries = uniqueMeaningfulItems(
    [
      overviewBlock?.summary,
      quant?.final_consideration?.summary,
      qual?.final_consideration?.summary,
    ].filter(hasMeaningfulValue),
  );
  const overviewConfidenceRaw = renderPrimitive(
    overviewBlock?.confidence ?? "—",
  );
  const overviewConfidence =
    locale === "it"
      ? ({ low: "Bassa", medium: "Media", high: "Alta" } as Record<
          string,
          string
        >)[overviewConfidenceRaw.toLowerCase()] ?? overviewConfidenceRaw
      : overviewConfidenceRaw;
  const printMetrics = clientScoresAvailable
    ? [
        {
          label: t.quantScore,
          value:
            quantitativeScore == null
              ? "—"
              : `${formatScoreOutOfTen(quantitativeScore)}/10`,
        },
        {
          label: t.qualScore,
          value:
            qualitativeScore == null
              ? "—"
              : `${formatScoreOutOfTen(qualitativeScore)}/10`,
        },
        { label: t.confidence, value: overviewConfidence },
      ]
    : [
        ...(typeof volatilityCoverage === "number"
          ? [
              {
                label:
                  locale === "it"
                    ? "Copertura della volatilità"
                    : "Volatility coverage",
                value: formatEvidencePercent(volatilityCoverage),
              },
            ]
          : []),
        ...(overviewConfidenceRaw !== "—"
          ? [{ label: t.confidence, value: overviewConfidence }]
          : []),
      ];
  const supportingSignals = [
    {
      title: t.volatilitySignal,
      level: formatRiskLevel(riskSignals?.volatility?.level, locale),
      metric: formatPercentMetric(riskSignals?.volatility?.value_pct),
      body: truncateText(riskSignals?.volatility?.comment ?? t.empty, {
        maxChars: 150,
        maxSentences: 2,
      }),
      tone: riskSignalTone(riskSignals?.volatility?.level),
      visible: isMeasurableRiskSignal(riskSignals?.volatility),
    },
    {
      title: t.currencyRisk,
      level: formatRiskLevel(riskSignals?.currency_risk?.level, locale),
      metric: formatPercentMetric(
        riskSignals?.currency_risk?.fx_shock_5pct_pct,
      ),
      body: truncateText(riskSignals?.currency_risk?.comment ?? t.empty, {
        maxChars: 150,
        maxSentences: 2,
      }),
      tone: riskSignalTone(riskSignals?.currency_risk?.level),
      visible: currencyRiskIsMeasurable,
    },
    {
      title: t.concentration,
      level: formatRiskLevel(riskSignals?.concentration?.level, locale),
      metric:
        typeof riskSignals?.concentration?.value === "number" &&
        Number.isFinite(riskSignals.concentration.value)
          ? renderPrimitive(riskSignals.concentration.value)
          : null,
      body: truncateText(riskSignals?.concentration?.comment ?? t.empty, {
        maxChars: 150,
        maxSentences: 2,
      }),
      tone: riskSignalTone(riskSignals?.concentration?.level),
      visible: isMeasurableRiskSignal(riskSignals?.concentration),
    },
    {
      title: t.stressSignal,
      level: formatRiskLevel(riskSignals?.equity_stress?.level, locale),
      metric:
        formatPercentMetric(riskSignals?.equity_stress?.estimated_impact_pct) ??
        (typeof riskSignals?.equity_stress?.estimated_impact_range ===
          "string" &&
        !isMeaninglessString(
          riskSignals.equity_stress.estimated_impact_range,
        )
          ? riskSignals.equity_stress.estimated_impact_range
          : null),
      body: truncateText(riskSignals?.equity_stress?.comment ?? t.empty, {
        maxChars: 150,
        maxSentences: 2,
      }),
      tone: riskSignalTone(riskSignals?.equity_stress?.level),
      visible: equityStressIsMeasurable,
    },
  ].filter(
    (signal) =>
      signal.visible &&
      (signal.level !== "NA" ||
        signal.metric != null ||
        signal.body !== t.empty),
  );

  const scenarioFrame = {
    ...(isRecord(qual?.market_forecast_impact)
      ? qual.market_forecast_impact
      : {}),
    ...(isRecord(insights?.scenario_frame) ? insights.scenario_frame : {}),
  };
  const hasScenarios = hasMeaningfulValue(scenarioFrame);
  const hasRiskSignals = hasMeaningfulValue(visibleRiskSignals);
  const hasPortfolioSummary =
    hasMeaningfulValue(insights?.portfolio_summary) ||
    hasMeaningfulValue(qual?.portfolio_summary);
  const hasTechnicalNotes = hasMeaningfulValue(insights?.technical_notes);
  const hasFinalConsiderations =
    hasMeaningfulValue(quant?.final_consideration) ||
    hasMeaningfulValue(qual?.final_consideration);
  const hasRateSensitivity = hasMeaningfulValue(
    quant?.interest_rate_sensitivity,
  );
  const hasConcentration = hasMeaningfulValue(quant?.portfolio_concentration);
  const hasCurrencyRisk =
    currencyRiskIsMeasurable && hasMeaningfulValue(quant?.currency_risk);
  const hasDrawdown = hasMeaningfulValue(quant?.drawdown_analysis);
  const hasMonteCarlo = hasMeaningfulValue(quant?.monte_carlo_simulation);
  const hasBeta = hasMeaningfulValue(quant?.beta_market_sensitivity);
  const hasBlackSwan =
    equityStressIsMeasurable &&
    hasMeaningfulValue(quant?.black_swan_event_impact);
  const hasCorrelation = hasMeaningfulValue(quant?.correlation_matrix);
  const hasRatesBlock = hasMeaningfulValue(rateBlock);
  const hasFullRecommendations = recommendationItems.length > 0;
  const hasFullDefensive = hasMeaningfulValue(qual?.defensive_strategies);
  const hasDetailedView =
    hasRateSensitivity ||
    hasConcentration ||
    hasCurrencyRisk ||
    hasDrawdown ||
    hasMonteCarlo ||
    hasBeta ||
    hasBlackSwan ||
    hasCorrelation ||
    hasRatesBlock ||
    hasFullRecommendations ||
    hasFullDefensive ||
    hasRiskSignals ||
    hasPortfolioSummary ||
    hasTechnicalNotes ||
    hasFinalConsiderations ||
    hasMeaningfulValue(overviewBlock?.summary) ||
    hasMeaningfulValue(quant?.final_consideration?.summary) ||
    hasMeaningfulValue(qual?.final_consideration?.summary);

  const scenarioEntries = Object.entries(scenarioFrame).filter(([, value]) =>
    hasMeaningfulValue(value),
  );
  const drawdownBlock = isRecord(quant?.drawdown_analysis)
    ? quant.drawdown_analysis
    : null;
  const blackSwanBlock = isRecord(quant?.black_swan_event_impact)
    ? quant.black_swan_event_impact
    : null;
  const currencyRiskBlock = isRecord(quant?.currency_risk)
    ? quant.currency_risk
    : null;
  const expectedShortfall = readFirstNumber(drawdownBlock, [
    "expected_shortfall_95",
  ]);
  const equityCrashImpact = (() => {
    const direct = readFirstNumber(blackSwanBlock, [
      "equity_market_crash_impact",
    ]);
    if (direct != null) return direct;
    const nested = getNestedRecord(
      blackSwanBlock,
      "equity_market_crash_impact",
    );
    return readFirstNumber(nested, ["estimated_portfolio_impact"]);
  })();
  const fxShockImpact = readFirstNumber(currencyRiskBlock, [
    "impact_of_5pct_depreciation_largest_fx",
    "fx_5pct_depreciation_impact",
  ]);
  const stressMetrics = [
    {
      label: t.expectedShortfall,
      hint: t.expectedShortfallHint,
      value: expectedShortfall,
      tone: "warm" as const,
    },
    {
      label: t.equityCrash,
      hint: t.equityCrashHint,
      value: equityCrashImpact,
      tone: "danger" as const,
    },
    {
      label: t.fxShock,
      hint: t.fxShockHint,
      value: fxShockImpact,
      tone: "subtle" as const,
    },
  ].filter((item) => item.value != null);
  const editorialText = truncateText(
    firstMeaningfulValue(
      qual?.final_consideration?.summary,
      overviewBlock?.summary,
      quant?.final_consideration?.summary,
    ) ?? t.empty,
    { maxChars: 520, maxSentences: 5 },
  );

  return (
    <div className="min-h-screen">
      {isPremium && !loading && !error && insights && rates ? (
        <UnmattStructuredPrintReport
          locale={locale}
          eyebrow={locale === "it" ? "Diagnosi da condividere" : "Diagnosis to share"}
          title={
            locale === "it"
              ? "Diagnosi del portafoglio"
              : "Portfolio diagnosis"
          }
          description={
            locale === "it"
              ? "Lettura prudente dei punti di forza, dei rischi e delle azioni emerse dai dati disponibili. Sono incluse solo le misure supportate da una base sufficiente."
              : "A cautious view of strengths, risks and actions supported by the available data. Only measures with sufficient support are included."
          }
          documentId={portfolioId}
          updatedAt={artifact?.createdAt}
          metrics={printMetrics}
          sections={[
            {
              title:
                locale === "it"
                  ? "Perimetro e limiti dell'analisi"
                  : "Analysis scope and limitations",
              value: [
                locale === "it"
                  ? "La diagnosi riguarda esclusivamente il portafoglio importato, non il patrimonio complessivo del cliente."
                  : "The diagnosis covers only the imported portfolio, not the client's total wealth.",
                locale === "it"
                  ? "Per i certificati, payoff, barriere, emittente, scadenza e condizioni di uscita devono essere verificati sui documenti contrattuali."
                  : "For certificates, payoff, barriers, issuer, maturity and exit terms must be verified against contractual documents.",
                locale === "it"
                  ? "Profilo, orizzonte, fabbisogno di reddito e preferenze ESG non sono dedotti dal solo rendiconto bancario."
                  : "Profile, horizon, income needs and ESG preferences are not inferred from the bank statement alone.",
                locale === "it"
                  ? "Un dato assente o non stimabile non viene sostituito con zero."
                  : "Missing or non-estimable data is not replaced with zero.",
              ],
            },
            {
              title:
                locale === "it"
                  ? "Come leggere le diverse viste"
                  : "How to read the different views",
              value: dataLineageRows,
            },
            {
              title:
                locale === "it"
                  ? "Sintesi per il cliente"
                  : "Client summary",
              value: {
                summary: editorialText,
                key_strength: printableObservations[0] ?? null,
                key_risk: decisionPulse?.key_risk ?? topWeaknesses[0],
                priority_action:
                  decisionPulse?.priority_action ?? topRecommendations[0],
              },
            },
            {
              title:
                locale === "it"
                  ? "Elementi osservati"
                  : "Observed elements",
              value: printableObservations,
            },
            {
              title:
                locale === "it"
                  ? "Punti da monitorare"
                  : "Points to monitor",
              value: weaknessItems,
            },
            { title: t.supportingSignals, value: printableRiskSignals },
            { title: t.scenarioFrame, value: scenarioFrame },
            {
              title:
                locale === "it"
                  ? "Azioni raccomandate"
                  : "Recommended actions",
              value: recommendationItems,
            },
            {
              title: t.fullDefensive,
              value: qual?.defensive_strategies,
            },
            { title: t.ratesTitle, value: printableRateBlock },
            {
              title: t.rateSensitivity,
              value: quant?.interest_rate_sensitivity,
            },
            {
              title: t.concentration,
              value: quant?.portfolio_concentration,
            },
            {
              title: t.currencyRisk,
              value: printableCurrencyRisk,
            },
            {
              title: t.drawdown,
              value: quant?.drawdown_analysis,
            },
            {
              title: t.monteCarlo,
              value: quant?.monte_carlo_simulation,
            },
            {
              title: t.beta,
              value: quant?.beta_market_sensitivity,
            },
            {
              title: t.blackSwan,
              value: hasBlackSwan ? quant?.black_swan_event_impact : null,
            },
            {
              title: t.correlation,
              value: quant?.correlation_matrix,
            },
            {
              title: t.finalConsiderations,
              value: {
                quantitative: quant?.final_consideration,
                qualitative: qual?.final_consideration,
              },
            },
          ]}
        />
      ) : null}

      <PortfolioLoaderModal
        open={isPremium && loading && loadingKind === "generating"}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={t.loadingTitle}
        subtitleOverride={t.loadingBody}
        continueLabel={t.backToProposalShort}
      />

      <main className="print-report-screen min-w-0 overflow-x-clip px-3 pb-14 pt-7 sm:px-7">
        {isPremium && loading && loadingKind === "saved" ? (
          <section
            className={`${cardBorder()} mb-6 max-w-[900px] rounded-[14px] bg-[var(--brand-bg-card)] p-5`}
          >
            <p className={UI_CLS.cardEyebrow}>{t.savedLoadingTitle}</p>
            <p className={`mt-3 ${UI_CLS.contentText}`}>
              {t.savedLoadingBody}
            </p>
          </section>
        ) : null}

        {artifact ? (
          <section className="mb-6">
            <span
              className={`${chipClass("ok")} inline-flex`}
              title={`${t.cachedTooltip} ${new Date(
                artifact.expiresAt,
              ).toLocaleDateString()}`}
            >
              {t.cachedLabel} {new Date(artifact.createdAt).toLocaleDateString()}
            </span>
          </section>
        ) : null}

        {!isPremium ? (
          <section className={`${cardBorder()} max-w-[900px] rounded-[14px] bg-[var(--brand-bg-card)] p-5`}>
            <div className={panelClass("warm")}>
              <p className="text-lg font-extrabold text-[var(--brand-text)]">
                {t.premiumLocked}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-[var(--brand-text-muted)]">
                {t.premiumExplain}
              </p>
              <div className="mt-4">
                <Link
                  href={proposalHref}
                  className={PROPOSAL_CLS.outlineBtn}
                >
                  {t.backToProposal}
                </Link>
              </div>
            </div>
          </section>
        ) : null}

        {isPremium && error ? (
          <section className={`${cardBorder()} max-w-[900px] rounded-[14px] bg-[var(--brand-bg-card)] p-5`}>
            <div className={panelClass("danger")}>
              <p className="text-lg font-extrabold text-[var(--brand-text)]">
                {t.errorTitle}
              </p>
              <p className="mt-2 text-sm leading-relaxed text-rose-700">
                {error}
              </p>
            </div>
          </section>
        ) : null}

        {isPremium && !loading && !error ? (
          <div>
            <section className="mb-7 grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(430px,.7fr)]">
              <div className={`${cardBorder()} min-w-0 rounded-[18px] bg-[var(--brand-bg-card)] p-5 sm:p-6`}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className={UI_CLS.cardEyebrow}>{t.executiveBrief}</p>
                    <h2 className="mt-2 text-xl font-extrabold tracking-[-0.03em] text-[var(--brand-text)] sm:text-2xl">
                      {t.overview}
                    </h2>
                  </div>
                  <span className={confidenceChipClass(overviewBlock?.confidence)}>
                    {t.confidence}: {overviewConfidence}
                  </span>
                </div>
                <p className="mt-5 max-w-[920px] text-[14px] font-semibold leading-7 text-[var(--brand-text-muted)] sm:text-[15px]">
                  {editorialText}
                </p>
                <div className="mt-5 rounded-[14px] border border-[rgba(79,142,247,.18)] bg-[rgba(79,142,247,.07)] px-4 py-3.5">
                  <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-blue)]">
                    {t.currentFocus}
                  </p>
                  <p className="mt-2 text-[13px] font-semibold leading-6 text-[var(--brand-text-muted)]">
                    {truncateText(
                      decisionPulse?.priority_action ?? overviewBlock?.summary ?? t.empty,
                      { maxChars: 300, maxSentences: 2 },
                    )}
                  </p>
                </div>
              </div>

              <section className={`${cardBorder()} min-w-0 rounded-[18px] bg-[var(--brand-bg-card)] p-5`}>
                <p className={UI_CLS.cardEyebrow}>{t.scoreOverview}</p>
                <div className="mt-4 grid min-w-0 gap-3 sm:grid-cols-2">
                  <ScoreMeter
                    label={t.quantScore}
                    hint={t.quantScoreHint}
                    score={quantitativeScore}
                    accent="teal"
                    badgeLabel={t.quantScoreBadge}
                    scaleLabels={{
                      weak: t.scoreWeak,
                      balanced: t.scoreBalanced,
                      strong: t.scoreStrong,
                    }}
                  />
                  <ScoreMeter
                    label={t.qualScore}
                    hint={t.qualScoreHint}
                    score={qualitativeScore}
                    accent="amber"
                    badgeLabel={t.qualScoreBadge}
                    scaleLabels={{
                      weak: t.scoreWeak,
                      balanced: t.scoreBalanced,
                      strong: t.scoreStrong,
                    }}
                  />
                </div>
              </section>
            </section>

          <div className="print-hide md:hidden">
            <div
              ref={mobileTabsRef}
              onScroll={handleMobileTabsScroll}
              onPointerDown={() => {
                mobileProgrammaticTabRef.current = null;
              }}
              className="scrollbar-none mb-3 flex snap-x snap-mandatory gap-3 overflow-x-auto pb-4"
            >
              {diagnosisTabs.map(([key, label]) => {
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
                    className={[
                      "min-w-[78%] snap-start rounded-[18px] border px-4 py-4 text-left transition duration-300 ease-out hover:-translate-y-0.5 active:scale-[0.98]",
                      isActive
                        ? "border-[rgba(0,212,138,.38)] bg-[linear-gradient(135deg,rgba(0,212,138,.13),rgba(19,22,30,.96))] text-[var(--brand-text)] shadow-[0_14px_34px_rgba(0,0,0,.28)]"
                        : "border-[var(--brand-line)] bg-[var(--brand-bg-card)] text-[var(--brand-text-muted)]",
                    ].join(" ")}
                  >
                    <span className="block text-[17px] font-extrabold leading-tight tracking-[-0.02em]">
                      {label}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="flex justify-center gap-1.5 pb-4 pt-1">
              {diagnosisTabs.map(([key]) => (
                <span
                  key={`dot-${key}`}
                  className={[
                    "h-1.5 rounded-full transition-all",
                    activeTab === key
                      ? "w-[18px] bg-[var(--brand-green)]"
                      : "w-1.5 bg-[var(--brand-line-strong)]",
                  ].join(" ")}
                />
              ))}
            </div>
          </div>

          <div className="print-hide mb-7 hidden overflow-x-auto border-b-2 border-[var(--brand-line)] md:flex">
            {diagnosisTabs.map(([key, label]) => {
              const isActive = activeTab === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={[
                    "mb-[-2px] min-w-max border-b-2 px-5 py-3 text-[14px] font-extrabold transition",
                    isActive
                      ? "border-[var(--brand-green)] text-[var(--brand-text)]"
                      : "border-transparent text-[var(--brand-text-muted)] hover:text-[var(--brand-text)]",
                  ].join(" ")}
                >
                  {label}
                </button>
              );
            })}
          </div>


          <div
            ref={tabContentRef}
            className="min-w-0"
          >
            <div className="min-w-0">
              {activeTab === "rates" ? (
                <section>
                  <h2 className="mb-4 text-[13px] font-extrabold tracking-[-0.01em] text-[var(--brand-text)]">
                    {t.ratePressureMap}
                  </h2>
                  <div className="mb-5 grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
                    {stressMetrics.length ? stressMetrics.map((metric) => (
                      <div
                        key={metric.label}
                        className="rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] px-4 py-4"
                      >
                        <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-text-dim)]">
                          {metric.label}
                        </p>
                        <p className="mt-1 text-[11.5px] font-semibold leading-5 text-[var(--brand-text-muted)]">
                          {metric.hint}
                        </p>
                        <p
                          className={[
                            "mt-3 text-[30px] font-extrabold tracking-[-0.04em]",
                            metric.tone === "danger"
                              ? "text-[var(--brand-rose)]"
                              : metric.tone === "warm"
                                ? "text-[var(--brand-amber)]"
                                : "text-[var(--brand-text)]",
                          ].join(" ")}
                        >
                          {metric.value == null ? "—" : `${metric.value}%`}
                        </p>
                      </div>
                    )) : (
                      <p className="text-sm text-[var(--brand-text-muted)]">{t.empty}</p>
                    )}
                  </div>

                  <div className="mb-5 rounded-[8px] border border-[rgba(251,191,36,.18)] bg-[rgba(251,191,36,.06)] px-4 py-4">
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-amber)]">
                      {t.rateSnapshot}
                    </p>
                    <p className="mt-3 text-[13px] font-semibold leading-6 text-[var(--brand-text-muted)]">
                      {truncateText(rateBlock?.summary ?? t.pressureGuide, {
                        maxChars: 360,
                        maxSentences: 3,
                      })}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {rateImpactRows.length ? (
                      rateImpactRows.map((row) => (
                        <div
                          key={row.assetClass}
                          className="rounded-[8px] border border-[var(--brand-line)] px-4 py-3.5 transition hover:border-[var(--brand-line-strong)]"
                        >
                          <div className="mb-3 flex items-center justify-between gap-3">
                            <p className="text-[14px] font-extrabold capitalize text-[var(--brand-text)]">
                              {row.assetClass}
                            </p>
                            <div className="flex items-center gap-2">
                            <span
                              className={`rounded-full border px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] ${row.text} ${
                                row.fill === "bg-rose-500"
                                  ? "border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.12)]"
                                  : row.fill === "bg-amber-500" ||
                                      row.fill === "bg-amber-400"
                                    ? "border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.12)]"
                                    : "border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.12)]"
                              }`}
                            >
                              {row.impact}
                            </span>
                              <span className="text-[12px] font-bold text-[var(--brand-text-dim)]">
                                ▾
                              </span>
                            </div>
                          </div>
                          <SegmentedImpactBar
                            value={row.value}
                            fillClass={row.fill}
                            labels={{
                              low: t.lowBand,
                              mid: t.midBand,
                              high: t.highBand,
                            }}
                          />
                          {typeof row.comment === "string" ? (
                            <p className="mt-3 text-[12.5px] font-semibold leading-5 text-[var(--brand-text-muted)]">
                              {truncateText(row.comment, {
                                maxChars: 180,
                                maxSentences: 2,
                              })}
                            </p>
                          ) : null}
                        </div>
                      ))
                    ) : (
                      <p className="text-sm text-[var(--brand-text-muted)]">{t.empty}</p>
                    )}
                  </div>
                </section>
              ) : null}

              {activeTab === "pulse" ? (
                <section className="space-y-5">
                  <div className="grid gap-3 md:grid-cols-3">
                    <CompactInsightCard
                      title={t.primaryStrength}
                      body={truncateText(
                        decisionPulse?.key_strength ?? topStrengths[0] ?? t.empty,
                        { maxChars: 220, maxSentences: 2 },
                      )}
                      tone="teal"
                    />
                    <CompactInsightCard
                      title={t.primaryRisk}
                      body={truncateText(
                        decisionPulse?.key_risk ?? topWeaknesses[0] ?? t.empty,
                        { maxChars: 220, maxSentences: 2 },
                      )}
                      tone="danger"
                    />
                    <CompactInsightCard
                      title={t.nextMove}
                      body={truncateText(
                        decisionPulse?.priority_action ??
                          topRecommendations[0] ??
                          t.empty,
                        { maxChars: 220, maxSentences: 2 },
                      )}
                      tone="subtle"
                    />
                  </div>

                  {supportingSignals.length ? (
                    <div>
                      <p className={UI_CLS.cardEyebrow}>{t.supportingSignals}</p>
                      <div className="mt-3 grid gap-3 md:grid-cols-3">
                        {supportingSignals.map((signal) => (
                          <SignalMiniCard
                            key={signal.title}
                            title={signal.title}
                            level={signal.level}
                            metric={signal.metric}
                            body={signal.body}
                            tone={signal.tone}
                          />
                        ))}
                      </div>
                    </div>
                  ) : null}

                  <div className="grid gap-4 lg:grid-cols-2">
                    <section className={`${cardBorder()} rounded-[14px] bg-[var(--brand-bg-card)] p-5`}>
                      <h2 className="text-[14px] font-extrabold text-[var(--brand-text)]">
                        {t.topActions}
                      </h2>
                      <div className="mt-4">
                        <ActionBoard items={topRecommendations} emptyLabel={t.empty} />
                      </div>
                    </section>
                    <section className={`${cardBorder()} rounded-[14px] bg-[var(--brand-bg-card)] p-5`}>
                      <h2 className="text-[14px] font-extrabold text-[var(--brand-text)]">
                        {t.riskFlags}
                      </h2>
                      <div className="mt-4">
                        <FlagBoard
                          items={topWeaknesses}
                          emptyLabel={t.empty}
                          riskFlagLabel={t.riskFlag}
                        />
                      </div>
                    </section>
                  </div>
                </section>
              ) : null}

              {activeTab === "scenarios" ? (
                <section className="space-y-5">
                  {hasScenarios ? (
                    <div className="grid gap-4 lg:grid-cols-2 2xl:grid-cols-3">
                      {scenarioEntries.map(([key, value]) => {
                        const meta = scenarioMeta(key);
                        return (
                          <div
                            key={key}
                            className={`rounded-[14px] border p-5 ${meta.tone}`}
                          >
                            <span
                              className={`inline-flex rounded-full border px-3 py-1 text-[10px] font-extrabold uppercase tracking-[0.14em] ${meta.chip}`}
                            >
                              {formatDetailLabel(
                                key,
                                t.detailLabels as Record<string, string>,
                              )}
                            </span>
                            <div className="mt-3 text-sm leading-relaxed text-[var(--brand-text-muted)]">
                              {typeof value === "string" ? (
                                value
                              ) : (
                                <RichValue value={value} />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-sm text-[var(--brand-text-muted)]">{t.empty}</p>
                  )}
                </section>
              ) : null}

              {activeTab === "details" ? (
                hasDetailedView ? (
                  <SectionCard title={t.detailedView} tooltip={t.detailedViewHint}>
                    <div className="space-y-4">
                      {hasPortfolioSummary ? (
                        <DetailDisclosure title={t.portfolioSummary} defaultOpen>
                          <div className="grid min-w-0 gap-4 lg:grid-cols-2">
                            <InsightListPanel
                              title={t.portfolioStrengths}
                              items={topStrengths}
                              emptyLabel={t.empty}
                              tone="teal"
                            />
                            <InsightListPanel
                              title={t.portfolioWatchpoints}
                              items={weaknessItems}
                              emptyLabel={t.empty}
                              tone="danger"
                            />
                          </div>
                        </DetailDisclosure>
                      ) : null}

                      {assessmentSummaries.length ? (
                        <DetailDisclosure title={t.fullAssessment} defaultOpen>
                          <ListSection
                            items={assessmentSummaries}
                            emptyLabel={t.empty}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasRiskSignals ? (
                        <DetailDisclosure title={t.supportingSignals}>
                          <KeyValueGrid
                            value={
                              visibleRiskSignals
                                ? (visibleRiskSignals as Record<string, unknown>)
                                : null
                            }
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasConcentration ? (
                        <DetailDisclosure title={t.concentration}>
                          <KeyValueGrid
                            value={quant?.portfolio_concentration ?? null}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasCurrencyRisk ? (
                        <DetailDisclosure title={t.currencyRisk}>
                          <KeyValueGrid value={quant?.currency_risk ?? null} />
                        </DetailDisclosure>
                      ) : null}

                      {hasRateSensitivity ? (
                        <DetailDisclosure title={t.rateSensitivity}>
                          <KeyValueGrid
                            value={quant?.interest_rate_sensitivity ?? null}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasDrawdown ? (
                        <DetailDisclosure title={t.drawdown}>
                          <KeyValueGrid value={quant?.drawdown_analysis ?? null} />
                        </DetailDisclosure>
                      ) : null}

                      {hasBeta ? (
                        <DetailDisclosure title={t.beta}>
                          <KeyValueGrid
                            value={quant?.beta_market_sensitivity ?? null}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasMonteCarlo ? (
                        <DetailDisclosure title={t.monteCarlo}>
                          <KeyValueGrid
                            value={quant?.monte_carlo_simulation ?? null}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasBlackSwan ? (
                        <DetailDisclosure title={t.blackSwan}>
                          <KeyValueGrid
                            value={quant?.black_swan_event_impact ?? null}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasCorrelation ? (
                        <DetailDisclosure title={t.correlation}>
                          <KeyValueGrid value={quant?.correlation_matrix ?? null} />
                        </DetailDisclosure>
                      ) : null}

                      {hasRatesBlock ? (
                        <DetailDisclosure title={t.ratesTitle}>
                          <KeyValueGrid value={rateBlock ?? null} />
                        </DetailDisclosure>
                      ) : null}

                      {hasFullRecommendations ? (
                        <DetailDisclosure title={t.fullRecommendations}>
                          <ListSection
                            items={recommendationItems}
                            emptyLabel={t.empty}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasFullDefensive ? (
                        <DetailDisclosure title={t.fullDefensive}>
                          <ListSection
                            items={qual?.defensive_strategies}
                            emptyLabel={t.empty}
                          />
                        </DetailDisclosure>
                      ) : null}

                      {hasTechnicalNotes ? (
                        <DetailDisclosure title={t.technicalNotes}>
                          <KeyValueGrid value={insights?.technical_notes ?? null} />
                        </DetailDisclosure>
                      ) : null}
                    </div>
                  </SectionCard>
                ) : (
                  <p className="text-sm text-[var(--brand-text-muted)]">{t.empty}</p>
                )
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
      </main>
    </div>
  );
}
