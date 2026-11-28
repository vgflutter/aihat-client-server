"use client";

import { BRAND } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";

export default function ProposalChartTooltip({
  text,
}: {
  text: string;
}) {
  const copy = useUiCopy().portfolioProposal.chartTooltip;
  return (
    <details className="relative shrink-0">
      <summary
        className="flex h-8 w-8 cursor-pointer list-none items-center justify-center rounded-full border transition [&::-webkit-details-marker]:hidden"
        style={{
          borderColor: BRAND.line,
          backgroundColor: BRAND.bgCard2,
          color: BRAND.textMuted,
        }}
        aria-label={copy.ariaLabel}
      >
        <span className="text-sm font-bold">i</span>
      </summary>

      <div
        className="absolute right-0 top-full z-30 mt-2 w-64 max-w-[calc(100vw-2rem)] rounded-2xl border p-3 text-xs leading-relaxed"
        style={{
          borderColor: BRAND.line,
          background:
            "linear-gradient(180deg, rgba(19,22,30,0.98) 0%, rgba(26,30,42,0.98) 100%)",
          color: BRAND.textMuted,
          boxShadow: "0 18px 50px rgba(0,0,0,.34)",
        }}
      >
        {text}
      </div>
    </details>
  );
}
