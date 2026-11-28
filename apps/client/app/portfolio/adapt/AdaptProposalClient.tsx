"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, CheckCircle, Plus, X } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import ConfirmModal from "@/components/ConfirmModal";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import PortfolioReplacementHistoryNotice from "@/components/portfolio/PortfolioReplacementHistoryNotice";
import LocalizedMoneyInput from "@/components/forms/LocalizedMoneyInput";
import PreferenceTagInput from "@/components/forms/PreferenceTagInput";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import { PROPOSAL_CLS, UI_CLS, cardStyle, primaryBtnStyle } from "@/lib/brand";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { formatWholeShareAmountError } from "@/lib/portfolio/whole-share-error";
import PortfolioContextRecovery from "@/components/portfolio/PortfolioContextRecovery";
import { contextRecoveryIssue, readContextRecovery, type ContextRecoveryIssue } from "@/lib/portfolio/context-recovery";
import { consumeIdeaSimulationContext } from "@/lib/portfolio/idea-simulation-context";
import {
  getPortfolioPreferenceThemeLabel,
  getPortfolioPreferenceThemeOptions,
  normalizePortfolioPreferenceThemeIds,
} from "@/lib/portfolio/preference-themes";
import type { PortfolioPreferenceThemeId } from "@/lib/portfolio/preference-themes";

type ObjectiveId =
  | "more_prudent"
  | "more_growth"
  | "all_equity"
  | "less_fx"
  | "more_bonds"
  | "less_concentration";

type IsinAction = "add" | "keep" | "exclude";

type IsinConstraintDraft = {
  id: string;
  action: IsinAction;
  isin: string;
  amount: string;
};

type EditableHoldingDraft = {
  id: string;
  isin: string;
  name: string;
  symbol: string;
  amount: string;
  originalAmount: number;
  removed: boolean;
};

type PortfolioAllocation = {
  equities?: number;
  bonds?: number;
  commodities?: number;
  cash?: number;
};

type NormalizedIsinConstraint = {
  action: IsinAction;
  isin: string;
  amount?: number;
  currency?: string;
  name?: string;
};

type AdaptationUsage = {
  isAvailable?: boolean;
  used?: number;
  limit?: number;
  remaining?: number;
  nextAvailableAt?: string | null;
  daysRemaining?: number;
};

type AdaptSuggestPayload = {
  traceId?: string;
  applyToken?: string | null;
  mode?: string;
  adjustmentRequest?: {
    objectives?: ObjectiveId[];
    preferenceTags?: string[];
    note?: string;
    invalidIsinConstraints?: Array<{
      action?: IsinAction;
      isin?: string;
      validFormat?: boolean;
      validCheckDigit?: boolean;
    }>;
    isinConstraints?: Array<{
      action?: IsinAction;
      isin?: string;
      inUniverse?: boolean;
      universeLabel?: string | null;
      universeKind?: string | null;
      amount?: number;
      amountBase?: number;
      currency?: string;
      name?: string;
      symbol?: string;
      providerName?: string;
      providerStatus?: "verified" | string;
      providerCurrency?: string;
      providerExchange?: string | null;
    }>;
  } | null;
  currentPortfolio?: {
    baseCurrency?: string;
    totalAmount?: number;
    holdings?: Array<{
      isin?: string;
      name?: string;
      weight?: number;
      amountBase?: number;
    }>;
  };
  proposedPortfolio?: {
    baseCurrency?: string;
    totalAmount?: number;
    holdings?: Array<{
      isin?: string;
      name?: string;
      weight?: number;
      amountBase?: number;
    }>;
  };
  diagnostics?: {
    summary?: string;
    mode?: string;
    noAction?: boolean;
    reason?: string;
  };
  proposal?: {
    summary_en?: string;
    strategy_en?: string;
    warnings?: string[];
    holdings?: Array<{
      isin?: string;
      name?: string;
      weight?: number;
    }>;
    asset_allocation?: {
      equities?: number;
      bonds?: number;
      commodities?: number;
      cash?: number;
    };
  } | null;
  adaptationUsage?: AdaptationUsage | null;
};

type PortfolioPayload = {
  portfolioId?: string | null;
  portfolioInput?: {
    baseCurrency?: string;
    amount?: number;
    preferenceTags?: string[];
  } | null;
  portfolioResult?: {
    asset_allocation?: PortfolioAllocation;
    holdings?: Array<{
      isin?: string;
      name?: string;
      symbol?: string;
      ticker?: string;
      weight?: number;
      allocation?: number;
      weightPct?: number;
      calc?: {
        targetBase?: number;
        baseCcy?: string;
      };
    }>;
  } | null;
};

type AiSnapshotStatusPayload = {
  availability?: {
    adaptation?: AdaptationUsage | null;
  };
};

const MAX_ISIN_CONSTRAINTS = 5;

const OBJECTIVES: Array<{ id: ObjectiveId; it: string; en: string }> = [
  { id: "more_prudent", it: "Piu prudente", en: "More prudent" },
  { id: "more_growth", it: "Piu crescita", en: "More growth" },
  { id: "all_equity", it: "100% azionario", en: "100% equity" },
  { id: "less_fx", it: "Meno rischio cambio", en: "Less FX risk" },
  { id: "more_bonds", it: "Piu obbligazioni", en: "More bonds" },
  {
    id: "less_concentration",
    it: "Meno concentrazione",
    en: "Less concentration",
  },
];

const PRIMARY_DIRECTION_OBJECTIVES = new Set<ObjectiveId>([
  "more_prudent",
  "more_growth",
  "all_equity",
  "more_bonds",
]);

const COPY = {
  it: {
    eyebrow: "Modifica proposta",
    title: "Vincoli e preferenze",
    intro:
      "Scegli una direzione generale oppure modifica direttamente strumenti e importi.",
    objectives: "Obiettivo",
    objectivesHint:
      "Scegli una direzione principale e, se vuoi, aggiungi una o più preferenze.",
    objectivesTitle: "Direzione Unmatt",
    objectivesBadge: "Variante guidata",
    guidedUsageTitle: "Modifiche guidate",
    guidedUsageAvailable:
      "{remaining} di {limit} varianti guidate disponibili negli ultimi 30 giorni. Strumenti e importi restano modificabili direttamente.",
    guidedUsageLocked:
      "Hai utilizzato tutte le modifiche guidate disponibili. Potrai generarne una nuova dal {date}. Le modifiche dirette a strumenti e importi restano disponibili.",
    guidedLimitReached:
      "Hai utilizzato le modifiche guidate disponibili. Potrai generarne una nuova dal {date}.",
    guidedInProgress:
      "È già in corso una modifica guidata per questo portafoglio.",
    allEquityUnavailable:
      "La modalità 100% azionario è disponibile soltanto con profilo Aggressivo, obiettivo di crescita nel lungo periodo, orizzonte oltre 7 anni e nessun prelievo pianificato o bisogno di reddito.",
    isin: "Modifiche agli strumenti",
    isinHint:
      "Rimuovi strumenti, cambia budget o aggiungi ISIN. I budget restano target, non pesi finali.",
    action: "Azione",
    actions: {
      add: "Vorrei aggiungerlo",
      keep: "Vorrei mantenerlo",
      exclude: "Vorrei rimuoverlo",
    },
    actionShort: {
      add: "Aggiungi",
      keep: "Mantieni",
      exclude: "Rimuovi",
    },
    addIsin: "Aggiungi ISIN",
    removeIsin: "Rimuovi ISIN",
    isinLimit: "Massimo 5 ISIN.",
    currentAssets: "Strumenti attuali",
    newAssets: "Nuovi ISIN",
    budget: "Budget",
    restored: "Ripristina",
    removed: "Rimosso",
    changed: "Budget modificato",
    loadingPortfolio: "Carico il portafoglio...",
    portfolioLoadFailed: "Non sono riuscito a leggere il portafoglio.",
    preferenceTags: "Preferenze tematiche",
    preferenceTagsHint:
      "Scegli fino a tre temi supportati da privilegiare nella variante.",
    preferenceTagsPlaceholder: "Seleziona un tema",
    preferenceTagsRemove: "Rimuovi preferenza",
    preferenceTagsLimit: "Massimo 3 preferenze",
    note: "Indicazioni aggiuntive",
    noteOptional: "Facoltativo",
    noteHint:
      "Aggiungi soltanto contesto libero: non viene trasformato automaticamente in un vincolo o in una selezione di strumenti.",
    notePlaceholder:
      "Es. limita l'esposizione alla tecnologia oppure privilegia strumenti ad accumulazione...",
    warning:
      "Riepilogo della richiesta. Vedrai l'impatto reale nella schermata successiva, prima di applicarlo.",
    generate: "Genera variante",
    prepareChanges: "Prepara modifica",
    summaryTitle: "Richieste inserite",
    summaryEmpty: "Nessuna modifica ancora.",
    summaryDirection: "Direzione generale",
    summaryDirectionLabel: "Direzione",
    summaryPreferences: "Preferenze tematiche",
    summaryInstruments: "Strumenti",
    summaryNote: "Nota libera presente",
    summaryNoNote: "Nessuna nota",
    summaryAdded: "Da aggiungere",
    summaryRemoved: "Da rimuovere",
    summaryChanged: "Budget cambiati",
    summaryFooter:
      "Prima vedrai l'impatto della variante, poi deciderai se applicarla.",
    generatingTitle: "Sto preparando la variante",
    generatingSubtitle:
      "Controllo i vincoli rispetto al portafoglio e all'universo investibile.",
    preparingDirectTitle: "Preparo la modifica",
    preparingDirectSubtitle:
      "Verifico soltanto ISIN, prezzi, valute e applicabilità degli importi indicati.",
    applyingTitle: "Applico la variante",
    applyingSubtitle: "Aggiorno il portafoglio con la proposta confermata.",
    back: "Torna alla proposta",
    resultTitle: "Variante proposta",
    resultIntro:
      "Controlla cosa cambierebbe prima di aggiornare il portafoglio.",
    noActionTitle: "Nessuna modifica da applicare",
    noActionIntro:
      "La richiesta è stata verificata, ma strumenti, quantità e importi restano invariati.",
    restoredResult: "Anteprima pronta",
    editRequest: "Modifica richiesta",
    discard: "Scarta proposta",
    discardTitle: "Scartare questa proposta?",
    discardBody:
      "Il portafoglio attuale non verrà modificato. Potrai iniziare una nuova modifica da zero.",
    discardCancel: "Annulla",
    discardConfirm: "Scarta proposta",
    discardFailed:
      "Non sono riuscito a scartare la proposta. Riprova tra un momento.",
    allocationBefore: "Prima",
    allocationAfter: "Dopo",
    holdingChanges: "Confronto strumenti",
    unchanged: "Invariato",
    added: "Aggiunto",
    removedResult: "Rimosso",
    weightChanged: "Peso modificato",
    constraints: "Vincoli letti",
    inUniverse: "nel nostro universo",
    outUniverse: "fuori universo, cerco alternativa",
    providerVerified: "Riconosciuto",
    providerUnavailable: "ISIN attualmente non disponibile.",
    concentrationLimit:
      "La modifica porterebbe {name} al {weight}%, oltre il limite consentito del {cap}%. Riduci l'importo o modifica un altro strumento.",
    portfolioLimit:
      "La modifica richiesta supera i limiti di concentrazione o rischio del portafoglio. Riduci l'importo o modifica un altro strumento.",
    invalidIsin: "ISIN non valido",
    initialReading: "Lettura iniziale",
    direction: "Direzione proposta",
    holdings: "Strumenti principali",
    allocation: "Allocazione",
    apply: "Applica variante",
    network: "Connessione non disponibile. Riprova tra un momento.",
    failed: "Non sono riuscito a generare la variante.",
    applyFailed: "Non sono riuscito ad applicare la variante.",
    amountTooLow:
      "Importo troppo basso per applicare questa variante con quote intere.",
    needInput:
      "Modifica almeno uno strumento, aggiungi un ISIN, scegli una preferenza o scrivi una nota.",
  },
  en: {
    eyebrow: "Modify proposal",
    title: "Constraints and preferences",
    intro:
      "Choose a general direction or directly update instruments and amounts.",
    objectives: "Objective",
    objectivesHint:
      "Choose one main direction and, if useful, add one or more preferences.",
    objectivesTitle: "Unmatt direction",
    objectivesBadge: "Guided variant",
    guidedUsageTitle: "Guided modifications",
    guidedUsageAvailable:
      "{remaining} of {limit} guided variants available in the last 30 days. Instruments and amounts remain directly editable.",
    guidedUsageLocked:
      "You have used all available guided modifications. You can generate a new one from {date}. Direct instrument and amount changes remain available.",
    guidedLimitReached:
      "You have used the available guided modifications. You can generate a new one from {date}.",
    guidedInProgress:
      "A guided modification is already being generated for this portfolio.",
    allEquityUnavailable:
      "100% equity is available only with an Aggressive profile, a long-term growth objective, a horizon longer than 7 years, and no planned withdrawals or income requirement.",
    isin: "Instrument changes",
    isinHint:
      "Remove instruments, change budgets or add ISINs. Budgets remain targets, not final weights.",
    action: "Action",
    actions: {
      add: "I would add it",
      keep: "I would keep it",
      exclude: "I would remove it",
    },
    actionShort: {
      add: "Add",
      keep: "Keep",
      exclude: "Remove",
    },
    addIsin: "Add ISIN",
    removeIsin: "Remove ISIN",
    isinLimit: "Maximum 5 ISINs.",
    currentAssets: "Current instruments",
    newAssets: "New ISINs",
    budget: "Budget",
    restored: "Restore",
    removed: "Removed",
    changed: "Budget changed",
    loadingPortfolio: "Loading portfolio...",
    portfolioLoadFailed: "Unable to read the portfolio.",
    preferenceTags: "Thematic preferences",
    preferenceTagsHint:
      "Choose up to three supported themes to prioritize in the variant.",
    preferenceTagsPlaceholder: "Select a theme",
    preferenceTagsRemove: "Remove preference",
    preferenceTagsLimit: "Maximum 3 preferences",
    note: "Additional instructions",
    noteOptional: "Optional",
    noteHint:
      "Add free context only: it is not automatically converted into a constraint or an instrument selection.",
    notePlaceholder:
      "E.g. limit technology exposure or prefer accumulating instruments...",
    warning:
      "Request summary. You will see the actual impact on the next screen before applying it.",
    generate: "Generate variant",
    prepareChanges: "Prepare changes",
    summaryTitle: "Request summary",
    summaryEmpty: "No changes yet.",
    summaryDirection: "General direction",
    summaryDirectionLabel: "Direction",
    summaryPreferences: "Thematic preferences",
    summaryInstruments: "Instruments",
    summaryNote: "Free note present",
    summaryNoNote: "No note",
    summaryAdded: "To add",
    summaryRemoved: "To remove",
    summaryChanged: "Changed budgets",
    summaryFooter:
      "You will see the impact first, then decide whether to apply it.",
    generatingTitle: "Preparing the variant",
    generatingSubtitle:
      "Checking constraints against your portfolio and the investable universe.",
    preparingDirectTitle: "Preparing the change",
    preparingDirectSubtitle:
      "Checking only ISINs, prices, currencies and whether the requested amounts can be applied.",
    applyingTitle: "Applying the variant",
    applyingSubtitle: "Updating the portfolio with the confirmed proposal.",
    back: "Back to proposal",
    resultTitle: "Proposed variant",
    resultIntro: "Review what would change before updating the portfolio.",
    noActionTitle: "No changes to apply",
    noActionIntro:
      "The request was checked, but instruments, quantities and amounts remain unchanged.",
    restoredResult: "Preview ready",
    editRequest: "Edit request",
    discard: "Discard proposal",
    discardTitle: "Discard this proposal?",
    discardBody:
      "Your current portfolio will not be changed. You can start a new modification from scratch.",
    discardCancel: "Cancel",
    discardConfirm: "Discard proposal",
    discardFailed: "Unable to discard the proposal. Try again in a moment.",
    allocationBefore: "Before",
    allocationAfter: "After",
    holdingChanges: "Instrument comparison",
    unchanged: "Unchanged",
    added: "Added",
    removedResult: "Removed",
    weightChanged: "Weight changed",
    constraints: "Read constraints",
    inUniverse: "in our universe",
    outUniverse: "outside universe, looking for alternative",
    providerVerified: "Verified",
    providerUnavailable: "ISIN currently unavailable.",
    concentrationLimit:
      "The change would bring {name} to {weight}%, above the allowed {cap}% limit. Reduce the amount or change another instrument.",
    portfolioLimit:
      "The requested change exceeds the portfolio concentration or risk limits. Reduce the amount or change another instrument.",
    invalidIsin: "Invalid ISIN",
    initialReading: "Initial reading",
    direction: "Proposed direction",
    holdings: "Main instruments",
    allocation: "Allocation",
    apply: "Apply variant",
    network: "Connection unavailable. Try again in a moment.",
    failed: "Unable to generate the variant.",
    applyFailed: "Unable to apply the variant.",
    amountTooLow: "Amount too low to apply this variant with whole shares.",
    needInput:
      "Modify at least one instrument, add an ISIN, choose a preference or write a note.",
  },
} as const;

function localeTag(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function formatAvailabilityDate(
  value: string | null | undefined,
  locale: UiLocale,
) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function normalizeIsinInput(value: string) {
  return value.trim().replace(/\s+/g, "").toUpperCase();
}

function fmtMoney(
  value: number | undefined,
  ccy: string | null,
  locale: UiLocale,
) {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  if (!ccy) return new Intl.NumberFormat(localeTag(locale)).format(value);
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

function pct(value: unknown) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return `${n.toFixed(0)}%`;
}

function allocationLabel(key: string, locale: UiLocale) {
  const labels: Record<string, { it: string; en: string }> = {
    equities: { it: "Azioni", en: "Equities" },
    bonds: { it: "Obbligazioni", en: "Bonds" },
    commodities: { it: "Materie prime", en: "Commodities" },
    cash: { it: "Componente monetaria", en: "Cash-like" },
  };
  return labels[key]?.[locale] ?? key.replace("_", " ");
}

function numberFromAmountInput(value: string) {
  const normalized = value.trim().replace(/\s+/g, "").replace(",", ".");
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function normalizeWeightValue(value: unknown) {
  const weight =
    typeof value === "number" && Number.isFinite(value) ? value : null;
  if (weight === null) return null;
  return weight > 1 ? weight / 100 : weight;
}

function amountInputFromNumber(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "";
  return Number(value.toFixed(2)).toString();
}

function formatProviderUnavailableError(payload: unknown, fallback: string) {
  if (!payload || typeof payload !== "object") return null;
  const error = "error" in payload ? payload.error : null;
  if (error !== "DIRECT_ADAPTATION_PROVIDER_UNAVAILABLE") return null;
  return fallback;
}

function formatPortfolioValidationError(
  payload: unknown,
  copy: { concentrationLimit: string; portfolioLimit: string },
) {
  if (!payload || typeof payload !== "object") return null;
  const error =
    "code" in payload && typeof payload.code === "string"
      ? payload.code
      : "error" in payload && typeof payload.error === "string"
        ? payload.error
        : null;
  const limitErrors = new Set([
    "PORTFOLIO_AGGREGATE_BUDGET_EXCEEDED",
    "PORTFOLIO_CANDIDATE_CAP_EXCEEDED",
    "PORTFOLIO_MAX_COMMODITIES_EXCEEDED",
    "PORTFOLIO_MAX_EQUITY_EXCEEDED",
    "PORTFOLIO_MAX_SINGLE_ASSET_EXCEEDED",
    "PORTFOLIO_MIN_CASH_NOT_RESPECTED",
  ]);
  if (!error || !limitErrors.has(error)) return null;

  if (
    error === "PORTFOLIO_CANDIDATE_CAP_EXCEEDED" &&
    "details" in payload &&
    payload.details &&
    typeof payload.details === "object"
  ) {
    const details = payload.details as {
      candidateName?: unknown;
      requestedName?: unknown;
      isin?: unknown;
      weight?: unknown;
      cap?: unknown;
    };
    const weight = Number(details.weight);
    const cap = Number(details.cap);
    if (Number.isFinite(weight) && Number.isFinite(cap)) {
      const name =
        (typeof details.candidateName === "string" && details.candidateName) ||
        (typeof details.requestedName === "string" && details.requestedName) ||
        (typeof details.isin === "string" && details.isin) ||
        "—";
      return copy.concentrationLimit
        .replace("{name}", name)
        .replace("{weight}", String(weight))
        .replace("{cap}", String(cap));
    }
  }

  return copy.portfolioLimit;
}

function normalizeEditableHoldings(payload: PortfolioPayload | null): {
  baseCurrency: string | null;
  totalAmount: number | null;
  allocation: PortfolioAllocation;
  rows: EditableHoldingDraft[];
} {
  const result = payload?.portfolioResult;
  const input = payload?.portfolioInput;
  const holdings = Array.isArray(result?.holdings) ? result.holdings : [];
  const baseCurrency =
    typeof input?.baseCurrency === "string" && input.baseCurrency.trim()
      ? input.baseCurrency.trim().toUpperCase()
      : (holdings.find((holding) => typeof holding?.calc?.baseCcy === "string")
          ?.calc?.baseCcy ?? null);
  const totalFromInput =
    typeof input?.amount === "number" && Number.isFinite(input.amount)
      ? input.amount
      : null;
  const totalFromHoldings = holdings.reduce((sum, holding) => {
    const target = holding?.calc?.targetBase;
    return typeof target === "number" && Number.isFinite(target)
      ? sum + target
      : sum;
  }, 0);
  const totalAmount =
    totalFromInput && totalFromInput > 0
      ? totalFromInput
      : totalFromHoldings > 0
        ? Number(totalFromHoldings.toFixed(2))
        : null;

  return {
    baseCurrency,
    totalAmount,
    allocation:
      result?.asset_allocation && typeof result.asset_allocation === "object"
        ? result.asset_allocation
        : {},
    rows: holdings
      .map((holding, index) => {
        const isin = normalizeIsinInput(holding?.isin ?? "");
        if (!isin) return null;
        const weight = normalizeWeightValue(
          holding?.weight ?? holding?.allocation ?? holding?.weightPct,
        );
        const targetFromCalc =
          typeof holding?.calc?.targetBase === "number" &&
          Number.isFinite(holding.calc.targetBase)
            ? holding.calc.targetBase
            : null;
        const amount =
          targetFromCalc && targetFromCalc > 0
            ? targetFromCalc
            : totalAmount && weight
              ? totalAmount * weight
              : 0;
        const name =
          typeof holding?.name === "string" && holding.name.trim()
            ? holding.name.trim()
            : isin;
        const symbol =
          typeof holding?.symbol === "string" && holding.symbol.trim()
            ? holding.symbol.trim().toUpperCase()
            : typeof holding?.ticker === "string" && holding.ticker.trim()
              ? holding.ticker.trim().toUpperCase()
              : "";
        return {
          id: `${isin}-${index}`,
          isin,
          name,
          symbol,
          amount: amountInputFromNumber(amount),
          originalAmount: Number(amount.toFixed(2)),
          removed: false,
        };
      })
      .filter((row): row is EditableHoldingDraft => Boolean(row)),
  };
}

export default function AdaptProposalClient({
  portfolioId = null,
  prefillIsin = null,
}: {
  portfolioId?: string | null;
  prefillIsin?: string | null;
}) {
  const router = useRouter();
  const { locale } = useUiLocale();
  const copy = COPY[locale];
  const preferenceThemeOptions = getPortfolioPreferenceThemeOptions(locale);
  const portfolioBody = portfolioId ? { portfolioId } : {};
  const proposalHref = portfolioId
    ? `/portfolio/proposal?portfolioId=${encodeURIComponent(portfolioId)}`
    : "/portfolio/proposal";
  const recoveryScope = `adapt:${portfolioId ?? "default"}`;
  const [recovery, setRecovery] = useState<ContextRecoveryIssue | null>(null);
  const [pendingAdjustmentRequest, setPendingAdjustmentRequest] = useState<AdaptSuggestPayload["adjustmentRequest"]>(null);
  const [objectives, setObjectives] = useState<ObjectiveId[]>([]);
  const [portfolioLoading, setPortfolioLoading] = useState(true);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [portfolioBaseCurrency, setPortfolioBaseCurrency] = useState<
    string | null
  >(null);
  const [portfolioAllocation, setPortfolioAllocation] =
    useState<PortfolioAllocation>({});
  const [portfolioRows, setPortfolioRows] = useState<EditableHoldingDraft[]>(
    [],
  );
  const [isinConstraints, setIsinConstraints] = useState<IsinConstraintDraft[]>(
    [{ id: "isin-1", action: "add", isin: "", amount: "" }],
  );
  const [preferenceTags, setPreferenceTags] = useState<
    PortfolioPreferenceThemeId[]
  >([]);
  const resumedDraftLoadedRef = useRef(false);
  const [note, setNote] = useState("");
  const [status, setStatus] = useState<"idle" | "loading" | "ready" | "error">(
    "idle",
  );
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<AdaptSuggestPayload | null>(null);
  const [adaptationUsage, setAdaptationUsage] =
    useState<AdaptationUsage | null>(null);
  const [applying, setApplying] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [isDiscardModalOpen, setIsDiscardModalOpen] = useState(false);

  const normalizedIsinConstraints = useMemo<NormalizedIsinConstraint[]>(() => {
    const editedCurrentRows = portfolioRows.flatMap<NormalizedIsinConstraint>(
      (item) => {
        if (item.removed) {
          return [
            {
              action: "exclude" as const,
              isin: item.isin,
              name: item.name,
            },
          ];
        }
        const amount = numberFromAmountInput(item.amount);
        const original = item.originalAmount;
        const changed =
          amount !== null && original > 0 && Math.abs(amount - original) >= 0.5;
        if (!changed) return [];
        return [
          {
            action: "keep" as const,
            isin: item.isin,
            amount,
            currency: portfolioBaseCurrency ?? undefined,
            name: item.name,
          },
        ];
      },
    );

    const addedRows = isinConstraints
      .map<NormalizedIsinConstraint>((item) => ({
        action: "add",
        isin: normalizeIsinInput(item.isin),
        amount: numberFromAmountInput(item.amount) ?? undefined,
        currency: portfolioBaseCurrency ?? undefined,
      }))
      .filter((item) => item.isin.length > 0)
      .slice(0, MAX_ISIN_CONSTRAINTS);

    return [...editedCurrentRows, ...addedRows].slice(0, 30);
  }, [isinConstraints, portfolioBaseCurrency, portfolioRows]);
  const baseCurrency =
    typeof data?.currentPortfolio?.baseCurrency === "string"
      ? data.currentPortfolio.baseCurrency
      : null;
  const allocationRows = Object.entries(data?.proposal?.asset_allocation ?? {})
    .map(([key, value]) => ({ key, value: pct(value) }))
    .filter((row) => row.value);
  const constraints = data?.adjustmentRequest?.isinConstraints ?? [];
  const invalidConstraints =
    data?.adjustmentRequest?.invalidIsinConstraints ?? [];
  const isDirectResult = data?.mode === "adapt_direct";
  const isNoActionResult =
    data?.diagnostics?.noAction === true ||
    data?.diagnostics?.mode === "no_action";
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
  const currentAllocationRows = Object.entries(portfolioAllocation)
    .map(([key, value]) => ({ key, value: pct(value) }))
    .filter((row) => row.value);
  const holdingComparison = useMemo(() => {
    const current = new Map(
      (data?.currentPortfolio?.holdings ?? [])
        .filter((holding) => typeof holding?.isin === "string")
        .map((holding) => [
          normalizeIsinInput(holding.isin ?? ""),
          {
            isin: normalizeIsinInput(holding.isin ?? ""),
            name: holding.name || holding.isin || "—",
            weight: Number(holding.weight ?? 0),
            amountBase:
              typeof holding.amountBase === "number"
                ? holding.amountBase
                : null,
          },
        ]),
    );
    const proposed = new Map(
      (data?.proposedPortfolio?.holdings ?? data?.proposal?.holdings ?? [])
        .filter((holding) => typeof holding?.isin === "string")
        .map((holding) => [
          normalizeIsinInput(holding.isin ?? ""),
          {
            isin: normalizeIsinInput(holding.isin ?? ""),
            name: holding.name || holding.isin || "—",
            weight: Number(holding.weight ?? 0),
            amountBase:
              "amountBase" in holding && typeof holding.amountBase === "number"
                ? holding.amountBase
                : null,
          },
        ]),
    );

    return Array.from(new Set([...current.keys(), ...proposed.keys()])).map(
      (isin) => {
        const before = current.get(isin);
        const after = proposed.get(isin);
        const status = !before
          ? "added"
          : !after
            ? "removed"
            : Math.abs(before.weight - after.weight) >= 0.01 ||
                (before.amountBase !== null &&
                  after.amountBase !== null &&
                  Math.abs(before.amountBase - after.amountBase) >= 0.5)
              ? "changed"
              : "unchanged";
        return {
          isin,
          name: after?.name || before?.name || isin,
          before: before?.weight ?? null,
          after: after?.weight ?? null,
          beforeAmount: before?.amountBase ?? null,
          afterAmount: after?.amountBase ?? null,
          status,
        };
      },
    );
  }, [data]);

  useEffect(() => {
    let active = true;
    const query = portfolioId
      ? `?portfolioId=${encodeURIComponent(portfolioId)}`
      : "";

    fetch(`/api/bff/portfolio${query}`)
      .then(async (response) => {
        const payload = (await response
          .json()
          .catch(() => null)) as PortfolioPayload | null;
        if (!response.ok) {
          throw new Error(copy.portfolioLoadFailed);
        }
        return payload;
      })
      .then((payload) => {
        if (!active) return;
        if (!portfolioId) {
          const id = payload?.portfolioId;
          if (typeof id !== "string" || !/^[0-9a-fA-F]{24}$/.test(id)) throw new Error(copy.portfolioLoadFailed);
          const url = new URL(window.location.href);
          url.searchParams.set("portfolioId", id);
          router.replace(`${url.pathname}${url.search}`);
          return;
        }
        const normalized = normalizeEditableHoldings(payload);
        if (!resumedDraftLoadedRef.current) {
          setPreferenceTags(
            normalizePortfolioPreferenceThemeIds(
              payload?.portfolioInput?.preferenceTags,
            ),
          );
        }
        const prefillAmount = prefillIsin
          ? (consumeIdeaSimulationContext({
              portfolioId,
              isin: prefillIsin,
            })?.amount ?? null)
          : null;
        setPortfolioBaseCurrency(normalized.baseCurrency);
        setPortfolioAllocation(normalized.allocation);
        const matchingRow = prefillIsin
          ? normalized.rows.find(
              (row) => normalizeIsinInput(row.isin) === prefillIsin,
            )
          : null;
        if (matchingRow && prefillAmount) {
          setPortfolioRows(
            normalized.rows.map((row) =>
              row.id === matchingRow.id
                ? {
                    ...row,
                    amount: amountInputFromNumber(
                      matchingRow.originalAmount + prefillAmount,
                    ),
                  }
                : row,
            ),
          );
        } else {
          setPortfolioRows(normalized.rows);
          if (prefillIsin && prefillAmount) {
            setIsinConstraints([
              {
                id: "idea-isin",
                action: "add",
                isin: prefillIsin,
                amount: amountInputFromNumber(prefillAmount),
              },
            ]);
          }
        }
        const pending = readContextRecovery(recoveryScope);
        if (pending?.draft && typeof pending.draft === "object") {
          const draft = pending.draft as { pendingAdjustmentRequest?: AdaptSuggestPayload["adjustmentRequest"]; objectives: ObjectiveId[]; preferenceTags: PortfolioPreferenceThemeId[]; note: string; portfolioRows: EditableHoldingDraft[]; isinConstraints: IsinConstraintDraft[] };
          setPendingAdjustmentRequest(draft.pendingAdjustmentRequest ?? null);
          setObjectives(draft.objectives ?? []);
          setPreferenceTags(draft.preferenceTags ?? []);
          setNote(draft.note ?? "");
          setPortfolioRows(draft.portfolioRows ?? normalized.rows);
          setIsinConstraints(draft.isinConstraints ?? []);
          resumedDraftLoadedRef.current = true;
        }
      })
      .catch(() => {
        if (!active) return;
        setPortfolioError(copy.portfolioLoadFailed);
      })
      .finally(() => {
        if (active) setPortfolioLoading(false);
      });

    return () => {
      active = false;
    };
  }, [copy.portfolioLoadFailed, portfolioId, prefillIsin, recoveryScope, router]);

  useEffect(() => {
    if (prefillIsin || !portfolioId) return;
    let active = true;
    const query = portfolioId
      ? `?portfolioId=${encodeURIComponent(portfolioId)}`
      : "";

    fetch(`/api/bff/portfolio/ai-snapshots/status${query}`)
      .then(async (response) => {
        const payload = (await response
          .json()
          .catch(() => null)) as AiSnapshotStatusPayload | null;
        if (!response.ok) return null;
        return payload?.availability?.adaptation ?? null;
      })
      .then((usage) => {
        if (!active || !usage) return;
        setAdaptationUsage(usage);
        if (usage.isAvailable === false && !readContextRecovery(recoveryScope)) {
          setObjectives([]);
          setPreferenceTags([]);
          setNote("");
        }
      })
      .catch(() => {
        // The backend remains authoritative if status loading is unavailable.
      });

    return () => {
      active = false;
    };
  }, [portfolioId, prefillIsin, recoveryScope]);

  useEffect(() => {
    if (!portfolioId) return;
    let active = true;
    const body = { portfolioId };
    const pending = readContextRecovery(recoveryScope);
    if (pending) { setRecovery(pending.issue); return; }

    fetch("/api/bff/portfolio/adapt/resume", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
      .then(async (response) => {
        if (response.status === 404) return null;
        const payload = (await response
          .json()
          .catch(() => null)) as AdaptSuggestPayload | null;
        if (!response.ok) {
          const issue = contextRecoveryIssue(payload);
          const request = payload?.adjustmentRequest;
          const hasSavedAiRequest = Boolean(request?.objectives?.length || request?.preferenceTags?.length || request?.note?.trim());
          // A background resume probe must not require a questionnaire for a
          // fresh, purely manual edit. The actual AI request is checked below.
          if (issue?.error === "PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED" && !hasSavedAiRequest) return null;
          if (issue && active) {
            setRecovery(issue);
            if (request) {
              setPendingAdjustmentRequest(request);
              resumedDraftLoadedRef.current = true;
              setObjectives(request.objectives ?? []);
              setPreferenceTags(normalizePortfolioPreferenceThemeIds(request.preferenceTags));
              setNote(request.note ?? "");
            }
          } else if (active) { setError((payload as { message?: string } | null)?.message ?? copy.failed); setStatus("error"); }
          return null;
        }
        return payload;
      })
      .then((payload) => {
        if (!active || !payload?.proposal || !payload.applyToken) return;
        resumedDraftLoadedRef.current = true;
        setData(payload);
        setObjectives(payload.adjustmentRequest?.objectives ?? []);
        setPreferenceTags(
          normalizePortfolioPreferenceThemeIds(
            payload.adjustmentRequest?.preferenceTags,
          ),
        );
        setNote(payload.adjustmentRequest?.note ?? "");
        if (payload.adaptationUsage)
          setAdaptationUsage(payload.adaptationUsage);
        setStatus("ready");
      })
      .catch(() => {
        // A missing saved preview must not block a new modification.
      });

    return () => {
      active = false;
    };
  }, [portfolioId, recoveryScope, copy.failed]);

  function toggleObjective(id: ObjectiveId) {
    setObjectives((current) => {
      if (current.includes(id)) return current.filter((item) => item !== id);
      if (!PRIMARY_DIRECTION_OBJECTIVES.has(id)) return [...current, id];
      return [
        ...current.filter((item) => !PRIMARY_DIRECTION_OBJECTIVES.has(item)),
        id,
      ];
    });
  }

  function updateIsinConstraint(
    id: string,
    patch: Partial<Pick<IsinConstraintDraft, "action" | "isin" | "amount">>,
  ) {
    setIsinConstraints((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function updatePortfolioRow(
    id: string,
    patch: Partial<Pick<EditableHoldingDraft, "amount" | "removed">>,
  ) {
    setPortfolioRows((current) =>
      current.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  function addIsinConstraint() {
    setIsinConstraints((current) => {
      if (current.length >= MAX_ISIN_CONSTRAINTS) return current;
      return [
        ...current,
        {
          id: `isin-${Date.now()}-${current.length}`,
          action: "add",
          isin: "",
          amount: "",
        },
      ];
    });
  }

  function removeIsinConstraint(id: string) {
    setIsinConstraints((current) => {
      const next = current.filter((item) => item.id !== id);
      return next.length
        ? next
        : [{ id: "isin-1", action: "add", isin: "", amount: "" }];
    });
  }

  async function handleSuggest(requestOverride?: AdaptSuggestPayload["adjustmentRequest"]) {
    if (portfolioLoading || !portfolioId) {
      setError(copy.loadingPortfolio);
      setStatus("error");
      return;
    }
    const adjustmentRequest = requestOverride ?? {
      objectives, preferenceTags, note: note.trim(), isinConstraints: normalizedIsinConstraints,
    };
    const hasDirectionRequest = Boolean(
      adjustmentRequest.objectives?.length || adjustmentRequest.preferenceTags?.length || adjustmentRequest.note?.trim(),
    );
    if (hasDirectionRequest && adaptationUsage?.isAvailable === false) {
      setError(
        copy.guidedLimitReached.replace(
          "{date}",
          formatAvailabilityDate(adaptationUsage.nextAvailableAt, locale),
        ),
      );
      setStatus("error");
      return;
    }
    const hasInput =
      hasDirectionRequest || Boolean(adjustmentRequest.isinConstraints?.length);
    if (!hasInput) {
      setError(copy.needInput);
      setStatus("error");
      return;
    }

    setStatus("loading");
    setError(null);
    setRecovery(null);
    setPendingAdjustmentRequest(adjustmentRequest);
    setData(null);
    try {
      const suggestEndpoint = hasDirectionRequest
        ? "/api/bff/portfolio/adapt/suggest"
        : "/api/bff/portfolio/adapt/direct-suggest";
      const response = await fetch(suggestEndpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ...portfolioBody,
          adjustmentRequest,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | AdaptSuggestPayload
        | {
            error?: string;
            code?: string;
            message?: string;
            details?: Record<string, unknown>;
            adaptationUsage?: AdaptationUsage | null;
          }
        | null;
      if (!response.ok) {
        const issue = contextRecoveryIssue(payload);
        if (issue) { setRecovery(issue); setStatus("error"); return; }
        if (payload?.adaptationUsage) {
          setAdaptationUsage(payload.adaptationUsage);
          if (payload.adaptationUsage.isAvailable === false) {
            setObjectives([]);
            setPreferenceTags([]);
            setNote("");
          }
        }
        const errorCode =
          payload && "code" in payload && payload.code
            ? payload.code
            : payload && "error" in payload
              ? payload.error
              : null;
        if (errorCode === "ADAPTATION_AI_LIMIT_REACHED") {
          setError(
            copy.guidedLimitReached.replace(
              "{date}",
              formatAvailabilityDate(
                payload?.adaptationUsage?.nextAvailableAt,
                locale,
              ),
            ),
          );
          setStatus("error");
          return;
        }
        if (errorCode === "ADAPTATION_AI_REQUEST_IN_PROGRESS") {
          setError(copy.guidedInProgress);
          setStatus("error");
          return;
        }
        if (errorCode?.startsWith("PORTFOLIO_ALL_EQUITY_")) {
          setError(copy.allEquityUnavailable);
          setStatus("error");
          return;
        }
        setError(
          formatProviderUnavailableError(payload, copy.providerUnavailable) ??
            formatWholeShareAmountError(payload, locale, copy.amountTooLow) ??
            formatPortfolioValidationError(payload, copy) ??
            ((payload &&
              "error" in payload &&
              payload.error === "ADAPTATION_REQUEST_EMPTY" &&
              copy.needInput) ||
              (payload && "message" in payload && payload.message) ||
              (payload && "error" in payload && payload.error) ||
              copy.failed),
        );
        setStatus("error");
        return;
      }

      setData((payload ?? null) as AdaptSuggestPayload | null);
      if (payload?.adaptationUsage) {
        setAdaptationUsage(payload.adaptationUsage);
      }
      setStatus("ready");
    } catch {
      setError(copy.network);
      setStatus("error");
    }
  }

  async function handleApply() {
    if (!data?.applyToken || applying || recovery) return;

    setApplying(true);
    setError(null);
    try {
      const response = await fetch("/api/bff/portfolio/adapt/apply", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...portfolioBody, applyToken: data.applyToken }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const issue = contextRecoveryIssue(payload);
        if (issue) {
          setRecovery(issue);
          setApplying(false);
          const request = (payload.adjustmentRequest ?? data.adjustmentRequest) as AdaptSuggestPayload["adjustmentRequest"];
          if (request) {
            setPendingAdjustmentRequest(request);
            setObjectives(request.objectives ?? []);
            setPreferenceTags(normalizePortfolioPreferenceThemeIds(request.preferenceTags));
            setNote(request.note ?? "");
          }
          return;
        }
        setError(
          formatWholeShareAmountError(payload, locale, copy.amountTooLow) ??
            payload?.message ??
            payload?.error ??
            copy.applyFailed,
        );
        setApplying(false);
        return;
      }
      clearProposalPageCache();
      router.push(proposalHref);
    } catch {
      setError(copy.network);
      setApplying(false);
    }
  }

  function resetModificationRequest() {
    setObjectives([]);
    setPreferenceTags([]);
    setNote("");
    setIsinConstraints([{ id: "isin-1", action: "add", isin: "", amount: "" }]);
    setPortfolioRows((current) =>
      current.map((row) => ({
        ...row,
        amount: amountInputFromNumber(row.originalAmount),
        removed: false,
      })),
    );
  }

  async function handleDiscard() {
    if (discarding) return;

    setDiscarding(true);
    setError(null);
    try {
      const response = await fetch("/api/bff/portfolio/adapt/discard", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(portfolioBody),
      });
      if (!response.ok) {
        setIsDiscardModalOpen(false);
        setError(copy.discardFailed);
        return;
      }

      resetModificationRequest();
      setData(null);
      setStatus("idle");
      setIsDiscardModalOpen(false);
    } catch {
      setIsDiscardModalOpen(false);
      setError(copy.discardFailed);
    } finally {
      setDiscarding(false);
    }
  }

  const noteText = note.trim();
  const changedPortfolioRows = portfolioRows.filter((row) => {
    if (row.removed) return true;
    const amount = numberFromAmountInput(row.amount);
    return amount !== null && Math.abs(amount - row.originalAmount) >= 0.5;
  });
  const removedRows = changedPortfolioRows.filter((row) => row.removed);
  const budgetChangedRows = changedPortfolioRows.filter((row) => !row.removed);
  const addedIsinRows = isinConstraints.filter(
    (row) => normalizeIsinInput(row.isin).length > 0,
  );
  const hasDirectionInput =
    objectives.length > 0 || preferenceTags.length > 0 || noteText.length > 0;
  const hasInstrumentInput = normalizedIsinConstraints.length > 0;
  const guidedAiLocked = adaptationUsage?.isAvailable === false;
  const canSubmit = hasDirectionInput ? !guidedAiLocked : hasInstrumentInput;
  const actionLabel = hasDirectionInput ? copy.generate : copy.prepareChanges;
  const instrumentChangeCount =
    removedRows.length + budgetChangedRows.length + addedIsinRows.length;
  const summaryHasContent = hasDirectionInput || hasInstrumentInput;
  const selectedObjectiveLabels = objectives.map((objectiveId) => {
    const objective = OBJECTIVES.find((item) => item.id === objectiveId);
    return objective
      ? locale === "it"
        ? objective.it
        : objective.en
      : objectiveId;
  });

  return (
    <div className="w-full space-y-4 px-4 pb-6 pt-3 sm:px-6 sm:pt-4 lg:px-8">
      <PortfolioLoaderModal
        open={status === "loading"}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={
          hasDirectionInput ? copy.generatingTitle : copy.preparingDirectTitle
        }
        subtitleOverride={
          hasDirectionInput
            ? copy.generatingSubtitle
            : copy.preparingDirectSubtitle
        }
        continueLabel={copy.back}
      />
      <PortfolioLoaderModal
        open={applying}
        phase="computing"
        onGoDashboard={() => router.push(proposalHref)}
        titleOverride={copy.applyingTitle}
        subtitleOverride={copy.applyingSubtitle}
        continueLabel={copy.back}
      />

      {recovery ? <PortfolioContextRecovery issue={recovery} scope={recoveryScope} portfolioId={portfolioId}
        onBeforeQuestionnaire={() => ({ objectives, preferenceTags, note, portfolioRows, isinConstraints, pendingAdjustmentRequest })}
        onRetry={() => { setRecovery(null); void handleSuggest(pendingAdjustmentRequest); }}
        onCancel={() => router.push(proposalHref)} /> : null}

      {!recovery && (status !== "ready" || !data) ? (
        <section
          className="rounded-[18px] border p-4 sm:p-5"
          style={cardStyle("glowTeal")}
        >
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className={UI_CLS.cardEyebrow}>{copy.eyebrow}</p>
              <h1 className="mt-1 text-2xl font-extrabold leading-tight text-[var(--brand-text)] sm:text-3xl">
                {copy.title}
              </h1>
              <p className={`mt-2 max-w-3xl ${UI_CLS.contentTextTight}`}>
                {copy.intro}
              </p>
            </div>
            <Link href={proposalHref} className={UI_CLS.secondaryBtn}>
              {copy.back}
            </Link>
          </div>

          <div className="mt-5 grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="space-y-4">
              <div className={`${PROPOSAL_CLS.cardSoft} p-4 sm:p-5`}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={UI_CLS.cardEyebrow}>
                        {copy.objectivesTitle}
                      </p>
                      <span className="rounded-full border border-[rgba(79,142,247,.28)] bg-[rgba(79,142,247,.1)] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-blue)]">
                        {copy.objectivesBadge}
                      </span>
                    </div>
                    <p className={`mt-2 ${UI_CLS.cardBodyTight}`}>
                      {copy.objectivesHint}
                    </p>
                  </div>
                </div>

                {adaptationUsage ? (
                  <div
                    className={[
                      "mt-4 rounded-[12px] border px-3.5 py-3",
                      adaptationUsage.isAvailable === false
                        ? "border-[rgba(245,183,65,.34)] bg-[rgba(245,183,65,.08)]"
                        : "border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.07)]",
                    ].join(" ")}
                  >
                    <p className={UI_CLS.cardEyebrow}>
                      {copy.guidedUsageTitle}
                    </p>
                    <p className={`mt-1.5 ${UI_CLS.cardBodyTight}`}>
                      {adaptationUsage.isAvailable === false
                        ? copy.guidedUsageLocked.replace(
                            "{date}",
                            formatAvailabilityDate(
                              adaptationUsage.nextAvailableAt,
                              locale,
                            ),
                          )
                        : copy.guidedUsageAvailable
                            .replace(
                              "{remaining}",
                              String(adaptationUsage.remaining ?? 0),
                            )
                            .replace(
                              "{limit}",
                              String(adaptationUsage.limit ?? 2),
                            )}
                    </p>
                  </div>
                ) : null}

                <div className="mt-4 flex flex-wrap gap-2">
                  {OBJECTIVES.map((objective) => {
                    const active = objectives.includes(objective.id);
                    return (
                      <button
                        key={objective.id}
                        type="button"
                        onClick={() => toggleObjective(objective.id)}
                        disabled={guidedAiLocked}
                        className={[
                          "rounded-full border px-3.5 py-2 text-xs font-extrabold transition disabled:cursor-not-allowed disabled:opacity-45",
                          active
                            ? "border-[rgba(0,212,138,.42)] bg-[rgba(0,212,138,.14)] text-[var(--brand-green)] shadow-[0_0_0_3px_rgba(0,212,138,.07)]"
                            : "border-[var(--brand-line)] bg-[rgba(8,11,17,.48)] text-[var(--brand-text-muted)] hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)]",
                        ].join(" ")}
                      >
                        {locale === "it" ? objective.it : objective.en}
                      </button>
                    );
                  })}
                </div>

                <div className="mt-5">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={UI_CLS.cardEyebrow}>
                      {copy.preferenceTags}
                    </span>
                    <span className="rounded-full border border-[var(--brand-line)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--brand-text-muted)]">
                      {copy.noteOptional}
                    </span>
                  </span>
                  <span className="mt-2 block text-xs leading-5 text-[var(--brand-text-muted)]">
                    {copy.preferenceTagsHint}
                  </span>
                  <div className="mt-2">
                    <PreferenceTagInput
                      value={preferenceTags}
                      options={preferenceThemeOptions}
                      onChange={(value) =>
                        setPreferenceTags(
                          normalizePortfolioPreferenceThemeIds(value),
                        )
                      }
                      placeholder={copy.preferenceTagsPlaceholder}
                      removeLabel={copy.preferenceTagsRemove}
                      limitLabel={copy.preferenceTagsLimit}
                      disabled={guidedAiLocked}
                    />
                  </div>
                </div>

                <label className="mt-5 block">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className={UI_CLS.cardEyebrow}>{copy.note}</span>
                    <span className="rounded-full border border-[var(--brand-line)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--brand-text-muted)]">
                      {copy.noteOptional}
                    </span>
                  </span>
                  <span className="mt-2 block text-xs leading-5 text-[var(--brand-text-muted)]">
                    {copy.noteHint}
                  </span>
                  <textarea
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder={copy.notePlaceholder}
                    rows={3}
                    disabled={guidedAiLocked}
                    className={`${UI_CLS.textarea} mt-2 border-[var(--brand-line)] text-sm`}
                  />
                </label>
              </div>

              <div className={`${PROPOSAL_CLS.cardSoft} overflow-hidden`}>
                <div className="flex flex-col gap-2 border-b border-[var(--brand-line)] px-4 py-4 sm:flex-row sm:items-start sm:justify-between sm:px-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className={UI_CLS.cardEyebrow}>{copy.isin}</p>
                      <span className="rounded-full border border-[rgba(0,212,138,.2)] bg-[rgba(0,212,138,.08)] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-green)]">
                        {instrumentChangeCount}{" "}
                        {locale === "it" ? "modifiche" : "changes"}
                      </span>
                    </div>
                    <p className={`mt-2 max-w-2xl ${UI_CLS.cardBodyTight}`}>
                      {copy.isinHint} {copy.isinLimit}
                    </p>
                  </div>
                  {portfolioBaseCurrency ? (
                    <span className="rounded-full border border-[var(--brand-line)] bg-[rgba(8,11,17,.58)] px-3 py-1.5 text-[11px] font-extrabold text-[var(--brand-text-muted)]">
                      {portfolioBaseCurrency}
                    </span>
                  ) : null}
                </div>

                <div className="p-4 sm:p-5">
                  <div className="overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.34)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-line)] px-3 py-2.5">
                      <span className={UI_CLS.cardEyebrow}>
                        {copy.currentAssets}
                      </span>
                    </div>

                    {portfolioLoading ? (
                      <div className={`px-3 py-4 ${UI_CLS.cardBodyTight}`}>
                        {copy.loadingPortfolio}
                      </div>
                    ) : portfolioError ? (
                      <div className="px-3 py-4 text-sm font-semibold text-[var(--brand-rose)]">
                        {portfolioError}
                      </div>
                    ) : portfolioRows.length ? (
                      <div className="divide-y divide-[var(--brand-line)]">
                        {portfolioRows.map((row) => {
                          const amount = numberFromAmountInput(row.amount);
                          const budgetChanged =
                            amount !== null &&
                            Math.abs(amount - row.originalAmount) >= 0.5;
                          return (
                            <div
                              key={row.id}
                              className={[
                                "grid gap-3 px-3 py-3 transition md:grid-cols-[minmax(0,1fr)_190px_104px] md:items-center",
                                row.removed
                                  ? "bg-[rgba(248,113,113,.08)]"
                                  : budgetChanged
                                    ? "bg-[rgba(79,142,247,.06)]"
                                    : "bg-transparent",
                              ].join(" ")}
                            >
                              <div className="min-w-0">
                                <div
                                  className={[
                                    "truncate text-sm font-extrabold",
                                    row.removed
                                      ? "text-[var(--brand-rose)] line-through"
                                      : "text-[var(--brand-text)]",
                                  ].join(" ")}
                                >
                                  {row.name}
                                </div>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] font-bold text-[var(--brand-text-muted)]">
                                  {row.symbol ? (
                                    <span>{row.symbol}</span>
                                  ) : null}
                                  {row.symbol ? <span>·</span> : null}
                                  <span>{row.isin}</span>
                                  {row.removed ? (
                                    <>
                                      <span>·</span>
                                      <span className="text-[var(--brand-rose)]">
                                        {copy.removed}
                                      </span>
                                    </>
                                  ) : budgetChanged ? (
                                    <>
                                      <span>·</span>
                                      <span className="text-[var(--brand-blue)]">
                                        {copy.changed}
                                      </span>
                                    </>
                                  ) : null}
                                </div>
                              </div>

                              <label className="min-w-0">
                                <span className="sr-only">{copy.budget}</span>
                                <div className="grid grid-cols-[minmax(0,1fr)_56px] overflow-hidden rounded-[10px] border border-[var(--brand-line)] bg-[rgba(8,11,17,.58)]">
                                  <LocalizedMoneyInput
                                    value={row.amount}
                                    onValueChange={(amount) =>
                                      updatePortfolioRow(row.id, { amount })
                                    }
                                    disabled={row.removed}
                                    className="min-h-10 min-w-0 bg-transparent px-3 text-sm font-extrabold text-[var(--brand-text)] outline-none disabled:text-[var(--brand-text-dim)]"
                                    aria-label={`${copy.budget} ${row.name}`}
                                  />
                                  <span className="inline-flex items-center justify-center border-l border-[var(--brand-line)] text-[11px] font-extrabold text-[var(--brand-text-muted)]">
                                    {portfolioBaseCurrency ?? "—"}
                                  </span>
                                </div>
                              </label>

                              <button
                                type="button"
                                onClick={() =>
                                  updatePortfolioRow(row.id, {
                                    removed: !row.removed,
                                  })
                                }
                                className={[
                                  "inline-flex min-h-10 items-center justify-center rounded-[10px] border px-3 text-xs font-extrabold transition",
                                  row.removed
                                    ? "border-[rgba(0,212,138,.28)] bg-[rgba(0,212,138,.1)] text-[var(--brand-green)] hover:bg-[rgba(0,212,138,.15)]"
                                    : "border-[rgba(248,113,113,.2)] bg-[rgba(13,15,20,.48)] text-[var(--brand-text-muted)] hover:border-[rgba(248,113,113,.35)] hover:text-[var(--brand-rose)]",
                                ].join(" ")}
                              >
                                {row.removed
                                  ? copy.restored
                                  : copy.actionShort.exclude}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className={`px-3 py-4 ${UI_CLS.cardBodyTight}`}>
                        —
                      </div>
                    )}
                  </div>

                  <div className="mt-3 overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.28)]">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--brand-line)] px-3 py-2.5">
                      <span className={UI_CLS.cardEyebrow}>
                        {copy.newAssets}
                      </span>
                      <span className="text-[11px] font-extrabold text-[var(--brand-text-muted)]">
                        {isinConstraints.length}/{MAX_ISIN_CONSTRAINTS}
                      </span>
                    </div>
                    <div className="space-y-2 p-3">
                      {isinConstraints.map((item, index) => (
                        <div
                          key={item.id}
                          className="grid gap-2 md:grid-cols-[minmax(0,1fr)_180px_40px] md:items-center"
                        >
                          <input
                            value={item.isin}
                            onChange={(event) =>
                              updateIsinConstraint(item.id, {
                                isin: event.target.value,
                                action: "add",
                              })
                            }
                            placeholder="LU1437018838"
                            className={`${UI_CLS.input} border-[var(--brand-line)] py-2.5 text-sm font-semibold uppercase`}
                            aria-label={`${copy.addIsin} ${index + 1}`}
                          />
                          <label className="min-w-0">
                            <span className="sr-only">{copy.budget}</span>
                            <div className="grid grid-cols-[minmax(0,1fr)_56px] overflow-hidden rounded-[10px] border border-[var(--brand-line)] bg-[rgba(8,11,17,.58)]">
                              <LocalizedMoneyInput
                                value={item.amount}
                                onValueChange={(amount) =>
                                  updateIsinConstraint(item.id, {
                                    amount,
                                    action: "add",
                                  })
                                }
                                placeholder="500"
                                className="min-h-10 min-w-0 bg-transparent px-3 text-sm font-extrabold text-[var(--brand-text)] outline-none"
                                aria-label={`${copy.budget} ${index + 1}`}
                              />
                              <span className="inline-flex items-center justify-center border-l border-[var(--brand-line)] text-[11px] font-extrabold text-[var(--brand-text-muted)]">
                                {portfolioBaseCurrency ?? "—"}
                              </span>
                            </div>
                          </label>
                          <button
                            type="button"
                            onClick={() => removeIsinConstraint(item.id)}
                            disabled={
                              isinConstraints.length <= 1 &&
                              item.isin.trim().length === 0
                            }
                            className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.48)] text-[var(--brand-text-muted)] transition hover:border-[rgba(248,113,113,.3)] hover:text-[var(--brand-rose)] disabled:cursor-not-allowed disabled:opacity-40"
                            aria-label={copy.removeIsin}
                            title={copy.removeIsin}
                          >
                            <X size={15} weight="bold" />
                          </button>
                        </div>
                      ))}
                      <button
                        type="button"
                        onClick={addIsinConstraint}
                        disabled={
                          isinConstraints.length >= MAX_ISIN_CONSTRAINTS
                        }
                        className="inline-flex items-center gap-2 rounded-[8px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-2 text-xs font-extrabold text-[var(--brand-text-muted)] transition hover:border-[var(--brand-line-strong)] hover:text-[var(--brand-text)] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Plus size={14} weight="bold" />
                        {copy.addIsin}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <aside
              className={`${PROPOSAL_CLS.cardSoft} flex flex-col gap-4 p-4 xl:sticky xl:top-24 xl:self-start`}
            >
              <div>
                <p className={UI_CLS.cardEyebrow}>{copy.summaryTitle}</p>
                <p className={`mt-2 ${UI_CLS.contentTextTight}`}>
                  {copy.warning}
                </p>
              </div>

              <div className="rounded-[14px] border border-[var(--brand-line)] bg-[rgba(8,11,17,.46)] p-3">
                {summaryHasContent ? (
                  <div className="space-y-3">
                    <div className="space-y-2">
                      {selectedObjectiveLabels.length ? (
                        <div className="rounded-[10px] border border-[rgba(0,212,138,.22)] bg-[rgba(0,212,138,.07)] px-3 py-2.5">
                          <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                            {copy.summaryDirectionLabel}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {selectedObjectiveLabels.map((label) => (
                              <span
                                key={label}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[rgba(0,212,138,.28)] bg-[rgba(0,212,138,.08)] px-2.5 py-1 text-xs font-extrabold text-[var(--brand-green)]"
                              >
                                <CheckCircle size={14} weight="fill" />
                                {label}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {instrumentChangeCount > 0 ? (
                        <div className="rounded-[10px] border border-[var(--brand-line)] bg-[rgba(26,30,42,.48)] px-3 py-2.5">
                          <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                            {copy.summaryInstruments}
                          </p>
                          <div className="mt-2 flex flex-wrap gap-2 text-xs font-extrabold">
                            {removedRows.length ? (
                              <span className="text-[var(--brand-rose)]">
                                {copy.summaryRemoved}: {removedRows.length}
                              </span>
                            ) : null}
                            {addedIsinRows.length ? (
                              <span className="text-[var(--brand-green)]">
                                {copy.summaryAdded}: {addedIsinRows.length}
                              </span>
                            ) : null}
                            {budgetChangedRows.length ? (
                              <span className="text-[var(--brand-blue)]">
                                {copy.summaryChanged}:{" "}
                                {budgetChangedRows.length}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      ) : null}

                      {preferenceTags.length ? (
                        <div className="rounded-[10px] border border-[var(--brand-line)] bg-[rgba(26,30,42,.48)] px-3 py-2.5">
                          <p className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-text-dim)]">
                            {copy.summaryPreferences}
                          </p>
                          <div className="mt-1.5 flex flex-wrap gap-1.5">
                            {preferenceTags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full border border-[rgba(0,212,138,.25)] bg-[rgba(0,212,138,.07)] px-2.5 py-1 text-xs font-extrabold text-[var(--brand-green)]"
                              >
                                {getPortfolioPreferenceThemeLabel(tag, locale)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {noteText ? (
                        <div className="rounded-[10px] border border-[var(--brand-line)] bg-[rgba(26,30,42,.48)] px-3 py-2.5">
                          <p className="text-xs font-bold text-[var(--brand-text-muted)]">
                            {copy.summaryNote}
                          </p>
                          <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--brand-text-dim)]">
                            {noteText}
                          </p>
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : (
                  <p className="py-6 text-center text-sm font-semibold text-[var(--brand-text-muted)]">
                    {copy.summaryEmpty}
                  </p>
                )}
              </div>

              {normalizedIsinConstraints.length ? (
                <div className="rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-2 text-xs font-bold text-[var(--brand-text-muted)]">
                  ISIN:{" "}
                  <span className="text-[var(--brand-text)]">
                    {normalizedIsinConstraints
                      .map((item) => item.isin)
                      .join(", ")}
                  </span>
                </div>
              ) : null}

              <div className="mt-auto grid gap-2">
                <p className={UI_CLS.cardBodyTight}>{copy.summaryFooter}</p>
                <button
                  type="button"
                  onClick={() => void handleSuggest()}
                  disabled={
                    !canSubmit ||
                    portfolioLoading ||
                    status === "loading" ||
                    applying
                  }
                  className="inline-flex items-center justify-center gap-2 rounded-[8px] px-4 py-3 text-sm font-extrabold transition disabled:cursor-not-allowed disabled:opacity-55"
                  style={primaryBtnStyle()}
                >
                  {actionLabel}
                  <ArrowRight size={16} weight="bold" />
                </button>
              </div>
            </aside>
          </div>
        </section>
      ) : null}

      {error ? (
        <div className="rounded-[12px] border border-[rgba(248,113,113,.32)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-sm font-semibold text-[var(--brand-rose)]">
          {error}
        </div>
      ) : null}

      {!recovery && status === "ready" && data ? (
        <section
          className="rounded-[18px] border p-4 sm:p-5"
          style={cardStyle("glowTeal")}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className={UI_CLS.cardEyebrow}>
                  {isNoActionResult ? copy.noActionTitle : copy.resultTitle}
                </p>
                <span className="rounded-full border border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.08)] px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--brand-green)]">
                  {copy.restoredResult}
                </span>
              </div>
              <h2 className="mt-1 text-xl font-extrabold text-[var(--brand-text)]">
                {fmtMoney(
                  data.proposedPortfolio?.totalAmount ??
                    data.currentPortfolio?.totalAmount,
                  baseCurrency,
                  locale,
                )}
              </h2>
              <p className={`mt-2 ${UI_CLS.contentTextTight}`}>
                {isNoActionResult ? copy.noActionIntro : copy.resultIntro}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setIsDiscardModalOpen(true)}
                disabled={discarding || applying}
                className="inline-flex items-center justify-center rounded-[8px] border border-[rgba(248,113,113,.3)] bg-transparent px-4 py-2 text-sm font-extrabold text-[var(--brand-rose)] transition hover:bg-[rgba(248,113,113,.1)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {copy.discard}
              </button>
              <button
                type="button"
                onClick={() => {
                  setData(null);
                  setStatus("idle");
                  setError(null);
                }}
                className={UI_CLS.secondaryBtn}
              >
                {copy.editRequest}
              </button>
              <Link href={proposalHref} className={UI_CLS.secondaryBtn}>
                {copy.back}
              </Link>
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="space-y-3">
              {data.diagnostics?.summary &&
              (!isDirectResult || isNoActionResult) ? (
                <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <p className={UI_CLS.cardEyebrow}>{copy.initialReading}</p>
                  <p className={`mt-2 ${UI_CLS.contentTextTight}`}>
                    {data.diagnostics.summary}
                  </p>
                </div>
              ) : null}

              {!isDirectResult && !isNoActionResult ? (
                <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <p className={UI_CLS.cardEyebrow}>{copy.direction}</p>
                  {data.proposal?.summary_en ? (
                    <p className={`mt-2 ${UI_CLS.contentTextTight}`}>
                      {data.proposal.summary_en}
                    </p>
                  ) : null}
                  {data.proposal?.strategy_en ? (
                    <p className={`mt-2 ${UI_CLS.contentTextTight}`}>
                      {data.proposal.strategy_en}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {proposalWarnings.length ? (
                <div className="rounded-[14px] border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.08)] p-4">
                  <p className={UI_CLS.cardEyebrow}>
                    {locale === "it" ? "Da considerare" : "Things to consider"}
                  </p>
                  <ul className={`mt-2 space-y-2 ${UI_CLS.contentTextTight}`}>
                    {proposalWarnings.map((warning) => (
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

              {holdingComparison.length ? (
                <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <p className={UI_CLS.cardEyebrow}>{copy.holdingChanges}</p>
                  <div className="mt-3 space-y-2">
                    {holdingComparison.map((holding) => (
                      <div
                        key={holding.isin}
                        className="grid gap-2 rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[var(--brand-text)]">
                            {holding.name}
                          </div>
                          <div className="mt-1 truncate text-xs text-[var(--brand-text-dim)]">
                            {holding.isin}
                          </div>
                        </div>
                        <div className="grid justify-items-start gap-1 sm:justify-items-end">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-extrabold">
                            <span className="text-[var(--brand-text-muted)]">
                              {holding.beforeAmount === null
                                ? "—"
                                : fmtMoney(
                                    holding.beforeAmount,
                                    baseCurrency,
                                    locale,
                                  )}
                            </span>
                            <ArrowRight
                              size={14}
                              weight="bold"
                              className="text-[var(--brand-text-dim)]"
                            />
                            <span
                              className={
                                holding.status === "removed"
                                  ? "text-[var(--brand-rose)]"
                                  : "text-[var(--brand-green)]"
                              }
                            >
                              {holding.afterAmount === null
                                ? "—"
                                : fmtMoney(
                                    holding.afterAmount,
                                    baseCurrency,
                                    locale,
                                  )}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 text-[10px] font-extrabold">
                            <span className="text-[var(--brand-text-muted)]">
                              {holding.before === null
                                ? "—"
                                : `${holding.before.toFixed(1)}%`}
                            </span>
                            <ArrowRight
                              size={12}
                              weight="bold"
                              className="text-[var(--brand-text-dim)]"
                            />
                            <span
                              className={
                                holding.status === "removed"
                                  ? "text-[var(--brand-rose)]"
                                  : "text-[var(--brand-green)]"
                              }
                            >
                              {holding.after === null
                                ? "—"
                                : `${holding.after.toFixed(1)}%`}
                            </span>
                            <span className="rounded-full border border-[var(--brand-line)] px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-[var(--brand-text-muted)]">
                              {holding.status === "added"
                                ? copy.added
                                : holding.status === "removed"
                                  ? copy.removedResult
                                  : holding.status === "changed"
                                    ? copy.weightChanged
                                    : copy.unchanged}
                            </span>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <aside className="space-y-3">
              <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                <p className={UI_CLS.cardEyebrow}>{copy.allocation}</p>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <div className="rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-3">
                    <p className={UI_CLS.cardEyebrow}>
                      {copy.allocationBefore}
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {currentAllocationRows.map((row) => (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[var(--brand-text-muted)]">
                            {allocationLabel(row.key, locale)}
                          </span>
                          <span className="font-extrabold text-[var(--brand-text)]">
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="rounded-[10px] border border-[rgba(0,212,138,.24)] bg-[rgba(0,212,138,.06)] p-3">
                    <p className={UI_CLS.cardEyebrow}>{copy.allocationAfter}</p>
                    <div className="mt-2 space-y-1.5">
                      {allocationRows.map((row) => (
                        <div
                          key={row.key}
                          className="flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="text-[var(--brand-text-muted)]">
                            {allocationLabel(row.key, locale)}
                          </span>
                          <span className="font-extrabold text-[var(--brand-green)]">
                            {row.value}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {!isDirectResult ? (
                <div className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <p className={UI_CLS.cardEyebrow}>{copy.constraints}</p>
                  <div className="mt-3 space-y-2">
                    {constraints.map((item, index) => (
                      <div
                        key={`${item.isin ?? "constraint"}-${index}`}
                        className="rounded-[10px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-3 py-2"
                      >
                        <div className="text-sm font-extrabold text-[var(--brand-text)]">
                          {item.isin}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs font-bold text-[var(--brand-text-muted)]">
                          <span>
                            {copy.actionShort[item.action ?? "add"] ??
                              item.action ??
                              "—"}
                          </span>
                          <span>·</span>
                          <span>
                            {item.inUniverse
                              ? copy.inUniverse
                              : copy.outUniverse}
                          </span>
                        </div>
                        {item.universeLabel ? (
                          <div className="mt-1 truncate text-xs text-[var(--brand-text-dim)]">
                            {item.universeLabel}
                          </div>
                        ) : null}
                      </div>
                    ))}
                    {invalidConstraints.map((item, index) => (
                      <div
                        key={`${item.isin ?? "invalid"}-${index}`}
                        className="rounded-[10px] border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.07)] px-3 py-2"
                      >
                        <div className="text-sm font-extrabold text-[var(--brand-text)]">
                          {item.isin}
                        </div>
                        <div className="mt-1 text-xs font-bold text-[var(--brand-rose)]">
                          {copy.invalidIsin}
                        </div>
                      </div>
                    ))}
                    {!constraints.length && !invalidConstraints.length ? (
                      <p className={UI_CLS.cardBodyTight}>—</p>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </aside>
          </div>
          {data.applyToken ? (
            <div className="mt-5 flex flex-col items-start gap-3 border-t border-[var(--brand-line)] pt-5">
              <PortfolioReplacementHistoryNotice locale={locale} />
              <button
                type="button"
                onClick={() => void handleApply()}
                disabled={applying || Boolean(recovery)}
                className="inline-flex items-center justify-center rounded-[8px] px-4 py-2.5 text-sm font-extrabold transition disabled:cursor-not-allowed disabled:opacity-55"
                style={primaryBtnStyle()}
              >
                {copy.apply}
              </button>
            </div>
          ) : null}
        </section>
      ) : null}
      <ConfirmModal
        open={isDiscardModalOpen}
        title={copy.discardTitle}
        body={copy.discardBody}
        cancelLabel={copy.discardCancel}
        confirmLabel={copy.discardConfirm}
        busy={discarding}
        tone="danger"
        onCancel={() => setIsDiscardModalOpen(false)}
        onConfirm={() => void handleDiscard()}
      />
    </div>
  );
}
