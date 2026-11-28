"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import BrandProgressBar from "@/components/BrandProgressBar";
import LocalizedMoneyInput from "@/components/forms/LocalizedMoneyInput";
import PortfolioReplacementHistoryNotice from "@/components/portfolio/PortfolioReplacementHistoryNotice";
import { useUiCopy, useUiLocale } from "@/components/i18n/UiLocaleProvider";
import { PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";
import { formatWholeShareAmountError } from "@/lib/portfolio/whole-share-error";

type ContributionPlanRow = {
  isin: string;
  name: string;
  symbol: string | null;
  targetWeightPct: number;
  currentValue: number;
  currentWeightPct: number;
  suggestedAmount: number;
  projectedValue: number;
  projectedWeightPct: number;
  reason: "reduce_target_gap" | "already_overweight" | "no_allocation_needed";
};

type ContributionPlan = {
  asOf: string;
  baseCurrency: string;
  contributionAmount: number;
  coveragePct: number;
  currentPortfolioValue: number;
  projectedPortfolioValue: number;
  driftBeforePct: number | null;
  driftAfterPct: number | null;
  improvementPct: number;
  unallocatedAmount: number;
  rows: ContributionPlanRow[];
};

type PortfolioPayload = {
  portfolioState?: string;
  portfolioInput?: {
    baseCurrency?: string | null;
  } | null;
};

type LoadState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; plan: ContributionPlan }
  | { status: "error"; message: string };

type ApplyState =
  | { status: "idle" }
  | { status: "preparing" }
  | { status: "ready"; applyToken: string }
  | { status: "applying" }
  | { status: "error"; message: string };

function parseAmount(value: string) {
  const normalized = value.trim().replace(/\s/g, "").replace(",", ".");
  const amount = Number(normalized);
  return Number.isFinite(amount) && amount > 0 ? amount : null;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export default function ContributionPlanClient({
  portfolioId,
  embedded = false,
}: {
  portfolioId: string | null;
  embedded?: boolean;
}) {
  const router = useRouter();
  const { locale } = useUiLocale();
  const copy = useUiCopy().portfolioContribution;
  const [amount, setAmount] = useState("");
  const [baseCurrency, setBaseCurrency] = useState<string | null>(null);
  const [portfolioReady, setPortfolioReady] = useState(false);
  const [state, setState] = useState<LoadState>({ status: "idle" });
  const [applyState, setApplyState] = useState<ApplyState>({ status: "idle" });

  const portfolioQuery = useMemo(
    () =>
      portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : "",
    [portfolioId],
  );

  useEffect(() => {
    let cancelled = false;

    async function loadPortfolio() {
      const response = await fetch(`/api/bff/portfolio${portfolioQuery}`, {
        cache: "no-store",
      }).catch(() => null);
      const payload = response?.ok
        ? ((await response.json().catch(() => null)) as PortfolioPayload | null)
        : null;
      if (cancelled) return;

      const currency =
        typeof payload?.portfolioInput?.baseCurrency === "string"
          ? payload.portfolioInput.baseCurrency.trim().toUpperCase()
          : null;
      if (payload?.portfolioState !== "valid" || !currency) {
        setState({ status: "error", message: copy.errors.portfolioMissing });
        return;
      }

      setBaseCurrency(currency);
      setPortfolioReady(true);
    }

    loadPortfolio();
    return () => {
      cancelled = true;
    };
  }, [copy.errors.portfolioMissing, portfolioQuery]);

  const money = useMemo(
    () =>
      new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-US", {
        style: "currency",
        currency: baseCurrency ?? "EUR",
        maximumFractionDigits: 2,
      }),
    [baseCurrency, locale],
  );
  const percent = useMemo(
    () =>
      new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-US", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    [locale],
  );

  function reasonLabel(reason: ContributionPlanRow["reason"]) {
    if (reason === "already_overweight") return copy.result.overweight;
    if (reason === "reduce_target_gap") return copy.result.reducesGap;
    return copy.result.noAllocation;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const contributionAmount = parseAmount(amount);
    if (contributionAmount == null) {
      setState({ status: "error", message: copy.errors.invalidAmount });
      return;
    }

    setState({ status: "loading" });
    setApplyState({ status: "idle" });
    const response = await fetch("/api/bff/portfolio/contribution-plan", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        portfolioId: portfolioId ?? undefined,
        contributionAmount,
      }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as
      | (ContributionPlan & { error?: string })
      | null;

    if (!response?.ok || !payload || !Array.isArray(payload.rows)) {
      const message =
        payload?.error === "INVALID_CONTRIBUTION_AMOUNT"
          ? copy.errors.invalidAmount
          : payload?.error === "PORTFOLIO_CONTRIBUTION_DATA_INCOMPLETE"
            ? copy.errors.incomplete
            : copy.errors.unavailable;
      setState({ status: "error", message });
      return;
    }

    setBaseCurrency(payload.baseCurrency);
    setState({ status: "ready", plan: payload });
  }

  async function handlePrepare() {
    if (!plan || applyState.status === "preparing" || applyState.status === "applying") {
      return;
    }

    const changedRows = plan.rows.filter((row) => row.projectedValue > 0);
    if (!changedRows.length) {
      setApplyState({ status: "error", message: copy.errors.noChanges });
      return;
    }

    setApplyState({ status: "preparing" });
    const response = await fetch("/api/bff/portfolio/adapt/direct-suggest", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        portfolioId: portfolioId ?? undefined,
        adjustmentRequest: {
          objectives: [],
          note: "",
          isinConstraints: changedRows.map((row) => ({
            action: "keep",
            isin: row.isin,
            amount: row.projectedValue,
            currency: plan.baseCurrency,
            name: row.name,
          })),
        },
      }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as
      | {
          applyToken?: string | null;
          error?: string;
          code?: string;
          message?: string;
        }
      | null;

    if (!response?.ok || !payload?.applyToken) {
      setApplyState({
        status: "error",
        message:
          formatWholeShareAmountError(
            payload,
            locale,
            copy.errors.amountTooLow,
          ) ??
          payload?.message ??
          copy.errors.prepareFailed,
      });
      return;
    }

    setApplyState({ status: "ready", applyToken: payload.applyToken });
  }

  async function handleApply() {
    if (applyState.status !== "ready") return;

    setApplyState({ status: "applying" });
    const response = await fetch("/api/bff/portfolio/adapt/apply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        portfolioId: portfolioId ?? undefined,
        applyToken: applyState.applyToken,
      }),
    }).catch(() => null);
    const payload = (await response?.json().catch(() => null)) as
      | { error?: string; message?: string }
      | null;

    if (!response?.ok) {
      setApplyState({
        status: "error",
        message: payload?.message ?? copy.errors.applyFailed,
      });
      return;
    }

    clearProposalPageCache();
    const query = portfolioId
      ? `?portfolioId=${encodeURIComponent(portfolioId)}`
      : "";
    router.push(`/portfolio/proposal${query}`);
    router.refresh();
  }

  const plan = state.status === "ready" ? state.plan : null;
  const contributionOutcome =
    plan &&
    finiteNumber(plan.driftBeforePct) &&
    finiteNumber(plan.driftAfterPct)
      ? plan.driftAfterPct <= 0.05
      ? copy.result.almostAligned
      : plan.driftBeforePct > plan.driftAfterPct
        ? copy.result.driftReducedBy.replace(
            "{value}",
            percent.format(plan.driftBeforePct - plan.driftAfterPct),
          )
        : copy.result.driftUnchanged
      : "—";

  return (
    <div
      className={
        embedded
          ? "space-y-4"
          : "mx-auto max-w-[1180px] space-y-4 px-4 py-6 sm:px-6 lg:px-8"
      }
    >
      <section className={`${PROPOSAL_CLS.card} p-5 sm:p-6`}>
        <div className={UI_CLS.cardEyebrow}>{copy.page.eyebrow}</div>
        <h1 className="mt-2 text-[24px] font-extrabold tracking-[-0.03em] text-[var(--brand-text)]">
          {copy.form.title}
        </h1>
        <p className={`mt-2 max-w-[720px] ${UI_CLS.contentText}`}>
          {copy.form.body}
        </p>

        <form
          onSubmit={handleSubmit}
          className="mt-5 flex max-w-[620px] flex-col gap-3 sm:flex-row sm:items-end"
        >
          <label className="min-w-0 flex-1">
            <span className={UI_CLS.cardMetricLabel}>{copy.form.amount}</span>
            <div className="mt-2 flex overflow-hidden rounded-[12px] border border-[var(--brand-line)] bg-[var(--brand-bg-card2)] focus-within:border-[var(--brand-line-strong)]">
              <LocalizedMoneyInput
                value={amount}
                onValueChange={setAmount}
                autoComplete="off"
                placeholder="5.000"
                className="min-w-0 flex-1 bg-transparent px-4 py-3 text-[17px] font-bold text-[var(--brand-text)] outline-none placeholder:text-[var(--brand-text-dim)]"
                aria-label={copy.form.amount}
              />
              <span className="flex items-center border-l border-[var(--brand-line)] px-4 text-sm font-extrabold text-[var(--brand-text-muted)]">
                {baseCurrency ?? "—"}
              </span>
            </div>
          </label>
          <button
            type="submit"
            disabled={!portfolioReady || state.status === "loading"}
            className={`${PROPOSAL_CLS.primaryBtn} min-h-[48px] sm:min-w-[190px]`}
          >
            {state.status === "loading"
              ? copy.form.loading
              : copy.form.submit}
          </button>
        </form>

        {state.status === "loading" ? (
          <div className="mt-5 max-w-[620px]">
            <BrandProgressBar label={copy.form.loading} />
          </div>
        ) : null}
        {state.status === "error" ? (
          <div className="mt-4 rounded-[10px] border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold leading-5 text-[var(--brand-rose)]">
            {state.message}
          </div>
        ) : null}
      </section>

      {plan ? (
        <>
          <section className={`${PROPOSAL_CLS.card} p-5 sm:p-6`}>
            <div className={UI_CLS.cardEyebrow}>{copy.result.eyebrow}</div>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <h2 className="text-[21px] font-extrabold tracking-[-0.025em] text-[var(--brand-text)]">
                {copy.result.title}
              </h2>
              <span className="text-[12px] font-semibold text-[var(--brand-text-dim)]">
                {copy.result.asOf.replace(
                  "{date}",
                  new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-US", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(plan.asOf)),
                )}
              </span>
            </div>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {[
                [copy.result.currentValue, money.format(plan.currentPortfolioValue)],
                [copy.result.projectedValue, money.format(plan.projectedPortfolioValue)],
                [
                  copy.result.driftBefore,
                  finiteNumber(plan.driftBeforePct)
                    ? `${percent.format(plan.driftBeforePct)}%`
                    : "—",
                ],
                [
                  copy.result.driftAfter,
                  finiteNumber(plan.driftAfterPct)
                    ? `${percent.format(plan.driftAfterPct)}%`
                    : "—",
                ],
                [copy.result.outcome, contributionOutcome],
              ].map(([label, value]) => (
                <div key={label} className={`${PROPOSAL_CLS.cardSoft} p-4`}>
                  <div className={UI_CLS.cardMetricLabel}>{label}</div>
                  <div className="mt-2 text-[19px] font-extrabold tracking-[-0.025em] text-[var(--brand-text)]">
                    {value}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className={`${PROPOSAL_CLS.card} overflow-hidden`}>
            <div className="hidden grid-cols-[minmax(220px,1.4fr)_repeat(3,minmax(90px,.55fr))_minmax(210px,1.15fr)] gap-3 border-b border-[var(--brand-line)] px-5 py-3 lg:grid">
              {[
                copy.result.instrument,
                copy.result.current,
                copy.result.target,
                copy.result.after,
                copy.result.valueChange,
              ].map((label) => (
                <div key={label} className={UI_CLS.tableHead}>
                  {label}
                </div>
              ))}
            </div>
            <div className="divide-y divide-[var(--brand-line)]">
              {plan.rows.map((row) => (
                <div
                  key={row.isin}
                  className="grid gap-4 px-5 py-4 lg:grid-cols-[minmax(220px,1.4fr)_repeat(3,minmax(90px,.55fr))_minmax(210px,1.15fr)] lg:items-center lg:gap-3"
                >
                  <div className="min-w-0">
                    <div className="truncate text-[14px] font-extrabold text-[var(--brand-text)]">
                      {row.name}
                    </div>
                    <div className="mt-1 text-[11px] font-semibold text-[var(--brand-text-dim)]">
                      {row.symbol ?? row.isin}
                    </div>
                    <div className="mt-2 text-[11px] font-bold text-[var(--brand-text-muted)] lg:hidden">
                      {reasonLabel(row.reason)}
                    </div>
                  </div>
                  {[
                    [copy.result.current, `${percent.format(row.currentWeightPct)}%`],
                    [copy.result.target, `${percent.format(row.targetWeightPct)}%`],
                    [copy.result.after, `${percent.format(row.projectedWeightPct)}%`],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3 lg:block">
                      <span className={`${UI_CLS.tableHead} lg:hidden`}>{label}</span>
                      <span className="text-[13px] font-bold text-[var(--brand-text-muted)]">
                        {value}
                      </span>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3 lg:block">
                    <span className={`${UI_CLS.tableHead} lg:hidden`}>
                      {copy.result.valueChange}
                    </span>
                    <div className="min-w-0 text-right lg:text-left">
                      <div className="flex flex-wrap items-center justify-end gap-1.5 text-[12px] font-bold text-[var(--brand-text-muted)] lg:justify-start">
                        <span>{money.format(row.currentValue)}</span>
                        <span aria-hidden="true" className="text-[var(--brand-text-dim)]">→</span>
                        <span className="text-[var(--brand-text)]">
                          {money.format(row.projectedValue)}
                        </span>
                      </div>
                      <div
                        className={`mt-1 text-[13px] font-extrabold ${
                          row.suggestedAmount > 0.009
                            ? "text-[var(--brand-green)]"
                            : "text-[var(--brand-text-dim)]"
                        }`}
                      >
                        {copy.result.contribution}: +{money.format(row.suggestedAmount)}
                      </div>
                      <div className="mt-1 hidden text-[10px] font-bold text-[var(--brand-text-dim)] lg:block">
                        {reasonLabel(row.reason)}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {plan.unallocatedAmount > 0.009 ? (
            <div className={PROPOSAL_CLS.warningStrip}>
              {copy.result.unallocated}:{" "}
              <strong>{money.format(plan.unallocatedAmount)}</strong>
            </div>
          ) : null}

          <div className={PROPOSAL_CLS.infoStrip}>{copy.result.note}</div>

          <section className={`${PROPOSAL_CLS.card} p-5 sm:p-6`}>
            <div className={UI_CLS.cardEyebrow}>{copy.apply.eyebrow}</div>
            <h2 className="mt-2 text-[20px] font-extrabold tracking-[-0.025em] text-[var(--brand-text)]">
              {copy.apply.title}
            </h2>
            <p className={`mt-2 max-w-[760px] ${UI_CLS.contentText}`}>
              {copy.apply.body}
            </p>

            {applyState.status === "ready" ? (
              <div className="mt-4">
                <PortfolioReplacementHistoryNotice locale={locale} />
              </div>
            ) : null}

            {applyState.status === "error" ? (
              <div className="mt-4 rounded-[10px] border border-[rgba(248,113,113,.28)] bg-[rgba(248,113,113,.08)] px-4 py-3 text-[13px] font-semibold leading-5 text-[var(--brand-rose)]">
                {applyState.message}
              </div>
            ) : null}

            <div className="mt-5 flex flex-wrap gap-3">
              {applyState.status === "ready" ? (
                <button
                  type="button"
                  onClick={() => void handleApply()}
                  className={PROPOSAL_CLS.primaryBtn}
                >
                  {copy.apply.confirm}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void handlePrepare()}
                  disabled={
                    applyState.status === "preparing" ||
                    applyState.status === "applying"
                  }
                  className={PROPOSAL_CLS.primaryBtn}
                >
                  {applyState.status === "preparing"
                    ? copy.apply.preparing
                    : applyState.status === "applying"
                      ? copy.apply.applying
                      : copy.apply.prepare}
                </button>
              )}
              <Link
                href={
                  portfolioId
                    ? `/portfolio/adapt?portfolioId=${encodeURIComponent(portfolioId)}`
                    : "/portfolio/adapt"
                }
                className={PROPOSAL_CLS.outlineBtn}
              >
                {copy.apply.manual}
              </Link>
            </div>
          </section>
        </>
      ) : null}
    </div>
  );
}
