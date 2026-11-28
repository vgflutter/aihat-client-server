import type { UiLocale } from "@/lib/i18n/ui-copy";

const PORTFOLIO_REPLACEMENT_HISTORY_NOTICE =
  "Attenzione: applicando queste modifiche, la composizione attuale del portafoglio verrà sostituita. Le performance storiche mostrate saranno ricalcolate utilizzando la nuova allocazione e potrebbero quindi non rappresentare più la composizione precedente.";

export default function PortfolioReplacementHistoryNotice({
  locale,
}: {
  locale: UiLocale;
}) {
  return (
    <aside
      aria-label={locale === "it" ? "Attenzione" : "Warning"}
      className="w-full rounded-[10px] border border-[rgba(245,158,11,.3)] bg-[rgba(245,158,11,.08)] px-4 py-3 text-[13px] font-semibold leading-relaxed text-[var(--brand-text-muted)]"
    >
      {locale === "it"
        ? PORTFOLIO_REPLACEMENT_HISTORY_NOTICE
        : "Warning: applying these changes replaces the current portfolio composition. Displayed historical performance will be recalculated using the new allocation and may no longer reflect the previous composition."}
    </aside>
  );
}
