"use client";

import { useId, useState } from "react";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import { PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import type { UiLocale } from "@/lib/i18n/ui-copy";
import type {
  PortfolioHolding,
  PortfolioSourceImportReview,
} from "@/types/portfolio";

type DiffRow = {
  key: string;
  isin: string | null;
  name: string | null;
  weightPct: number | null;
  amountBase: number | null;
  reason: string | null;
};

function finiteNumber(value: number | null | undefined) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function formatPercent(value: number | null, locale: UiLocale) {
  if (value === null) return null;
  return `${new Intl.NumberFormat(locale === "it" ? "it-IT" : "en-GB", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value)}%`;
}

function formatAmount(
  value: number | null,
  currency: string | null,
  locale: UiLocale,
) {
  if (value === null || !currency) return null;
  return `${currency} ${new Intl.NumberFormat(
    locale === "it" ? "it-IT" : "en-GB",
    {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    },
  ).format(value)}`;
}

function DiffList({
  id,
  kind,
  title,
  rows,
  weightLabel,
  amountLabel,
  unknownInstrument,
  baseCurrency,
  locale,
}: {
  id: string;
  kind: "removed" | "added" | "proposal";
  title: string;
  rows: DiffRow[];
  weightLabel: string;
  amountLabel: string;
  unknownInstrument: string;
  baseCurrency: string | null;
  locale: UiLocale;
}) {
  const removed = kind === "removed";
  const marker = removed ? "−" : kind === "added" ? "+" : "→";

  return (
    <section
      aria-labelledby={id}
      className="overflow-hidden rounded-[12px] border border-[var(--brand-line)] bg-[rgba(13,15,20,.3)]"
    >
      <div
        className={[
          "flex items-center justify-between gap-3 border-b px-3.5 py-3",
          removed
            ? "border-[rgba(248,113,113,.18)] bg-[rgba(248,113,113,.06)]"
            : "border-[rgba(0,212,138,.18)] bg-[rgba(0,212,138,.06)]",
        ].join(" ")}
      >
        <div
          id={id}
          className={[
            "text-[12px] font-extrabold uppercase tracking-[0.1em]",
            removed
              ? "text-[var(--brand-rose)]"
              : "text-[var(--brand-green)]",
          ].join(" ")}
        >
          {title}
        </div>
        <span className="rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--brand-text-muted)]">
          {rows.length}
        </span>
      </div>

      <ul className="divide-y divide-[var(--brand-line)]">
        {rows.map((row) => {
          const weight = formatPercent(row.weightPct, locale);
          const amount = formatAmount(row.amountBase, baseCurrency, locale);
          const label = row.name || row.isin || unknownInstrument;

          return (
            <li
              key={row.key}
              className="flex flex-col gap-3 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-start gap-3">
                <span
                  aria-hidden
                  className={[
                    "mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-base font-black",
                    removed
                      ? "bg-[rgba(248,113,113,.12)] text-[var(--brand-rose)]"
                      : "bg-[rgba(0,212,138,.12)] text-[var(--brand-green)]",
                  ].join(" ")}
                >
                  {marker}
                </span>
                <div className="min-w-0">
                  <div className="break-words text-[13px] font-extrabold leading-5 text-[var(--brand-text)]">
                    {label}
                  </div>
                  {row.isin && row.isin !== label ? (
                    <div className="mt-0.5 break-all text-[11px] font-semibold tracking-[0.04em] text-[var(--brand-text-dim)]">
                      {row.isin}
                    </div>
                  ) : null}
                  {row.reason ? (
                    <div className="mt-1 text-[11px] leading-4 text-[var(--brand-text-muted)]">
                      {row.reason}
                    </div>
                  ) : null}
                </div>
              </div>

              {weight || amount ? (
                <div className="flex w-full flex-wrap gap-2 pl-9 sm:w-auto sm:justify-end sm:pl-0">
                  {weight ? (
                    <div className="min-w-[8rem] flex-1 rounded-[9px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-2.5 py-2 sm:flex-none">
                      <div className="text-[9px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand-text-dim)]">
                        {weightLabel}
                      </div>
                      <div className="mt-0.5 text-[12px] font-extrabold text-[var(--brand-text)]">
                        {weight}
                      </div>
                    </div>
                  ) : null}
                  {amount ? (
                    <div className="min-w-[8rem] flex-1 rounded-[9px] border border-[var(--brand-line)] bg-[var(--brand-bg-card)] px-2.5 py-2 sm:flex-none">
                      <div className="text-[9px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand-text-dim)]">
                        {amountLabel}
                      </div>
                      <div className="mt-0.5 whitespace-nowrap text-[12px] font-extrabold text-[var(--brand-text)]">
                        {amount}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export default function ImportedPortfolioDiffCard({
  review,
  proposalHoldings,
  baseCurrency,
  locale,
}: {
  review: PortfolioSourceImportReview;
  proposalHoldings: PortfolioHolding[];
  baseCurrency: string | null;
  locale: UiLocale;
}) {
  const copy = useUiCopy().portfolioProposal.sourceImportNotice;
  const [open, setOpen] = useState(false);
  const contentId = useId();
  const removedTitleId = useId();
  const addedTitleId = useId();
  const removedRows: DiffRow[] = review.excludedHoldings.map(
    (holding, index) => ({
      key: `removed-${holding.isin ?? index}`,
      isin: holding.isin ?? null,
      name: holding.name ?? null,
      weightPct: finiteNumber(holding.sourceWeightPct),
      amountBase: finiteNumber(holding.sourceAmountBase),
      reason: holding.reason ? copy.reasons[holding.reason] : null,
    }),
  );
  const hasExactAddedDiff = Array.isArray(review.addedHoldings);
  const addedRows: DiffRow[] = (review.addedHoldings ?? []).map(
    (holding, index) => ({
      key: `added-${holding.isin ?? index}`,
      isin: holding.isin ?? null,
      name: holding.name ?? null,
      weightPct: finiteNumber(holding.proposedWeightPct),
      amountBase: finiteNumber(holding.proposedAmountBase),
      reason: null,
    }),
  );
  const legacyProposalRows: DiffRow[] = hasExactAddedDiff
    ? []
    : proposalHoldings.map((holding, index) => ({
        key: `proposal-${holding.isin ?? index}`,
        isin: holding.isin ?? null,
        name: holding.name ?? null,
        weightPct: finiteNumber(
          holding.weightPct ?? holding.weight ?? holding.allocation,
        ),
        amountBase: finiteNumber(
          holding.calc?.targetBase ?? holding.amountBase ?? holding.amount,
        ),
        reason: null,
      }));
  const positiveRows = hasExactAddedDiff ? addedRows : legacyProposalRows;

  if (removedRows.length === 0 && positiveRows.length === 0) return null;

  return (
    <div className={`${PROPOSAL_CLS.card} overflow-hidden px-0 py-0`}>
      <div className="border-l-[4px] border-l-[var(--brand-blue)] px-4 py-3.5 sm:px-5">
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          aria-expanded={open}
          aria-controls={contentId}
          className="flex w-full cursor-pointer items-center justify-between gap-3 text-left outline-none"
        >
          <div className="min-w-0">
            <div className={UI_CLS.cardTitle}>{copy.title}</div>
            <div className="mt-2 flex flex-wrap gap-2">
              {removedRows.length > 0 ? (
                <span className="rounded-full border border-[rgba(248,113,113,.2)] bg-[rgba(248,113,113,.08)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--brand-rose)]">
                  − {removedRows.length} {copy.removedCount}
                </span>
              ) : null}
              {positiveRows.length > 0 ? (
                <span className="rounded-full border border-[rgba(0,212,138,.2)] bg-[rgba(0,212,138,.08)] px-2.5 py-1 text-[11px] font-extrabold text-[var(--brand-green)]">
                  {hasExactAddedDiff ? "+" : "→"} {positiveRows.length}{" "}
                  {hasExactAddedDiff ? copy.addedCount : copy.proposalCount}
                </span>
              ) : null}
            </div>
          </div>
          <span
            aria-hidden
            className={[
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--brand-line)] bg-[var(--brand-bg-card)] text-[var(--brand-text-dim)] transition duration-300 ease-out",
              open ? "rotate-180" : "rotate-0",
            ].join(" ")}
          >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              className="h-4 w-4"
            >
              <path
                d="M5 8l5 5 5-5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </button>

        <div
          id={contentId}
          className={[
            "grid transition-[grid-template-rows] duration-300 ease-out",
            open ? "grid-rows-[1fr]" : "grid-rows-[0fr]",
          ].join(" ")}
        >
          <div className="overflow-hidden">
            <div
              className={[
                "transition duration-300 ease-out",
                open
                  ? "translate-y-0 opacity-100"
                  : "translate-y-[-4px] opacity-0",
              ].join(" ")}
            >
              <p className={`mt-3 ${UI_CLS.contentText}`}>{copy.body}</p>
              <div
                className={[
                  "mt-4 grid gap-3",
                  removedRows.length > 0 && positiveRows.length > 0
                    ? "lg:grid-cols-2"
                    : "",
                ].join(" ")}
              >
                {removedRows.length > 0 ? (
                  <DiffList
                    id={removedTitleId}
                    kind="removed"
                    title={copy.removedTitle}
                    rows={removedRows}
                    weightLabel={copy.importedWeight}
                    amountLabel={copy.importedAmount}
                    unknownInstrument={copy.unknownInstrument}
                    baseCurrency={baseCurrency}
                    locale={locale}
                  />
                ) : null}
                {positiveRows.length > 0 ? (
                  <DiffList
                    id={addedTitleId}
                    kind={hasExactAddedDiff ? "added" : "proposal"}
                    title={
                      hasExactAddedDiff ? copy.addedTitle : copy.proposalTitle
                    }
                    rows={positiveRows}
                    weightLabel={copy.proposedWeight}
                    amountLabel={copy.proposedAmount}
                    unknownInstrument={copy.unknownInstrument}
                    baseCurrency={baseCurrency}
                    locale={locale}
                  />
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
