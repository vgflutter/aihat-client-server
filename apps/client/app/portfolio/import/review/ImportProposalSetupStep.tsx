"use client";

import { useEffect, useState } from "react";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { PortfolioHorizonQuestion, PortfolioObjectiveQuestion, PORTFOLIO_HORIZONS, PORTFOLIO_OBJECTIVES } from "@/components/portfolio/PortfolioPurposeQuestions";
import { cardStyle, primaryBtnStyle, UI_CLS } from "@/lib/brand";
import type { ContextRecoveryIssue, PortfolioContextInput } from "@/lib/portfolio/context-recovery";
import type { PortfolioSetup } from "@/types/portfolio";

export type ImportProposalTarget = "unmatt_improved" | "all_equity";

export default function ImportProposalSetupStep({
  target, input, issue, busy, onChange, onBack, onContinue, onQuestionnaire,
}: {
  target: ImportProposalTarget;
  input: PortfolioSetup;
  issue: ContextRecoveryIssue | null;
  busy: boolean;
  onChange: (input: PortfolioContextInput) => void;
  onBack: () => void;
  onContinue: () => void;
  onQuestionnaire: () => void;
}) {
  const uiCopy = useUiCopy();
  const copy = uiCopy.portfolioImport.review.setup;
  const [profileCheck, setProfileCheck] = useState<{ issue: ContextRecoveryIssue | null; status: "loading" | "ready" | "missing" | "error" }>({ issue, status: "loading" });
  const profileStatus = profileCheck.issue === issue ? profileCheck.status : "loading";
  const [retry, setRetry] = useState(0);
  const complete = Boolean(input.objective && PORTFOLIO_OBJECTIVES.some((value) => value === input.objective)
    && input.horizonBucket && PORTFOLIO_HORIZONS.some((value) => value === input.horizonBucket) && input.riskUsage);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    void fetch("/api/bff/investor/risk-profile", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok) throw new Error("Profile check failed");
        if (active) setProfileCheck({ issue, status: payload?.aiReallocationProfileReady === true ? "ready" : "missing" });
      })
      .catch(() => { if (active) setProfileCheck({ issue, status: "error" }); });
    return () => { active = false; controller.abort(); };
  }, [issue, retry]);

  return (
    <section data-testid="import-proposal-setup" className="mx-auto max-w-3xl rounded-[24px] border p-5 sm:p-8" style={cardStyle("glowTeal")}>
      <p className={UI_CLS.cardEyebrow}>{copy.eyebrow}</p>
      <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--brand-text)] sm:text-3xl">{copy.title}</h1>
      <p className={`mt-3 ${UI_CLS.contentTextLarge}`}>{copy.body}</p>
      <p className="mt-4 text-sm font-semibold text-[var(--brand-blue)]">
        {copy.selectedMode}: {target === "all_equity" ? copy.allEquityMode : uiCopy.portfolioImport.review.page.improve}
      </p>
      <div className="mt-7">
        <PortfolioObjectiveQuestion value={input.objective} riskUsage={target === "all_equity" ? undefined : input.riskUsage}
          onChange={(objective) => onChange({ ...input, objective,
            ...(objective === "income" && !input.incomeNeed ? { incomeNeed: "nice_to_have", yieldPreference: "distribution" } : {}),
          })} />
        <PortfolioHorizonQuestion index="02" value={input.horizonBucket}
          onChange={(horizonBucket) => onChange({ ...input, horizonBucket })} />
      </div>
      <p className={`mb-5 ${UI_CLS.contentText}`}>{target === "all_equity" ? copy.allEquityPending : copy.proposalPending}</p>
      {issue ? <p role="status" className={`mb-4 ${UI_CLS.contentText}`}>{copy.changedContext}</p> : null}
      {profileStatus === "loading" ? <p role="status" className={`mb-4 ${UI_CLS.contentText}`}>{copy.loadingProfile}</p> : null}
      {profileStatus === "missing" ? <p className={`mb-4 ${UI_CLS.contentText}`}>{copy.profileMissing}</p> : null}
      {profileStatus === "error" ? <p role="alert" className="mb-4 text-sm text-[var(--brand-rose)]">{copy.profileError}</p> : null}
      <div className="flex flex-wrap items-center gap-3 border-t border-[var(--brand-line)] pt-5">
        <button type="button" disabled={busy} onClick={onBack} className={UI_CLS.secondaryBtn}>{copy.back}</button>
        {profileStatus === "error" ? (
          <button type="button" onClick={() => { setProfileCheck({ issue, status: "loading" }); setRetry((value) => value + 1); }}
            className={UI_CLS.secondaryBtn}>{copy.retry}</button>
        ) : profileStatus === "missing" ? (
          <button type="button" data-testid="import-proposal-questionnaire" disabled={!complete || busy}
            onClick={onQuestionnaire} className={UI_CLS.primaryBtn} style={primaryBtnStyle()}>{copy.questionnaire}</button>
        ) : (
          <button type="button" data-testid="import-proposal-continue" disabled={!complete || profileStatus !== "ready" || busy}
            onClick={onContinue} className={UI_CLS.primaryBtn} style={primaryBtnStyle()}>{copy.continue}</button>
        )}
      </div>
    </section>
  );
}
