"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import PortfolioReplacementHistoryNotice from "@/components/portfolio/PortfolioReplacementHistoryNotice";
import UnmattStructuredPrintReport from "@/components/portfolio/UnmattStructuredPrintReport";
import { validateReportHoldingWeights } from "@/lib/portfolio/client-report-integrity";
import {
  PROPOSAL_CLS,
  primaryBtnStyle,
  UI_CLS,
} from "@/lib/brand";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import {
  aiArtifactStatusFromRemote,
  type AiArtifact,
  type RemoteAiArtifactAvailability,
  type RemoteAiArtifactStatus,
} from "@/lib/portfolio/ai-artifacts";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { formatWholeShareAmountError } from "@/lib/portfolio/whole-share-error";
import PortfolioContextRecovery from "@/components/portfolio/PortfolioContextRecovery";
import { contextRecoveryIssue, readContextRecovery, type ContextRecoveryIssue } from "@/lib/portfolio/context-recovery";

type RebalanceSuggestPayload = {
  traceId?: string;
  applyToken?: string | null;
  asOf?: string;
  mode?: "rebalance" | "adapt" | "constrained_alternative";
  aiSnapshot?: RemoteAiArtifactStatus | null;
  sourcePortfolio?: {
    portfolioId?: string;
    portfolioUpdatedAt?: string | null;
  };
  currentPortfolio?: {
    baseCurrency?: string;
    totalAmount?: number;
    holdings?: Array<{
      isin?: string;
      name?: string;
      symbol?: string | null;
      weight?: number;
      amountBase?: number | null;
    }>;
  };
  diagnostics?: {
    summary?: string;
    weaknesses?: string[];
    mode?:
      | "no_action"
      | "maintenance"
      | "review"
      | "constrained_alternative";
    noAction?: boolean;
    locale?: "it" | "en";
    portfolioAgeDays?: number;
    executionBlocked?: boolean;
    informationalOnly?: boolean;
    originalExecutionBlocked?: boolean;
    structuredProductsGuard?: {
      active?: boolean;
      structuredHoldings?: number;
      reason?: string | null;
      incompleteHoldings?: Array<{
        isin?: string | null;
        missingFields?: string[];
      }>;
    };
    scenarioContext?: {
      riskProfile?: string | null;
      objective?: string | null;
      horizon?: string | null;
      incomeNeed?: string | null;
      esgPreferences?: string | null;
      externalWealthConsidered?: boolean;
    };
  };
  proposal?: {
    summary_en?: string;
    strategy_en?: string;
    warnings?: string[];
    asset_allocation?: {
      equities?: number;
      bonds?: number;
      commodities?: number;
      cash?: number;
      structured_products?: number;
      real_estate?: number;
      multi_asset?: number;
      other?: number;
    };
    holdings?: Array<{
      isin?: string;
      name?: string;
      symbol?: string | null;
      weight?: number;
      amountBase?: number | null;
      assetClass?: string | null;
      constraint?:
        | "frozen_missing_contract_data"
        | "frozen_insufficient_classification"
        | "modifiable_existing"
        | "modifiable_candidate";
      missingFields?: string[];
    }>;
    constraints?: {
      informational_only?: boolean;
      frozen_weight_pct?: number;
      modifiable_weight_pct?: number;
      profile_alignment?: string;
      turnover?: {
        one_way_pct?: number;
        estimated_amount_base?: number;
        methodology?: string;
        costs_taxes_and_market_movement_included?: boolean;
      };
      classified_equity_weight_pct?: number;
      structured_products_weight_pct?: number;
      structured_products_economic_sensitivity?: string;
      residual_limit_breaches?: Array<{
        limit?: string;
        required?: number;
        resulting?: number;
        identifier?: string;
      }>;
      frozen_holdings?: Array<{
        isin?: string;
        name?: string;
        weight?: number;
        missing_fields?: string[];
        reason?: string;
      }>;
    };
  } | null;
};

type RebalanceArtifactValue = RebalanceSuggestPayload;

type AiSnapshotsStatusPayload = {
  availability?: {
    rebalance?: RemoteAiArtifactAvailability | null;
  } | null;
  artifacts?: {
    rebalance?: RemoteAiArtifactStatus | null;
  } | null;
};

function localeTag(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function normalizeCurrencyCode(value: unknown) {
  const currency = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function fmtMoney(value: number | undefined, ccy: string, locale: UiLocale) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  try {
    return new Intl.NumberFormat(localeTag(locale), {
      style: "currency",
      currency: ccy,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${ccy}`;
  }
}

function fmtPercent(value: unknown, locale: UiLocale) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return `${value.toLocaleString(localeTag(locale), {
    maximumFractionDigits: 2,
  })}%`;
}

function fmtSignedMoney(value: number, ccy: string, locale: UiLocale) {
  const prefix = value > 0 ? "+" : value < 0 ? "−" : "";
  return `${prefix}${fmtMoney(Math.abs(value), ccy, locale)}`;
}

function fmtScenarioHorizon(value: unknown, locale: UiLocale) {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  const labels: Record<string, { it: string; en: string }> = {
    gt_7y: {
      it: "Oltre 7 anni — valore impostato in Unmatt, da confermare",
      en: "More than 7 years — value set in Unmatt, to be confirmed",
    },
    "3_7y": { it: "Da 3 a 7 anni — da confermare", en: "3 to 7 years — to be confirmed" },
    "1_3y": { it: "Da 1 a 3 anni — da confermare", en: "1 to 3 years — to be confirmed" },
    lt_1y: { it: "Meno di 1 anno — da confermare", en: "Less than 1 year — to be confirmed" },
  };
  return labels[normalized]?.[locale] ?? value ?? (locale === "it" ? "Da confermare" : "To be confirmed");
}

export default function RebalanceClient({
  portfolioId = null,
  recentConfirmed = false,
}: {
  portfolioId?: string | null;
  recentConfirmed?: boolean;
}) {
  const { copy: uiCopy, locale } = useUiLocale();
  const copy = uiCopy.portfolioRebalance;
  const router = useRouter();
  const portfolioBody = useMemo(() => (portfolioId ? { portfolioId } : {}), [portfolioId]);
  const portfolioQuery = portfolioId
    ? `?portfolioId=${encodeURIComponent(portfolioId)}`
    : "";
  const proposalHref = portfolioId
    ? `/portfolio/proposal${portfolioQuery}`
    : "/portfolio/proposal";
  const [status, setStatus] = useState<
    | "checking"
    | "awaiting_confirmation"
    | "loading_saved"
    | "loading"
    | "ready"
    | "error"
  >("checking");
  const recoveryScope = `rebalance:${portfolioId ?? "default"}`;
  const [recovery, setRecovery] = useState<ContextRecoveryIssue | null>(null);
  const [recommendedAt, setRecommendedAt] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<RebalanceSuggestPayload | null>(null);
  const [applying, setApplying] = useState(false);
  const [generatingAlternative, setGeneratingAlternative] = useState(false);
  const [artifact, setArtifact] =
    useState<AiArtifact<RebalanceArtifactValue> | null>(null);

  const loadSuggestion = useCallback(async () => {
    if (!portfolioId) { setStatus("error"); setError(copy.errors.suggestFailed); return; }
    setStatus("loading");
    setError(null);
    setRecovery(null);
    try {
      const r = await fetch("/api/bff/portfolio/rebalance/suggest", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(portfolioBody),
      });
      const payload = await r.json().catch(() => null);
      if (!r.ok) {
        const issue = contextRecoveryIssue(payload);
        if (issue) { setRecovery(issue); setData(null); setStatus("error"); return; }
        setStatus("error");
        setError(
          formatWholeShareAmountError(
            payload,
            locale,
            copy.errors.amountTooLow,
          ) ??
            payload?.message ??
            payload?.error ??
            copy.errors.suggestFailed,
        );
        return;
      }
      const nextData = payload ?? null;
      setData(nextData);
      if (nextData) {
        const remoteStatus = aiArtifactStatusFromRemote<RebalanceArtifactValue>(
          "rebalance",
          nextData.aiSnapshot,
        );
        if (remoteStatus?.artifact) {
          setArtifact({ ...remoteStatus.artifact, value: nextData });
        } else {
          setArtifact(null);
        }
      }
      setStatus("ready");
    } catch {
      setStatus("error");
      setError(copy.errors.network);
    }
  }, [
    copy.errors.amountTooLow,
    copy.errors.network,
    copy.errors.suggestFailed,
    locale,
    portfolioBody,
    portfolioId,
  ]);

  const loadConstrainedAlternative = useCallback(async () => {
    if (generatingAlternative) return;
    setGeneratingAlternative(true);
    setError(null);
    try {
      const response = await fetch(
        "/api/bff/portfolio/rebalance/constrained-alternative",
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(portfolioBody),
        },
      );
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const issue = contextRecoveryIssue(payload);
        if (issue) { setRecovery(issue); setData(null); setStatus("error"); return; }
        setError(
          payload?.message ??
            payload?.error ??
            (locale === "it"
              ? "Non è stato possibile generare la proposta alternativa."
              : "The alternative proposal could not be generated."),
        );
        return;
      }
      setData(payload ?? null);
      setArtifact(null);
    } catch {
      setError(copy.errors.network);
    } finally {
      setGeneratingAlternative(false);
    }
  }, [
    copy.errors.network,
    generatingAlternative,
    locale,
    portfolioBody,
  ]);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      if (!portfolioId) {
        const response = await fetch("/api/bff/portfolio", { cache: "no-store" }).catch(() => null);
        const selected = await response?.json().catch(() => null);
        if (cancelled) return;
        const id = selected?.portfolioId;
        if (!response?.ok || typeof id !== "string" || !/^[0-9a-fA-F]{24}$/.test(id)) {
          setStatus("error"); setError(copy.errors.suggestFailed); return;
        }
        const url = new URL(window.location.href);
        url.searchParams.set("portfolioId", id);
        router.replace(`${url.pathname}${url.search}`);
        return;
      }
      const pending = readContextRecovery(recoveryScope);
      if (pending) { setRecovery(pending.issue); setStatus("error"); return; }
      const statusRes = await fetch(`/api/bff/portfolio/ai-snapshots/status${portfolioQuery}`, {
        cache: "no-store",
      }).catch(() => null);
      const statusPayload = statusRes?.ok
        ? ((await statusRes.json().catch(() => null)) as
            | AiSnapshotsStatusPayload
            | null)
        : null;
      if (cancelled) return;
      if (!statusPayload) {
        setStatus("error");
        setError(copy.errors.network);
        return;
      }
      const hasFreshRebalance =
        statusPayload?.artifacts?.rebalance?.isFresh === true;
      if (!hasFreshRebalance) {
        const rebalanceAvailability =
          statusPayload?.availability?.rebalance ?? null;
        if (
          !recentConfirmed &&
          rebalanceAvailability?.isRecommended === false
        ) {
          setRecommendedAt(
            typeof rebalanceAvailability.recommendedAt === "string"
              ? rebalanceAvailability.recommendedAt
              : null,
          );
          setStatus("awaiting_confirmation");
          return;
        }
        void loadSuggestion();
        return;
      }

      setStatus("loading_saved");
      const suggestionRes = await fetch("/api/bff/portfolio/rebalance/resume", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(portfolioBody),
      }).catch(() => null);
      const rawSuggestion = await suggestionRes?.json().catch(() => null);
      if (cancelled) return;
      if (!suggestionRes?.ok || !rawSuggestion) {
        setStatus("error");
        const issue = contextRecoveryIssue(rawSuggestion);
        if (issue) setRecovery(issue);
        else setError(rawSuggestion?.message ?? rawSuggestion?.error ?? copy.errors.network);
        return;
      }
      const suggestionPayload = rawSuggestion as RebalanceSuggestPayload;

      setData(suggestionPayload);
      const remoteStatus = aiArtifactStatusFromRemote<RebalanceArtifactValue>(
        "rebalance",
        suggestionPayload.aiSnapshot,
      );
      if (remoteStatus?.artifact) {
        setArtifact({ ...remoteStatus.artifact, value: suggestionPayload });
      }
      setStatus("ready");
    })();

    return () => {
      cancelled = true;
    };
  }, [
    copy.errors.network,
    loadSuggestion,
    locale,
    portfolioBody,
    portfolioQuery,
    recentConfirmed,
    recoveryScope,
    portfolioId,
    router,
    copy.errors.suggestFailed,
  ]);

  const baseCurrency = normalizeCurrencyCode(data?.currentPortfolio?.baseCurrency);
  const totalAmount = data?.currentPortfolio?.totalAmount;
  const holdingsCount = data?.currentPortfolio?.holdings?.length ?? 0;
  const reportWeightValidation = useMemo(
    () =>
      validateReportHoldingWeights(
        data?.currentPortfolio?.holdings ?? [],
        totalAmount,
      ),
    [data?.currentPortfolio?.holdings, totalAmount],
  );
  const executionBlocked = data?.diagnostics?.executionBlocked === true;
  const isConstrainedAlternative =
    data?.diagnostics?.mode === "constrained_alternative" ||
    data?.mode === "constrained_alternative";
  const structuredGuardRows = (
    data?.diagnostics?.structuredProductsGuard?.incompleteHoldings ?? []
  ).map((holding) => ({
    identifier: holding.isin ?? "—",
    missing_contract_terms: holding.missingFields ?? [],
  }));
  const printAllocation = data?.proposal?.asset_allocation
    ? Object.fromEntries(
        Object.entries(data.proposal.asset_allocation).map(([key, value]) => [
          key,
          fmtPercent(value, locale),
        ]),
      )
    : null;
  const baseSummary =
    data?.diagnostics?.summary ??
    copy.defaults.summary;
  const weaknesses = useMemo(
    () =>
      Array.isArray(data?.diagnostics?.weaknesses)
        ? data?.diagnostics?.weaknesses
        : [],
    [data?.diagnostics?.weaknesses],
  );
  const proposalWarnings = useMemo(
    () =>
      Array.isArray(data?.proposal?.warnings)
        ? data.proposal.warnings
            .filter((warning): warning is string => typeof warning === "string")
            .map((warning) => warning.replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .slice(0, 4)
        : [],
    [data?.proposal?.warnings],
  );
  const diagnosticsMode =
    data?.diagnostics?.mode === "no_action"
      ? "no_action"
      : data?.diagnostics?.mode === "maintenance"
        ? "maintenance"
        : "review";
  const noActionMode =
    diagnosticsMode === "no_action" || data?.diagnostics?.noAction === true;
  const summary = executionBlocked
    ? locale === "it"
      ? "La verifica automatica è stata interrotta perché mancano dati contrattuali essenziali sui certificati. Lo stato attuale non viene giudicato adeguato né inadeguato e nessuna modifica viene proposta."
      : "The automated review stopped because essential contractual data for the certificates is missing. The current portfolio is not judged suitable or unsuitable, and no change is proposed."
    : noActionMode
      ? locale === "it"
        ? "Portafoglio già allineato con profilo e contesto attuale. In questa fase non è necessario un ribilanciamento strutturale."
        : copy.noAction.summary
      : baseSummary;
  const monitorTitle =
    isConstrainedAlternative
      ? locale === "it"
        ? "Vincoli e distanza residua"
        : "Constraints and residual gap"
      : executionBlocked
      ? locale === "it"
        ? "Dati da completare prima di operare"
        : "Data required before any action"
      : weaknesses.length > 0
      ? copy.page.monitorTitle
      : noActionMode
        ? copy.noAction.title
        : diagnosticsMode === "maintenance"
          ? copy.page.maintenanceTitle
          : copy.page.monitorTitle;
  const isPreparing = status === "loading";
  const isLoadingSaved = status === "loading_saved";
  const holdingsComparison = useMemo(() => {
    const rows = new Map<
      string,
      {
        instrument?: string;
        isin?: string;
        ticker?: string | null;
        currentWeight?: number;
        proposedWeight?: number;
        currentAmount?: number;
        proposedAmount?: number;
      }
    >();

    for (const holding of data?.currentPortfolio?.holdings ?? []) {
      const key =
        holding.isin?.trim().toUpperCase() ||
        holding.symbol?.trim().toUpperCase() ||
        holding.name?.trim().toLowerCase();
      if (!key) continue;
      rows.set(key, {
        instrument: holding.name,
        isin: holding.isin,
        ticker: holding.symbol,
        currentWeight: holding.weight,
        currentAmount: holding.amountBase ?? undefined,
      });
    }

    for (const holding of data?.proposal?.holdings ?? []) {
      const key =
        holding.isin?.trim().toUpperCase() ||
        holding.symbol?.trim().toUpperCase() ||
        holding.name?.trim().toLowerCase();
      if (!key) continue;
      const current = rows.get(key);
      rows.set(key, {
        instrument: holding.name ?? current?.instrument,
        isin: holding.isin ?? current?.isin,
        ticker: current?.ticker ?? holding.symbol,
        currentWeight: current?.currentWeight,
        proposedWeight: holding.weight,
        currentAmount: current?.currentAmount,
        proposedAmount: holding.amountBase ?? undefined,
      });
    }

    return Array.from(rows.values()).map((holding) => {
      const currentWeight =
        isConstrainedAlternative && typeof holding.currentWeight !== "number"
          ? 0
          : holding.currentWeight;
      const proposedWeight =
        isConstrainedAlternative && typeof holding.proposedWeight !== "number"
          ? 0
          : holding.proposedWeight;
      const currentAmount =
        holding.currentAmount ??
        (typeof currentWeight === "number" && typeof totalAmount === "number"
          ? (totalAmount * currentWeight) / 100
          : undefined);
      const proposedAmount =
        holding.proposedAmount ??
        (typeof proposedWeight === "number" && typeof totalAmount === "number"
          ? (totalAmount * proposedWeight) / 100
          : undefined);
      const internalCash = holding.isin?.startsWith("CASH-") === true;
      return {
        instrument: holding.instrument,
        identifier: internalCash
          ? locale === "it"
            ? "Liquidità"
            : "Cash"
          : [holding.isin, holding.ticker].filter(Boolean).join(" / "),
        current_weight: fmtPercent(currentWeight, locale),
        proposed_weight: fmtPercent(proposedWeight, locale),
        change:
          typeof currentWeight === "number" && typeof proposedWeight === "number"
            ? `${proposedWeight - currentWeight > 0 ? "+" : ""}${fmtPercent(
                proposedWeight - currentWeight,
                locale,
              )}`
            : "—",
        ...(isConstrainedAlternative &&
        baseCurrency &&
        typeof currentAmount === "number" &&
        typeof proposedAmount === "number"
          ? {
              amount_change: fmtSignedMoney(
                proposedAmount - currentAmount,
                baseCurrency,
                locale,
              ),
            }
          : {}),
      };
    });
  }, [
    baseCurrency,
    data?.currentPortfolio?.holdings,
    data?.proposal?.holdings,
    isConstrainedAlternative,
    locale,
    totalAmount,
  ]);

  async function handleApply() {
    if (!data?.applyToken || applying) return;

    setApplying(true);
    try {
      const r = await fetch("/api/bff/portfolio/rebalance/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...portfolioBody, applyToken: data.applyToken }),
      });
      const payload = await r.json().catch(() => null);
      if (!r.ok) {
        setApplying(false);
        const issue = contextRecoveryIssue(payload);
        if (issue) { setRecovery(issue); setData(null); setStatus("error"); return; }
        setError(
          formatWholeShareAmountError(
            payload,
            locale,
            copy.errors.amountTooLow,
          ) ??
            payload?.message ??
            payload?.error ??
            copy.errors.applyFailed,
        );
        return;
      }
      clearProposalPageCache();
      router.push(proposalHref);
    } catch {
      setApplying(false);
      setError(copy.errors.network);
    }
  }

  return (
    <div className="min-h-screen">
      <PortfolioLoaderModal
        open={isPreparing}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={copy.loader.suggestTitle}
        subtitleOverride={copy.loader.suggestSubtitle}
        continueLabel={copy.loader.backToProposal}
      />

      <PortfolioLoaderModal
        open={applying}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={copy.loader.applyTitle}
        subtitleOverride={copy.loader.applySubtitle}
        continueLabel={copy.loader.backToProposal}
      />

      <PortfolioLoaderModal
        open={generatingAlternative}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={
          locale === "it"
            ? "Preparazione della proposta alternativa"
            : "Preparing the alternative proposal"
        }
        subtitleOverride={
          locale === "it"
            ? "Manteniamo invariati gli strumenti non analizzabili e lavoriamo sulla parte modificabile del portafoglio."
            : "We are keeping non-assessable instruments unchanged and working on the modifiable portfolio sleeve."
        }
        continueLabel={copy.loader.backToProposal}
      />

      {status === "ready" &&
      data &&
      baseCurrency &&
      reportWeightValidation.valid ? (
        <UnmattStructuredPrintReport
          locale={locale}
          eyebrow={
            locale === "it"
              ? isConstrainedAlternative
                ? "Scenario alternativo vincolato"
                : executionBlocked
                ? "Valutazione prudenziale da condividere"
                : "Proposta di ribilanciamento da condividere"
              : isConstrainedAlternative
                ? "Constrained alternative proposal to share"
                : executionBlocked
                ? "Prudential assessment to share"
                : "Rebalancing proposal to share"
          }
          title={
            locale === "it"
              ? isConstrainedAlternative
                ? "Scenario sulla componente modificabile — ipotesi da discutere"
                : executionBlocked
                ? "Valutazione di riallocazione sospesa"
                : "Proposta completa di ribilanciamento"
              : isConstrainedAlternative
                ? "Alternative proposal for the modifiable sleeve"
                : executionBlocked
                ? "Suspended reallocation assessment"
                : "Complete rebalancing proposal"
          }
          description={
            locale === "it"
              ? isConstrainedAlternative
                ? "Ipotesi esclusivamente illustrativa e non operativa, costruita sulla componente classificata e considerata modificabile in questa run."
                : executionBlocked
                ? "Valutazione sospesa: prima di formulare operazioni sui certificati servono payoff, barriere, emittente, scadenza e condizioni di uscita verificati."
                : "Documento strutturato con diagnosi iniziale, punti da monitorare, direzione proposta, nuova allocazione e strumenti."
              : isConstrainedAlternative
                ? "Informational scenario that leaves products with incomplete contractual data unchanged and rebalances only the modifiable sleeve."
                : executionBlocked
                ? "Assessment suspended: verified payoff, barriers, issuer, maturity and exit terms are required before proposing trades involving certificates."
                : "A structured document covering the initial diagnosis, monitoring points, proposed direction, target allocation and instruments."
          }
          documentId={portfolioId}
          updatedAt={data.asOf ?? artifact?.createdAt}
          metrics={[
            { label: copy.page.baseCurrency, value: baseCurrency },
            { label: copy.page.total, value: fmtMoney(totalAmount, baseCurrency, locale) },
            {
              label:
                isConstrainedAlternative && locale === "it"
                  ? "Posizioni attuali / proposte"
                  : copy.page.positions,
              value: isConstrainedAlternative
                ? `${holdingsCount} / ${data.proposal?.holdings?.length ?? "—"}`
                : holdingsCount,
            },
          ]}
          sections={[
            {
              title:
                locale === "it" ? "Stato operativo" : "Execution status",
              value: isConstrainedAlternative
                ? {
                    informational_only: true,
                    summary:
                      locale === "it"
                        ? "Scenario non eseguibile automaticamente e subordinato alla verifica dei dati, dei costi e dell'adeguatezza complessiva."
                        : "Scenario not automatically executable and subject to verification of data, costs and overall suitability.",
                    frozen_weight:
                      fmtPercent(
                        data.proposal?.constraints?.frozen_weight_pct,
                        locale,
                      ),
                    modifiable_weight:
                      fmtPercent(
                        data.proposal?.constraints?.modifiable_weight_pct,
                        locale,
                      ),
                    profile_alignment:
                      data.proposal?.constraints?.profile_alignment,
                    source_portfolio_id:
                      data.sourcePortfolio?.portfolioId ?? portfolioId,
                  }
                : executionBlocked
                  ? {
                    execution_blocked: true,
                    summary:
                      locale === "it"
                        ? "Nessuna proposta di riallocazione è stata formulata e non è presente una lista di operazioni applicabili."
                        : "No reallocation proposal has been formulated and no executable trade list is provided.",
                    instruments: structuredGuardRows,
                  }
                  : null,
            },
            {
              title: copy.page.initialReading,
              value: {
                summary,
                mode: isConstrainedAlternative
                  ? "constrained_alternative"
                  : executionBlocked
                    ? "assessment_suspended_insufficient_data"
                    : diagnosticsMode,
              },
            },
            {
              title: monitorTitle,
              value: isConstrainedAlternative
                ? {
                    frozen_holdings:
                      data.proposal?.constraints?.frozen_holdings?.map(
                        (holding) => ({
                          instrument: holding.name,
                          identifier: holding.isin,
                          weight: fmtPercent(holding.weight, locale),
                          missing_fields: holding.missing_fields,
                          reason: holding.reason,
                        }),
                      ) ?? [],
                    residual_limit_breaches:
                      data.proposal?.constraints?.residual_limit_breaches?.map(
                        (breach) => ({
                          limit: breach.limit,
                          identifier: breach.identifier,
                          required: fmtPercent(breach.required, locale),
                          resulting: fmtPercent(breach.resulting, locale),
                        }),
                      ) ?? [],
                    note:
                      locale === "it"
                        ? "La proposta modifica soltanto la componente validata. L’allineamento complessivo al profilo non è misurabile finché le esposizioni congelate restano incomplete."
                        : "The scenario changes only the validated sleeve. Overall profile alignment cannot be measured while frozen exposures remain incomplete.",
                  }
                : executionBlocked
                  ? locale === "it"
                  ? "Acquisire per ciascun certificato emittente, scadenza, payoff, barriere e condizioni di uscita; completare inoltre la classificazione delle posizioni non validate prima di valutare modifiche."
                  : "Obtain issuer, maturity, payoff, barriers and exit terms for each certificate, and complete classification of unvalidated positions before considering changes."
                  : weaknesses.length > 0
                    ? weaknesses
                    : diagnosticsMode === "maintenance"
                      ? copy.page.maintenanceBody
                      : noActionMode
                        ? copy.noAction.body
                        : copy.page.monitorBody,
            },
            {
              title:
                locale === "it"
                  ? "Parametri utilizzati e perimetro"
                  : "Parameters and scope",
              value: isConstrainedAlternative
                ? {
                    risk_profile:
                      data.diagnostics?.scenarioContext?.riskProfile,
                    objective: data.diagnostics?.scenarioContext?.objective,
                    horizon: fmtScenarioHorizon(
                      data.diagnostics?.scenarioContext?.horizon,
                      locale,
                    ),
                    income_need:
                      data.diagnostics?.scenarioContext?.incomeNeed ??
                      "not_assessed",
                    esg_preferences:
                      data.diagnostics?.scenarioContext?.esgPreferences ??
                      "not_assessed",
                    external_wealth_considered:
                      data.diagnostics?.scenarioContext
                        ?.externalWealthConsidered ?? false,
                    classified_equity_weight: fmtPercent(
                      data.proposal?.constraints
                        ?.classified_equity_weight_pct,
                      locale,
                    ),
                    structured_products_weight: fmtPercent(
                      data.proposal?.constraints
                        ?.structured_products_weight_pct,
                      locale,
                    ),
                    structured_products_economic_sensitivity:
                      data.proposal?.constraints
                        ?.structured_products_economic_sensitivity,
                  }
                : null,
            },
            {
              title:
                locale === "it"
                  ? "Impatto della riallocazione"
                  : "Reallocation impact",
              value: isConstrainedAlternative
                ? {
                    one_way_turnover: fmtPercent(
                      data.proposal?.constraints?.turnover?.one_way_pct,
                      locale,
                    ),
                    estimated_amount: fmtMoney(
                      data.proposal?.constraints?.turnover
                        ?.estimated_amount_base,
                      baseCurrency,
                      locale,
                    ),
                    costs_taxes_spreads_and_market_movements:
                      locale === "it" ? "Non valutati" : "Not assessed",
                    early_exit_terms:
                      locale === "it" ? "Da verificare" : "To be verified",
                  }
                : null,
            },
            {
              title: copy.page.proposedDirection,
              value: executionBlocked
                ? locale === "it"
                  ? "Nessuna direzione operativa formulata: il portafoglio corrente resta invariato in attesa dei dati mancanti."
                  : "No operational direction is provided: the current portfolio remains unchanged pending the missing data."
                : noActionMode
                ? copy.noAction.direction
                : {
                    summary: data.proposal?.summary_en,
                    strategy: data.proposal?.strategy_en,
                  },
            },
            {
              title:
                locale === "it"
                  ? "Allocazione proposta"
                  : "Proposed allocation",
              value: executionBlocked ? null : printAllocation,
            },
            {
              title: locale === "it" ? "Da considerare" : "Things to consider",
              value: !executionBlocked && proposalWarnings.length ? proposalWarnings : null,
            },
            {
              title:
                locale === "it"
                  ? "Confronto tra pesi attuali e proposti"
                  : "Current and proposed weights",
              value:
                !executionBlocked && (data.proposal?.holdings?.length ?? 0) > 0
                  ? holdingsComparison
                  : null,
            },
          ]}
          disclaimer={
            isConstrainedAlternative
              ? locale === "it"
                ? "Scenario alternativo vincolato sulla componente modificabile, esclusivamente illustrativo e non operativo. Non costituisce una raccomandazione personalizzata né un elenco di ordini. Costi, fiscalità, spread, condizioni di uscita e adeguatezza complessiva devono essere verificati prima di qualsiasi decisione."
                : "Constrained alternative scenario for the modifiable sleeve, exclusively illustrative and non-operational. It is not a personalised recommendation or an order list. Costs, taxes, spreads, exit terms and overall suitability must be verified before any decision."
              : executionBlocked
                ? locale === "it"
                ? "Valutazione sospesa e non eseguibile. Non costituisce un ordine, una raccomandazione personalizzata o un'indicazione di vendita dei certificati. Acquisire e verificare la documentazione contrattuale completa prima di qualunque decisione."
                : "Suspended, non-executable assessment. It is not an order, a personalised recommendation or an instruction to sell certificates. Obtain and verify complete contractual documentation before any decision."
                : undefined
          }
        />
      ) : null}

      {!isPreparing ? (
      <main className="print-report-screen w-full max-w-[900px] px-5 py-8 sm:px-8">
        {isLoadingSaved ? (
          <section className={`${PROPOSAL_CLS.cardSoft} px-5 py-5`}>
            <p className={UI_CLS.cardEyebrow}>{copy.loader.savedTitle}</p>
            <p className={`mt-3 ${UI_CLS.contentText}`}>
              {copy.loader.savedSubtitle}
            </p>
          </section>
        ) : null}

        {status === "awaiting_confirmation" ? (
          <section className={`${PROPOSAL_CLS.cardSoft} px-5 py-6`}>
            <p className={UI_CLS.cardEyebrow}>{copy.page.eyebrow}</p>
            <h2 className="mt-4 text-[25px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--brand-text)]">
              {copy.recentPortfolio.title}
            </h2>
            <p className={`mt-4 ${UI_CLS.contentText}`}>
              {copy.recentPortfolio.body.replace(
                "{date}",
                recommendedAt
                  ? new Date(recommendedAt).toLocaleDateString(
                      localeTag(locale),
                    )
                  : "—",
              )}
            </p>
            <div className="mt-6 flex flex-wrap gap-3 border-t border-[var(--brand-line)] pt-5">
              <Link href={proposalHref} className={PROPOSAL_CLS.outlineBtn}>
                {copy.recentPortfolio.back}
              </Link>
              <button
                type="button"
                onClick={() => void loadSuggestion()}
                className="inline-flex min-w-[180px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold text-[#071224] transition"
                style={primaryBtnStyle()}
              >
                {copy.recentPortfolio.continue}
              </button>
            </div>
          </section>
        ) : null}

        {artifact ? (
          <section className="mb-7">
            <div
              className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-full border border-[rgba(0,212,138,.20)] bg-[rgba(0,212,138,.12)] px-3 py-1.5 text-[11px] font-extrabold text-[var(--brand-green)]"
              title={`${copy.cache.tooltip} ${new Date(
                artifact.expiresAt,
              ).toLocaleDateString(localeTag(locale))}`}
            >
              <span className="h-1.5 w-1.5 rounded-full bg-current" />
              <span>{copy.cache.saved}</span>
              <span>
                {new Date(artifact.createdAt).toLocaleDateString(localeTag(locale))}
              </span>
            </div>
          </section>
        ) : null}

        {recovery ? <PortfolioContextRecovery issue={recovery} scope={recoveryScope} portfolioId={portfolioId}
          onRetry={() => void loadSuggestion()} onCancel={() => { setRecovery(null); router.push(proposalHref); }} /> : null}

        {status === "error" && !recovery ? (
          <section className="rounded-[10px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold text-[var(--brand-rose)]">
            {error ?? copy.errors.generic}
          </section>
        ) : null}

        {status === "ready" && data ? !baseCurrency ? (
          <section className="rounded-[10px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold text-[var(--brand-rose)]">
            {locale === "it"
              ? "Valuta base mancante nel portafoglio. Correggi o rigenera il portafoglio prima di ribilanciarlo."
              : "Portfolio base currency is missing. Fix or regenerate the portfolio before rebalancing it."}
          </section>
        ) : (
          <div className="space-y-3">
            <section className={`${PROPOSAL_CLS.cardSoft} px-5 py-5`}>
              <p className={UI_CLS.cardEyebrow}>{copy.page.initialReading}</p>
              <p className={`mt-3 ${UI_CLS.contentText}`}>{summary}</p>
            </section>

            <section className={`${PROPOSAL_CLS.cardSoft} px-5 py-5`}>
              <p className={UI_CLS.cardEyebrow}>{monitorTitle}</p>
              {executionBlocked ? (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {locale === "it"
                    ? "Servono emittente, scadenza, payoff, barriere e condizioni di uscita per i certificati. È possibile generare uno scenario alternativo mantenendo queste posizioni invariate."
                    : "Issuer, maturity, payoff, barriers and exit terms are required for the certificates. An alternative scenario can be generated while leaving those positions unchanged."}
                </p>
              ) : weaknesses.length ? (
                <ul className={`mt-3 space-y-3 ${UI_CLS.contentText}`}>
                  {weaknesses.map((w) => (
                    <li key={w} className="flex gap-3">
                      <span className="mt-[0.55rem] h-2 w-2 shrink-0 rounded-full bg-[var(--brand-orange)]" />
                      <span>{w}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {diagnosticsMode === "maintenance"
                    ? copy.page.maintenanceBody
                    : noActionMode
                      ? copy.noAction.body
                      : copy.page.monitorBody}
                </p>
              )}
            </section>

            <section className="rounded-[14px] border border-[var(--brand-line-strong)] bg-[var(--brand-bg-card)] px-5 py-5">
              <p className={UI_CLS.cardEyebrow}>{copy.page.proposedDirection}</p>
              {executionBlocked ? (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {locale === "it"
                    ? "Nessuna direzione operativa è formulata nella valutazione sospesa."
                    : "No operational direction is provided in the suspended assessment."}
                </p>
              ) : noActionMode ? (
                <p className={`mt-3 ${UI_CLS.contentText}`}>
                  {copy.noAction.direction}
                </p>
              ) : (
                <>
                  {data?.proposal?.summary_en ? (
                    <p className={`mt-3 ${UI_CLS.contentText}`}>
                      {data.proposal.summary_en}
                    </p>
                  ) : null}
                  {data?.proposal?.strategy_en ? (
                    <p className={`mt-3 ${UI_CLS.contentText}`}>
                      {data.proposal.strategy_en}
                    </p>
                  ) : null}
                </>
              )}
            </section>

            {proposalWarnings.length ? (
              <section className="rounded-[14px] border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.08)] px-5 py-5">
                <p className={UI_CLS.cardEyebrow}>
                  {locale === "it" ? "Da considerare" : "Things to consider"}
                </p>
                <ul className={`mt-3 space-y-2 ${UI_CLS.contentText}`}>
                  {proposalWarnings.map((warning) => (
                    <li key={warning} className="flex items-start gap-2">
                      <span
                        aria-hidden
                        className="mt-[0.5rem] h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand-orange)]"
                      />
                      <span>{warning}</span>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            <section className="mt-7 grid overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-line)] sm:grid-cols-3">
              <div className="bg-[var(--brand-bg-card)] px-5 py-4">
                <p className={UI_CLS.cardMetricLabel}>{copy.page.baseCurrency}</p>
                <p className="mt-2 text-[20px] font-extrabold leading-tight text-[var(--brand-text)]">
                  {baseCurrency}
                </p>
              </div>
              <div className="bg-[var(--brand-bg-card)] px-5 py-4">
                <p className={UI_CLS.cardMetricLabel}>{copy.page.positions}</p>
                <p className="mt-2 text-[20px] font-extrabold leading-tight text-[var(--brand-text)]">
                  {holdingsCount}
                </p>
              </div>
              <div className="bg-[var(--brand-bg-card)] px-5 py-4">
                <p className={UI_CLS.cardMetricLabel}>{copy.page.total}</p>
                <p className="mt-2 text-[20px] font-extrabold leading-tight text-[var(--brand-text)]">
                  {fmtMoney(totalAmount, baseCurrency, locale)}
                </p>
              </div>
            </section>
          </div>
        ) : null}

        {error && status === "ready" ? (
          <section className="mt-6 rounded-[10px] border border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold text-[var(--brand-rose)]">
            {error}
          </section>
        ) : null}

        {status !== "awaiting_confirmation" ? (
        <footer className="print-hide mt-7 flex flex-wrap items-center gap-3">
          <Link href={proposalHref} className={PROPOSAL_CLS.outlineBtn}>
            {copy.page.close}
          </Link>
          {status === "ready" && executionBlocked ? (
            <button
              type="button"
              onClick={() => void loadConstrainedAlternative()}
              disabled={generatingAlternative}
              className="inline-flex min-w-[240px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold text-[#071224] transition disabled:cursor-not-allowed disabled:opacity-50"
              style={primaryBtnStyle()}
            >
              {locale === "it"
                ? "Genera proposta alternativa"
                : "Generate alternative proposal"}
            </button>
          ) : null}
          {status === "ready" && !noActionMode && data?.applyToken ? (
            <div className="flex w-full flex-col items-start gap-3">
              <PortfolioReplacementHistoryNotice locale={locale} />
              <button
                type="button"
                onClick={() => void handleApply()}
                disabled={status !== "ready" || applying}
                className="inline-flex min-w-[220px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold text-[#071224] transition disabled:cursor-not-allowed disabled:opacity-50"
                style={primaryBtnStyle()}
              >
                {copy.page.confirmRebalance}
              </button>
            </div>
          ) : null}
          {status === "error" && !recovery ? (
            <button
              type="button"
              onClick={() => void loadSuggestion()}
              disabled={applying}
              className="inline-flex min-w-[180px] items-center justify-center rounded-[8px] px-5 py-2.5 text-[13px] font-extrabold text-[#071224] transition disabled:cursor-not-allowed disabled:opacity-50"
              style={primaryBtnStyle()}
            >
              {copy.page.startAnalysis}
            </button>
          ) : null}
        </footer>
        ) : null}
      </main>
      ) : null}
    </div>
  );
}
