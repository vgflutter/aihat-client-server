"use client";

import { useId } from "react";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { ONBOARDING_CLS as C } from "@/lib/brand";
import type { HorizonBucket, PortfolioObjective, RiskUsage } from "@/types/portfolio";

export const PORTFOLIO_OBJECTIVES = [
  "capital_preservation", "moderate_growth", "long_term_growth",
  "income", "cash_parking", "mixed_or_unsure",
] as const satisfies readonly PortfolioObjective[];
export const PORTFOLIO_HORIZONS = ["lt_12m", "1_3y", "3_7y", "gt_7y"] as const satisfies readonly HorizonBucket[];

function PurposeQuestion<T extends string>({
  field, index, label, hint, options, value, onChange,
}: {
  field: string;
  index: string;
  label: string;
  hint: string;
  options: Array<{ value: T; title: string; desc: string }>;
  value?: T;
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className={`${C.qBlock} min-w-0`} data-testid={`portfolio-purpose-${field}`}>
      <legend className={C.qLabel}><span className={C.qIndex}>{index} -</span> {label}</legend>
      <p className="mb-3 text-[12px] leading-[1.55] text-[var(--brand-text-muted)]">{hint}</p>
      <div className={`${C.optGrid} ${C.optGrid2}`}>
        {options.map((option) => {
          const selected = value === option.value;
          return (
            <label key={option.value} className={`${C.opt} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[var(--brand-blue)] ${selected
              ? "border-[var(--brand-blue)] bg-[rgba(79,142,247,.06)]"
              : "border-[var(--brand-line)] bg-[var(--brand-bg)] hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-bg-card2)]"}`}>
              <input type="radio" className="sr-only" name={name} value={option.value}
                aria-label={option.title} checked={selected} onChange={() => onChange(option.value)}
                onClick={() => { if (selected) onChange(option.value); }} />
              <span aria-hidden="true" className={`${C.optRadio} ${selected
                ? "border-[var(--brand-blue)] bg-[var(--brand-blue)] after:opacity-100"
                : "border-[var(--brand-line)] bg-[var(--brand-bg-card2)]"}`} />
              <span className={C.optContent}>
                <span className={C.optTitle}>{option.title}</span>
                <span className={C.optDesc}>{option.desc}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function PortfolioObjectiveQuestion({ value, riskUsage, onChange, index = "01" }: {
  value?: PortfolioObjective; riskUsage?: RiskUsage; onChange: (value: PortfolioObjective) => void; index?: string;
}) {
  const copy = useUiCopy().portfolioBuilder.base;
  return <>
    <PurposeQuestion field="objective" index={index} label={copy.objectiveTitle} hint={copy.objectiveBody}
      options={PORTFOLIO_OBJECTIVES.map((value) => ({ value, ...copy.objectives[value] }))}
      value={value} onChange={onChange} />
    {value === "long_term_growth" && riskUsage === "capital_protection" ? (
      <div className="mb-7 rounded-[12px] border border-[rgba(251,191,36,.24)] bg-[rgba(251,191,36,.08)] px-4 py-3">
        <div className="text-[13px] font-extrabold text-[var(--brand-amber)]">{copy.riskUsage.conflict.title}</div>
        <p className="mt-1 text-[12.5px] font-semibold leading-5 text-[var(--brand-text-muted)]">{copy.riskUsage.conflict.body}</p>
      </div>
    ) : null}
  </>;
}

export function PortfolioHorizonQuestion({ value, onChange, index = "01" }: {
  value?: HorizonBucket; onChange: (value: HorizonBucket) => void; index?: string;
}) {
  const copy = useUiCopy().portfolioBuilder.base;
  return <PurposeQuestion field="horizonBucket" index={index} label={copy.horizon.label} hint={copy.horizon.hint}
    options={PORTFOLIO_HORIZONS.map((value) => ({ value, ...copy.horizon.options[value] }))}
    value={value} onChange={onChange} />;
}
