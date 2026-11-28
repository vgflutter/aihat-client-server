"use client";

import { useEffect, useState } from "react";
import { ONBOARDING_CLS as C } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import BrandProgressBar from "@/components/BrandProgressBar";

type PortfolioLoaderModalProps = {
  open: boolean;
  phase: "computing" | "ready" | "error";
  onGoDashboard: () => void;
  onRetry?: () => void;
  titleOverride?: string;
  subtitleOverride?: string;
  continueLabel?: string;
  retryLabel?: string;
};

function PortfolioLoaderModalContent({
  phase,
  onGoDashboard,
  onRetry,
  titleOverride,
  subtitleOverride,
  continueLabel,
  retryLabel,
}: Omit<PortfolioLoaderModalProps, "open">) {
  const copy = useUiCopy().portfolioBuilder.loader;
  const [canContinue, setCanContinue] = useState(false);

  // Let the user continue if the background computation takes a while.
  useEffect(() => {
    const t = setTimeout(() => setCanContinue(true), 8000);
    return () => clearTimeout(t);
  }, []);

  const title = titleOverride ?? copy.titles[phase];
  const subtitle = subtitleOverride ?? copy.subtitles[phase];

  if (phase === "computing") {
    return (
      <div className={C.midLoader} role="status" aria-live="polite">
        <div className={C.midLoaderCard}>
          <div className={C.midLoaderTitle}>{title}</div>
          <p className={C.midLoaderSub}>{subtitle}</p>
          <BrandProgressBar
            size="lg"
            className="relative mt-6"
            label={title}
          />
          <div className={C.midLoaderSteps}>
            {copy.steps.map((step) => (
              <span key={step} className={C.midLoaderStepItem}>
                {step}
              </span>
            ))}
          </div>

          {canContinue ? (
            <div className="relative mt-6 flex items-center justify-center">
              <button
                onClick={onGoDashboard}
                className="rounded-2xl bg-white/18 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/22"
              >
                {continueLabel ?? copy.dashboard}
              </button>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center p-4">
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" />

      <div className="relative w-full max-w-md rounded-3xl border border-white/12 bg-slate-950/50 p-6 text-white shadow-xl">
        <div className="flex items-start gap-4">
          {phase === "ready" && (
            <div className="mt-1 h-9 w-9 rounded-full bg-white/15 grid place-items-center">
              ✓
            </div>
          )}
          {phase === "error" && (
            <div className="mt-1 h-9 w-9 rounded-full bg-white/15 grid place-items-center">
              !
            </div>
          )}

          <div className="flex-1">
            <div className="text-base font-semibold">{title}</div>
            <div className="mt-1 text-sm text-white/70">{subtitle}</div>
          </div>
        </div>

        <div className="mt-6 flex items-center justify-end gap-3">
          {phase === "error" && onRetry && (
            <button
              onClick={onRetry}
              className="rounded-2xl border border-white/12 bg-white/7 px-4 py-2 text-sm hover:bg-white/10 transition"
            >
              {retryLabel ?? copy.retry}
            </button>
          )}

          {canContinue || phase === "ready" || phase === "error" ? (
            <button
              onClick={onGoDashboard}
              className="rounded-2xl bg-white/18 px-4 py-2 text-sm font-semibold hover:bg-white/22 transition"
            >
              {continueLabel ?? copy.dashboard}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function PortfolioLoaderModal({
  open,
  ...props
}: PortfolioLoaderModalProps) {
  if (!open) return null;
  return <PortfolioLoaderModalContent {...props} />;
}
