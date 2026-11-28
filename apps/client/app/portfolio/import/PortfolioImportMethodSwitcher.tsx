"use client";

import { useState } from "react";
import { FileText, Keyboard } from "@phosphor-icons/react";
import { BRAND, UI_CLS } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import FilePortfolioImportForm from "./FilePortfolioImportForm";
import ManualIsinImportForm from "./ManualIsinImportForm";

type ImportMethod = "file" | "manual";

export default function PortfolioImportMethodSwitcher({
  initialBaseCurrency,
  portfolioInput,
}: {
  initialBaseCurrency?: string | null;
  portfolioInput?: unknown;
}) {
  const copy = useUiCopy().portfolioImport.page;
  const [method, setMethod] = useState<ImportMethod>("file");

  const options = [
    {
      id: "file" as const,
      title: copy.fileTitle,
      helper: copy.fileHelper,
      icon: FileText,
    },
    {
      id: "manual" as const,
      title: copy.manualTitle,
      helper: copy.manualHelper,
      icon: Keyboard,
    },
  ];

  return (
    <div className="mt-8">
      <div className="grid gap-3 md:grid-cols-2" role="tablist">
        {options.map((option) => {
          const Icon = option.icon;
          const selected = method === option.id;

          return (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setMethod(option.id)}
              className="group min-h-[118px] rounded-[10px] border px-4 py-4 text-left transition hover:border-[var(--brand-line-strong)] hover:bg-[var(--brand-bg-card2)]"
              style={{
                borderColor: selected ? "rgba(0,212,138,0.42)" : BRAND.line,
                background: selected
                  ? "rgba(0,212,138,0.08)"
                  : "rgba(26,30,42,0.72)",
              }}
            >
              <div className="flex gap-3">
                <span
                  className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border"
                  style={{
                    borderColor: selected
                      ? "rgba(0,212,138,0.32)"
                      : BRAND.line,
                    color: selected ? BRAND.green : BRAND.textMuted,
                    background: selected
                      ? "rgba(0,212,138,0.10)"
                      : "rgba(13,15,20,0.54)",
                  }}
                >
                  <Icon size={20} weight="bold" />
                </span>

                <span className="min-w-0">
                  <span className="block text-[17px] font-bold leading-6 text-[var(--brand-text)]">
                    {option.title}
                  </span>
                  <span className={`mt-1 block ${UI_CLS.contentText}`}>
                    {option.helper}
                  </span>
                </span>
              </div>
            </button>
          );
        })}
      </div>

      <div
        className="mt-5 rounded-[10px] border bg-[var(--brand-bg-card2)] p-5 sm:p-6"
        style={{ borderColor: BRAND.line }}
      >
        {method === "file" ? (
          <FilePortfolioImportForm
            disabled={false}
            initialBaseCurrency={initialBaseCurrency}
            portfolioInput={portfolioInput}
          />
        ) : (
          <ManualIsinImportForm
            disabled={false}
            initialBaseCurrency={initialBaseCurrency}
            portfolioInput={portfolioInput}
            framed={false}
          />
        )}
      </div>
    </div>
  );
}
