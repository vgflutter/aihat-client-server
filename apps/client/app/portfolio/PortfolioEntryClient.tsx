"use client";

import Link from "next/link";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { BRAND, PROPOSAL_CLS, UI_CLS } from "@/lib/brand";

export default function PortfolioEntryClient() {
  const copy = useUiCopy().portfolioBuilder.entry;

  return (
    <section className={`${PROPOSAL_CLS.card} p-6 sm:p-8`}>
      <p className="text-sm font-medium text-[var(--brand-text-muted)]">
        {copy.eyebrow}
      </p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-[var(--brand-text)] sm:text-4xl">
        {copy.title}
      </h1>
      <p className={`mt-3 max-w-3xl ${UI_CLS.contentTextLarge}`}>
        {copy.intro}
      </p>

      <div className="mt-8 grid gap-4 md:grid-cols-2">
        <ChoiceCard
          title={copy.createTitle}
          description={copy.createDescription}
          ctaHref="/portfolio/create"
          ctaLabel={copy.createCta}
          tone="teal"
          disabledTitle={copy.premiumTitle}
        />

        <ChoiceCard
          title={copy.importTitle}
          description={copy.importDescription}
          ctaHref="/portfolio/import"
          ctaLabel={copy.importCta}
          tone="warm"
          helper={copy.importHelper}
          disabledTitle={copy.premiumTitle}
        />
      </div>
    </section>
  );
}

function ChoiceCard({
  title,
  description,
  ctaHref,
  ctaLabel,
  tone,
  badge,
  ctaDisabled = false,
  helper,
  disabledTitle,
}: {
  title: string;
  description: string;
  ctaHref: string;
  ctaLabel: string;
  tone: "teal" | "warm";
  badge?: string;
  ctaDisabled?: boolean;
  helper?: string;
  disabledTitle: string;
}) {
  const isWarm = tone === "warm";

  return (
    <div
      className="rounded-[18px] border p-5"
      style={{
        borderColor: BRAND.line,
        background: isWarm
          ? "linear-gradient(180deg, rgba(251,191,36,0.08) 0%, rgba(19,22,30,1) 70%)"
          : "linear-gradient(180deg, rgba(45,212,191,0.08) 0%, rgba(19,22,30,1) 70%)",
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-xl font-bold text-[var(--brand-text)]">{title}</h2>
        {badge ? (
          <span
            className="rounded-full border px-3 py-1 text-xs font-semibold"
            style={{
              borderColor: isWarm
                ? "rgba(251,191,36,0.22)"
                : "rgba(45,212,191,0.22)",
              backgroundColor: isWarm
                ? "rgba(251,191,36,0.10)"
                : "rgba(45,212,191,0.10)",
              color: isWarm ? BRAND.orange : BRAND.green,
            }}
          >
            {badge}
          </span>
        ) : null}
      </div>

      <p className={`mt-3 ${UI_CLS.contentText}`}>{description}</p>

      {helper ? (
        <p className="mt-3 text-xs text-[var(--brand-text-dim)]">{helper}</p>
      ) : null}

      <div className="mt-5">
        {ctaDisabled ? (
          <span
            className="inline-flex cursor-not-allowed items-center justify-center rounded-[12px] border bg-[var(--brand-bg-card)] px-4 py-3 text-sm font-semibold text-[var(--brand-text-dim)]"
            style={{ borderColor: BRAND.line }}
            aria-disabled="true"
            title={disabledTitle}
          >
            {ctaLabel}
          </span>
        ) : (
          <Link
            href={ctaHref}
            className="inline-flex items-center justify-center rounded-[12px] border px-4 py-3 text-sm font-semibold transition hover:bg-[var(--brand-bg-card)]"
            style={{
              borderColor: BRAND.line,
              color: isWarm ? BRAND.orange : BRAND.green,
            }}
          >
            {ctaLabel}
          </Link>
        )}
      </div>
    </div>
  );
}
