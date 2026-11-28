"use client";

import { useState } from "react";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import { useRouter } from "next/navigation";
import { BRAND, UI_CLS, primaryBtnStyle } from "@/lib/brand";
import { useUiLocale } from "@/components/i18n/UiLocaleProvider";
import ManualIsinImportForm, {
  BASE_CURRENCIES,
  type InitialPortfolioImportRow,
} from "./ManualIsinImportForm";
import type { BaseCurrency } from "@/types/portfolio";
import PortfolioImportFilePicker, {
  portfolioImportSelectionError,
} from "./PortfolioImportFilePicker";

type ExtractionResponse = {
  holdings?: Array<{
    isin?: string | null;
    amount?: number | null;
    currency?: string | null;
    name?: string | null;
    notes?: string | null;
    confidence?: number | null;
    sourceProductType?: string | null;
    documentSection?: string | null;
  }>;
  baseCurrency?: string | null;
  totalAmountBase?: number | null;
  summary?: string | null;
  warnings?: string[] | null;
  source?: {
    fileName?: string | null;
    model?: string | null;
    parser?: string | null;
  } | null;
  error?: string | null;
  message?: string | null;
};

type ExtractedPortfolio = {
  id: number;
  rows: InitialPortfolioImportRow[];
  baseCurrency: string;
  totalAmountBase: number | null;
  summary: string;
  warnings: string[];
  fileName: string | null;
  model: string | null;
};

function normalizeBaseCurrency(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase();
  return BASE_CURRENCIES.includes(normalized as BaseCurrency)
    ? (normalized as (typeof BASE_CURRENCIES)[number])
    : "EUR";
}

export default function FilePortfolioImportForm({
  disabled,
  initialBaseCurrency,
  portfolioInput,
}: {
  disabled: boolean;
  initialBaseCurrency?: string | null;
  portfolioInput?: unknown;
}) {
  const { copy: uiCopy, locale } = useUiLocale();
  const copy = uiCopy.portfolioImport.fileForm;
  const router = useRouter();
  const [baseCurrency, setBaseCurrency] =
    useState<(typeof BASE_CURRENCIES)[number]>(() =>
      normalizeBaseCurrency(initialBaseCurrency),
    );
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [status, setStatus] = useState<"idle" | "extracting">("idle");
  const [error, setError] = useState<string | null>(null);
  const [extractedPortfolio, setExtractedPortfolio] =
    useState<ExtractedPortfolio | null>(null);

  async function handleExtract() {
    if (disabled || status === "extracting") return;

    if (selectedFiles.length === 0) {
      setError(copy.errors.noFile);
      return;
    }

    setStatus("extracting");
    setError(null);
    setExtractedPortfolio(null);

    try {
      const formData = new FormData();
      selectedFiles.forEach((file) => formData.append("file", file));
      formData.append("baseCurrency", baseCurrency);

      const response = await fetch("/api/bff/portfolio/import/extract", {
        method: "POST",
        body: formData,
      });

      const payload: ExtractionResponse = await response
        .json()
        .catch(() => ({ error: copy.errors.invalidResponse }));

      if (!response.ok) {
        setError(payload?.message ?? payload?.error ?? copy.errors.extractFailed);
        setStatus("idle");
        return;
      }

      const rows =
        payload.holdings?.map((holding) => ({
          isin: holding.isin ?? "",
          amount: holding.amount ?? null,
          currency: holding.currency ?? payload.baseCurrency ?? baseCurrency,
          name: holding.name ?? null,
          sourceProductType: holding.sourceProductType ?? null,
          documentSection: holding.documentSection ?? null,
          notes:
            holding.notes ??
            (typeof holding.confidence === "number" && holding.confidence < 0.7
              ? copy.lowConfidence
              : null),
        })) ?? [];

      if (rows.length === 0) {
        setError(copy.errors.noHoldings);
        setStatus("idle");
        return;
      }

      const extractedBaseCurrency = normalizeBaseCurrency(
        payload.baseCurrency ?? baseCurrency,
      );

      setBaseCurrency(extractedBaseCurrency);
      setExtractedPortfolio({
        id: Date.now(),
        rows,
        baseCurrency: extractedBaseCurrency,
        totalAmountBase:
          typeof payload.totalAmountBase === "number" &&
          Number.isFinite(payload.totalAmountBase) &&
          payload.totalAmountBase > 0
            ? payload.totalAmountBase
            : null,
        summary: payload.summary ?? copy.extractedFallback,
        warnings: Array.isArray(payload.warnings) ? payload.warnings : [],
        fileName:
          payload.source?.fileName ??
          selectedFiles.map((file) => file.name).join(", "),
        model: payload.source?.model ?? null,
      });
      setStatus("idle");
    } catch {
      setError(copy.errors.network);
      setStatus("idle");
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleExtract();
  }

  return (
    <>
      <PortfolioLoaderModal
        open={status === "extracting"}
        phase="computing"
        titleOverride={copy.loaderTitle}
        subtitleOverride={copy.loaderSubtitle}
        onGoDashboard={() => router.push("/dashboard")}
        continueLabel={copy.dashboard}
      />

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_12rem]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand-text-dim)]">
              {copy.eyebrow}
            </p>
            <p className={`mt-2 ${UI_CLS.contentText}`}>{copy.intro}</p>
          </div>

          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand-text-dim)]">
              {copy.baseCurrency}
            </span>
            <select
              value={baseCurrency}
              onChange={(event) =>
                setBaseCurrency(
                  event.target.value as (typeof BASE_CURRENCIES)[number],
                )
              }
              disabled={disabled || status === "extracting"}
              className={`${UI_CLS.select} mt-2 rounded-[12px] text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-60`}
              style={{ borderColor: BRAND.line }}
            >
              {BASE_CURRENCIES.map((currency) => (
                <option key={currency} value={currency}>
                  {currency}
                </option>
              ))}
            </select>
          </label>
        </div>

        <PortfolioImportFilePicker
          disabled={disabled || status === "extracting"}
          files={selectedFiles}
          label={copy.uploadLabel}
          hint={copy.uploadHint}
          selectedLabel={copy.selectedFiles}
          removeLabel={copy.removeFile}
          onSelect={(files) => {
            const selectionError = portfolioImportSelectionError(
              files,
              copy.errors,
            );
            setSelectedFiles(selectionError ? [] : files);
            setError(selectionError);
            setExtractedPortfolio(null);
          }}
          onRemove={(index) => {
            setSelectedFiles((files) =>
              files.filter((_, fileIndex) => fileIndex !== index),
            );
            setError(null);
            setExtractedPortfolio(null);
          }}
        />

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <button
            type="submit"
            disabled={
              disabled || status === "extracting" || selectedFiles.length === 0
            }
            className="inline-flex items-center justify-center rounded-[12px] px-5 py-3 text-sm font-semibold text-[#071224] transition disabled:cursor-not-allowed disabled:opacity-50"
            style={primaryBtnStyle()}
          >
            {status === "extracting" ? copy.extracting : copy.extract}
          </button>
        </div>

        {error ? (
          <div
            className="rounded-[12px] border px-4 py-3 text-sm text-[var(--brand-rose)]"
            style={{
              borderColor: "rgba(220,38,38,0.18)",
              background: "rgba(248,113,113,0.08)",
            }}
          >
            {error}
          </div>
        ) : null}
      </form>

      {extractedPortfolio ? (
        <div className="mt-4 space-y-3">
          <div
            className="rounded-[10px] border bg-[rgba(13,15,20,0.34)] px-3 py-2"
            style={{ borderColor: BRAND.line }}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
                {copy.extractedTitle}
              </p>
              <div className="text-right">
                <p className="text-sm leading-5 text-[var(--brand-text-muted)]">
                  {extractedPortfolio.summary}
                </p>

                {extractedPortfolio.totalAmountBase !== null ? (
                  <div className="mt-2">
                    <p className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
                      {copy.extractedTotal}
                    </p>
                    <p className="mt-1 text-xl font-extrabold tracking-tight text-[var(--brand-green)]">
                      {new Intl.NumberFormat(
                        locale === "it" ? "it-IT" : "en-GB",
                        {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        },
                      ).format(extractedPortfolio.totalAmountBase)}{" "}
                      {extractedPortfolio.baseCurrency}
                    </p>
                  </div>
                ) : null}
              </div>
            </div>

            {extractedPortfolio.warnings.length > 0 ? (
              <div className="mt-2 rounded-[8px] border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-100">
                <span className="font-semibold">{copy.warningsTitle}: </span>
                {extractedPortfolio.warnings.join(" ")}
              </div>
            ) : null}
          </div>

          <ManualIsinImportForm
            key={extractedPortfolio.id}
            disabled={disabled}
            initialBaseCurrency={extractedPortfolio.baseCurrency}
            initialRows={extractedPortfolio.rows}
            portfolioInput={portfolioInput}
            source={{
              method: "generic_file",
              fileName: extractedPortfolio.fileName,
              extractionModel: extractedPortfolio.model,
            }}
            formId="file-portfolio-import-review-form"
            eyebrowOverride={copy.reviewEyebrow}
            introOverride={copy.reviewIntro}
            framed={false}
          />
        </div>
      ) : null}
    </>
  );
}
