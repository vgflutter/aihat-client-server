// app/investor/InvestorClient.tsx
"use client";

import { OnboardingModeChoice } from "@/components/onboarding/OnboardingModeChoice";

import { useEffect, useMemo, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useRouter } from "next/navigation";

import RiskProfileLoaderModal from "@/components/RiskProfileLoaderModal";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import {
  getRiskProfileQuestionnaire,
  startRiskProfile,
  riskProfileErrorMessage,
} from "@/services/riskProfileService";

import type {
  RiskProfileAnswersPayload,
  RiskProfileQuestion,
  RiskProfileQuestionnaire,
  RiskProfileResult,
  RiskProfileScores,
  RiskProfileSection,
  StoredRiskProfileAnswers,
} from "@/types/riskProfile";
import type { WizardStatus } from "@/types/wizard";
import {
  BRAND,
  SHADOW,
  UI_CLS,
  cardStyle,
  chipStyle,
  panelStyle,
  primaryBtnStyle as sharedPrimaryBtnStyle,
} from "@/lib/brand";

import {
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  Info,
  WarningCircle,
} from "@phosphor-icons/react";

type AnswerValue = string | string[];
type AnswerState = Record<string, AnswerValue>;
type ValidationErrors = Record<string, string>;

type WizardStep =
  | { id: string; kind: "section"; section: RiskProfileSection }
  | { id: "review"; kind: "review" };

const REVIEW_STEP: WizardStep = { id: "review", kind: "review" };

const REQUIRED_MESSAGE = "Campo obbligatorio";
const INSTRUMENT_NONE_MESSAGE =
  "Se selezioni Nessuno, non puoi selezionare altri strumenti";
const SAVE_ERROR_MESSAGE = "Errore durante il salvataggio del profilo";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function answersFromStoredAnswers(
  storedAnswers: StoredRiskProfileAnswers | null,
): AnswerState {
  if (!storedAnswers) return {};

  const entries: Array<[string, AnswerValue]> = [];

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

function answerStateSnapshot(answers: AnswerState) {
  const entries = Object.entries(answers)
    .map(([questionId, value]): [string, AnswerValue] => [
      questionId,
      Array.isArray(value) ? [...value].sort() : value,
    ])
    .sort(([a], [b]) => a.localeCompare(b));
  const normalized = Object.fromEntries(entries);

  return JSON.stringify(normalized);
}

function answerIdsForQuestion(
  question: RiskProfileQuestion,
  answers: AnswerState,
) {
  const value = answers[question.id];
  if (question.type === "multi_select") {
    return Array.isArray(value) ? value : [];
  }

  return typeof value === "string" && value ? [value] : [];
}

function validateQuestion(
  question: RiskProfileQuestion,
  answers: AnswerState,
): string | null {
  if (!question.required) return null;

  const value = answers[question.id];

  if (question.type === "single_select") {
    return typeof value === "string" && value ? null : REQUIRED_MESSAGE;
  }

  if (!Array.isArray(value) || value.length === 0) return REQUIRED_MESSAGE;

  if (
    question.id === "instrumentExperience" &&
    value.includes("none") &&
    value.length > 1
  ) {
    return INSTRUMENT_NONE_MESSAGE;
  }

  return null;
}

function validateAnswers(
  questionnaire: RiskProfileQuestionnaire | null,
  answers: AnswerState,
) {
  if (!questionnaire) return {};

  const errors: ValidationErrors = {};

  questionnaire.sections.forEach((section) => {
    section.questions.forEach((question) => {
      const error = validateQuestion(question, answers);
      if (error) errors[question.id] = error;
    });
  });

  return errors;
}

function buildSubmitAnswers(
  questionnaire: RiskProfileQuestionnaire,
  answers: AnswerState,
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

function firstInvalidStepIndex(
  questionnaire: RiskProfileQuestionnaire,
  errors: ValidationErrors,
) {
  const invalidSectionIndex = questionnaire.sections.findIndex((section) =>
    section.questions.some((question) => Boolean(errors[question.id])),
  );

  return invalidSectionIndex >= 0 ? invalidSectionIndex : 0;
}

function getQuestionLabel(question: RiskProfileQuestion, answerId: string) {
  return (
    question.answers.find((answer) => answer.answerId === answerId)?.label ??
    answerId
  );
}

function getResultLabel(result: RiskProfileResult | null) {
  return result?.profile.label ?? null;
}

function getResultSummary(result: RiskProfileResult | null) {
  return result?.profileSummary ?? result?.description_en ?? null;
}

function formatHardLimitKey(key: string) {
  const labels: Record<string, string> = {
    maxEquityPct: "Azionario max",
    maxCommoditiesPct: "Materie prime max",
  };

  return labels[key] ?? key;
}

function formatHardLimitValue(value: number | boolean) {
  if (typeof value === "boolean") return value ? "Sì" : "No";
  return `${value}%`;
}

export default function InvestorClient({
  initialAnswers,
  initialScores,
  initialResult,
  initialProfileReady = false,
  startInEditMode = false,
  avatarEnabled = false,
  avatarAnswers,
  avatarError,
  avatarAbandoned = false,
  returnTo = null,
}: {
  initialAnswers: StoredRiskProfileAnswers | null;
  initialScores: RiskProfileScores | null;
  initialResult: RiskProfileResult | null;
  initialProfileReady?: boolean;
  startInEditMode?: boolean;
  avatarEnabled?: boolean;
  avatarAnswers?: Record<string, string | string[]>;
  avatarError?: string;
  avatarAbandoned?: boolean;
  returnTo?: string | null;
}) {
  const router = useRouter();
  const uiCopy = useUiCopy();
  const copy = uiCopy.investorPage;

  const initialAnswerState = useMemo(
    () => answersFromStoredAnswers(initialAnswers),
    [initialAnswers],
  );
  const initialAnswersSnapshot = useMemo(
    () => answerStateSnapshot(initialAnswerState),
    [initialAnswerState],
  );

  const [modeChosen, setModeChosen] = useState(
    Boolean(
      avatarAnswers || avatarError ||
      (Object.keys(initialAnswerState).length > 0 && !initialResult) || (initialResult && !startInEditMode),
    ),
  );
  const showModeChoice = avatarEnabled && !modeChosen;

  const [questionnaire, setQuestionnaire] =
    useState<RiskProfileQuestionnaire | null>(null);
  const [isQuestionnaireLoading, setIsQuestionnaireLoading] = useState(true);
  const [questionnaireError, setQuestionnaireError] = useState<string | null>(
    null,
  );
  const [status, setStatus] = useState<WizardStatus>(
    initialResult ? "completed" : "not_started",
  );
  const [answers, setAnswers] = useState<AnswerState>(avatarAnswers ?? initialAnswerState);
  const [scores, setScores] = useState<RiskProfileScores | null>(initialScores);
  const [result, setResult] = useState<RiskProfileResult | null>(initialResult);
  const [stepIdx, setStepIdx] = useState(0);
  const [validationErrors, setValidationErrors] = useState<ValidationErrors>(
    {},
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [riskModalOpen, setRiskModalOpen] = useState(false);
  const [riskModalPhase, setRiskModalPhase] = useState<
    "computing" | "ready" | "error"
  >("computing");

  useEffect(() => {
    let cancelled = false;

    async function loadQuestionnaire() {
      setIsQuestionnaireLoading(true);
      setQuestionnaireError(null);

      try {
        const loadedQuestionnaire = await getRiskProfileQuestionnaire();
        if (cancelled) return;
        setQuestionnaire(loadedQuestionnaire);
      } catch {
        if (cancelled) return;
        setQuestionnaireError("Errore durante il caricamento del questionario");
      } finally {
        if (!cancelled) setIsQuestionnaireLoading(false);
      }
    }

    loadQuestionnaire();

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    setAnswers(avatarAnswers ?? initialAnswerState);
    setScores(initialScores);
    setResult(initialResult);
    setStatus(initialResult ? "completed" : "not_started");
  }, [initialAnswerState, initialScores, initialResult, avatarAnswers]);

  const steps = useMemo<WizardStep[]>(() => {
    if (!questionnaire) return [REVIEW_STEP];
    return [
      ...questionnaire.sections.map<WizardStep>((section) => ({
        id: section.id,
        kind: "section",
        section,
      })),
      REVIEW_STEP,
    ];
  }, [questionnaire]);

  useEffect(() => {
    if (!questionnaire) return;
    setStepIdx(avatarAnswers || (initialResult && !startInEditMode) ? steps.length - 1 : 0);
  }, [initialResult, questionnaire, startInEditMode, steps.length, avatarAnswers]);

  const currentStep = steps[Math.min(stepIdx, steps.length - 1)] ?? REVIEW_STEP;
  const isReview = currentStep.kind === "review";
  const hasSavedProfile = Boolean(initialResult);
  const currentAnswersSnapshot = useMemo(
    () => answerStateSnapshot(answers),
    [answers],
  );
  const isProfileDirty =
    !hasSavedProfile || !initialProfileReady || currentAnswersSnapshot !== initialAnswersSnapshot;
  const allValidationErrors = useMemo(
    () => validateAnswers(questionnaire, answers),
    [answers, questionnaire],
  );
  const canGoNext = useMemo(() => {
    if (currentStep.kind !== "section") return true;
    return currentStep.section.questions.every(
      (question) => !validateQuestion(question, answers),
    );
  }, [answers, currentStep]);

  function touchInProgress() {
    setStatus((current) =>
      current === "not_started" ? "in_progress" : current,
    );
  }

  function scrollToPageTop() {
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function setSingleAnswer(questionId: string, answerId: string) {
    touchInProgress();
    setSubmitError(null);
    setValidationErrors((current) => {
      const next = { ...current };
      delete next[questionId];
      return next;
    });
    setAnswers((current) => ({ ...current, [questionId]: answerId }));
  }

  function toggleMultiAnswer(questionId: string, answerId: string) {
    touchInProgress();
    setSubmitError(null);
    setValidationErrors((current) => {
      const next = { ...current };
      delete next[questionId];
      return next;
    });
    setAnswers((current) => {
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
  }

  async function submitAnswers() {
    if (!questionnaire) return;

    const errors = validateAnswers(questionnaire, answers);
    setValidationErrors(errors);
    setSubmitError(null);

    if (Object.keys(errors).length > 0) {
      setStepIdx(firstInvalidStepIndex(questionnaire, errors));
      scrollToPageTop();
      return;
    }

    setStatus("completed");
    setRiskModalPhase("computing");
    setRiskModalOpen(true);

    try {
      const response = await startRiskProfile({
        answers: buildSubmitAnswers(questionnaire, answers),
      });

      if (response?.result) {
        setResult(response.result);
        setScores(response.scores ?? null);
        setRiskModalPhase("ready");
        setTimeout(() => router.push(returnTo ?? "/dashboard"), 400);
        return;
      }

      throw new Error("No result returned");
    } catch (error) {
      setSubmitError(riskProfileErrorMessage(error, SAVE_ERROR_MESSAGE));
      setRiskModalPhase("error");
    }
  }

  function goPrev() {
    setStepIdx((current) => Math.max(0, current - 1));
    scrollToPageTop();
  }

  function goNext() {
    if (currentStep.kind === "section") {
      const stepErrors = Object.fromEntries(
        currentStep.section.questions.flatMap((question) => {
          const error = validateQuestion(question, answers);
          return error ? [[question.id, error]] : [];
        }),
      );
      setValidationErrors((current) => ({ ...current, ...stepErrors }));
      if (Object.keys(stepErrors).length > 0) return;
    }

    touchInProgress();
    setStepIdx((current) => Math.min(steps.length - 1, current + 1));
    scrollToPageTop();
  }

  function editAnswers() {
    if (avatarEnabled) setModeChosen(false);
    setStepIdx(0);
    scrollToPageTop();
  }

  const primaryBtnStyle: CSSProperties = sharedPrimaryBtnStyle();
  const secondaryBtnCls = UI_CLS.secondaryBtn;
  const disabledBtnCls = UI_CLS.disabledBtn;

  if (showModeChoice) {
    return (
      <div className="mx-auto max-w-5xl px-4 pb-12 pt-6 sm:px-6 sm:pt-8">
        {avatarAbandoned && <p role="status" className="mb-5 text-sm text-[var(--brand-text-muted)]">{uiCopy.onboardingChoice.abandoned}</p>}
        <OnboardingModeChoice
          flow="risk"
          target="investor"
          avatarEnabled={avatarEnabled}
          onQuestionnaire={() => setModeChosen(true)}
        />
      </div>
    );
  }

  if (isQuestionnaireLoading) {
    return (
      <PageShell copy={copy}>
        <StateCard title="Caricamento questionario">
          <div
            className="h-2 overflow-hidden rounded-full"
            style={{ backgroundColor: BRAND.bgCard2 }}
          >
            <div
              className="h-full w-1/2 animate-pulse rounded-full"
              style={{
                background:
                  "linear-gradient(90deg, #064554 0%, #0B5D77 58%, #FF6A13 100%)",
              }}
            />
          </div>
        </StateCard>
      </PageShell>
    );
  }

  if (questionnaireError || !questionnaire) {
    return (
      <PageShell copy={copy}>
        <StateCard title={questionnaireError ?? "Questionario non disponibile"}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className={secondaryBtnCls}
            style={{ borderColor: BRAND.line }}
          >
            Riprova
          </button>
        </StateCard>
      </PageShell>
    );
  }

  return (
    <>
      <PageShell copy={copy}>
        {avatarError && <p role="alert" className="p-4 text-sm text-[var(--brand-rose)]">{avatarError}</p>}
        {avatarAbandoned && <p role="status" className="p-4 text-sm text-[var(--brand-text-muted)]">{uiCopy.onboardingChoice.abandoned}</p>}
        {avatarAnswers && <p className="p-4 text-sm">{uiCopy.onboardingChoice.reviewRiskDraft}</p>}
        <section
          className="mt-6 rounded-[24px] border p-4 sm:mt-8 sm:rounded-[34px] sm:p-7"
          style={cardStyle("glowTeal")}
        >
          <StepHeader steps={steps} stepIdx={stepIdx} />

          <div className="mt-5 flex items-start justify-between gap-4 sm:mt-6 sm:gap-6">
            <div>
              <h2
                className="text-[22px] font-extrabold sm:text-xl"
                style={{ color: BRAND.ink }}
              >
                {currentStep.kind === "section"
                  ? currentStep.section.title
                  : "Riepilogo"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-[var(--brand-text-muted)]">
                {currentStep.kind === "section"
                  ? "Rispondi alle domande della sezione."
                  : "Controlla le risposte prima di salvare il profilo."}
              </p>
            </div>

            <div
              className="hidden items-center gap-2 rounded-2xl border bg-[var(--brand-bg-card2)] px-3 py-2 text-xs font-semibold text-[var(--brand-text-muted)] md:flex"
              style={{ borderColor: BRAND.line }}
            >
              <Info size={16} style={{ color: BRAND.blue }} />
              {status === "completed" ? "Profilo salvato" : "Questionario"}
            </div>
          </div>

          <div className="mt-5 sm:mt-6">
            {currentStep.kind === "section" ? (
              <SectionStep
                section={currentStep.section}
                answers={answers}
                errors={validationErrors}
                onSingleAnswer={setSingleAnswer}
                onMultiAnswer={toggleMultiAnswer}
              />
            ) : (
              <ReviewStep
                questionnaire={questionnaire}
                answers={answers}
                scores={scores}
                result={result}
                errors={allValidationErrors}
                submitError={submitError}
              />
            )}
          </div>

          <div className="mt-6 flex items-center justify-between gap-3 sm:mt-8 sm:gap-4">
            {isReview && hasSavedProfile ? (
              <button
                type="button"
                onClick={editAnswers}
                className={secondaryBtnCls}
                style={{ borderColor: BRAND.line }}
              >
                {copy.actions.editAnswers}
              </button>
            ) : (
              <button
                type="button"
                onClick={goPrev}
                disabled={stepIdx === 0}
                className={stepIdx === 0 ? disabledBtnCls : secondaryBtnCls}
                style={{ borderColor: BRAND.line }}
              >
                <ArrowLeft size={18} />
                {copy.actions.back}
              </button>
            )}

            {isReview ? (
              <button
                type="button"
                onClick={submitAnswers}
                disabled={
                  !isProfileDirty || Object.keys(allValidationErrors).length > 0
                }
                className={
                  !isProfileDirty || Object.keys(allValidationErrors).length > 0
                    ? "inline-flex cursor-not-allowed items-center gap-2 rounded-[8px] border bg-[var(--brand-bg-card)] px-5 py-2.5 text-sm font-extrabold text-[var(--brand-text-dim)]"
                    : "inline-flex items-center gap-2 rounded-[8px] px-5 py-2.5 text-sm font-extrabold transition hover:translate-y-[-1px]"
                }
                style={
                  !isProfileDirty || Object.keys(allValidationErrors).length > 0
                    ? { borderColor: BRAND.line }
                    : primaryBtnStyle
                }
              >
                <CheckCircle size={18} weight="fill" />
                {hasSavedProfile
                  ? copy.actions.recalculate
                  : copy.actions.calculate}
              </button>
            ) : (
              <button
                type="button"
                onClick={goNext}
                disabled={!canGoNext}
                className={
                  !canGoNext
                    ? "inline-flex cursor-not-allowed items-center gap-2 rounded-[8px] border bg-[var(--brand-bg-card)] px-5 py-2.5 text-sm font-extrabold text-[var(--brand-text-dim)]"
                    : "inline-flex items-center gap-2 rounded-[8px] px-5 py-2.5 text-sm font-extrabold transition hover:translate-y-[-1px]"
                }
                style={
                  !canGoNext ? { borderColor: BRAND.line } : primaryBtnStyle
                }
              >
                {copy.actions.next}
                <ArrowRight size={18} />
              </button>
            )}
          </div>
        </section>
      </PageShell>

      <RiskProfileLoaderModal
        open={riskModalOpen}
        phase={riskModalPhase}
        errorMessage={submitError}
        onGoDashboard={() => router.push(returnTo ?? "/dashboard")}
        onRetry={submitAnswers}
        continueLabel={returnTo ? copy.actions.back : undefined}
      />
    </>
  );
}

function PageShell({
  copy,
  children,
}: {
  copy: ReturnType<typeof useUiCopy>["investorPage"];
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-5xl px-4 pb-12 pt-0 sm:px-6 sm:pb-16 sm:pt-2">
      <div className="flex items-start justify-between gap-4 sm:gap-6">
        <div>
          <div className="inline-flex items-center rounded-full border border-[rgba(79,142,247,.24)] bg-[rgba(79,142,247,.08)] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[var(--brand-blue)]">
            {copy.eyebrow}
          </div>
          <h1
            className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl"
            style={{ color: BRAND.ink }}
          >
            {copy.title}
          </h1>
          <p className="mt-3 max-w-3xl text-[13.5px] leading-6 text-[var(--brand-text-muted)]">
            {copy.introBefore}{" "}
            <span className="font-semibold" style={{ color: BRAND.blue }}>
              {copy.introStrong}
            </span>{" "}
            {copy.introAfter}
          </p>
        </div>
      </div>
      {children}
    </div>
  );
}

function StateCard({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section
      className="mt-6 rounded-[24px] border p-5 sm:mt-8 sm:rounded-[34px] sm:p-7"
      style={cardStyle("glowTeal")}
    >
      <div className="text-base font-extrabold" style={{ color: BRAND.ink }}>
        {title}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function StepHeader({
  steps,
  stepIdx,
}: {
  steps: WizardStep[];
  stepIdx: number;
}) {
  return (
    <div className="flex flex-wrap gap-1.5 sm:gap-2">
      {steps.map((step, index) => {
        const isActive = index === stepIdx;
        const isDone = index < stepIdx;
        const style: CSSProperties = {
          ...(isActive
            ? chipStyle("active")
            : isDone
              ? chipStyle("done")
              : chipStyle("idle")),
          boxShadow: "none",
        };

        return (
          <div
            key={step.id}
            className="rounded-2xl px-2.5 py-1.5 text-[11px] font-semibold transition sm:px-3 sm:py-2 sm:text-xs"
            style={style}
          >
            <span>
              {step.kind === "section" ? step.section.title : "Riepilogo"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SectionStep({
  section,
  answers,
  errors,
  onSingleAnswer,
  onMultiAnswer,
}: {
  section: RiskProfileSection;
  answers: AnswerState;
  errors: ValidationErrors;
  onSingleAnswer: (questionId: string, answerId: string) => void;
  onMultiAnswer: (questionId: string, answerId: string) => void;
}) {
  return (
    <div className="space-y-5">
      {section.questions.map((question) => (
        <QuestionBlock
          key={question.id}
          question={question}
          selectedAnswerIds={answerIdsForQuestion(question, answers)}
          error={errors[question.id]}
          onSelect={(answerId) => {
            if (question.type === "multi_select") {
              onMultiAnswer(question.id, answerId);
              return;
            }
            onSingleAnswer(question.id, answerId);
          }}
        />
      ))}
    </div>
  );
}

function QuestionBlock({
  question,
  selectedAnswerIds,
  error,
  onSelect,
}: {
  question: RiskProfileQuestion;
  selectedAnswerIds: string[];
  error?: string;
  onSelect: (answerId: string) => void;
}) {
  return (
    <div
      className="rounded-[18px] border p-4 sm:rounded-3xl sm:p-5"
      style={panelStyle("subtle")}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold" style={{ color: BRAND.ink }}>
            {question.title}
          </h3>
          {question.description ? (
            <p className="mt-1 text-sm leading-6 text-[var(--brand-text-muted)]">
              {question.description}
            </p>
          ) : null}
        </div>

        {question.type === "multi_select" ? (
          <span
            className="rounded-full border px-2.5 py-1 text-[11px] font-bold uppercase tracking-[0.10em]"
            style={{ borderColor: BRAND.line, color: BRAND.textDim }}
          >
            Multi
          </span>
        ) : null}
      </div>

      <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        {question.answers.map((answer) => (
          <OptionCard
            key={answer.answerId}
            selected={selectedAnswerIds.includes(answer.answerId)}
            title={answer.label}
            description={answer.description}
            message={answer.message}
            onClick={() => onSelect(answer.answerId)}
          />
        ))}
      </div>

      {error ? (
        <div
          className="mt-3 flex items-center gap-2 text-sm font-semibold"
          style={{ color: BRAND.orange }}
        >
          <WarningCircle size={17} weight="fill" />
          {error}
        </div>
      ) : null}
    </div>
  );
}

function OptionCard({
  selected,
  title,
  description,
  message,
  onClick,
}: {
  selected: boolean;
  title: string;
  description?: string;
  message?: string;
  onClick: () => void;
}) {
  const style: CSSProperties = {
    ...(selected ? panelStyle("teal") : panelStyle("subtle")),
    backgroundColor: selected ? "rgba(45,212,191,0.08)" : BRAND.bgCard,
    borderColor: selected ? "rgba(45,212,191,0.28)" : BRAND.line,
    boxShadow: SHADOW.soft,
  };

  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-[18px] border p-3 text-left transition hover:translate-y-[-1px] sm:rounded-3xl sm:p-4"
      style={style}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-sm font-extrabold" style={{ color: BRAND.ink }}>
            {title}
          </div>
          {description ? (
            <div className="mt-1 text-sm leading-6 text-[var(--brand-text-muted)]">
              {description}
            </div>
          ) : null}
          {message ? (
            <div className="mt-1 text-xs font-semibold leading-5 text-[var(--brand-text-dim)]">
              {message}
            </div>
          ) : null}
        </div>

        <div
          className="mt-0.5 h-5 w-5 flex-none rounded-full border"
          style={{
            borderColor: selected ? "rgba(45,212,191,0.40)" : BRAND.line,
            backgroundColor: selected ? "rgba(45,212,191,0.35)" : "transparent",
          }}
        />
      </div>
    </button>
  );
}

function ReviewStep({
  questionnaire,
  answers,
  scores,
  result,
  errors,
  submitError,
}: {
  questionnaire: RiskProfileQuestionnaire;
  answers: AnswerState;
  scores: RiskProfileScores | null;
  result: RiskProfileResult | null;
  errors: ValidationErrors;
  submitError: string | null;
}) {
  const hasErrors = Object.keys(errors).length > 0;

  return (
    <div className="space-y-5">
      {result ? <SavedResult result={result} scores={scores} /> : null}

      {hasErrors ? (
        <div
          className="rounded-[18px] border p-4 text-sm font-semibold sm:rounded-3xl"
          style={{
            borderColor: "rgba(255,106,19,0.28)",
            backgroundColor: "rgba(255,106,19,0.08)",
            color: BRAND.orange,
          }}
        >
          {REQUIRED_MESSAGE}
        </div>
      ) : null}

      {submitError ? (
        <div
          className="rounded-[18px] border p-4 text-sm font-semibold sm:rounded-3xl"
          style={{
            borderColor: "rgba(255,106,19,0.28)",
            backgroundColor: "rgba(255,106,19,0.08)",
            color: BRAND.orange,
          }}
        >
          {submitError}
        </div>
      ) : null}

      <div
        className="rounded-[18px] border p-4 sm:rounded-3xl sm:p-5"
        style={panelStyle("subtle")}
      >
        <h3 className="text-base font-extrabold" style={{ color: BRAND.ink }}>
          Risposte selezionate
        </h3>
        <div className="mt-4 space-y-4">
          {questionnaire.sections.map((section) => (
            <div key={section.id}>
              <div
                className="text-[11px] font-extrabold uppercase tracking-[0.14em]"
                style={{ color: BRAND.textDim }}
              >
                {section.title}
              </div>
              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                {section.questions.map((question) => {
                  const answerIds = answerIdsForQuestion(question, answers);
                  const labels = answerIds.map((answerId) =>
                    getQuestionLabel(question, answerId),
                  );

                  return (
                    <div
                      key={question.id}
                      className="rounded-2xl border px-3 py-2"
                      style={{
                        borderColor: errors[question.id]
                          ? "rgba(255,106,19,0.28)"
                          : BRAND.line,
                        backgroundColor: BRAND.bgCard,
                      }}
                    >
                      <div
                        className="text-xs font-bold"
                        style={{ color: BRAND.textMuted }}
                      >
                        {question.title}
                      </div>
                      <div
                        className="mt-1 text-sm font-extrabold"
                        style={{ color: BRAND.ink }}
                      >
                        {labels.length ? labels.join(", ") : "—"}
                      </div>
                      {errors[question.id] ? (
                        <div
                          className="mt-1 text-xs font-semibold"
                          style={{ color: BRAND.orange }}
                        >
                          {errors[question.id]}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SavedResult({
  result,
  scores,
}: {
  result: RiskProfileResult;
  scores: RiskProfileScores | null;
}) {
  const label = getResultLabel(result);
  const summary = getResultSummary(result);
  const constructionLimits = Object.entries(
    result.constructionPolicy.limits,
  ).slice(0, 4);

  return (
    <div
      className="rounded-[18px] border p-4 sm:rounded-3xl sm:p-5"
      style={panelStyle("teal")}
    >
      {label ? (
        <div className="text-xl font-extrabold" style={{ color: BRAND.ink }}>
          {label}
        </div>
      ) : null}
      {summary ? (
        <p className="mt-2 text-sm leading-6 text-[var(--brand-text-muted)]">
          {summary}
        </p>
      ) : null}

      {scores ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-4">
          <ScoreTile label="Capacità" value={scores.capacityScore} />
          <ScoreTile label="Conoscenza" value={scores.knowledgeScore} />
          <ScoreTile label="Tolleranza" value={scores.toleranceScore} />
          <ScoreTile label="Finale" value={scores.finalScore} />
        </div>
      ) : null}

      {constructionLimits.length ? (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {constructionLimits.map(([key, value]) => (
            <div
              key={key}
              className="rounded-2xl border px-3 py-2"
              style={{
                borderColor: BRAND.line,
                backgroundColor: BRAND.bgCard,
              }}
            >
              <div
                className="text-[11px] font-bold uppercase tracking-[0.12em]"
                style={{ color: BRAND.textDim }}
              >
                {formatHardLimitKey(key)}
              </div>
              <div
                className="mt-1 text-sm font-extrabold"
                style={{ color: BRAND.ink }}
              >
                {formatHardLimitValue(value)}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function ScoreTile({ label, value }: { label: string; value: number }) {
  return (
    <div
      className="rounded-2xl border px-3 py-2 text-center"
      style={{ borderColor: BRAND.line, backgroundColor: BRAND.bgCard }}
    >
      <div
        className="text-[11px] font-bold uppercase tracking-[0.12em]"
        style={{ color: BRAND.textDim }}
      >
        {label}
      </div>
      <div className="mt-1 text-lg font-extrabold" style={{ color: BRAND.ink }}>
        {value}
      </div>
    </div>
  );
}
