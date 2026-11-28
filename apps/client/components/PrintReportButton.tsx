"use client";

import { Printer } from "@phosphor-icons/react";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";

export default function PrintReportButton({
  className = "",
  disabled = false,
  label: labelOverride,
  reportName = "portfolio-report",
}: {
  className?: string;
  disabled?: boolean;
  label?: string;
  reportName?: string;
}) {
  const { locale } = useUiLocale();
  const label =
    labelOverride ??
    (locale === "it" ? "Stampa riepilogo" : "Print portfolio summary");

  function handlePrint() {
    const root = document.documentElement;
    const previousTitle = document.title;
    const cleanup = () => {
      root.classList.remove("print-portfolio-report");
      document.title = previousTitle;
      window.removeEventListener("afterprint", cleanup);
    };

    document.title = reportName;
    root.classList.add("print-portfolio-report");
    window.addEventListener("afterprint", cleanup, { once: true });
    window.requestAnimationFrame(() => {
      try {
        window.print();
      } catch (error) {
        cleanup();
        throw error;
      }
    });
  }

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={handlePrint}
      className={`print-hide inline-flex h-8 items-center justify-center gap-1.5 rounded-[8px] border border-transparent bg-transparent px-2 text-[12px] font-semibold text-[var(--brand-text-dim)] transition hover:border-[var(--brand-line)] hover:bg-[var(--brand-bg-card2)] hover:text-[var(--brand-text-muted)] disabled:pointer-events-none disabled:opacity-45 ${className}`}
      aria-label={label}
      title={label}
    >
      <Printer size={15} weight="bold" aria-hidden />
      <span>{label}</span>
    </button>
  );
}
