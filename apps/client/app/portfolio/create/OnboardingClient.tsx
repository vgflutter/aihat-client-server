"use client";

import { OnboardingModeChoice } from "@/components/onboarding/OnboardingModeChoice";
import type { OnboardingDraft } from "@/lib/onboarding/contracts";

import { useEffect, useMemo, useState } from "react";
import type { ComponentType, ReactNode } from "react";
import Link from "next/link";

import { useRouter } from "next/navigation";
import { useUiCopy, useUiLocale } from "@/components/i18n/UiLocaleProvider";
import BrandProgressBar from "@/components/BrandProgressBar";
import ConfirmModal from "@/components/ConfirmModal";
import { PortfolioObjectiveQuestion, PortfolioHorizonQuestion } from "@/components/portfolio/PortfolioPurposeQuestions";
import LocalizedMoneyInput from "@/components/forms/LocalizedMoneyInput";
import PreferenceTagInput from "@/components/forms/PreferenceTagInput";
import {
  getRiskProfileQuestionnaire,
  startRiskProfile,
  riskProfileErrorMessage,
} from "@/services/riskProfileService";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { writePortfolioImportContext } from "@/lib/portfolio/import-context";
import { haveSameRiskProfileAnswers } from "@/lib/risk-profile-answers";
import {
  CalendarBlank,
  ChartBar,
  CheckSquare,
  GitBranch,
  Lightning,
  Info,
  SlidersHorizontal,
  Target,
  Wallet,
} from "@phosphor-icons/react";

import type {
  RiskProfileAnswersPayload,
  RiskProfileQuestion,
  RiskProfileQuestionnaire,
  RiskProfileResult,
  RiskProfileSection,
  StoredRiskProfileAnswers,
} from "@/types/riskProfile";
import type {
  Allocation,
  BaseCurrency,
  CurrencyHedge,
  Geo,
  IncomeNeed,
  InvestorDefaults,
  Instruments,
  PlannedWithdrawal,
  PortfolioSetup,
  RiskUsage,
  YieldPreference,
} from "@/types/portfolio";
import { ONBOARDING_CLS as C, UI_CLS } from "@/lib/brand";
import { formatWholeShareAmountError } from "@/lib/portfolio/whole-share-error";
import {
  getPortfolioPreferenceThemeLabel,
  getPortfolioPreferenceThemeOptions,
  normalizePortfolioPreferenceThemeIds,
} from "@/lib/portfolio/preference-themes";

type InvestorObjective = "growth" | "income" | "protection" | "mix";
type TimeHorizon = "short" | "medium" | "long";
type RiskTolerance = "low" | "medium" | "high";
type DrawdownReaction = "sell" | "wait" | "buy";
type RiskCapacity = "low" | "medium" | "high";
type Experience = "none" | "basic" | "intermediate" | "advanced";
type ContributionFrequency = "none" | "monthly" | "quarterly" | "yearly";
type ProfileIncomeNeed = "no" | "maybe" | "yes";
type LiquidityShock30 = "no_problem" | "somewhat" | "big_problem";
type MaxDrawdownComfort = "10" | "20" | "30" | "40" | "no_limit";
type IncomeShockWithdrawal = "no" | "maybe" | "yes";
type WizardStep = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12;
type PortfolioType = "new" | "import";
type AllocationMode = "auto" | "manual";
type GenerationPhase = "idle" | "running" | "error";
type UiCopy = ReturnType<typeof useUiCopy>;
type PortfolioCreateCopy = UiCopy["portfolioCreate"];

const MIN_RECOMMENDED_PORTFOLIO_AMOUNT = 500;
const ALL_EQUITY_ALLOCATION: Allocation = Object.freeze({
  equities: 100,
  bonds: 0,
  commodities: 0,
  cash: 0,
});
const ALL_EQUITY_DIRECTIVE = Object.freeze({
  type: "user_directed_all_equity",
  acknowledged: true,
});

type InvestorProfile = {
  objective?: InvestorObjective;
  horizon?: TimeHorizon;
  riskTolerance?: RiskTolerance;
  drawdownReaction?: DrawdownReaction;
  riskCapacity?: RiskCapacity;
  stabilityVsGrowth?: number;
  maxDrawdownComfort?: MaxDrawdownComfort;
  incomeShockWithdrawal?: IncomeShockWithdrawal;
  initialAmount?: number;
  periodicAmount?: number;
  periodicFrequency?: ContributionFrequency;
  dateConstraintsNote?: string;
  liquidityShock30?: LiquidityShock30;
  incomeNeedShortTerm?: ProfileIncomeNeed;
  experience?: Experience;
  baseCurrency?: BaseCurrency;
};

type RiskAnswerValue = string | string[];
type RiskAnswerState = Record<string, RiskAnswerValue>;
type RiskValidationErrors = Record<string, string>;

type StepMeta = {
  step: WizardStep;
  icon: ComponentType<{ size?: number; weight?: "regular" | "fill" }>;
  phase: "profile" | "bridge" | "portfolio";
};

const PROFILE_STEPS: StepMeta[] = [
  {
    step: 1,
    icon: Target,
    phase: "profile",
  },
  {
    step: 2,
    icon: CalendarBlank,
    phase: "profile",
  },
  {
    step: 3,
    icon: ChartBar,
    phase: "profile",
  },
  {
    step: 4,
    icon: Wallet,
    phase: "profile",
  },
  { step: 5, icon: CheckSquare, phase: "profile" },
];

const BRIDGE_STEP: StepMeta = {
  step: 7,
  icon: GitBranch,
  phase: "bridge",
};

const PORTFOLIO_STEPS: StepMeta[] = [
  {
    step: 8,
    icon: Target,
    phase: "portfolio",
  },
  {
    step: 9,
    icon: Wallet,
    phase: "portfolio",
  },
  {
    step: 10,
    icon: ChartBar,
    phase: "portfolio",
  },
  {
    step: 11,
    icon: SlidersHorizontal,
    phase: "portfolio",
  },
  {
    step: 12,
    icon: Lightning,
    phase: "portfolio",
  },
];

function cx(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function riskAnswersFromStoredAnswers(
  storedAnswers: StoredRiskProfileAnswers | null,
): RiskAnswerState {
  if (!storedAnswers) return {};

  const entries: Array<[string, RiskAnswerValue]> = [];

  Object.entries(storedAnswers).forEach(([questionId, value]) => {
    if (typeof value === "string") {
      entries.push([questionId, value]);
      return;
    }

    if (Array.isArray(value)) {
      const answerIds = value.filter(
        (item): item is string => typeof item === "string",
      );
      if (answerIds.length) entries.push([questionId, answerIds]);
      return;
    }

    if (!isRecord(value)) return;

    const answerId = value.answerId;
    if (typeof answerId === "string") {
      entries.push([questionId, answerId]);
      return;
    }

    const answerIds = value.answerIds;
    if (Array.isArray(answerIds)) {
      const normalized = answerIds.filter(
        (item): item is string => typeof item === "string",
      );
      if (normalized.length) entries.push([questionId, normalized]);
    }
  });

  return Object.fromEntries(entries);
}

function riskSectionForStep(
  questionnaire: RiskProfileQuestionnaire | null,
  step: WizardStep,
) {
  if (!questionnaire || step < 1 || step > 4) return null;
  return questionnaire.sections[step - 1] ?? null;
}

function riskQuestionError(
  question: RiskProfileQuestion,
  answers: RiskAnswerState,
) {
  if (!question.required) return null;

  const value = answers[question.id];
  if (question.type === "single_select") {
    return typeof value === "string" && value ? null : "Campo obbligatorio";
  }

  if (!Array.isArray(value) || value.length === 0) return "Campo obbligatorio";
  if (
    question.id === "instrumentExperience" &&
    value.includes("none") &&
    value.length > 1
  ) {
    return "Se selezioni Nessuno, non puoi selezionare altri strumenti";
  }

  return null;
}

function validateRiskSection(
  section: RiskProfileSection | null,
  answers: RiskAnswerState,
) {
  if (!section) return {};

  return Object.fromEntries(
    section.questions.flatMap((question) => {
      const error = riskQuestionError(question, answers);
      return error ? [[question.id, error]] : [];
    }),
  );
}

function validateRiskQuestionnaire(
  questionnaire: RiskProfileQuestionnaire | null,
  answers: RiskAnswerState,
) {
  if (!questionnaire) return {};

  return Object.fromEntries(
    questionnaire.sections.flatMap((section) =>
      Object.entries(validateRiskSection(section, answers)),
    ),
  );
}

function buildRiskAnswersPayload(
  questionnaire: RiskProfileQuestionnaire,
  answers: RiskAnswerState,
): RiskProfileAnswersPayload {
  const questionIds = new Set(
    questionnaire.sections.flatMap((section) =>
      section.questions.map((question) => question.id),
    ),
  );

  return Object.fromEntries(
    Object.entries(answers).filter(([questionId]) =>
      questionIds.has(questionId),
    ),
  ) as RiskProfileAnswersPayload;
}

function riskProfileInfoFromSavedResult(
  result: RiskProfileResult,
): NonNullable<InvestorDefaults["riskProfile"]> {
  const limits = Object.fromEntries(
    Object.entries(result.constructionPolicy.limits).filter(
      ([, value]) => typeof value === "number",
    ),
  ) as Record<string, number>;

  return {
    profile: { code: result.profile.code, label: result.profile.label },
    constructionPolicy: { limits },
  };
}

function baseCurrencyFromRiskAnswerState(
  answers: RiskAnswerState,
): BaseCurrency | undefined {
  const value = answers.financialBaseCurrency;
  if (
    value === "CHF" ||
    value === "EUR" ||
    value === "USD" ||
    value === "GBP"
  ) {
    return value;
  }
  return undefined;
}

function selectedRiskAnswerIds(
  question: RiskProfileQuestion,
  answers: RiskAnswerState,
) {
  const value = answers[question.id];
  if (question.type === "multi_select") {
    return Array.isArray(value) ? value : [];
  }
  return typeof value === "string" && value ? [value] : [];
}

function riskAnswerLabel(question: RiskProfileQuestion, answerId: string) {
  return (
    question.answers.find((answer) => answer.answerId === answerId)?.label ??
    answerId
  );
}

function riskStepperLabel(
  item: StepMeta,
  copy: PortfolioCreateCopy,
  questionnaire?: RiskProfileQuestionnaire | null,
) {
  const stepKey = String(item.step) as keyof PortfolioCreateCopy["steps"];
  const localizedStepperLabel =
    copy.stepperLabels[stepKey as keyof PortfolioCreateCopy["stepperLabels"]];

  if (localizedStepperLabel) return localizedStepperLabel;

  if (item.step >= 1 && item.step <= 4) {
    return (
      questionnaire?.sections[item.step - 1]?.title ??
      copy.steps[stepKey]?.label
    );
  }
  return copy.steps[stepKey]?.label ?? "";
}

async function savePortfolio(setup: PortfolioSetup) {
  const response = await fetch("/api/bff/portfolio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      portfolioInput: setup,
      ...(setup.riskUsage === "all_equity"
        ? { portfolioConstructionDirective: ALL_EQUITY_DIRECTIVE }
        : {}),
    }),
  });

  const data = await response.json().catch(() => null);
  if (!response.ok) return { ok: false, data };
  return { ok: true, data };
}

const PORTFOLIO_CONSTRAINTS_UNAVAILABLE_ERROR =
  "PORTFOLIO_CANDIDATE_UNIVERSE_TOO_SMALL_FOR_CONSTRAINTS";

function portfolioGenerationErrorCode(data: unknown) {
  const payload =
    data && typeof data === "object"
      ? (data as { code?: unknown; error?: unknown })
      : null;
  if (typeof payload?.code === "string") return payload.code;
  return typeof payload?.error === "string" ? payload.error : "";
}

function portfolioGenerationErrorMessage(
  data: unknown,
  errors: ReturnType<typeof useUiCopy>["portfolioCreate"]["errors"],
  locale: UiLocale,
) {
  const code = portfolioGenerationErrorCode(data);

  if (code === PORTFOLIO_CONSTRAINTS_UNAVAILABLE_ERROR) {
    return errors.generateConstraintsUnavailable;
  }

  if (code === "PORTFOLIO_ENRICHMENT_INCOMPLETE") {
    return errors.generateIncompleteMarketData;
  }

  if (code === "PORTFOLIO_MARKET_DATA_UNAVAILABLE") {
    return errors.generateMarketDataUnavailable;
  }

  if (code === "AI_PROVIDER_UNAVAILABLE") {
    return errors.generateAiUnavailable;
  }

  if (
    code === "PORTFOLIO_AMOUNT_TOO_LOW" ||
    code === "PORTFOLIO_AMOUNT_TOO_LOW_FOR_WHOLE_SHARES"
  ) {
    return (
      formatWholeShareAmountError(data, locale, errors.generateAmountTooLow) ??
      errors.generateAmountTooLow
    );
  }

  if (code === "PORTFOLIO_EXECUTABLE_UNIVERSE_TOO_SMALL") {
    return errors.generateUniverseTooSmall;
  }

  if (
    code === "PORTFOLIO_BASE_CURRENCY_REQUIRED" ||
    code === "PORTFOLIO_AMOUNT_REQUIRED"
  ) {
    return errors.generateMissingSetup;
  }

  if (
    code === "PORTFOLIO_LIMIT_REACHED" ||
    code === "PORTFOLIO_PREMIUM_REQUIRED"
  ) {
    return errors.portfolioLimitReached;
  }

  if (
    code === "PORTFOLIO_ALL_EQUITY_DIRECTIVE_INVALID" ||
    code === "PORTFOLIO_ALL_EQUITY_ACKNOWLEDGEMENT_REQUIRED" ||
    code === "PORTFOLIO_ALL_EQUITY_DIRECTIVE_NOT_ALLOWED"
  ) {
    return errors.generateAllEquityInvalid;
  }

  return errors.generatePortfolio;
}

function buildInitialPortfolio(
  investorDefaults: InvestorDefaults,
  initialProfile: InvestorProfile | null,
): PortfolioSetup {
  const amount =
    positiveNumber(investorDefaults.initialAmount) ??
    positiveNumber(initialProfile?.initialAmount);

  return {
    baseCurrency: resolveBaseCurrency({
      portfolio: {},
      profile: initialProfile,
      investorDefaults,
    }),
    geos: ["global"],
    riskUsage: "auto",
    instruments: "dont_know",
    currencyHedge: "dont_know",
    amount,
  };
}

function positiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function validInitialPortfolioAmount(value: unknown) {
  const amount = positiveNumber(value);
  return typeof amount === "number" &&
    amount >= MIN_RECOMMENDED_PORTFOLIO_AMOUNT
    ? amount
    : undefined;
}

function hasValidPlannedWithdrawal(withdrawal?: PlannedWithdrawal) {
  return Boolean(
    positiveNumber(withdrawal?.amount) &&
    withdrawal?.date &&
    withdrawal.probability,
  );
}

function normalizedPlannedWithdrawals(portfolio: PortfolioSetup) {
  const withdrawals = (portfolio.plannedWithdrawals ?? [])
    .filter(hasValidPlannedWithdrawal)
    .map((withdrawal) => ({
      amount: withdrawal.amount,
      date: withdrawal.date,
      probability: withdrawal.probability,
    }));
  return withdrawals.length ? withdrawals : undefined;
}

function updateFirstPlannedWithdrawal(
  plannedWithdrawals: PlannedWithdrawal[] | undefined,
  patch: Partial<PlannedWithdrawal>,
) {
  return [
    { ...(plannedWithdrawals?.[0] ?? {}), ...patch },
    ...(plannedWithdrawals?.slice(1) ?? []),
  ];
}

function yieldPreferenceForIncomeNeed(
  incomeNeed?: IncomeNeed,
  explicit?: YieldPreference,
): YieldPreference | undefined {
  if (explicit) return explicit;
  if (incomeNeed === "none") return "accumulation";
  if (incomeNeed === "nice_to_have" || incomeNeed === "important") {
    return "distribution";
  }
  if (incomeNeed === "unknown") return "dont_know";
  return undefined;
}

function resolvePortfolioAmount({
  portfolio,
  profile,
  investorDefaults,
}: {
  portfolio: PortfolioSetup;
  profile: InvestorProfile;
  investorDefaults: InvestorDefaults;
}) {
  return (
    positiveNumber(portfolio.amount) ??
    positiveNumber(profile.initialAmount) ??
    positiveNumber(investorDefaults.initialAmount)
  );
}

function resolveBaseCurrency({
  portfolio,
  profile,
  investorDefaults,
}: {
  portfolio: Pick<PortfolioSetup, "baseCurrency">;
  profile: Pick<InvestorProfile, "baseCurrency"> | null;
  investorDefaults: InvestorDefaults;
}): BaseCurrency {
  return (
    portfolio.baseCurrency ??
    profile?.baseCurrency ??
    investorDefaults.baseCurrency ??
    "CHF"
  );
}

function allocationSum(allocation?: Allocation) {
  if (!allocation) return 0;
  return (
    (allocation.equities ?? 0) +
    (allocation.bonds ?? 0) +
    (allocation.commodities ?? 0) +
    (allocation.cash ?? 0)
  );
}

function validAllocation(allocation?: Allocation) {
  return allocation && allocationSum(allocation) === 100
    ? allocation
    : undefined;
}

function buildPortfolioPayload({
  portfolio,
  profile,
  investorDefaults,
  allocationMode,
}: {
  portfolio: PortfolioSetup;
  profile: InvestorProfile;
  investorDefaults: InvestorDefaults;
  allocationMode: AllocationMode;
}): PortfolioSetup {
  const resolvedAmount = resolvePortfolioAmount({
    portfolio,
    profile,
    investorDefaults,
  });
  const payload: PortfolioSetup = {
    objective: portfolio.objective,
    horizonBucket: portfolio.horizonBucket,
    riskUsage: portfolio.riskUsage ?? "auto",
    incomeNeed: portfolio.incomeNeed,
    yieldPreference: yieldPreferenceForIncomeNeed(
      portfolio.incomeNeed,
      portfolio.yieldPreference,
    ),
    amount: resolvedAmount,
    baseCurrency: resolveBaseCurrency({
      portfolio,
      profile,
      investorDefaults,
    }),
    currencyHedge: portfolio.currencyHedge ?? "dont_know",
    geos: portfolio.geos?.length ? portfolio.geos : ["global"],
    instruments: portfolio.instruments ?? "dont_know",
    plannedWithdrawals: normalizedPlannedWithdrawals(portfolio),
    allocation:
      portfolio.riskUsage === "all_equity"
        ? { ...ALL_EQUITY_ALLOCATION }
        : allocationMode === "manual"
        ? validAllocation(portfolio.allocation)
        : undefined,
    preferenceTags: portfolio.preferenceTags?.length
      ? portfolio.preferenceTags
      : undefined,
    note: portfolio.note?.trim() || undefined,
  };

  return Object.fromEntries(
    Object.entries(payload).filter(([, value]) => value !== undefined),
  ) as PortfolioSetup;
}

function formatMoney(
  value?: number,
  locale: UiLocale = "it",
  currency?: string | null,
) {
  if (typeof value !== "number" || Number.isNaN(value)) return "—";
  const formatted = value.toLocaleString(locale === "it" ? "it-IT" : "en-US");
  const normalizedCurrency =
    typeof currency === "string" &&
    /^[A-Z]{3}$/.test(currency.trim().toUpperCase())
      ? currency.trim().toUpperCase()
      : null;
  return normalizedCurrency ? `${normalizedCurrency} ${formatted}` : formatted;
}

function formatAllocationReview(
  allocation: Allocation | undefined,
  copy: ReturnType<typeof useUiCopy>["portfolioBuilder"],
) {
  if (!allocation) return `— (${copy.review.automatic})`;

  const rows = [
    [copy.allocation.equities.replace(" (%)", ""), allocation.equities],
    [copy.allocation.bonds.replace(" (%)", ""), allocation.bonds],
    [copy.allocation.commodities.replace(" (%)", ""), allocation.commodities],
    [copy.allocation.cash.replace(" (%)", ""), allocation.cash],
  ].filter(([, value]) => typeof value === "number") as Array<[string, number]>;

  if (!rows.length) return `— (${copy.review.automatic})`;

  return rows.map(([label, value]) => `${label} ${value}%`).join(" · ");
}

function getAllocationCompatibilityWarnings({
  allocation,
  riskProfile,
  copy,
}: {
  allocation: Allocation | undefined;
  riskProfile: InvestorDefaults["riskProfile"];
  copy: ReturnType<typeof useUiCopy>["portfolioBuilder"];
}) {
  if (!allocation || allocationSum(allocation) !== 100) return [];

  const constructionLimits = riskProfile?.constructionPolicy.limits ?? {};
  const warnings: string[] = [];
  const maxEquityPct = constructionLimits.maxEquityPct;
  const maxCommoditiesPct = constructionLimits.maxCommoditiesPct;

  if (
    typeof maxEquityPct === "number" &&
    typeof allocation.equities === "number" &&
    allocation.equities > maxEquityPct
  ) {
    warnings.push(copy.allocation.warnings.equity);
  }
  if (
    typeof maxCommoditiesPct === "number" &&
    typeof allocation.commodities === "number" &&
    allocation.commodities > maxCommoditiesPct
  ) {
    warnings.push(copy.allocation.warnings.commodities);
  }
  return warnings;
}

function formatWithdrawalReview(
  plannedWithdrawals: PlannedWithdrawal[] | undefined,
  copy: ReturnType<typeof useUiCopy>["portfolioBuilder"],
  locale: UiLocale,
  currency?: string | null,
) {
  const withdrawals = (plannedWithdrawals ?? []).filter(
    hasValidPlannedWithdrawal,
  );
  if (!withdrawals.length) return copy.review.none;

  return withdrawals
    .map((withdrawal) => {
      const amount = formatMoney(withdrawal.amount, locale, currency);
      const probability = labelFromMap(
        copy.labels.withdrawalProbability,
        withdrawal.probability,
        "",
      );
      return [amount, withdrawal.date, probability].filter(Boolean).join(" · ");
    })
    .join("; ");
}

function labelFromMap<T extends string>(
  map: Readonly<Partial<Record<T, string>>>,
  value: T | undefined,
  fallback = "—",
) {
  return value ? (map[value] ?? fallback) : fallback;
}

function canContinueStep(
  step: WizardStep,
  profile: InvestorProfile,
  portfolio: PortfolioSetup,
  allocationMode: AllocationMode,
) {
  if (step === 0) return true;
  if (step === 1) return !!profile.objective && !!profile.incomeNeedShortTerm;
  if (step === 2) return !!profile.horizon;
  if (step === 3) {
    return (
      !!profile.riskTolerance &&
      !!profile.drawdownReaction &&
      !!profile.riskCapacity &&
      !!profile.maxDrawdownComfort &&
      typeof profile.stabilityVsGrowth === "number"
    );
  }
  if (step === 4) {
    const hasInitial =
      typeof profile.initialAmount === "number" && profile.initialAmount > 0;
    const hasPeriodic =
      profile.periodicFrequency &&
      profile.periodicFrequency !== "none" &&
      typeof profile.periodicAmount === "number" &&
      profile.periodicAmount > 0;

    return (
      (hasInitial || hasPeriodic) &&
      !!profile.liquidityShock30 &&
      !!profile.incomeShockWithdrawal
    );
  }
  if (step === 5) return true;
  if (step === 7) return true;
  if (step === 8) return Boolean(portfolio.objective && portfolio.incomeNeed);
  if (step === 9) {
    const withdrawalValid = (portfolio.plannedWithdrawals ?? []).every(
      (withdrawal) =>
        Object.keys(withdrawal).length === 0 ||
        hasValidPlannedWithdrawal(withdrawal),
    );
    return Boolean(
      portfolio.horizonBucket &&
      validInitialPortfolioAmount(portfolio.amount) &&
      withdrawalValid,
    );
  }
  if (step === 10) return Boolean(portfolio.riskUsage);
  if (step === 11) {
    return (
      allocationMode === "auto" || allocationSum(portfolio.allocation) === 100
    );
  }
  if (step === 12) return !!validInitialPortfolioAmount(portfolio.amount);
  return true;
}

export default function OnboardingClient({
  investorDefaults,
  hasSavedRiskProfile,
  initialRiskAnswers,
  initialProfileInput,
  avatarEnabled = false,
  avatarDraft,
  avatarError,
  avatarAbandoned = false,
}: {
  investorDefaults: InvestorDefaults;
  hasSavedRiskProfile: boolean;
  initialRiskAnswers: StoredRiskProfileAnswers | null;
  initialProfileInput: InvestorProfile | null;
  avatarEnabled?: boolean;
  avatarDraft?: OnboardingDraft;
  avatarError?: string;
  avatarAbandoned?: boolean;
}) {
  const router = useRouter();
  const { locale } = useUiLocale();
  const copy = useUiCopy();
  const createCopy = copy.portfolioCreate;
  const initialStep: WizardStep = avatarDraft?.riskAnswers ? 5 : avatarDraft?.portfolioType === "import" ? 7 : avatarDraft?.allEquityRequested ? 10 : avatarDraft?.portfolio ? 12 : hasSavedRiskProfile ? 7 : 0;
  const initialRiskAnswerState = useMemo(
    () => riskAnswersFromStoredAnswers(initialRiskAnswers),
    [initialRiskAnswers],
  );

  const [modeChosen, setModeChosen] = useState(
    Boolean(avatarDraft || avatarError || (hasSavedRiskProfile && !avatarEnabled)),
  );
  const [continueWithAvatar, setContinueWithAvatar] = useState(
    Boolean(avatarDraft?.riskAnswers),
  );
  const [currentStep, setCurrentStep] = useState<WizardStep>(initialStep);
  const [furthestStep, setFurthestStep] = useState<WizardStep>(initialStep);
  const [profile] = useState<InvestorProfile>(initialProfileInput ?? {});
  const [activeRiskProfile, setActiveRiskProfile] = useState<
    InvestorDefaults["riskProfile"]
  >(investorDefaults.riskProfile ?? null);
  const [portfolio, setPortfolio] = useState<PortfolioSetup>(() =>
    avatarDraft?.portfolio ?? buildInitialPortfolio(investorDefaults, initialProfileInput),
  );
  const [profileSaved, setProfileSaved] = useState(hasSavedRiskProfile && !avatarDraft?.riskAnswers);
  const [riskQuestionnaire, setRiskQuestionnaire] =
    useState<RiskProfileQuestionnaire | null>(null);
  const [riskQuestionnaireLoading, setRiskQuestionnaireLoading] =
    useState(true);
  const [riskQuestionnaireError, setRiskQuestionnaireError] = useState<
    string | null
  >(null);
  const [riskAnswers, setRiskAnswers] = useState<RiskAnswerState>(
    avatarDraft?.riskAnswers ?? initialRiskAnswerState,
  );
  const [lastSavedRiskAnswers, setLastSavedRiskAnswers] =
    useState<RiskAnswerState>(initialRiskAnswerState);
  const [riskValidationErrors, setRiskValidationErrors] =
    useState<RiskValidationErrors>({});
  const [portfolioType, setPortfolioType] = useState<PortfolioType>(avatarDraft?.portfolioType ?? "new");
  const [allocationMode, setAllocationMode] = useState<AllocationMode>(
    portfolio.allocation ? "manual" : "auto",
  );
  const [phase, setPhase] = useState<GenerationPhase>("idle");
  const [generationStep, setGenerationStep] = useState(0);
  const [generationErrorCode, setGenerationErrorCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function loadRiskQuestionnaire() {
      setRiskQuestionnaireLoading(true);
      setRiskQuestionnaireError(null);

      try {
        const loadedQuestionnaire = await getRiskProfileQuestionnaire();
        if (!cancelled) setRiskQuestionnaire(loadedQuestionnaire);
      } catch {
        if (!cancelled) {
          setRiskQuestionnaireError(
            "Errore durante il caricamento del questionario",
          );
        }
      } finally {
        if (!cancelled) setRiskQuestionnaireLoading(false);
      }
    }

    loadRiskQuestionnaire();

    return () => {
      cancelled = true;
    };
  }, []);

  const canContinue = useMemo(() => {
    if (currentStep >= 1 && currentStep <= 4) {
      const section = riskSectionForStep(riskQuestionnaire, currentStep);
      return (
        Boolean(section) &&
        Object.keys(validateRiskSection(section, riskAnswers)).length === 0
      );
    }

    if (currentStep === 5) {
      return (
        Boolean(riskQuestionnaire) &&
        Object.keys(validateRiskQuestionnaire(riskQuestionnaire, riskAnswers))
          .length === 0
      );
    }

    return canContinueStep(currentStep, profile, portfolio, allocationMode);
  }, [
    allocationMode,
    currentStep,
    portfolio,
    profile,
    riskAnswers,
    riskQuestionnaire,
  ]);

  function updatePortfolio(patch: Partial<PortfolioSetup>) {
    setPortfolio((current) => ({ ...current, ...patch }));
  }

  function setSingleRiskAnswer(questionId: string, answerId: string) {
    setRiskAnswers((current) => ({ ...current, [questionId]: answerId }));
    setRiskValidationErrors((current) => {
      const next = { ...current };
      delete next[questionId];
      return next;
    });
    setError(null);
  }

  function toggleMultiRiskAnswer(questionId: string, answerId: string) {
    setRiskAnswers((current) => {
      const currentValues = Array.isArray(current[questionId])
        ? (current[questionId] as string[])
        : [];
      const isSelected = currentValues.includes(answerId);
      let nextValues = isSelected
        ? currentValues.filter((value) => value !== answerId)
        : [...currentValues, answerId];

      if (questionId === "instrumentExperience") {
        if (answerId === "none" && !isSelected) {
          nextValues = ["none"];
        } else if (answerId !== "none") {
          nextValues = nextValues.filter((value) => value !== "none");
        }
      }

      return { ...current, [questionId]: nextValues };
    });
    setRiskValidationErrors((current) => {
      const next = { ...current };
      delete next[questionId];
      return next;
    });
    setError(null);
  }

  function goToStep(step: WizardStep) {
    if (step === currentStep) return;

    if (profileSaved && currentStep >= 7 && step < 7) return;
    const canOpenPhaseTwo = profileSaved;
    if (!canOpenPhaseTwo && step >= 7) return;
    if (step > furthestStep && step !== 1) return;

    setCurrentStep(step);
    setError(null);
    scrollTop();
  }

  function advanceTo(step: WizardStep) {
    setCurrentStep(step);
    setFurthestStep((current) => (step > current ? step : current));
    setError(null);
    scrollTop();
  }

  function scrollTop() {
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  function goPrev() {
    if (profileSaved && currentStep === 7) return;
    const prev = (
      currentStep === 7 ? 5 : Math.max(0, currentStep - 1)
    ) as WizardStep;
    setCurrentStep(prev);
    setError(null);
    scrollTop();
  }

  async function saveProfileAndUnlockPortfolio() {
    if (!riskQuestionnaire || savingProfile) return;

    const errors = validateRiskQuestionnaire(riskQuestionnaire, riskAnswers);
    setRiskValidationErrors(errors);
    if (Object.keys(errors).length > 0) {
      const firstInvalidSectionIndex = riskQuestionnaire.sections.findIndex(
        (section) => section.questions.some((question) => errors[question.id]),
      );
      setCurrentStep(Math.max(1, firstInvalidSectionIndex + 1) as WizardStep);
      return;
    }

    if (
      profileSaved &&
      haveSameRiskProfileAnswers(
        riskQuestionnaire,
        riskAnswers,
        lastSavedRiskAnswers,
      )
    ) {
      const profileBaseCurrency = baseCurrencyFromRiskAnswerState(riskAnswers);
      setPortfolio((current) => ({
        ...current,
        baseCurrency: profileBaseCurrency ?? current.baseCurrency,
        geos: current.geos?.length ? current.geos : ["global"],
      }));
      advanceTo(7);
      return;
    }

    setError(null);
    setSavingProfile(true);

    try {
      const riskResult = await startRiskProfile({
        answers: buildRiskAnswersPayload(riskQuestionnaire, riskAnswers),
      });
      if (!riskResult?.result) {
        setError(createCopy.errors.saveProfile);
        return;
      }

      const profileBaseCurrency = baseCurrencyFromRiskAnswerState(riskAnswers);
      setActiveRiskProfile(riskProfileInfoFromSavedResult(riskResult.result));
      setLastSavedRiskAnswers(riskAnswers);
      setProfileSaved(true);
      setPortfolio((current) => ({
        ...current,
        baseCurrency: profileBaseCurrency ?? current.baseCurrency,
        geos: current.geos?.length ? current.geos : ["global"],
      }));
      advanceTo(7);
    } catch (error) {
      setError(riskProfileErrorMessage(error, createCopy.errors.saveProfileNetwork));
    } finally {
      setSavingProfile(false);
    }
  }

  async function generate() {
    if (!canContinueStep(12, profile, portfolio, allocationMode)) return;

    const resolvedAmount = resolvePortfolioAmount({
      portfolio,
      profile,
      investorDefaults,
    });

    if (!validInitialPortfolioAmount(resolvedAmount)) {
      setCurrentStep(8);
      setFurthestStep((current) => (current < 8 ? 8 : current));
      setError(createCopy.errors.generateMissingSetup);
      scrollTop();
      return;
    }

    setError(null);
    setGenerationErrorCode("");
    setPhase("running");
    setGenerationStep(0);

    const timers = createCopy.generation.steps.map((_, idx) =>
      window.setTimeout(() => setGenerationStep(idx + 1), 550 + idx * 700),
    );

    try {
      const finalPortfolio = buildPortfolioPayload({
        portfolio: {
          ...portfolio,
          amount: resolvedAmount,
        },
        profile,
        investorDefaults,
        allocationMode,
      });

      const portfolioResult = await savePortfolio(finalPortfolio);
      if (!portfolioResult.ok) {
        setGenerationErrorCode(
          portfolioGenerationErrorCode(portfolioResult.data),
        );
        setError(
          portfolioGenerationErrorMessage(
            portfolioResult.data,
            createCopy.errors,
            locale,
          ),
        );
        setPhase("error");
        return;
      }

      const payload =
        portfolioResult.data && typeof portfolioResult.data === "object"
          ? (portfolioResult.data as { portfolioId?: unknown })
          : null;
      const portfolioId =
        typeof payload?.portfolioId === "string" ? payload.portfolioId : "";
      const target = portfolioId
        ? `/portfolio/proposal?portfolioId=${encodeURIComponent(portfolioId)}`
        : "/portfolio/proposal";
      clearProposalPageCache();
      window.setTimeout(() => router.push(target), 900);
    } catch {
      setGenerationErrorCode("");
      setError(createCopy.errors.generateNetwork);
      setPhase("error");
    } finally {
      timers.forEach(window.clearTimeout);
    }
  }

  function reviewPortfolioChoices() {
    setPhase("idle");
    setGenerationStep(0);
    setGenerationErrorCode("");
    setError(null);
    setCurrentStep(8);
    scrollTop();
  }

  async function handleNext() {
    if (!canContinue) return;

    if (currentStep === 0) {
      advanceTo(1);
      return;
    }
    if (currentStep >= 1 && currentStep <= 4) {
      const section = riskSectionForStep(riskQuestionnaire, currentStep);
      const errors = validateRiskSection(section, riskAnswers);
      setRiskValidationErrors((current) => ({ ...current, ...errors }));
      if (Object.keys(errors).length > 0) return;

      advanceTo((currentStep + 1) as WizardStep);
      return;
    }
    if (currentStep === 5) {
      const errors = validateRiskQuestionnaire(riskQuestionnaire, riskAnswers);
      setRiskValidationErrors(errors);
      if (Object.keys(errors).length > 0) return;

      await saveProfileAndUnlockPortfolio();
      return;
    }
    if (currentStep === 7) {
      if (portfolioType === "import") {
        writePortfolioImportContext(
          buildPortfolioPayload({
            portfolio,
            profile,
            investorDefaults,
            allocationMode,
          }),
        );
        router.push("/portfolio/import?mode=new");
        return;
      }
      advanceTo(8);
      return;
    }
    if (currentStep >= 8 && currentStep <= 11) {
      advanceTo((currentStep + 1) as WizardStep);
      return;
    }
    await generate();
  }

  const showModeChoice = phase === "idle" && (
    currentStep === 0 ||
    (currentStep === 7 && (!modeChosen || (avatarEnabled && continueWithAvatar)))
  );

  function startQuestionnaire() {
    setModeChosen(true);
    setContinueWithAvatar(false);
    advanceTo(currentStep === 0 ? 1 : 7);
  }

  const nextLabel = getNextLabel(
    currentStep,
    savingProfile,
    portfolioType,
    createCopy,
  );
  const portfolioOnlyNavigation = profileSaved && currentStep >= 7;
  const showBack =
    currentStep > 0 && !(portfolioOnlyNavigation && currentStep === 7);

  return (
    <div className={C.shell}>
      <header className={C.topbar}>
        <div className={C.logo}>
          <span className={C.logoDot} />
          <span>unmatt</span>
        </div>
        <div className={C.topbarRight}>
          <button
            type="button"
            className={C.topbarLink}
            onClick={() => router.push("/dashboard")}
          >
            ← {createCopy.topbar.dashboard}
          </button>
          <Link href="/dashboard" className={C.topbarButton}>Torna al progetto</Link>
        </div>
      </header>

      {!showModeChoice && (
        <StepperBar
          currentStep={currentStep}
          profileSaved={profileSaved}
          portfolioOnly={portfolioOnlyNavigation}
          onGo={goToStep}
          copy={createCopy}
          questionnaire={riskQuestionnaire}
        />
      )}

      <section className={C.main}>
        <div className={showModeChoice ? "w-full max-w-[1000px]" : "w-full max-w-[760px]"}>
          {showModeChoice ? (
            <OnboardingModeChoice
              flow={profileSaved ? "portfolio" : "risk"}
              target="create"
              avatarEnabled={avatarEnabled}
              continueWithAvatar={continueWithAvatar}
              resumeQuestionnaire={currentStep === 0 && Object.keys(riskAnswers).length > 0}
              onQuestionnaire={startQuestionnaire}
            />
          ) : null}
          {avatarError && <p role="alert" className={C.error}>{avatarError}</p>}
          {avatarAbandoned && <p role="status" className="mb-5 text-sm text-[var(--brand-text-muted)]">{copy.onboardingChoice.abandoned}</p>}
          {avatarDraft && !showModeChoice && <p className="mb-5 rounded-xl border border-[var(--brand-line)] p-4 text-sm text-[var(--brand-text-muted)]">{avatarDraft.allEquityRequested ? copy.onboardingChoice.reviewAllEquity : copy.onboardingChoice.reviewPortfolioDraft}</p>}
          {!showModeChoice && (
            <>
              {renderStep({
                currentStep,
                portfolio,
                investorDefaults,
                riskProfile: activeRiskProfile,
                portfolioType,
                allocationMode,
                riskQuestionnaire,
                riskQuestionnaireLoading,
                riskQuestionnaireError,
                riskAnswers,
                riskValidationErrors,
                onSingleRiskAnswer: setSingleRiskAnswer,
                onMultiRiskAnswer: toggleMultiRiskAnswer,
                onPortfolioChange: updatePortfolio,
                onPortfolioTypeChange: setPortfolioType,
                onAllocationModeChange: setAllocationMode,
                copy,
              })}

              {error && phase === "idle" ? (
                <div className={C.error}>{error}</div>
              ) : null}

              <div className={C.nav}>
                <div className={C.navLeft}>
                  {currentStep === 0
                    ? createCopy.nav.initialHint
                    : currentStep <= 6
                      ? createCopy.nav.profilePhase
                      : createCopy.nav.portfolioPhase}
                </div>
                <div className={C.btnGroup}>
                  {showBack ? (
                    <button
                      type="button"
                      className={cx(C.btn, C.btnBack)}
                      onClick={goPrev}
                    >
                      ← {createCopy.nav.back}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={cx(
                      C.btn,
                      currentStep === 12
                        ? C.btnBuild
                        : currentStep === 5
                          ? C.btnBuild
                          : C.btnNext,
                    )}
                    disabled={!canContinue || savingProfile}
                    onClick={() => {
                      void handleNext();
                    }}
                  >
                    {nextLabel}
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </section>

      {phase !== "idle" ? (
        <GenerationOverlay
          activeCount={generationStep}
          error={phase === "error" ? error : null}
          onRetry={generate}
          reviewChoices={
            generationErrorCode === PORTFOLIO_CONSTRAINTS_UNAVAILABLE_ERROR
          }
          onReviewChoices={reviewPortfolioChoices}
          copy={createCopy}
        />
      ) : null}

      {savingProfile ? <ProfileSavingOverlay copy={createCopy} /> : null}
    </div>
  );
}

function renderStep({
  currentStep,
  portfolio,
  investorDefaults,
  riskProfile,
  portfolioType,
  allocationMode,
  riskQuestionnaire,
  riskQuestionnaireLoading,
  riskQuestionnaireError,
  riskAnswers,
  riskValidationErrors,
  onSingleRiskAnswer,
  onMultiRiskAnswer,
  onPortfolioChange,
  onPortfolioTypeChange,
  onAllocationModeChange,
  copy,
}: {
  currentStep: WizardStep;
  portfolio: PortfolioSetup;
  investorDefaults: InvestorDefaults;
  riskProfile: InvestorDefaults["riskProfile"];
  portfolioType: PortfolioType;
  allocationMode: AllocationMode;
  riskQuestionnaire: RiskProfileQuestionnaire | null;
  riskQuestionnaireLoading: boolean;
  riskQuestionnaireError: string | null;
  riskAnswers: RiskAnswerState;
  riskValidationErrors: RiskValidationErrors;
  onSingleRiskAnswer: (questionId: string, answerId: string) => void;
  onMultiRiskAnswer: (questionId: string, answerId: string) => void;
  onPortfolioChange: (patch: Partial<PortfolioSetup>) => void;
  onPortfolioTypeChange: (value: PortfolioType) => void;
  onAllocationModeChange: (value: AllocationMode) => void;
  copy: UiCopy;
}) {
  const createCopy = copy.portfolioCreate;

  if (currentStep === 1) {
    const section = riskSectionForStep(riskQuestionnaire, currentStep);
    return (
      <StepShell
        eyebrow="PROFILO · 1 DI 6"
        title={section?.title ?? "Profilo investitore"}
        sub="Rispondi alle domande del questionario."
      >
        <RiskQuestionnaireSectionStep
          section={section}
          loading={riskQuestionnaireLoading}
          loadError={riskQuestionnaireError}
          answers={riskAnswers}
          errors={riskValidationErrors}
          onSingleAnswer={onSingleRiskAnswer}
          onMultiAnswer={onMultiRiskAnswer}
        />
      </StepShell>
    );
  }

  if (currentStep === 2) {
    const section = riskSectionForStep(riskQuestionnaire, currentStep);
    return (
      <StepShell
        eyebrow="PROFILO · 2 DI 6"
        title={section?.title ?? "Profilo investitore"}
        sub="Rispondi alle domande del questionario."
      >
        <RiskQuestionnaireSectionStep
          section={section}
          loading={riskQuestionnaireLoading}
          loadError={riskQuestionnaireError}
          answers={riskAnswers}
          errors={riskValidationErrors}
          onSingleAnswer={onSingleRiskAnswer}
          onMultiAnswer={onMultiRiskAnswer}
        />
      </StepShell>
    );
  }

  if (currentStep === 3) {
    const section = riskSectionForStep(riskQuestionnaire, currentStep);
    return (
      <StepShell
        eyebrow="PROFILO · 3 DI 6"
        title={section?.title ?? "Profilo investitore"}
        sub="Rispondi alle domande del questionario."
      >
        <RiskQuestionnaireSectionStep
          section={section}
          loading={riskQuestionnaireLoading}
          loadError={riskQuestionnaireError}
          answers={riskAnswers}
          errors={riskValidationErrors}
          onSingleAnswer={onSingleRiskAnswer}
          onMultiAnswer={onMultiRiskAnswer}
        />
      </StepShell>
    );
  }

  if (currentStep === 4) {
    const section = riskSectionForStep(riskQuestionnaire, currentStep);
    return (
      <StepShell
        eyebrow="PROFILO · 4 DI 6"
        title={section?.title ?? "Profilo investitore"}
        sub="Rispondi alle domande del questionario."
      >
        <RiskQuestionnaireSectionStep
          section={section}
          loading={riskQuestionnaireLoading}
          loadError={riskQuestionnaireError}
          answers={riskAnswers}
          errors={riskValidationErrors}
          onSingleAnswer={onSingleRiskAnswer}
          onMultiAnswer={onMultiRiskAnswer}
        />
      </StepShell>
    );
  }

  if (currentStep === 5) {
    return (
      <StepShell
        eyebrow="PROFILO · 5 DI 5"
        title="Conferma profilo"
        sub={copy.onboardingChoice.reviewProfile}
      >
        <RiskQuestionnaireReviewStep
          questionnaire={riskQuestionnaire}
          answers={riskAnswers}
          errors={riskValidationErrors}
        />
      </StepShell>
    );
  }

  if (currentStep === 7) {
    const step = createCopy.steps["7"];
    return (
      <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
        <PortfolioTypeStep
          value={portfolioType}
          onChange={onPortfolioTypeChange}
          copy={createCopy}
        />
      </StepShell>
    );
  }

  if (currentStep === 8) {
    const step = createCopy.steps["8"];
    return (
      <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
        <PortfolioPurposeStep setup={portfolio} onChange={onPortfolioChange} />
      </StepShell>
    );
  }

  if (currentStep === 9) {
    const step = createCopy.steps["9"];
    return (
      <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
        <PortfolioCapitalStep setup={portfolio} onChange={onPortfolioChange} />
      </StepShell>
    );
  }

  if (currentStep === 10) {
    const step = createCopy.steps["10"];
    return (
      <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
        <PortfolioRiskUsageStep
          setup={portfolio}
          riskProfile={riskProfile}
          onChange={onPortfolioChange}
          onAllocationModeChange={onAllocationModeChange}
        />
      </StepShell>
    );
  }

  if (currentStep === 11) {
    const step = createCopy.steps["11"];
    return (
      <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
        <PortfolioPreferencesStep
          setup={portfolio}
          riskProfile={riskProfile}
          allocationMode={allocationMode}
          onChange={onPortfolioChange}
          onAllocationModeChange={onAllocationModeChange}
        />
      </StepShell>
    );
  }

  const step = createCopy.steps["12"];
  return (
    <StepShell eyebrow={step.eyebrow} title={step.title} sub={step.sub}>
      <FinalReviewStep
        portfolio={portfolio}
        investorDefaults={investorDefaults}
        riskProfile={riskProfile}
      />
    </StepShell>
  );
}

function StepperBar({
  currentStep,
  profileSaved,
  portfolioOnly,
  onGo,
  copy,
  questionnaire,
}: {
  currentStep: WizardStep;
  profileSaved: boolean;
  portfolioOnly: boolean;
  onGo: (step: WizardStep) => void;
  copy: PortfolioCreateCopy;
  questionnaire: RiskProfileQuestionnaire | null;
}) {
  const portfolioNavigationSteps = [BRIDGE_STEP, ...PORTFOLIO_STEPS];
  const orderedSteps = portfolioOnly
    ? portfolioNavigationSteps
    : [...PROFILE_STEPS, ...portfolioNavigationSteps];
  const currentIndex = orderedSteps.findIndex(
    (item) => item.step === currentStep,
  );
  const currentItem = currentIndex >= 0 ? orderedSteps[currentIndex] : null;
  const previousItem = currentIndex > 0 ? orderedSteps[currentIndex - 1] : null;
  const nextItem =
    currentIndex >= 0 && currentIndex < orderedSteps.length - 1
      ? orderedSteps[currentIndex + 1]
      : currentIndex < 0
        ? orderedSteps[0]
        : null;
  const phaseState =
    currentStep >= 8
      ? "portfolio"
      : currentStep === 7
        ? "bridge"
        : currentStep >= 1
          ? "profile"
          : "overview";
  const phaseItems = portfolioOnly
    ? portfolioNavigationSteps
    : currentItem?.phase === "profile"
      ? PROFILE_STEPS
      : currentItem?.phase === "portfolio"
        ? PORTFOLIO_STEPS
        : currentItem
          ? [BRIDGE_STEP]
          : [];
  const phasePosition = currentItem
    ? phaseItems.findIndex((item) => item.step === currentItem.step) + 1
    : 0;
  const mobilePhaseTitle = portfolioOnly
    ? copy.phases.portfolio
    : currentItem?.phase === "profile"
      ? copy.phases.profile
      : currentItem?.phase === "portfolio"
        ? copy.phases.portfolio
        : currentItem
          ? riskStepperLabel(currentItem, copy, questionnaire)
          : copy.phases.profile;

  return (
    <>
      <div className="sticky top-0 z-30 border-b border-[var(--brand-line)] bg-[rgba(19,22,30,.96)] px-4 py-2.5 backdrop-blur md:hidden">
        <div className="mb-2 flex min-w-0 items-center justify-between gap-3 text-[10px] font-bold uppercase tracking-[1px]">
          <span className="min-w-0 truncate text-[var(--brand-blue)]">
            {mobilePhaseTitle}
          </span>
          <span className="shrink-0 text-[var(--brand-text-dim)]">
            {currentItem
              ? `${phasePosition} / ${phaseItems.length}`
              : `0 / ${orderedSteps.length}`}
          </span>
        </div>

        {currentItem ? (
          <div className="grid min-w-0 grid-cols-3 items-start gap-2">
            <MobileStepperNode
              item={previousItem}
              relation="previous"
              currentStep={currentStep}
              profileSaved={profileSaved}
              onGo={onGo}
              copy={copy}
              questionnaire={questionnaire}
            />
            <MobileStepperNode
              item={currentItem}
              relation="current"
              currentStep={currentStep}
              profileSaved={profileSaved}
              onGo={onGo}
              copy={copy}
              questionnaire={questionnaire}
            />
            <MobileStepperNode
              item={nextItem}
              relation="next"
              currentStep={currentStep}
              profileSaved={profileSaved}
              onGo={onGo}
              copy={copy}
              questionnaire={questionnaire}
            />
          </div>
        ) : (
          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--brand-line)]">
            <div className="h-full w-0 rounded-full bg-[var(--brand-blue)]" />
          </div>
        )}
      </div>

      <div className="sticky top-0 z-30 hidden overflow-x-auto border-b border-[var(--brand-line)] bg-[rgba(19,22,30,.96)] px-8 pb-1 pt-1 backdrop-blur md:block">
        <div className="flex min-w-max items-end gap-4">
          {portfolioOnly ? (
            <StepperPhase
              title={copy.phases.portfolio}
              number=""
              active
              inactive={false}
            >
              {portfolioNavigationSteps.map((item, index) => (
                <StepperNode
                  key={item.step}
                  item={item}
                  currentStep={currentStep}
                  profileSaved={profileSaved}
                  onGo={onGo}
                  showConnector={index < portfolioNavigationSteps.length - 1}
                  copy={copy}
                  questionnaire={questionnaire}
                />
              ))}
            </StepperPhase>
          ) : (
            <>
              <StepperPhase
                title={copy.phases.profile}
                number="1"
                active={phaseState === "profile"}
                inactive={phaseState === "bridge" || phaseState === "portfolio"}
              >
                {PROFILE_STEPS.map((item, index) => (
                  <StepperNode
                    key={item.step}
                    item={item}
                    currentStep={currentStep}
                    profileSaved={profileSaved}
                    onGo={onGo}
                    showConnector={index < PROFILE_STEPS.length - 1}
                    copy={copy}
                    questionnaire={questionnaire}
                  />
                ))}
              </StepperPhase>

              <div className="pb-5 text-[18px] text-[var(--brand-text-dim)]">
                →
              </div>

              <StepperPhase
                title=""
                number=""
                active={phaseState === "bridge"}
                inactive={phaseState !== "bridge"}
              >
                <StepperNode
                  item={BRIDGE_STEP}
                  currentStep={currentStep}
                  profileSaved={profileSaved}
                  onGo={onGo}
                  showConnector={false}
                  copy={copy}
                  questionnaire={questionnaire}
                />
              </StepperPhase>

              <div className="pb-5 text-[18px] text-[var(--brand-text-dim)]">
                →
              </div>

              <StepperPhase
                title={copy.phases.portfolio}
                number="2"
                active={phaseState === "portfolio"}
                inactive={phaseState === "profile" || phaseState === "bridge"}
              >
                {PORTFOLIO_STEPS.map((item, index) => (
                  <StepperNode
                    key={item.step}
                    item={item}
                    currentStep={currentStep}
                    profileSaved={profileSaved}
                    onGo={onGo}
                    showConnector={index < PORTFOLIO_STEPS.length - 1}
                    copy={copy}
                    questionnaire={questionnaire}
                  />
                ))}
              </StepperPhase>
            </>
          )}
        </div>
      </div>
    </>
  );
}

function MobileStepperNode({
  item,
  relation,
  currentStep,
  profileSaved,
  onGo,
  copy,
  questionnaire,
}: {
  item: StepMeta | null;
  relation: "previous" | "current" | "next";
  currentStep: WizardStep;
  profileSaved: boolean;
  onGo: (step: WizardStep) => void;
  copy: PortfolioCreateCopy;
  questionnaire: RiskProfileQuestionnaire | null;
}) {
  if (!item) return <div aria-hidden />;

  const isCurrent = relation === "current";
  const isDone = item.step < currentStep;
  const isLocked = item.step >= 7 && !profileSaved && currentStep < 7;
  const Icon = item.icon;

  return (
    <button
      type="button"
      disabled={isLocked || isCurrent}
      onClick={() => onGo(item.step)}
      className={cx(
        "flex min-w-0 flex-col items-center gap-1 rounded-xl px-1.5 py-1.5 text-center transition",
        isCurrent && "bg-[rgba(79,142,247,.10)] text-[var(--brand-text)]",
        !isCurrent && "text-[var(--brand-text-dim)]",
        !isCurrent && !isLocked && "active:bg-[var(--brand-bg-card2)]",
        isLocked && "opacity-30",
      )}
    >
      <span
        className={cx(
          "grid h-7 w-7 shrink-0 place-items-center rounded-full border",
          isCurrent &&
            "border-[rgba(79,142,247,.55)] bg-[rgba(79,142,247,.14)] text-[var(--brand-blue)]",
          isDone &&
            !isCurrent &&
            "border-[rgba(0,212,138,.3)] bg-[rgba(0,212,138,.08)] text-[var(--brand-green)]",
          !isCurrent &&
            !isDone &&
            "border-[var(--brand-line)] bg-[var(--brand-bg-card2)]",
        )}
      >
        <Icon size={14} weight={isDone ? "fill" : "regular"} />
      </span>
      <span
        className={cx(
          "line-clamp-2 min-w-0 text-[10px] font-semibold leading-3",
          isCurrent && "text-[var(--brand-text)]",
        )}
      >
        {riskStepperLabel(item, copy, questionnaire)}
      </span>
    </button>
  );
}

function StepperPhase({
  title,
  number,
  active,
  inactive,
  children,
}: {
  title: string;
  number: string;
  active: boolean;
  inactive: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div
        className={cx(
          "flex items-center gap-2 pl-1 text-[10px] font-bold uppercase tracking-[1px]",
          active && "text-[var(--brand-blue)]",
          inactive && "text-[var(--brand-text-dim)] opacity-60",
          !active && !inactive && "text-[var(--brand-text-dim)]",
        )}
      >
        {number ? (
          <span className="grid h-[16px] w-[16px] place-items-center rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[8px]">
            {number}
          </span>
        ) : null}
        {title || " "}
      </div>
      <div className="flex items-center gap-0">{children}</div>
    </div>
  );
}

function StepperNode({
  item,
  currentStep,
  profileSaved,
  onGo,
  showConnector,
  copy,
  questionnaire,
}: {
  item: StepMeta;
  currentStep: WizardStep;
  profileSaved: boolean;
  onGo: (step: WizardStep) => void;
  showConnector: boolean;
  copy: PortfolioCreateCopy;
  questionnaire: RiskProfileQuestionnaire | null;
}) {
  const isDone = item.step < currentStep;
  const isActive = item.step === currentStep;
  const isLocked = item.step >= 7 && !profileSaved && currentStep < 7;
  const Icon = item.icon;

  return (
    <>
      <button
        type="button"
        className="flex shrink-0 flex-col items-center gap-1.5 text-center"
        disabled={isLocked}
        onClick={() => onGo(item.step)}
      >
        <span
          className={cx(
            "grid h-8 w-8 place-items-center rounded-full border-2 transition",
            isActive &&
              "border-[rgba(79,142,247,.55)] bg-[rgba(79,142,247,.14)] text-[var(--brand-blue)] shadow-[0_0_0_4px_rgba(79,142,247,.09)]",
            isDone &&
              "border-[rgba(0,212,138,.3)] bg-[rgba(0,212,138,.08)] text-[var(--brand-green)]",
            !isActive &&
              !isDone &&
              !isLocked &&
              "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-dim)]",
            isLocked &&
              "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-[var(--brand-text-dim)] opacity-35",
          )}
        >
          <Icon size={16} weight={isDone ? "fill" : "regular"} />
        </span>
        <span
          className={cx(
            "text-[10px] font-semibold",
            isActive && "text-[var(--brand-text)]",
            isDone && "text-[var(--brand-text-muted)]",
            !isActive && !isDone && !isLocked && "text-[var(--brand-text-dim)]",
            isLocked && "text-[var(--brand-text-dim)] opacity-35",
          )}
        >
          {riskStepperLabel(item, copy, questionnaire)}
        </span>
      </button>
      {showConnector ? (
        <span
          className={cx(
            "mx-0 mb-3 h-px w-4 shrink-0 bg-[var(--brand-line)]",
            isDone && "bg-[rgba(0,212,138,.25)]",
          )}
        />
      ) : null}
    </>
  );
}

function StepShell({
  eyebrow,
  title,
  sub,
  children,
}: {
  eyebrow: string;
  title: string;
  sub: string;
  children: ReactNode;
}) {
  return (
    <div className="animate-[unmattSlideIn_.28s_ease]">
      <div className={C.eyebrow}>{eyebrow}</div>
      <h1 className={C.title}>{title}</h1>
      <p className={C.sub}>{sub}</p>
      {children}
    </div>
  );
}

function RiskQuestionnaireSectionStep({
  section,
  loading,
  loadError,
  answers,
  errors,
  onSingleAnswer,
  onMultiAnswer,
}: {
  section: RiskProfileSection | null;
  loading: boolean;
  loadError: string | null;
  answers: RiskAnswerState;
  errors: RiskValidationErrors;
  onSingleAnswer: (questionId: string, answerId: string) => void;
  onMultiAnswer: (questionId: string, answerId: string) => void;
}) {
  if (loading) {
    return (
      <div className="rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-5 py-5">
        <BrandProgressBar size="md" label="Caricamento questionario" />
      </div>
    );
  }

  if (loadError || !section) {
    return (
      <div className={C.error}>
        {loadError ?? "Questionario non disponibile"}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {section.questions.map((question, index) => (
        <QuestionBlock
          key={question.id}
          index={String(index + 1).padStart(2, "0")}
          label={question.title}
          hint={question.description}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            {question.answers.map((answer) => {
              const selectedIds = selectedRiskAnswerIds(question, answers);
              return (
                <RiskAnswerOption
                  key={answer.answerId}
                  selected={selectedIds.includes(answer.answerId)}
                  label={answer.label}
                  description={answer.description ?? answer.message}
                  onClick={() => {
                    if (question.type === "multi_select") {
                      onMultiAnswer(question.id, answer.answerId);
                      return;
                    }
                    onSingleAnswer(question.id, answer.answerId);
                  }}
                />
              );
            })}
          </div>
          {errors[question.id] ? (
            <div className="mt-3 text-[12px] font-semibold text-[var(--brand-amber)]">
              {errors[question.id]}
            </div>
          ) : null}
        </QuestionBlock>
      ))}
    </div>
  );
}

function RiskAnswerOption({
  selected,
  label,
  description,
  onClick,
}: {
  selected: boolean;
  label: string;
  description?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(
        "flex min-h-[92px] items-start gap-4 rounded-[14px] border px-4 py-4 text-left transition",
        selected
          ? "border-[var(--brand-blue)] bg-[rgba(79,142,247,.08)]"
          : "border-[var(--brand-line)] bg-[var(--brand-bg-card)] hover:border-[rgba(79,142,247,.34)]",
      )}
      onClick={onClick}
    >
      <span
        className={cx(
          "mt-1 grid h-5 w-5 shrink-0 place-items-center rounded-full border-2 text-[10px]",
          selected
            ? "border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white"
            : "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-transparent",
        )}
      >
        ✓
      </span>
      <span>
        <span className="block text-[14px] font-bold text-[var(--brand-text)]">
          {label}
        </span>
        {description ? (
          <span className="mt-1 block text-[12px] leading-[1.55] text-[var(--brand-text-muted)]">
            {description}
          </span>
        ) : null}
      </span>
    </button>
  );
}

function RiskQuestionnaireReviewStep({
  questionnaire,
  answers,
  errors,
}: {
  questionnaire: RiskProfileQuestionnaire | null;
  answers: RiskAnswerState;
  errors: RiskValidationErrors;
}) {
  if (!questionnaire) {
    return <div className={C.error}>Questionario non disponibile</div>;
  }

  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {questionnaire.sections.flatMap((section) =>
          section.questions.map((question) => {
            const selectedIds = selectedRiskAnswerIds(question, answers);
            const value = selectedIds.length
              ? selectedIds
                  .map((answerId) => riskAnswerLabel(question, answerId))
                  .join(", ")
              : "—";

            return (
              <ReviewCard
                key={question.id}
                label={question.title}
                value={
                  <>
                    {value}
                    {errors[question.id] ? (
                      <span className="mt-1 block text-[12px] text-[var(--brand-amber)]">
                        {errors[question.id]}
                      </span>
                    ) : null}
                  </>
                }
              />
            );
          }),
        )}
      </div>
    </>
  );
}

function PortfolioTypeStep({
  value,
  onChange,
  copy,
}: {
  value: PortfolioType;
  onChange: (value: PortfolioType) => void;
  copy: PortfolioCreateCopy;
}) {
  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <BigOption
          selected={value === "new"}
          title={copy.portfolioType.newTitle}
          desc={copy.portfolioType.newDesc}
          badge={copy.portfolioType.newBadge}
          badgeTone="green"
          icon="01"
          onClick={() => onChange("new")}
        />
        <BigOption
          selected={value === "import"}
          title={copy.portfolioType.importTitle}
          desc={copy.portfolioType.importDesc}
          badge={copy.portfolioType.importBadge}
          badgeTone="blue"
          icon="02"
          onClick={() => onChange("import")}
        />
      </div>
    </div>
  );
}

function PortfolioPurposeStep({
  setup,
  onChange,
}: {
  setup: PortfolioSetup;
  onChange: (patch: Partial<PortfolioSetup>) => void;
}) {
  const copy = useUiCopy().portfolioBuilder.base;

  const incomeOptions: Array<{
    value: IncomeNeed;
    title: string;
    desc: string;
  }> = [
    { value: "none", ...copy.incomeNeed.options.none },
    { value: "nice_to_have", ...copy.incomeNeed.options.nice_to_have },
    { value: "important", ...copy.incomeNeed.options.important },
    { value: "unknown", ...copy.incomeNeed.options.unknown },
  ];

  return (
    <div className="space-y-7 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
      <PortfolioObjectiveQuestion value={setup.objective} riskUsage={setup.riskUsage}
        onChange={(objective) => onChange({
          objective,
          ...(objective === "income" && !setup.incomeNeed
            ? { incomeNeed: "nice_to_have", yieldPreference: "distribution" }
            : {}),
        })} />

      <QuestionBlock
        index="02"
        label={copy.incomeNeed.label}
        hint={copy.incomeNeed.hint}
      >
        <OptionGrid columns={2}>
          {incomeOptions.map((option) => (
            <Option
              key={option.value}
              selected={setup.incomeNeed === option.value}
              title={option.title}
              desc={option.desc}
              onClick={() =>
                onChange({
                  incomeNeed: option.value,
                  yieldPreference: yieldPreferenceForIncomeNeed(option.value),
                })
              }
            />
          ))}
        </OptionGrid>
      </QuestionBlock>
    </div>
  );
}

function PortfolioCapitalStep({
  setup,
  onChange,
}: {
  setup: PortfolioSetup;
  onChange: (patch: Partial<PortfolioSetup>) => void;
}) {
  const copy = useUiCopy().portfolioBuilder.base;
  const amountBelowRecommended =
    typeof setup.amount === "number" &&
    Number.isFinite(setup.amount) &&
    setup.amount > 0 &&
    setup.amount < MIN_RECOMMENDED_PORTFOLIO_AMOUNT;
  const withdrawal = setup.plannedWithdrawals?.[0];
  const hasWithdrawal = Boolean(withdrawal);

  return (
    <div className="space-y-7 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
      <PortfolioHorizonQuestion value={setup.horizonBucket}
        onChange={(horizonBucket) => onChange({ horizonBucket })} />

      <QuestionBlock
        index="02"
        label={copy.withdrawal.label}
        hint={copy.withdrawal.hint}
      >
        <OptionGrid columns={2}>
          <Option
            selected={!hasWithdrawal}
            title={copy.withdrawal.noTitle}
            desc={copy.withdrawal.noDesc}
            onClick={() => onChange({ plannedWithdrawals: undefined })}
          />
          <Option
            selected={hasWithdrawal}
            title={copy.withdrawal.yesTitle}
            desc={copy.withdrawal.yesDesc}
            onClick={() =>
              onChange({
                plannedWithdrawals: [
                  withdrawal ?? {
                    probability: "possible",
                  },
                ],
              })
            }
          />
        </OptionGrid>
        {hasWithdrawal ? (
          <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <LocalizedMoneyInput
              value={withdrawal?.amount ?? ""}
              onValueChange={(next) =>
                onChange({
                  plannedWithdrawals: updateFirstPlannedWithdrawal(
                    setup.plannedWithdrawals,
                    { amount: next === "" ? undefined : Number(next) },
                  ),
                })
              }
              placeholder={copy.withdrawal.amountPlaceholder}
              className={C.input}
            />
            <Input
              type="month"
              value={withdrawal?.date ?? ""}
              onChange={(date) =>
                onChange({
                  plannedWithdrawals: updateFirstPlannedWithdrawal(
                    setup.plannedWithdrawals,
                    { date: date || undefined },
                  ),
                })
              }
            />
            <Select
              value={withdrawal?.probability ?? "possible"}
              onChange={(probability) =>
                onChange({
                  plannedWithdrawals: updateFirstPlannedWithdrawal(
                    setup.plannedWithdrawals,
                    {
                      probability:
                        probability as PlannedWithdrawal["probability"],
                    },
                  ),
                })
              }
            >
              <option value="certain">
                {copy.withdrawal.probability.certain}
              </option>
              <option value="probable">
                {copy.withdrawal.probability.probable}
              </option>
              <option value="possible">
                {copy.withdrawal.probability.possible}
              </option>
            </Select>
          </div>
        ) : null}
      </QuestionBlock>

      <QuestionBlock
        index="03"
        label={copy.amounts.label}
        hint={copy.amounts.hint}
      >
        <div className="mb-3 rounded-[14px] border border-[rgba(0,212,138,.18)] bg-[rgba(0,212,138,.06)] px-4 py-3">
          <div className="text-[12px] font-extrabold uppercase tracking-[0.14em] text-[var(--brand-green)]">
            {copy.amounts.amountPlaceholder}
          </div>
          <div className={`mt-1 ${UI_CLS.contentTextTight}`}>
            {copy.amounts.hint}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,2fr)_minmax(120px,1fr)]">
          <LocalizedMoneyInput
            value={setup.amount ?? ""}
            onValueChange={(next) =>
              onChange({ amount: next === "" ? undefined : Number(next) })
            }
            placeholder={`${copy.amounts.amountPlaceholder} (min. ${MIN_RECOMMENDED_PORTFOLIO_AMOUNT})`}
            className={C.input}
          />
          <Select
            value={setup.baseCurrency ?? ""}
            onChange={(value) =>
              onChange({
                baseCurrency: (value || undefined) as BaseCurrency | undefined,
              })
            }
          >
            <option value="CHF">CHF</option>
            <option value="EUR">EUR</option>
            <option value="USD">USD</option>
            <option value="GBP">GBP</option>
          </Select>
        </div>
        {amountBelowRecommended ? (
          <div className="mt-3 rounded-[12px] border border-[rgba(250,204,21,.24)] bg-[rgba(250,204,21,.08)] px-3 py-2 text-[13px] font-semibold leading-5 text-[var(--brand-amber)]">
            {copy.amounts.minWarning}
          </div>
        ) : null}
      </QuestionBlock>
    </div>
  );
}

function PortfolioRiskUsageStep({
  setup,
  riskProfile,
  onChange,
  onAllocationModeChange,
}: {
  setup: PortfolioSetup;
  riskProfile: InvestorDefaults["riskProfile"];
  onChange: (patch: Partial<PortfolioSetup>) => void;
  onAllocationModeChange: (value: AllocationMode) => void;
}) {
  const copy = useUiCopy().portfolioBuilder.base;
  const [allEquityModalOpen, setAllEquityModalOpen] = useState(false);
  const profileLabel = riskProfile?.profile.label ?? riskProfile?.profile.code;
  const options: Array<{ value: RiskUsage; title: string; desc: string }> = [
    { value: "auto", ...copy.riskUsage.options.auto },
    {
      value: "profile_consistent",
      ...copy.riskUsage.options.profile_consistent,
    },
    { value: "more_defensive", ...copy.riskUsage.options.more_defensive },
    {
      value: "capital_protection",
      ...copy.riskUsage.options.capital_protection,
    },
  ];

  function selectStandardRiskUsage(riskUsage: RiskUsage) {
    if (setup.riskUsage === "all_equity") {
      onAllocationModeChange("auto");
      onChange({ riskUsage, allocation: undefined });
      return;
    }
    onChange({ riskUsage });
  }

  function confirmAllEquity() {
    onAllocationModeChange("auto");
    onChange({
      riskUsage: "all_equity",
      allocation: { ...ALL_EQUITY_ALLOCATION },
    });
    setAllEquityModalOpen(false);
  }

  return (
    <>
      <div className="space-y-7 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
        {profileLabel ? (
          <div className="rounded-[14px] border border-[rgba(79,142,247,.22)] bg-[rgba(79,142,247,.07)] px-4 py-3 text-[14px] font-bold text-[var(--brand-text)]">
            {copy.riskUsage.profileLabel}:{" "}
            <span className="text-[var(--brand-blue)]">{profileLabel}</span>
          </div>
        ) : null}
        <QuestionBlock
          index="01"
          label={copy.riskUsage.label}
          hint={copy.riskUsage.hint}
        >
          <OptionGrid columns={2}>
            {options.map((option) => (
              <Option
                key={option.value}
                selected={(setup.riskUsage ?? "auto") === option.value}
                title={option.title}
                desc={option.desc}
                onClick={() => selectStandardRiskUsage(option.value)}
              />
            ))}
          </OptionGrid>
        </QuestionBlock>

        <div
          className={cx(
            "rounded-[14px] border px-5 py-4",
            setup.riskUsage === "all_equity"
              ? "border-[rgba(248,113,113,.45)] bg-[rgba(248,113,113,.11)]"
              : "border-[rgba(248,113,113,.24)] bg-[rgba(248,113,113,.06)]",
          )}
        >
          <div className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--brand-rose)]">
            {copy.riskUsage.allEquity.eyebrow}
          </div>
          <div className="mt-2 text-[16px] font-extrabold text-[var(--brand-text)]">
            {copy.riskUsage.allEquity.title}
          </div>
          <p className="mt-2 text-[13px] font-semibold leading-6 text-[var(--brand-text-muted)]">
            {copy.riskUsage.allEquity.body}
          </p>
          <button
            type="button"
            aria-pressed={setup.riskUsage === "all_equity"}
            onClick={() => setAllEquityModalOpen(true)}
            className="mt-4 inline-flex items-center justify-center rounded-[8px] border border-[rgba(248,113,113,.4)] bg-[rgba(248,113,113,.12)] px-4 py-2.5 text-[13px] font-extrabold text-[var(--brand-rose)] transition hover:bg-[rgba(248,113,113,.2)]"
          >
            {setup.riskUsage === "all_equity"
              ? copy.riskUsage.allEquity.selected
              : copy.riskUsage.allEquity.action}
          </button>
        </div>
      </div>

      <ConfirmModal
        open={allEquityModalOpen}
        eyebrow={copy.riskUsage.allEquity.modalEyebrow}
        title={copy.riskUsage.allEquity.modalTitle}
        body={copy.riskUsage.allEquity.modalBody}
        cancelLabel={copy.riskUsage.allEquity.cancel}
        confirmLabel={copy.riskUsage.allEquity.confirm}
        tone="danger"
        onCancel={() => setAllEquityModalOpen(false)}
        onConfirm={confirmAllEquity}
      />
    </>
  );
}

function PortfolioPreferencesStep({
  setup,
  riskProfile,
  allocationMode,
  onChange,
  onAllocationModeChange,
}: {
  setup: PortfolioSetup;
  riskProfile: InvestorDefaults["riskProfile"];
  allocationMode: AllocationMode;
  onChange: (patch: Partial<PortfolioSetup>) => void;
  onAllocationModeChange: (value: AllocationMode) => void;
}) {
  const copy = useUiCopy().portfolioBuilder.base;
  const allocationCopy = useUiCopy().portfolioBuilder.allocation;
  const extrasCopy = useUiCopy().portfolioBuilder.extras;
  const { locale } = useUiLocale();
  const preferenceThemeOptions = getPortfolioPreferenceThemeOptions(locale);
  const geos = setup.geos ?? [];

  function toggleGeo(geo: Geo) {
    const next = new Set(geos);
    if (next.has(geo)) next.delete(geo);
    else next.add(geo);
    onChange({ geos: Array.from(next) });
  }

  return (
    <div className="space-y-7 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
      <QuestionBlock
        index="01"
        label={extrasCopy.hedge.label}
        hint={extrasCopy.hedge.hint}
        help={{
          text: extrasCopy.hedge.help,
          linkLabel: extrasCopy.academyCta,
        }}
      >
        <Select
          value={setup.currencyHedge ?? "dont_know"}
          onChange={(value) =>
            onChange({
              currencyHedge: (value || "dont_know") as CurrencyHedge,
            })
          }
        >
          <option value="dont_know">{extrasCopy.hedge.auto}</option>
          <option value="none">{extrasCopy.hedge.none}</option>
          <option value="reduce_fx_risk">{extrasCopy.hedge.reduce_fx_risk}</option>
          <option value="bonds_only">{extrasCopy.hedge.bondsOnly}</option>
        </Select>
      </QuestionBlock>

      <QuestionBlock index="02" label={copy.geoTitle} hint={copy.geoBody}>
        <div className="mt-3 flex flex-wrap gap-2">
          {(
            [
              ["global", copy.geos.global],
              ["switzerland", copy.geos.switzerland],
              ["usa", copy.geos.usa],
              ["europe", copy.geos.europe],
              ["emerging", copy.geos.emerging],
              ["asia", copy.geos.asia],
            ] as const
          ).map(([geo, label]) => (
            <button
              key={geo}
              type="button"
              aria-pressed={geos.includes(geo)}
              className="rounded-2xl border px-3 py-2 text-sm font-semibold transition hover:bg-slate-50"
              style={{
                borderColor: geos.includes(geo)
                  ? "rgba(11,93,119,0.22)"
                  : "var(--brand-line)",
                backgroundColor: geos.includes(geo)
                  ? "rgba(11,93,119,0.06)"
                  : "rgba(2,6,23,0.02)",
                color: geos.includes(geo)
                  ? "var(--brand-blue)"
                  : "rgba(232,236,244,0.70)",
              }}
              onClick={() => toggleGeo(geo)}
            >
              {label}
            </button>
          ))}
        </div>
      </QuestionBlock>

      <QuestionBlock
        index="03"
        label={extrasCopy.instruments.label}
        hint={extrasCopy.instruments.hint}
        help={{
          text: extrasCopy.instruments.help,
          linkLabel: extrasCopy.academyCta,
        }}
      >
        <Select
          value={setup.instruments ?? "dont_know"}
          onChange={(value) =>
            onChange({
              instruments: (value || "dont_know") as Instruments,
            })
          }
        >
          <option value="dont_know">{extrasCopy.instruments.auto}</option>
          <option value="etf_only">{extrasCopy.instruments.etfOnly}</option>
          <option value="etf_plus_bonds">
            {extrasCopy.instruments.etfPlusBonds}
          </option>
        </Select>
      </QuestionBlock>

      {setup.riskUsage === "all_equity" ? (
        <div className="rounded-[18px] border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.07)] p-6">
          <div className="text-[10px] font-extrabold uppercase tracking-[.14em] text-[var(--brand-rose)]">
            {allocationCopy.title}
          </div>
          <div className="mt-2 text-[16px] font-extrabold text-[var(--brand-text)]">
            {allocationCopy.allEquityTitle}
          </div>
          <p className="mt-2 text-[13px] font-semibold leading-6 text-[var(--brand-text-muted)]">
            {allocationCopy.allEquityBody}
          </p>
          <div className="mt-4 rounded-[10px] border border-[rgba(248,113,113,.24)] bg-[var(--brand-bg-card)] px-4 py-3 text-[14px] font-extrabold text-[var(--brand-text)]">
            {allocationCopy.allEquitySummary}
          </div>
        </div>
      ) : (
        <PortfolioAllocationStep
          mode={allocationMode}
          allocation={setup.allocation}
          riskProfile={riskProfile}
          onModeChange={onAllocationModeChange}
          onChange={(allocation) => onChange({ allocation })}
        />
      )}

      <QuestionBlock
        index="05"
        label={extrasCopy.preferenceTags.label}
        hint={extrasCopy.preferenceTags.hint}
      >
        <PreferenceTagInput
          value={setup.preferenceTags}
          options={preferenceThemeOptions}
          onChange={(preferenceTags) =>
            onChange({
              preferenceTags: preferenceTags.length
                ? normalizePortfolioPreferenceThemeIds(preferenceTags)
                : undefined,
            })
          }
          placeholder={extrasCopy.preferenceTags.placeholder}
          removeLabel={extrasCopy.preferenceTags.remove}
          limitLabel={extrasCopy.preferenceTags.limit}
        />
      </QuestionBlock>

      <QuestionBlock
        index="06"
        label={extrasCopy.note.label}
        hint={extrasCopy.note.hint}
      >
        <Textarea
          value={setup.note ?? ""}
          onChange={(value) => onChange({ note: value || undefined })}
          placeholder={extrasCopy.note.placeholder}
        />
      </QuestionBlock>
    </div>
  );
}

function PortfolioAllocationStep({
  mode,
  allocation,
  riskProfile,
  onModeChange,
  onChange,
}: {
  mode: AllocationMode;
  allocation?: Allocation;
  riskProfile: InvestorDefaults["riskProfile"];
  onModeChange: (value: AllocationMode) => void;
  onChange: (allocation?: Allocation) => void;
}) {
  const copy = useUiCopy().portfolioBuilder.allocation;
  const builderCopy = useUiCopy().portfolioBuilder;
  const value = allocation ?? {};
  const sum = allocationSum(allocation);
  const showWarning = mode === "manual" && allocation && sum !== 100;
  const compatibilityWarnings = getAllocationCompatibilityWarnings({
    allocation,
    riskProfile,
    copy: builderCopy,
  });

  function patch(next: Partial<Allocation>) {
    onChange({ ...value, ...next });
  }

  return (
    <div className="space-y-7 rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
      <QuestionBlock index="04" label={copy.title} hint={copy.emptyNotice}>
        <OptionGrid columns={2}>
          <Option
            selected={mode === "auto"}
            title={copy.automatic}
            desc={copy.automaticDesc}
            onClick={() => {
              onModeChange("auto");
              onChange(undefined);
            }}
          />
          <Option
            selected={mode === "manual"}
            title={copy.custom}
            desc={copy.customDesc}
            onClick={() => onModeChange("manual")}
          />
        </OptionGrid>

        {mode === "manual" ? (
          <>
            <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2">
              <QuestionBlock index="01" label={copy.equities}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={value.equities ?? ""}
                  onChange={(next) => {
                    onModeChange("manual");
                    patch({ equities: next === "" ? undefined : Number(next) });
                  }}
                />
              </QuestionBlock>
              <QuestionBlock index="02" label={copy.bonds}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={value.bonds ?? ""}
                  onChange={(next) => {
                    onModeChange("manual");
                    patch({ bonds: next === "" ? undefined : Number(next) });
                  }}
                />
              </QuestionBlock>
              <QuestionBlock index="03" label={copy.commodities}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={value.commodities ?? ""}
                  onChange={(next) => {
                    onModeChange("manual");
                    patch({
                      commodities: next === "" ? undefined : Number(next),
                    });
                  }}
                />
              </QuestionBlock>
              <QuestionBlock index="04" label={copy.cash}>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={value.cash ?? ""}
                  onChange={(next) => {
                    onModeChange("manual");
                    patch({ cash: next === "" ? undefined : Number(next) });
                  }}
                />
              </QuestionBlock>
            </div>

            {showWarning ? (
              <div className={C.error}>
                {copy.warningPrefix} {sum}%. {copy.warningSuffix}
              </div>
            ) : null}

            {compatibilityWarnings.length ? (
              <div className="space-y-2">
                {compatibilityWarnings.map((warning) => (
                  <div
                    key={warning}
                    className="rounded-[12px] border border-[rgba(250,204,21,.24)] bg-[rgba(250,204,21,.08)] px-3 py-2 text-[13px] font-semibold leading-5 text-[var(--brand-amber)]"
                  >
                    {warning}
                  </div>
                ))}
              </div>
            ) : null}
          </>
        ) : null}
      </QuestionBlock>
    </div>
  );
}

function FinalReviewStep({
  portfolio,
  investorDefaults,
  riskProfile,
}: {
  portfolio: PortfolioSetup;
  investorDefaults: InvestorDefaults;
  riskProfile: InvestorDefaults["riskProfile"];
}) {
  const copy = useUiCopy().portfolioBuilder;
  const { locale } = useUiLocale();
  const automatic = `— (${copy.review.automatic})`;
  const reviewCurrency =
    portfolio.baseCurrency ?? investorDefaults.baseCurrency;
  const profileLabel =
    riskProfile?.profile.label ?? riskProfile?.profile.code ?? automatic;
  const reviewAllocation =
    portfolio.riskUsage === "all_equity"
      ? ALL_EQUITY_ALLOCATION
      : portfolio.allocation;
  const allocationWarnings =
    portfolio.riskUsage === "all_equity"
      ? []
      : getAllocationCompatibilityWarnings({
          allocation: reviewAllocation,
          riskProfile,
          copy,
        });
  const portfolioRows = [
    [
      copy.review.rows.objective,
      labelFromMap(copy.labels.objectives, portfolio.objective, automatic),
    ],
    [
      copy.review.rows.incomeNeed,
      labelFromMap(copy.labels.incomeNeed, portfolio.incomeNeed, automatic),
    ],
    [
      copy.review.rows.horizon,
      labelFromMap(copy.labels.horizon, portfolio.horizonBucket, automatic),
    ],
    [
      copy.review.rows.withdrawals,
      formatWithdrawalReview(
        portfolio.plannedWithdrawals,
        copy,
        locale,
        reviewCurrency,
      ),
    ],
    [
      copy.review.rows.amount,
      typeof portfolio.amount === "number"
        ? formatMoney(portfolio.amount, locale, reviewCurrency)
        : `— (${copy.review.defaultPrefix} ${
            typeof investorDefaults.initialAmount === "number"
              ? formatMoney(
                  investorDefaults.initialAmount,
                  locale,
                  reviewCurrency,
                )
              : "n/a"
          })`,
    ],
    [copy.review.rows.maxProfile, profileLabel],
    [
      copy.review.rows.riskUsage,
      labelFromMap(copy.labels.riskUsage, portfolio.riskUsage, automatic),
    ],
    [
      copy.review.rows.currency,
      portfolio.baseCurrency ?? investorDefaults.baseCurrency ?? automatic,
    ],
    [
      copy.review.rows.geos,
      portfolio.geos?.length
        ? portfolio.geos.map((geo) => copy.base.geos[geo]).join(", ")
        : automatic,
    ],
    [
      copy.review.rows.hedge,
      labelFromMap(copy.labels.hedge, portfolio.currencyHedge, automatic),
    ],
    [
      copy.review.rows.instruments,
      labelFromMap(copy.labels.instruments, portfolio.instruments, automatic),
    ],
    [
      copy.review.rows.allocation,
      `${formatAllocationReview(reviewAllocation, copy)}${
        allocationWarnings.length ? ` ${copy.review.adaptSuffix}` : ""
      }`,
    ],
    [
      copy.review.rows.preferenceTags,
      portfolio.preferenceTags?.length
        ? portfolio.preferenceTags
            .map((themeId) =>
              getPortfolioPreferenceThemeLabel(themeId, locale),
            )
            .join(", ")
        : copy.review.none,
    ],
    [
      copy.review.rows.note,
      portfolio.note ? copy.review.yes : copy.review.none,
    ],
  ];

  return (
    <div className="rounded-[18px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] p-6">
      {portfolio.riskUsage === "all_equity" ? (
        <div className="mb-4 rounded-[12px] border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold leading-6 text-[var(--brand-rose)]">
          {copy.review.allEquityNotice}
        </div>
      ) : null}
      <div className={`mb-4 ${UI_CLS.contentText}`}>
        {copy.review.automaticNotice}
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {portfolioRows.map(([label, value]) => (
          <ReviewCard key={label} label={label} value={value} />
        ))}
      </div>
    </div>
  );
}

function ReviewCard({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-4 py-3">
      <div className="text-[10.5px] uppercase tracking-[0.4px] text-[var(--brand-text-dim)]">
        {label}
      </div>
      <div className="mt-1 text-[13.5px] font-bold text-[var(--brand-text)]">
        {value}
      </div>
    </div>
  );
}

function BigOption({
  selected,
  title,
  desc,
  badge,
  badgeTone,
  icon,
  onClick,
}: {
  selected: boolean;
  title: string;
  desc: string;
  badge: string;
  badgeTone: "green" | "blue";
  icon: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(
        C.bigOpt,
        selected
          ? "border-[var(--brand-blue)] bg-[rgba(79,142,247,.05)]"
          : "border-[var(--brand-line)] bg-[var(--brand-bg-card)]",
      )}
      onClick={onClick}
    >
      <span
        className={cx(
          C.bigOptCheck,
          selected
            ? "border-[var(--brand-blue)] bg-[var(--brand-blue)] text-white"
            : "border-[var(--brand-line)] bg-[var(--brand-bg-card2)] text-transparent",
        )}
      >
        ✓
      </span>
      <span className={C.bigOptIcon}>{icon}</span>
      <span className={C.bigOptContent}>
        <span className={C.bigOptTitle}>{title}</span>
        <span className={C.bigOptDesc}>{desc}</span>
      </span>
      <span
        className={cx(
          C.badge,
          badgeTone === "green" ? C.badgeGreen : C.badgeBlue,
        )}
      >
        {badge}
      </span>
    </button>
  );
}

function QuestionBlock({
  index,
  label,
  hint,
  help,
  children,
}: {
  index: string;
  label: string;
  hint?: string;
  help?: {
    text: string;
    linkLabel: string;
  };
  children: ReactNode;
}) {
  return (
    <div className={C.qBlock}>
      <div className="flex items-start gap-2">
        <div className={C.qLabel}>
          <span className={C.qIndex}>{index} -</span> {label}
        </div>
        {help ? (
          <span className="group relative inline-flex">
            <button
              type="button"
              aria-label={help.linkLabel}
              className="mt-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full border border-[var(--brand-line)] text-[var(--brand-text-muted)] transition hover:border-[var(--brand-blue)] hover:text-[var(--brand-blue)] focus:border-[var(--brand-blue)] focus:text-[var(--brand-blue)] focus:outline-none"
            >
              <Info size={14} weight="bold" />
            </button>
            <span className="pointer-events-none absolute left-0 top-8 z-30 hidden w-72 rounded-xl border border-[var(--brand-line-strong)] bg-[var(--brand-bg-card2)] p-3 text-left text-xs font-medium leading-5 text-[var(--brand-text-muted)] shadow-2xl group-hover:block group-focus-within:block">
              {help.text}

            </span>
          </span>
        ) : null}
      </div>
      {hint ? (
        <p className="mb-3 text-[12px] leading-[1.55] text-[var(--brand-text-muted)]">
          {hint}
        </p>
      ) : null}
      {children}
    </div>
  );
}

function OptionGrid({
  columns,
  children,
}: {
  columns: 1 | 2 | 3;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        C.optGrid,
        columns === 1 && C.optGrid1,
        columns === 2 && C.optGrid2,
        columns === 3 && C.optGrid3,
      )}
    >
      {children}
    </div>
  );
}

function Option({
  title,
  desc,
  selected,
  onClick,
}: {
  title: string;
  desc?: string;
  selected: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={cx(
        C.opt,
        selected
          ? "border-[var(--brand-blue)] bg-[rgba(79,142,247,.06)]"
          : "border-[var(--brand-line)] bg-[var(--brand-bg)] hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-bg-card2)]",
      )}
      onClick={onClick}
    >
      <span
        className={cx(
          C.optRadio,
          selected
            ? "border-[var(--brand-blue)] bg-[var(--brand-blue)] after:opacity-100"
            : "border-[var(--brand-line)] bg-[var(--brand-bg-card2)]",
        )}
      />
      <span className={C.optContent}>
        <span className={C.optTitle}>{title}</span>
        {desc ? <span className={C.optDesc}>{desc}</span> : null}
      </span>
    </button>
  );
}

function Input({
  value,
  onChange,
  placeholder,
  type = "text",
  min,
  max,
}: {
  value: string | number;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: "text" | "number" | "month";
  min?: number;
  max?: number;
}) {
  return (
    <input
      type={type}
      min={min}
      max={max}
      className={C.input}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
    />
  );
}

function Select({
  value,
  onChange,
  children,
}: {
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
}) {
  return (
    <select
      className={C.input}
      value={value}
      onChange={(event) => onChange(event.target.value)}
    >
      {children}
    </select>
  );
}

function Textarea({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <textarea
      rows={4}
      className={cx(C.input, "min-h-[92px] resize-y leading-[1.5]")}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      placeholder={placeholder}
    />
  );
}

function ProfileSavingOverlay({ copy }: { copy: PortfolioCreateCopy }) {
  return (
    <div className={C.midLoader} role="status" aria-live="polite">
      <div className={C.midLoaderCard}>
        <div className={C.midLoaderTitle}>{copy.profileSaving.title}</div>
        <p className={C.midLoaderSub}>{copy.profileSaving.subtitle}</p>
        <BrandProgressBar
          size="lg"
          className="relative mt-6"
          label={copy.profileSaving.title}
        />
        <div className={C.midLoaderSteps}>
          {copy.profileSaving.steps.map((step) => (
            <span key={step}>{step}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

function GenerationOverlay({
  activeCount,
  error,
  onRetry,
  reviewChoices,
  onReviewChoices,
  copy,
}: {
  activeCount: number;
  error: string | null;
  onRetry: () => void;
  reviewChoices: boolean;
  onReviewChoices: () => void;
  copy: PortfolioCreateCopy;
}) {
  return (
    <div className={C.midLoader} role="status" aria-live="polite">
      <div className={C.midLoaderCard}>
        <div className={C.midLoaderTitle}>
          {error ? copy.generation.errorTitle : copy.generation.title}
        </div>
        <p className={C.midLoaderSub}>
          {error
            ? reviewChoices
              ? copy.generation.reviewChoicesSubtitle
              : copy.generation.errorSubtitle
            : copy.generation.subtitle}
        </p>
        <BrandProgressBar
          size="lg"
          className="relative mt-6"
          label={error ? copy.generation.errorTitle : copy.generation.title}
        />
        <div className={C.midLoaderStepsLong}>
          {copy.generation.steps.map((item, idx) => (
            <span
              key={item}
              className={cx(
                C.midLoaderStepCard,
                idx < activeCount &&
                  "border-[rgba(79,142,247,.2)] text-[var(--brand-text)]",
                idx === activeCount &&
                  "border-[rgba(0,212,138,.28)] text-[var(--brand-green)]",
              )}
            >
              {item}
            </span>
          ))}
        </div>

        {error ? (
          <>
            <div className={C.error}>{error}</div>
            <div className="mt-6 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <button
                type="button"
                className={cx(C.btn, C.btnBuild)}
                onClick={reviewChoices ? onReviewChoices : onRetry}
              >
                {reviewChoices
                  ? copy.generation.reviewChoices
                  : copy.generation.retry}
              </button>
              {!reviewChoices ? (
                <button
                  type="button"
                  className={cx(C.btn, C.btnBack)}
                  onClick={onReviewChoices}
                >
                  {copy.generation.reviewChoices}
                </button>
              ) : null}
            </div>
          </>
        ) : null}
      </div>
    </div>
  );
}

function getNextLabel(
  step: WizardStep,
  savingProfile: boolean,
  portfolioType: PortfolioType,
  copy: PortfolioCreateCopy,
) {
  if (step === 0) return `${copy.nav.startProfile} →`;
  if (step === 5)
    return savingProfile ? copy.nav.savingProfile : copy.nav.toPortfolio;
  if (step === 7 && portfolioType === "import") return `${copy.nav.toImport} →`;
  if (step === 12) return copy.nav.generate;
  return `${copy.nav.next} →`;
}
