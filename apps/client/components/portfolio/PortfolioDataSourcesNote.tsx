"use client";

import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import type { PortfolioCompositionDataSource } from "@/services/portfolioService";

export default function PortfolioDataSourcesNote({ sources }: { sources?: PortfolioCompositionDataSource[] }) {
  const { locale, copy } = useUiLocale();
  const labels = copy.portfolioProposal.analysis.dataSources;
  const recovered = (sources ?? []).filter((source) => source.fallback);
  const unique = [...new Map(recovered.map((source) => [
    `${source.requestedSymbol}:${source.sourceSymbol}:${source.recordUpdatedAt}`, source,
  ])).values()];
  if (!unique.length) return null;

  function dateLabel(value: string | null) {
    const date = value ? new Date(value) : null;
    if (!date || !Number.isFinite(date.getTime())) return labels.dateUnavailable;
    return new Intl.DateTimeFormat(locale === "it" ? "it-IT" : "en-GB", {
      day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
    }).format(date);
  }

  return (
    <div className="mt-4 min-w-0 rounded-xl border border-[rgba(251,191,36,.28)] bg-[rgba(251,191,36,.08)] p-3 text-xs leading-5 text-[var(--brand-text-muted)]">
      <div className="font-bold text-[var(--brand-text)]">{labels.title}</div>
      <p className="mt-1">{labels.body}</p>
      <ul className="mt-2 space-y-1">
        {unique.map((source) => (
          <li key={`${source.requestedSymbol}:${source.sourceSymbol}`} className="break-words">
            <span className="font-semibold">{source.requestedSymbol} → {source.sourceSymbol}</span>
            {" · "}{labels.recordUpdated}: {dateLabel(source.recordUpdatedAt)}
          </li>
        ))}
      </ul>
      <p className="mt-2">{labels.dateHelp}</p>
    </div>
  );
}
