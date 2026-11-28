"use client";

import Link from "next/link";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import ConfirmModal from "@/components/ConfirmModal";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { cardStyle, panelStyle, primaryBtnStyle, UI_CLS } from "@/lib/brand";
import { PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY } from "@/lib/portfolio/local-data";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import { MIN_RECOMMENDED_IMPORT_AMOUNT } from "@/lib/portfolio/import-limits";
import { clearPortfolioImportContext } from "@/lib/portfolio/import-context";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { formatWholeShareAmountError } from "@/lib/portfolio/whole-share-error";
import ImportProposalSetupStep, { type ImportProposalTarget } from "./ImportProposalSetupStep";
import { CONTEXT_FIELDS, clearContextRecovery, contextRecoveryIssue, readContextRecovery, safePortfolioReturnTo, writeContextRecovery, type ContextRecoveryIssue, type PortfolioContextInput } from "@/lib/portfolio/context-recovery";
import { sanitizeImportPortfolioInput } from "@/lib/portfolio/import-context";

type StoredReviewPayload = {
  request?: {
    baseCurrency?: string;
    portfolioInput?: unknown;
    holdings?: Array<{
      isin?: string;
      amount?: number;
      currency?: string;
    }>;
  };
  source?: {
    method?: "manual_isin" | "generic_file";
    fileName?: string | null;
    extractionModel?: string | null;
  };
  response?: {
    excludedHoldings?: Array<{
      isin?: string | null;
      name?: string | null;
      amount?: number | null;
      currency?: string | null;
      reason?: string | null;
      missing?: string[] | null;
    }> | null;
    importedPortfolio?: {
      totalAmount?: number;
      holdings?: Array<{
        isin?: string | null;
        name?: string | null;
        sourceName?: string | null;
        symbol?: string | null;
        amount?: number | null;
        currency?: string | null;
        weight?: number | null;
        minimumWholeShareAmount?: number | null;
        wholeShareEligible?: boolean | null;
        classificationSource?: string | null;
        classificationConfidence?: string | null;
        verification?: {
          providerStatus?:
            | "verified"
            | "partial"
            | "file_only"
            | "inferred"
            | "unresolved"
            | string
            | null;
          inUniverse?: boolean | null;
          providerSymbolResolved?: boolean | null;
          historicalAvailable?: boolean | null;
          providerProfileFound?: boolean | null;
          sourceNameFound?: boolean | null;
          fxResolved?: boolean | null;
        } | null;
        marketData?: {
          inUniverse?: boolean | null;
          historicalAvailable?: boolean | null;
        } | null;
      }>;
    } | null;
    diagnostics?: {
      headline?: string | null;
      summary?: string | null;
      strengths?: string[] | null;
      weaknesses?: string[] | null;
      whatToPreserve?: string | null;
      whatIsMissing?: string | null;
      firstSuggestedMove?: string | null;
      nextStepReason?: string | null;
      metrics?: {
        concentration?: {
          top1Pct?: number | null;
          top3Pct?: number | null;
        } | null;
        assetAllocation?: {
          equities?: number | null;
          bonds?: number | null;
          commodities?: number | null;
          cash?: number | null;
          unknown?: number | null;
        } | null;
        currencyExposure?: Array<{
          key?: string | null;
          weight?: number | null;
        }> | null;
        mappedHoldings?: number | null;
        taxonomyMappedHoldings?: number | null;
        unmappedHoldings?: number | null;
        fallbackClassifiedHoldings?: number | null;
      } | null;
    } | null;
  };
  createdAt?: string;
};

type ImportAcceptMode = "as_imported" | "unmatt_improved";
type ImportCreationTarget = ImportAcceptMode | "all_equity";

function localeTag(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function normalizeCurrencyCode(value: unknown) {
  const currency = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function formatMoney(
  value: number | null | undefined,
  currency: string,
  locale: UiLocale,
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat(localeTag(locale), {
      style: "currency",
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

function formatPct(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  const rounded = Math.round(value * 10) / 10;
  return `${rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

function formatDateTime(value: string | null | undefined, locale: UiLocale) {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Intl.DateTimeFormat(localeTag(locale), {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(parsed);
}

function joinNaturalList(items: string[], conjunction: string) {
  if (items.length <= 1) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} ${conjunction} ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} ${conjunction} ${items[items.length - 1]}`;
}

function severityTone(
  level: "low" | "medium" | "high" | "info",
  labels: { high: string; medium: string; low: string; info: string },
) {
  if (level === "info") {
    return {
      dot: "bg-sky-500",
      chip: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200",
      label: labels.info,
    };
  }
  if (level === "high") {
    return {
      dot: "bg-rose-500",
      chip: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200",
      label: labels.high,
    };
  }
  if (level === "medium") {
    return {
      dot: "bg-amber-500",
      chip: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200",
      label: labels.medium,
    };
  }
  return {
    dot: "bg-teal-500",
    chip: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200",
    label: labels.low,
  };
}

function operationalTone(level: "teal" | "amber" | "blue") {
  if (level === "amber") {
    return {
      border: "rgba(251,191,36,0.24)",
      background:
        "linear-gradient(180deg, rgba(251,191,36,0.10) 0%, rgba(19,22,30,0.98) 74%)",
      accent: "bg-amber-400",
      label: "text-amber-200",
    };
  }

  if (level === "blue") {
    return {
      border: "rgba(96,165,250,0.26)",
      background:
        "linear-gradient(180deg, rgba(96,165,250,0.11) 0%, rgba(19,22,30,0.98) 74%)",
      accent: "bg-sky-400",
      label: "text-sky-200",
    };
  }

  return {
    border: "rgba(45,212,191,0.24)",
    background:
      "linear-gradient(180deg, rgba(45,212,191,0.10) 0%, rgba(19,22,30,0.98) 74%)",
    accent: "bg-teal-400",
    label: "text-teal-200",
  };
}

function verificationTone(
  holding: NonNullable<
    NonNullable<
      NonNullable<StoredReviewPayload["response"]>["importedPortfolio"]
    >["holdings"]
  >[number],
  copy: ReturnType<typeof useUiLocale>["copy"]["portfolioImport"]["review"],
) {
  const status = holding?.verification?.providerStatus;
  const inUniverse = holding?.verification?.inUniverse === true;
  const hasProviderSymbol =
    holding?.verification?.providerSymbolResolved === true ||
    Boolean(holding?.symbol && holding.symbol !== holding.isin);
  const hasProviderProfile = holding?.verification?.providerProfileFound === true;
  const source = holding?.classificationSource;
  const hasSourceName =
    holding?.verification?.sourceNameFound === true ||
    Boolean(holding?.sourceName && holding.sourceName !== holding.isin);

  if (status === "verified" || (hasProviderSymbol && hasProviderProfile)) {
    return {
      label: copy.verification.verified,
      chip: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200",
    };
  }

  if (
    status === "partial" ||
    inUniverse ||
    hasProviderSymbol ||
    source === "taxonomy" ||
    source === "provider_fallback"
  ) {
    return {
      label: copy.verification.partial,
      chip: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200",
    };
  }

  if (status === "file_only" || source === "file_fallback" || hasSourceName) {
    return {
      label: copy.verification.fileOnly,
      chip: "bg-slate-50 text-slate-600 ring-1 ring-inset ring-slate-200",
    };
  }

  return {
    label: copy.verification.excluded,
    chip: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200",
  };
}

function isExcludedHolding(
  holding: NonNullable<
    NonNullable<
      NonNullable<StoredReviewPayload["response"]>["importedPortfolio"]
    >["holdings"]
  >[number],
) {
  const status = holding?.verification?.providerStatus;
  const hasResolutionEvidence =
    holding?.verification?.inUniverse === true ||
    holding?.verification?.providerSymbolResolved === true ||
    holding?.verification?.historicalAvailable === true ||
    holding?.marketData?.inUniverse === true ||
    holding?.marketData?.historicalAvailable === true;
  return !hasResolutionEvidence &&
    (status === "unavailable" || status === "unresolved");
}

const subscribeToHydration = () => () => {};
const clientHydratedSnapshot = () => true;
const serverHydratedSnapshot = () => false;

export default function ImportPortfolioReviewClient() {
  const { locale } = useUiLocale();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    clientHydratedSnapshot,
    serverHydratedSnapshot,
  );

  // The import review and pending recovery live in sessionStorage. Read them
  // after hydration so the server and the first browser render agree.
  if (!hydrated) {
    return <p role="status" aria-busy="true" className={UI_CLS.contentText}>
      {locale === "it" ? "Caricamento della lettura importata…" : "Loading the imported review…"}
    </p>;
  }
  return <ImportPortfolioReviewContent />;
}

function ImportPortfolioReviewContent() {
  const { copy: uiCopy, locale } = useUiLocale();
  const copy = uiCopy.portfolioImport.review;
  const router = useRouter();
  const [data, setData] = useState<StoredReviewPayload | null>(() => {
    if (typeof window === "undefined") return null;
    const raw = window.sessionStorage.getItem(PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw) as StoredReviewPayload;
    } catch {
      return null;
    }
  });

  const recoveryScope = "import:review";
  const [recovery, setRecovery] = useState<ContextRecoveryIssue | null>(() => {
    const pending = readContextRecovery(recoveryScope);
    return (pending?.draft as { proposalTarget?: unknown } | undefined)?.proposalTarget ? null : pending?.issue ?? null;
  });
  const [proposalTarget, setProposalTarget] = useState<ImportProposalTarget | null>(() => {
    const pending = readContextRecovery(recoveryScope);
    if (!pending) return null;
    const draft = pending.draft as { proposalTarget?: unknown; allEquity?: boolean } | undefined;
    return draft?.proposalTarget === "all_equity" || draft?.allEquity ? "all_equity" : "unmatt_improved";
  });
  const localContextInput = useMemo(() => sanitizeImportPortfolioInput(data?.request?.portfolioInput) ?? {}, [data?.request?.portfolioInput]);

  function saveLocalContext(input: PortfolioContextInput) {
    if (!data) return;
    // Keep provider analysis and holdings, discard any old client-side AI preview.
    const response = { ...data.response } as NonNullable<StoredReviewPayload["response"]> & { proposal?: unknown };
    delete response.proposal;
    const next = { ...data, request: { ...data.request, portfolioInput: { ...localContextInput, ...input } }, response };
    window.sessionStorage.setItem(PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY, JSON.stringify(next));
    setData(next);
  }

  const summary = useMemo(() => {
    return (
      data?.response?.diagnostics?.summary ??
      copy.defaults.summary
    );
  }, [copy, data]);
  const headline =
    data?.response?.diagnostics?.headline ??
    copy.defaults.headline;
  const weaknesses = useMemo(() => {
    return Array.isArray(data?.response?.diagnostics?.weaknesses)
      ? data.response?.diagnostics?.weaknesses ?? []
      : [];
  }, [data]);
  const strengths = useMemo(() => {
    return Array.isArray(data?.response?.diagnostics?.strengths)
      ? data.response?.diagnostics?.strengths ?? []
      : [];
  }, [data]);
  const whatToPreserve = data?.response?.diagnostics?.whatToPreserve;
  const whatIsMissing = data?.response?.diagnostics?.whatIsMissing;
  const firstSuggestedMove = data?.response?.diagnostics?.firstSuggestedMove;
  const nextStepReason = data?.response?.diagnostics?.nextStepReason;

  const metrics = data?.response?.diagnostics?.metrics ?? null;
  const baseCurrency = normalizeCurrencyCode(data?.request?.baseCurrency);
  const importedCount =
    data?.response?.importedPortfolio?.holdings?.length ??
    data?.request?.holdings?.length ??
    0;
  const totalImported =
    data?.response?.importedPortfolio?.totalAmount ??
    data?.request?.holdings?.reduce((sum, row) => {
      const amount = typeof row?.amount === "number" ? row.amount : 0;
      return sum + amount;
    }, 0) ??
    null;
  const totalImportedNumber =
    typeof totalImported === "number" && Number.isFinite(totalImported)
      ? totalImported
      : null;
  const importAmountBelowRecommended =
    totalImportedNumber !== null &&
    totalImportedNumber > 0 &&
    totalImportedNumber < MIN_RECOMMENDED_IMPORT_AMOUNT;
  const minimumImportAmountLabel = formatMoney(
    MIN_RECOMMENDED_IMPORT_AMOUNT,
    baseCurrency ?? "EUR",
    locale,
  );
  const minimumImportAmountNotice = copy.errors.minimumImportAmount.replace(
    "{amount}",
    minimumImportAmountLabel,
  );
  const importedHoldings = (
    data?.response?.importedPortfolio?.holdings ??
    []
  )
    .map((holding) => ({
      isin: holding?.isin ?? null,
      label:
        holding?.name ??
        holding?.sourceName ??
        holding?.symbol ??
        holding?.isin ??
        copy.defaults.position,
      amount:
        typeof holding?.amount === "number" && Number.isFinite(holding.amount)
          ? holding.amount
          : null,
      currency: normalizeCurrencyCode(holding?.currency) ?? baseCurrency,
      weight:
        typeof holding?.weight === "number" && Number.isFinite(holding.weight)
          ? holding.weight
          : null,
      minimumWholeShareAmount:
        typeof holding?.minimumWholeShareAmount === "number" &&
        Number.isFinite(holding.minimumWholeShareAmount)
          ? holding.minimumWholeShareAmount
          : null,
      wholeShareEligible:
        typeof holding?.wholeShareEligible === "boolean"
          ? holding.wholeShareEligible
          : null,
      symbol: holding?.symbol ?? null,
      classificationSource: holding?.classificationSource ?? null,
      verification: holding?.verification ?? null,
      raw: holding,
    }));
  const excludedHoldings = Array.isArray(data?.response?.excludedHoldings)
    ? data.response.excludedHoldings
    : [];
  const asImportedWholeShareIssues = importedHoldings.filter(
    (holding) =>
      holding.wholeShareEligible === false &&
      typeof holding.minimumWholeShareAmount === "number",
  );
  const top1Pct = metrics?.concentration?.top1Pct ?? null;
  const top3Pct = metrics?.concentration?.top3Pct ?? null;
  const assetAllocation = metrics?.assetAllocation ?? null;
  const defensivePct =
    (typeof assetAllocation?.bonds === "number" ? assetAllocation.bonds : 0) +
    (typeof assetAllocation?.cash === "number" ? assetAllocation.cash : 0);
  const dominantForeignExposure = (metrics?.currencyExposure ?? [])
    .filter(
      (item) =>
        item?.key &&
        item.key !== baseCurrency &&
        item.key !== "UNKNOWN" &&
        typeof item.weight === "number",
    )
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0))[0];
  const foreignQuotedPct = (metrics?.currencyExposure ?? [])
    .filter(
      (item) =>
        item?.key &&
        item.key !== baseCurrency &&
        item.key !== "UNKNOWN" &&
        typeof item.weight === "number",
    )
    .reduce((sum, item) => sum + (item.weight ?? 0), 0);
  const fallbackClassifiedHoldings =
    typeof metrics?.fallbackClassifiedHoldings === "number"
      ? metrics.fallbackClassifiedHoldings
      : 0;
  const unmappedHoldings =
    typeof metrics?.unmappedHoldings === "number" ? metrics.unmappedHoldings : 0;
  const readingTone =
    unmappedHoldings > 0
      ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200"
      : fallbackClassifiedHoldings > 0
        ? "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-200"
        : "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-200";
  const readingLabel =
    unmappedHoldings > 0
      ? copy.reading.verify
      : fallbackClassifiedHoldings > 0
        ? copy.reading.reliable
        : copy.reading.complete;
  const readingNote =
    unmappedHoldings > 0
      ? copy.reading.verifyNote
      : fallbackClassifiedHoldings > 0
        ? fallbackClassifiedHoldings === 1
          ? copy.reading.reliableOne
          : `${fallbackClassifiedHoldings} ${copy.reading.reliableMany}`
        : copy.reading.completeNote;
  const reviewCreatedAt = formatDateTime(data?.createdAt, locale);

  const reviewSignals = [
    {
      title: copy.signals.concentration,
      value: formatPct(top1Pct),
      tone:
        typeof top1Pct === "number" && top1Pct >= 35
          ? "high"
          : typeof top1Pct === "number" && top1Pct >= 20
            ? "medium"
            : "low",
      note:
        typeof top1Pct === "number" && typeof top3Pct === "number"
          ? `${copy.signals.firstPosition} ${formatPct(top1Pct)}, ${copy.signals.firstThree} ${formatPct(top3Pct)}`
          : copy.signals.concentrationNote,
    },
    {
      title: copy.signals.defensive,
      value: formatPct(defensivePct),
      tone: "info",
      note: copy.signals.defensiveBreakdown
        .replace("{bonds}", formatPct(assetAllocation?.bonds))
        .replace("{cash}", formatPct(assetAllocation?.cash)),
    },
    {
      title: copy.signals.currencyRisk,
      value: foreignQuotedPct > 0
        ? formatPct(foreignQuotedPct)
        : copy.signals.currencyLow,
      tone: "info",
      note: dominantForeignExposure
        ? copy.signals.foreignQuotedNote
            .replace("{currency}", dominantForeignExposure.key ?? "—")
            .replace("{baseCurrency}", baseCurrency ?? "—")
        : copy.signals.baseQuotedNote.replace(
            "{baseCurrency}",
            baseCurrency ?? "—",
          ),
    },
  ] as const;
  const proposalFocus = (() => {
    const items: string[] = [];

    if ((typeof top1Pct === "number" && top1Pct >= 35) || importedCount <= 3) {
      items.push(copy.focus.concentration);
    }
    if (defensivePct < 20) {
      items.push(copy.focus.stability);
    }
    if (
      foreignQuotedPct >= 40
    ) {
      items.push(copy.focus.currency);
    }

    return items.slice(0, 2);
  })();
  const proposalIntro = proposalFocus.length
    ? `${copy.defaults.proposalIntroPrefix} ${joinNaturalList(
        proposalFocus,
        copy.defaults.listAnd,
      )}.`
    : copy.defaults.proposalIntro;
  const operationalSummary = [
    {
      title: copy.operational.preserve,
      text:
        whatToPreserve ??
        (importedCount <= 1
          ? copy.defaults.readableBase
          : copy.defaults.readablePortfolio),
      tone: "teal" as const,
    },
    {
      title: copy.operational.missing,
      text:
        whatIsMissing ??
        (defensivePct < 20
          ? copy.defaults.missingStable
          : copy.defaults.missingBalance),
      tone: "amber" as const,
    },
    {
      title: copy.operational.firstMove,
      text:
        firstSuggestedMove ??
        ((typeof top1Pct === "number" && top1Pct >= 35) || importedCount <= 1
          ? copy.defaults.firstMoveConcentration
          : copy.defaults.firstMoveCore),
      tone: "blue" as const,
    },
  ];
  const [creatingTarget, setCreatingTarget] =
    useState<ImportCreationTarget | null>(null);
  const [allEquityModalOpen, setAllEquityModalOpen] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const setupRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const creating = creatingTarget !== null;
  const importAsIsDisabled =
    creating || importAmountBelowRecommended || asImportedWholeShareIssues.length > 0;

  useEffect(() => {
    const target = createError ? errorRef.current : proposalTarget ? setupRef.current : null;
    if (!target) return;
    target.focus({ preventScroll: true });
    target.scrollIntoView({ behavior: "instant", block: "start" });
  }, [proposalTarget, recovery, createError]);

  function beginProposalSetup(target: ImportProposalTarget) {
    if (!data || creating || importAmountBelowRecommended) return;
    setCreateError(null);
    setRecovery(null);
    try {
      // Match the creation wizard's default while preserving an existing choice.
      if (!localContextInput.riskUsage) saveLocalContext({ ...localContextInput, riskUsage: "auto" });
      writeContextRecovery(recoveryScope, {
        error: "PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED",
        missingFields: CONTEXT_FIELDS.filter((field) => !localContextInput[field]),
      }, { proposalTarget: target });
      setProposalTarget(target);
    } catch {
      setCreateError(copy.setup.storageFailed);
    }
  }

  function changeProposalContext(input: PortfolioContextInput) {
    try {
      saveLocalContext(input);
      setCreateError(null);
    } catch {
      setCreateError(copy.setup.storageFailed);
    }
  }

  function backToReview() {
    try {
      clearContextRecovery(recoveryScope);
      setProposalTarget(null);
      setRecovery(null);
      setCreateError(null);
    } catch {
      setCreateError(copy.setup.storageFailed);
    }
  }

  function openRiskQuestionnaire() {
    try {
      writeContextRecovery(recoveryScope, {
        error: "PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED",
        missingFields: ["riskProfile"],
        nextSteps: ["complete_risk_profile"],
      }, { proposalTarget });
      const returnTo = safePortfolioReturnTo(`${window.location.pathname}${window.location.search}`);
      window.location.assign(`/investor?mode=edit${returnTo ? `&returnTo=${encodeURIComponent(returnTo)}` : ""}`);
    } catch {
      setCreateError(copy.setup.storageFailed);
    }
  }

  function continueProposalSetup() {
    if (proposalTarget === "all_equity") setAllEquityModalOpen(true);
    else if (proposalTarget === "unmatt_improved") void handleAcceptImport("unmatt_improved");
  }

  async function handleAcceptImport(
    mode: ImportAcceptMode,
    { allEquity = false }: { allEquity?: boolean } = {},
  ) {
    if (!data || creating) return;

    if (importAmountBelowRecommended) {
      setCreateError(minimumImportAmountNotice);
      return;
    }

    if (mode === "as_imported" && asImportedWholeShareIssues.length) {
      setCreateError(copy.errors.asImportedWholeShareUnavailable);
      return;
    }

    if (mode === "unmatt_improved") {
      const missingFields = CONTEXT_FIELDS.filter((field) => !localContextInput[field]);
      if (missingFields.length) {
        setCreateError(null);
        setProposalTarget(allEquity ? "all_equity" : "unmatt_improved");
        setRecovery({
          error: "PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED",
          missingFields,
          nextSteps: ["complete_portfolio_context"],
        });
        return;
      }
    }

    setCreatingTarget(allEquity ? "all_equity" : mode);
    setCreateError(null);
    setRecovery(null);

    try {
      const response = await fetch("/api/bff/portfolio/import/accept", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify({
          acceptMode: mode,
          review: data,
          portfolioMeta: {
            origin: "imported",
            importMethod: data.source?.method ?? "manual_isin",
            importSourceFile: data.source?.fileName ?? undefined,
            importMode: mode,
          },
          ...(allEquity
            ? {
                portfolioConstructionDirective: {
                  type: "user_directed_all_equity",
                  acknowledged: true,
                },
              }
            : {}),
        }),
      });

      const payload = await response.json().catch(() => null);

      if (!response.ok) {
        const issue = contextRecoveryIssue(payload);
        if (issue) {
          setRecovery(issue);
          setProposalTarget(allEquity ? "all_equity" : "unmatt_improved");
          setCreatingTarget(null);
          return;
        }
        const wholeShareMessage = formatWholeShareAmountError(
          payload,
          locale,
          copy.errors.amountTooLow,
        );
        const allEquityDirectiveError =
          payload?.error === "PORTFOLIO_ALL_EQUITY_DIRECTIVE_INVALID" ||
          payload?.error === "PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED" ||
          payload?.error === "PORTFOLIO_ALL_EQUITY_DIRECTIVE_NOT_ALLOWED" ||
          payload?.error === "PORTFOLIO_ALL_EQUITY_IMPORT_MODE_INCOMPATIBLE";
        setCreateError(
          wholeShareMessage ??
          (allEquityDirectiveError
            ? copy.errors.allEquityFailed
            :
          (payload?.error === "PORTFOLIO_LIMIT_REACHED" ||
          payload?.error === "PORTFOLIO_PREMIUM_REQUIRED"
            ? copy.errors.portfolioLimitReached
            : payload?.error === "PORTFOLIO_EXECUTABLE_UNIVERSE_TOO_SMALL"
              ? copy.errors.executableUniverseTooSmall
            : payload?.error === "PORTFOLIO_ENRICHMENT_INCOMPLETE"
              ? mode === "as_imported"
                ? copy.errors.incompleteImportMarketData
                : copy.errors.incompleteMarketData
              : payload?.message ??
                payload?.error ??
                (mode === "as_imported"
                  ? copy.errors.importFailed
                  : copy.errors.createFailed))),
        );
        setCreatingTarget(null);
        return;
      }

      if (typeof window !== "undefined") {
        window.sessionStorage.removeItem(PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY);
        clearPortfolioImportContext();
        clearContextRecovery(recoveryScope);
      }

      const portfolioId =
        typeof payload?.portfolioId === "string" ? payload.portfolioId : "";
      clearProposalPageCache();
      router.push(
        portfolioId
          ? `/portfolio/proposal?portfolioId=${encodeURIComponent(portfolioId)}`
          : "/portfolio/proposal",
      );
    } catch {
      setCreateError(copy.errors.network);
      setCreatingTarget(null);
    }
  }

  if (!data) {
    return (
      <section
        className="rounded-[34px] border p-6 sm:p-8"
        style={cardStyle("glowTeal")}
      >
        <p className="text-sm font-medium text-slate-500">{copy.empty.eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {copy.empty.title}
        </h1>
        <p className={`mt-3 ${UI_CLS.contentTextLarge}`}>
          {copy.empty.body}
        </p>
        <div className="mt-6">
          <Link
            href="/portfolio/import?mode=new"
            className="inline-flex items-center justify-center rounded-2xl border bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            style={{ borderColor: "rgba(7, 18, 36, 0.10)" }}
          >
            {copy.empty.back}
          </Link>
        </div>
      </section>
    );
  }

  if (!baseCurrency) {
    return (
      <section
        className="rounded-[34px] border p-6 sm:p-8"
        style={cardStyle("glowTeal")}
      >
        <p className="text-sm font-medium text-slate-500">{copy.page.eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {copy.page.title}
        </h1>
        <div className="mt-6 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
          {locale === "it"
            ? "Valuta base mancante nella review importata. Torna all'import e seleziona una valuta base valida."
            : "Imported review base currency is missing. Go back to import and select a valid base currency."}
        </div>
        <div className="mt-6">
          <Link
            href="/portfolio/import?mode=new"
            className="inline-flex items-center justify-center rounded-2xl border bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50"
            style={{ borderColor: "rgba(7, 18, 36, 0.10)" }}
          >
            {copy.empty.back}
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <PortfolioLoaderModal
        open={creating}
        phase="computing"
        titleOverride={
          creatingTarget === "as_imported"
            ? copy.loader.importTitle
            : creatingTarget === "all_equity"
              ? copy.loader.allEquityTitle
            : copy.loader.proposalTitle
        }
        subtitleOverride={
          creatingTarget === "as_imported"
            ? copy.loader.importSubtitle
            : creatingTarget === "all_equity"
              ? copy.loader.allEquitySubtitle
            : copy.loader.proposalSubtitle
        }
        onGoDashboard={() => router.push("/dashboard")}
        continueLabel={copy.loader.dashboard}
      />

      <ConfirmModal
        open={allEquityModalOpen}
        eyebrow={copy.page.allEquityModalEyebrow}
        title={copy.page.allEquityModalTitle}
        body={copy.page.allEquityModalBody}
        cancelLabel={copy.page.allEquityCancel}
        confirmLabel={copy.page.allEquityConfirm}
        tone="danger"
        onCancel={() => {
          setAllEquityModalOpen(false);
          setupRef.current?.querySelector<HTMLButtonElement>('[data-testid="import-proposal-continue"]')?.focus();
        }}
        onConfirm={() => {
          setAllEquityModalOpen(false);
          void handleAcceptImport("unmatt_improved", { allEquity: true });
        }}
      />

      {proposalTarget ? (
        <div ref={setupRef} tabIndex={-1} className="scroll-mt-28">
          <ImportProposalSetupStep
            target={proposalTarget}
            input={localContextInput}
            issue={recovery}
            busy={creating}
            onChange={changeProposalContext}
            onBack={backToReview}
            onContinue={continueProposalSetup}
            onQuestionnaire={openRiskQuestionnaire}
          />
        </div>
      ) : (
      <section
        className="rounded-[34px] border p-6 sm:p-8"
        style={cardStyle("glowTeal")}
      >
        <p className="text-sm font-medium text-slate-500">{copy.page.eyebrow}</p>
        <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">
          {copy.page.title}
        </h1>
        <p className={`mt-3 max-w-3xl ${UI_CLS.contentTextLarge}`}>
          {copy.page.intro}
        </p>
        {reviewCreatedAt ? (
          <p className="mt-3 text-sm text-slate-500">
            {copy.page.updatedAt} {reviewCreatedAt}
          </p>
        ) : null}

        <div className="mt-8 space-y-5">
          <div
            className="rounded-3xl border px-5 py-4"
            style={panelStyle("subtle")}
          >
            <p className={UI_CLS.cardEyebrow}>
              {copy.page.initialJudgment}
            </p>
            <p className="mt-2 text-[15px] font-semibold leading-6 text-[var(--brand-text)]">
              {headline}
            </p>
          </div>

          <div className="grid gap-3 xl:grid-cols-3">
              {reviewSignals.map((signal) => {
                const tone = severityTone(signal.tone, copy.severity);
                return (
                  <div
                    key={signal.title}
                    className="relative rounded-3xl border border-slate-200 bg-white px-5 py-5"
                  >
                    <span
                      className={`inline-flex min-h-[34px] shrink-0 items-center whitespace-nowrap rounded-full px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] sm:absolute sm:right-5 sm:top-5 ${tone.chip}`}
                    >
                      {tone.label}
                    </span>

                    <p className={`mt-3 sm:mt-0 sm:pr-[116px] ${UI_CLS.cardEyebrow}`}>
                      {signal.title}
                    </p>
                    <p className="mt-3 text-3xl font-extrabold tracking-tight text-slate-950 sm:pr-[116px]">
                      {signal.value}
                    </p>

                    <div className="mt-5 flex items-start gap-2 text-sm leading-6 text-slate-600">
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${tone.dot}`} />
                      <p className="min-w-0">{signal.note}</p>
                    </div>
                  </div>
                );
              })}
          </div>

          <div
            className="rounded-3xl border p-5"
            style={panelStyle("subtle")}
          >
            <p className={UI_CLS.cardEyebrow}>
              {copy.page.importedPortfolio}
            </p>

            <div className="mt-4 flex flex-wrap items-start gap-3">
              <span
                className={`inline-flex items-center rounded-full px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${readingTone}`}
              >
                {readingLabel}
              </span>
              <p className="max-w-2xl text-sm leading-6 text-slate-600">
                {readingNote}
              </p>
            </div>

            <div className="mt-4 grid gap-3 md:grid-cols-3">
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <p className={UI_CLS.cardEyebrow}>
                  {copy.page.baseCurrency}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {baseCurrency}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <p className={UI_CLS.cardEyebrow}>
                  {copy.page.readPositions}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {importedCount}
                </p>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <p className={UI_CLS.cardEyebrow}>
                  {copy.page.importedTotal}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {formatMoney(totalImported, baseCurrency, locale)}
                </p>
              </div>
            </div>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5">
            <p className={UI_CLS.cardEyebrow}>
              {copy.page.initialReading}
            </p>
            <p className={`mt-3 ${UI_CLS.contentText}`}>
              {summary}
            </p>
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5">
            <p className={UI_CLS.cardEyebrow}>
              {copy.page.operationalSummary}
            </p>
            <p className="mt-3 max-w-3xl text-[13.5px] leading-6 text-slate-600">
              {copy.page.operationalIntro}
            </p>
            <div className="mt-4 grid gap-3 xl:grid-cols-3">
              {operationalSummary.map((item) => {
                const tone = operationalTone(item.tone);
                return (
                  <div
                    key={item.title}
                    className="rounded-[24px] border px-5 py-5"
                    style={{
                      borderColor: tone.border,
                      background: tone.background,
                    }}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`inline-block h-2.5 w-2.5 rounded-full ${tone.accent}`}
                      />
                      <p
                        className={`text-xs font-semibold uppercase tracking-[0.18em] ${tone.label}`}
                      >
                        {item.title}
                      </p>
                    </div>
                    <p className="mt-4 text-[13.5px] leading-6 text-slate-100">
                      {item.text}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="grid gap-5 xl:grid-cols-2">
            <div className="rounded-3xl border border-slate-200 bg-white p-5">
              <p className={UI_CLS.cardEyebrow}>
                {copy.page.strengths}
              </p>

              {strengths.length ? (
                <ul className={`mt-3 space-y-3 ${UI_CLS.contentText}`}>
                  {strengths.slice(0, 3).map((item) => (
                    <li key={item} className="flex gap-3">
                      <span className="mt-[0.95rem] h-2.5 w-2.5 shrink-0 rounded-full bg-teal-500" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {copy.defaults.strengthsFallback}
                </p>
              )}
            </div>

            <div className="rounded-3xl border border-slate-200 bg-white p-5">
              <p className={UI_CLS.cardEyebrow}>
                {copy.page.weaknesses}
              </p>

              {weaknesses.length ? (
                <ul className={`mt-3 space-y-3 ${UI_CLS.contentText}`}>
                  {weaknesses.slice(0, 4).map((item) => (
                    <li key={item} className="flex gap-3">
                      <span className="mt-[0.95rem] h-2.5 w-2.5 shrink-0 rounded-full bg-orange-500" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {copy.defaults.weaknessesFallback}
                </p>
              )}
            </div>
          </div>

          {importedHoldings.length ? (
            <div className="rounded-3xl border border-slate-200 bg-white p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className={UI_CLS.cardEyebrow}>
                    {copy.page.importedPositions}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {copy.page.importedPositionsIntro}
                  </p>
                </div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {importedHoldings.length} {copy.page.readPositions.toLowerCase()}
                </p>
              </div>

              <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200">
                <div className="hidden grid-cols-[minmax(160px,1.1fr)_minmax(220px,2fr)_minmax(120px,0.8fr)_minmax(90px,0.5fr)_minmax(120px,0.7fr)] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:grid">
                  <span>ISIN</span>
                  <span>{copy.verification.instrument}</span>
                  <span>{copy.page.importedTotal}</span>
                  <span>{copy.page.weight}</span>
                  <span>{copy.verification.status}</span>
                </div>

                <div className="divide-y divide-slate-200">
                  {importedHoldings.map((holding, index) => {
                    const tone = verificationTone(holding.raw, copy);
                    const isExcluded = isExcludedHolding(holding.raw);
                    const isFileOnly =
                      holding.verification?.providerStatus === "file_only" ||
                      holding.classificationSource === "file_fallback";

                    return (
                      <div
                        key={`${holding.isin ?? holding.label}-${index}`}
                        className="grid gap-3 px-4 py-3 text-sm lg:grid-cols-[minmax(160px,1.1fr)_minmax(220px,2fr)_minmax(120px,0.8fr)_minmax(90px,0.5fr)_minmax(120px,0.7fr)] lg:items-center"
                      >
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:hidden">
                            ISIN
                          </p>
                          <p className="font-semibold text-slate-900">
                            {holding.isin ?? "—"}
                          </p>
                        </div>

                        <div className="min-w-0">
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:hidden">
                            {copy.verification.instrument}
                          </p>
                          <p className="truncate font-semibold text-slate-900">
                            {holding.label}
                          </p>
                          {holding.symbol ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {holding.symbol}
                            </p>
                          ) : null}
                          {isFileOnly ? (
                            <p className="mt-0.5 text-xs text-slate-500">
                              {copy.verification.fileSource}
                            </p>
                          ) : null}
                        </div>

                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:hidden">
                            {copy.page.importedTotal}
                          </p>
                          <p className="font-semibold text-slate-900">
                            {formatMoney(holding.amount, baseCurrency, locale)}
                          </p>
                        </div>

                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:hidden">
                            {copy.page.weight}
                          </p>
                          <p className="font-semibold text-slate-900">
                            {formatPct(holding.weight)}
                          </p>
                        </div>

                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 lg:hidden">
                            {copy.verification.status}
                          </p>
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${tone.chip}`}
                          >
                            {tone.label}
                          </span>
                          {isExcluded ? (
                            <p className="mt-1.5 text-xs leading-5 text-slate-500">
                              {copy.verification.excludedReason}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}

          {excludedHoldings.length ? (
            <div className="rounded-3xl border border-amber-200 bg-amber-50 p-5">
              <p className={UI_CLS.cardEyebrow}>
                {copy.page.excludedPositions}
              </p>
              <p className="mt-2 text-sm leading-6 text-amber-900">
                {copy.page.excludedPositionsIntro}
              </p>
              <ul className="mt-3 space-y-2 text-sm text-amber-900">
                {excludedHoldings.map((holding, index) => (
                  <li key={`${holding?.isin ?? holding?.name ?? "excluded"}-${index}`}>
                    <span className="font-semibold">
                      {holding?.name ?? holding?.isin ?? copy.defaults.position}
                    </span>
                    {holding?.isin && holding.isin !== holding.name
                      ? ` · ${holding.isin}`
                      : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div
            className="rounded-3xl border p-5"
            style={panelStyle("subtle")}
          >
            <p className={UI_CLS.cardEyebrow}>
              {copy.page.continueTitle}
            </p>
            <p className="mt-3 text-[13.5px] font-medium leading-6 text-[var(--brand-text)]">
              {nextStepReason ?? proposalIntro}
            </p>
            <p className={`mt-2 ${UI_CLS.contentText}`}>
              {copy.page.continueBody}
            </p>

            {importAmountBelowRecommended ? (
              <div className="mt-4 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold leading-6 text-amber-800">
                {minimumImportAmountNotice}
              </div>
            ) : null}

            <div className="mt-5 grid gap-3 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-200 bg-white p-4">
                <p className="text-[15px] font-bold text-slate-950">
                  {copy.page.importAsIsTitle}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-600">
                  {copy.page.importAsIsBody}
                </p>
                {asImportedWholeShareIssues.length ? (
                  <div className="mt-3 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs font-semibold leading-5 text-amber-800">
                    <p>{copy.page.importAsIsWholeShareBlocked}</p>
                    <ul className="mt-2 space-y-1">
                      {asImportedWholeShareIssues.slice(0, 3).map((holding) => (
                        <li key={holding.isin ?? holding.label}>
                          {copy.page.importAsIsWholeShareMinimum
                            .replace("{instrument}", holding.label)
                            .replace(
                              "{amount}",
                              formatMoney(
                                holding.minimumWholeShareAmount,
                                baseCurrency,
                                locale,
                              ),
                            )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => void handleAcceptImport("as_imported")}
                  disabled={importAsIsDisabled}
                  className="mt-4 inline-flex w-full items-center justify-center rounded-2xl border bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  style={{ borderColor: "rgba(7, 18, 36, 0.10)" }}
                >
                  {copy.page.importAsIs}
                </button>
              </div>

              <div className="rounded-2xl border border-teal-200 bg-teal-50 p-4">
                <p className="text-[15px] font-bold text-slate-950">
                  {copy.page.improveTitle}
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-700">
                  {copy.page.improveBody}
                </p>
                {asImportedWholeShareIssues.length ? (
                  <p className="mt-3 text-xs font-semibold leading-5 text-teal-800">
                    {copy.page.improveWholeShareHint}
                  </p>
                ) : null}
                <button
                  type="button"
                  onClick={() => beginProposalSetup("unmatt_improved")}
                  disabled={creating || importAmountBelowRecommended}
                  className="mt-4 inline-flex w-full items-center justify-center rounded-2xl px-5 py-3 text-sm font-semibold text-white transition disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  style={primaryBtnStyle()}
                >
                  {copy.page.improve}
                </button>
                <div className="mt-4 border-t border-teal-200 pt-4">
                  <p className="text-sm font-bold text-slate-950">
                    {copy.page.allEquityTitle}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {copy.page.allEquityBody}
                  </p>
                  <button
                    type="button"
                    onClick={() => beginProposalSetup("all_equity")}
                    disabled={creating || importAmountBelowRecommended}
                    className="mt-4 inline-flex w-full cursor-pointer items-center justify-center rounded-2xl border border-rose-300 bg-[rgba(248,113,113,.16)] px-5 py-3 text-sm font-semibold text-rose-700 transition hover:bg-[rgba(248,113,113,.24)] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                  >
                    {copy.page.allEquityAction}
                  </button>
                </div>
              </div>
            </div>

          </div>
        </div>

        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => router.back()}
            disabled={creating}
            className="inline-flex items-center justify-center rounded-2xl border bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
            style={{ borderColor: "rgba(7, 18, 36, 0.10)" }}
          >
            {copy.page.back}
          </button>
        </div>
      </section>
      )}

      {createError ? (
          <div ref={errorRef} tabIndex={-1} role="alert" className="mt-6 scroll-mt-28 rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {createError}
          </div>
        ) : null}
    </>
  );
}
