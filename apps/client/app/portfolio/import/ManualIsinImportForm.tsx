"use client";

import Link from "next/link";
import { useMemo, useRef, useState } from "react";
import { X } from "@phosphor-icons/react";
import PortfolioLoaderModal from "@/components/PortfolioLoaderModal";
import LocalizedMoneyInput from "@/components/forms/LocalizedMoneyInput";
import { useRouter } from "next/navigation";
import {
  BRAND,
  PROPOSAL_CLS,
  UI_CLS,
  primaryBtnStyle,
} from "@/lib/brand";
import { MIN_RECOMMENDED_IMPORT_AMOUNT } from "@/lib/portfolio/import-limits";
import {
  clearPortfolioImportContext,
  readPortfolioImportContext,
  sanitizeImportPortfolioInput,
} from "@/lib/portfolio/import-context";
import { PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY } from "@/lib/portfolio/local-data";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import type { BaseCurrency } from "@/types/portfolio";

type Row = {
  id: number;
  isin: string;
  amount: string;
  currency: string;
  name?: string;
  notes?: string;
  sourceProductType?: string;
  documentSection?: string;
};

export type InitialPortfolioImportRow = {
  isin?: string | null;
  amount?: number | null;
  currency?: string | null;
  name?: string | null;
  notes?: string | null;
  sourceProductType?: string | null;
  documentSection?: string | null;
};

type PortfolioImportMethod = "manual_isin" | "generic_file";

type PortfolioImportSource = {
  method: PortfolioImportMethod;
  fileName?: string | null;
  extractionModel?: string | null;
};

type AnalyzeResponse = {
  importedPortfolio?: {
    totalAmount?: number;
    holdings?: Array<{
      isin?: string | null;
      name?: string | null;
      symbol?: string | null;
      amount?: number | null;
      currency?: string | null;
      weight?: number | null;
    }>;
  } | null;
  excludedHoldings?: Array<{
    isin?: string | null;
    name?: string | null;
    amount?: number | null;
    currency?: string | null;
    reason?: string | null;
    missing?: string[] | null;
  }> | null;
  diagnostics?: {
    headline?: string | null;
    summary?: string | null;
    strengths?: string[] | null;
    weaknesses?: string[] | null;
    whatToPreserve?: string | null;
    whatIsMissing?: string | null;
    firstSuggestedMove?: string | null;
    nextStepReason?: string | null;
  } | null;
  error?: string | null;
  message?: string | null;
};

type StoredReviewPayload = {
  request: {
    baseCurrency: string;
    portfolioInput?: unknown;
    holdings: Array<{
      isin: string;
      amount: number;
      currency: string;
      name?: string;
    }>;
  };
  response: AnalyzeResponse;
  source: PortfolioImportSource;
  createdAt: string;
};

export const BASE_CURRENCIES = ["EUR", "CHF", "USD", "GBP"] as const;
function normalizeBaseCurrency(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase();
  return BASE_CURRENCIES.includes(normalized as BaseCurrency)
    ? (normalized as (typeof BASE_CURRENCIES)[number])
    : "EUR";
}

function normalizeIsin(value: string) {
  return value.toUpperCase().replace(/\s+/g, "");
}

function normalizeCurrencyCode(value: string | null | undefined) {
  const normalized = value?.trim().toUpperCase() ?? "";
  return /^[A-Z]{3}$/.test(normalized) ? normalized : null;
}

function normalizeAmountInput(value: string) {
  return Number(value.replace(",", "."));
}

function hasValidIsinShape(isin: string) {
  return /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin);
}

function hasValidIsinCheckDigit(isin: string) {
  if (!hasValidIsinShape(isin)) return false;

  let expanded = "";
  for (const ch of isin) {
    if (/[A-Z]/.test(ch)) {
      expanded += String(ch.charCodeAt(0) - 55);
    } else {
      expanded += ch;
    }
  }

  let sum = 0;
  let shouldDouble = false;

  for (let i = expanded.length - 1; i >= 0; i -= 1) {
    let digit = Number(expanded[i]);
    if (shouldDouble) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
    shouldDouble = !shouldDouble;
  }

  return sum % 10 === 0;
}

function formatInitialAmount(value: number | null | undefined) {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
    return "";
  }

  return String(Math.round(value * 100) / 100);
}

function buildInitialRows(
  initialRows: InitialPortfolioImportRow[] | undefined,
  baseCurrency: string,
) {
  if (!initialRows?.length) {
    return [{ id: 1, isin: "", amount: "", currency: baseCurrency }];
  }

  return initialRows.map((row, index) => ({
    id: index + 1,
    isin: row.isin ?? "",
    amount: formatInitialAmount(row.amount),
    currency: normalizeCurrencyCode(row.currency) ?? baseCurrency,
    name: row.name?.trim() || undefined,
    notes: row.notes?.trim() || undefined,
    sourceProductType: row.sourceProductType?.trim() || undefined,
    documentSection: row.documentSection?.trim() || undefined,
  }));
}

export default function ManualIsinImportForm({
  disabled,
  initialBaseCurrency,
  initialRows,
  source,
  formId = "manual-isin-import-form",
  eyebrowOverride,
  introOverride,
  framed = true,
  portfolioInput,
}: {
  disabled: boolean;
  initialBaseCurrency?: string | null;
  initialRows?: InitialPortfolioImportRow[];
  source?: PortfolioImportSource;
  formId?: string;
  eyebrowOverride?: string;
  introOverride?: string;
  framed?: boolean;
  portfolioInput?: unknown;
}) {
  const copy = useUiCopy().portfolioImport.form;
  const router = useRouter();
  const initialCurrency = normalizeBaseCurrency(initialBaseCurrency);
  const initialStateRows = useMemo(
    () => buildInitialRows(initialRows, initialCurrency),
    [initialCurrency, initialRows],
  );
  const nextIdRef = useRef(initialStateRows.length + 1);
  const [baseCurrency, setBaseCurrency] =
    useState<(typeof BASE_CURRENCIES)[number]>(() =>
      initialCurrency,
    );
  const [rows, setRows] = useState<Row[]>(initialStateRows);
  const [status, setStatus] = useState<"idle" | "loading">("idle");
  const [error, setError] = useState<string | null>(null);
  const importPortfolioInputRef = useRef(
    sanitizeImportPortfolioInput(portfolioInput),
  );

  const analyzedRows = useMemo(() => {
    return rows.map((row) => {
      const isin = normalizeIsin(row.isin);
      const amount = normalizeAmountInput(row.amount);
      const currency = normalizeCurrencyCode(row.currency);
      const hasAmount = row.amount.trim().length > 0;
      const hasIsin = isin.length > 0;
      const hasCurrency = row.currency.trim().length > 0;
      const isinValid = !hasIsin || hasValidIsinCheckDigit(isin);
      const amountValid = !hasAmount || (Number.isFinite(amount) && amount > 0);
      const currencyValid = !hasCurrency || !!currency;
      const complete =
        hasIsin &&
        hasAmount &&
        hasCurrency &&
        isinValid &&
        amountValid &&
        currencyValid &&
        Number.isFinite(amount);

      return {
        ...row,
        normalizedIsin: isin,
        numericAmount: amount,
        normalizedCurrency: currency,
        hasIsin,
        hasAmount,
        hasCurrency,
        isinValid,
        amountValid,
        currencyValid,
        complete,
      };
    });
  }, [rows]);

  const validHoldings = useMemo(() => {
    return analyzedRows
      .filter((row) => row.complete)
      .map((row) => ({
        isin: row.normalizedIsin,
        amount: row.numericAmount,
        currency: row.normalizedCurrency ?? baseCurrency,
        name: row.name?.trim() || undefined,
        sourceProductType: row.sourceProductType?.trim() || undefined,
        documentSection: row.documentSection?.trim() || undefined,
      }));
  }, [analyzedRows, baseCurrency]);

  const validHoldingsTotal = useMemo(() => {
    return validHoldings.reduce((sum, holding) => sum + holding.amount, 0);
  }, [validHoldings]);
  const allValidHoldingsInBaseCurrency = validHoldings.every(
    (holding) => holding.currency === baseCurrency,
  );
  const importAmountBelowRecommended =
    validHoldings.length > 0 &&
    allValidHoldingsInBaseCurrency &&
    validHoldingsTotal < MIN_RECOMMENDED_IMPORT_AMOUNT;
  const minimumAmountMessage = copy.errors.minimumAmount.replace(
    "{amount}",
    `${MIN_RECOMMENDED_IMPORT_AMOUNT} ${baseCurrency}`,
  );

  const ignoredRows = useMemo(
    () =>
      analyzedRows
        .filter(
          (row) =>
            (row.hasIsin || row.hasAmount) && !row.complete,
        )
        .map((row) => ({
          isin: row.normalizedIsin || null,
          name: row.name?.trim() || row.normalizedIsin || null,
          amount:
            Number.isFinite(row.numericAmount) && row.numericAmount > 0
              ? row.numericAmount
              : null,
          currency: row.normalizedCurrency,
          reason: "INVALID_INPUT",
          missing: ["invalid"],
        })),
    [analyzedRows],
  );

  async function handleAnalyze() {
    if (disabled || status === "loading") return;

    if (validHoldings.length === 0) {
      setError(copy.errors.empty);
      return;
    }

    if (importAmountBelowRecommended) {
      setError(minimumAmountMessage);
      return;
    }

    setStatus("loading");
    setError(null);

    try {
      const importPortfolioInput =
        importPortfolioInputRef.current ?? readPortfolioImportContext();
      importPortfolioInputRef.current = importPortfolioInput;
      const requestBody = {
        baseCurrency,
        holdings: validHoldings,
        ...(importPortfolioInput ? { portfolioInput: importPortfolioInput } : {}),
      };

      const response = await fetch("/api/bff/portfolio/import/analyze", {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(requestBody),
      });

      const payload: AnalyzeResponse = await response
        .json()
        .catch(() => ({ error: copy.errors.invalidResponse }));

      if (!response.ok) {
        setError(
          payload?.message ?? payload?.error ?? copy.errors.analyzeFailed,
        );
        setStatus("idle");
        return;
      }

      const responseWithExclusions: AnalyzeResponse = {
        ...payload,
        excludedHoldings: [
          ...ignoredRows,
          ...(Array.isArray(payload.excludedHoldings)
            ? payload.excludedHoldings
            : []),
        ],
      };

      const reviewPayload: StoredReviewPayload = {
        request: requestBody,
        response: responseWithExclusions,
        source: source ?? { method: "manual_isin" },
        createdAt: new Date().toISOString(),
      };

      if (typeof window !== "undefined") {
        window.sessionStorage.setItem(
          PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY,
          JSON.stringify(reviewPayload),
        );
        clearPortfolioImportContext();
      }

      router.push("/portfolio/import/review?mode=new");
    } catch {
      setStatus("idle");
      setError(copy.errors.network);
    }
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleAnalyze();
  }

  function updateRow(id: number, patch: Partial<Row>) {
    setRows((current) =>
      current.map((row) => (row.id === id ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    setRows((current) => [
      ...current,
      { id: nextIdRef.current, isin: "", amount: "", currency: baseCurrency },
    ]);
    nextIdRef.current += 1;
  }

  function handleBaseCurrencyChange(value: string) {
    const nextCurrency = value as (typeof BASE_CURRENCIES)[number];
    const previousCurrency = baseCurrency;

    setBaseCurrency(nextCurrency);
    setRows((current) =>
      current.map((row) => {
        const currency = normalizeCurrencyCode(row.currency);
        if (row.currency.trim() && currency !== previousCurrency) return row;
        return { ...row, currency: nextCurrency };
      }),
    );
  }

  function removeRow(id: number) {
    setRows((current) => {
      if (current.length === 1) return current;
      return current.filter((row) => row.id !== id);
    });
  }

  return (
    <>
      <PortfolioLoaderModal
        open={status === "loading"}
        phase="computing"
        titleOverride={copy.loaderTitle}
        subtitleOverride={copy.loaderSubtitle}
        onGoDashboard={() => router.push("/dashboard")}
        continueLabel={copy.dashboard}
      />

      <form
        id={formId}
        onSubmit={handleSubmit}
        className="space-y-4"
      >
      <div className={framed ? `${PROPOSAL_CLS.card} p-4` : "space-y-4"}>
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_16rem]">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand-text-dim)]">
              {eyebrowOverride ?? copy.eyebrow}
            </p>
            <p className={`mt-2 ${UI_CLS.contentText}`}>
              {introOverride ?? copy.intro}
            </p>
          </div>

          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-semibold uppercase tracking-[0.22em] text-[var(--brand-text-dim)]">
                {copy.baseCurrency}
              </span>
              <select
                value={baseCurrency}
                onChange={(event) => handleBaseCurrencyChange(event.target.value)}
                disabled={disabled}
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
        </div>

        <div
          className="mt-4 overflow-hidden rounded-[10px] border"
          style={{ borderColor: BRAND.line }}
        >
          <div className="hidden grid-cols-[minmax(0,1fr)_9rem_6rem_2.5rem] gap-2 border-b border-[var(--brand-line)] bg-[rgba(13,15,20,0.38)] px-3 py-2 md:grid">
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
              {copy.instrumentLabel}
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
              {copy.amountLabel}
            </span>
            <span className="text-[10px] font-extrabold uppercase tracking-[0.16em] text-[var(--brand-text-dim)]">
              {copy.currencyLabel}
            </span>
            <span className="sr-only">{copy.remove}</span>
          </div>

          {analyzedRows.map((row, index) => {
            const showIsinError = row.hasIsin && !row.isinValid;
            const showAmountError = row.hasAmount && !row.amountValid;
            const showCurrencyError = row.hasCurrency && !row.currencyValid;

            return (
              <div
                key={row.id}
                className="border-t border-[var(--brand-line)] px-3 py-2 first:border-t-0 md:first:border-t"
              >
                <div className="grid gap-2 md:grid-cols-[minmax(0,1fr)_9rem_6rem_2.5rem] md:items-end">
                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-dim)] md:hidden">
                      {copy.instrumentLabel} {index + 1}
                    </span>
                    {row.name ? (
                      <span className="mb-1 block truncate text-sm font-semibold leading-5 text-[var(--brand-green)]">
                        {row.name}
                      </span>
                    ) : null}
                    {row.notes ? (
                      <span className="mb-1 block truncate text-[11px] leading-4 text-[var(--brand-text-dim)]">
                        {row.notes}
                      </span>
                    ) : null}
                    <input
                      type="text"
                      value={row.isin}
                      onChange={(event) =>
                        updateRow(row.id, { isin: event.target.value })
                      }
                      disabled={disabled}
                      inputMode="text"
                      autoCapitalize="characters"
                      spellCheck={false}
                      className="h-9 w-full rounded-[8px] border bg-[var(--brand-bg-card)] px-3 text-sm font-medium text-[var(--brand-text)] outline-none transition placeholder:text-[var(--brand-text-dim)] focus:ring-4 focus:ring-[rgba(45,212,191,0.14)] disabled:cursor-not-allowed disabled:opacity-60"
                      style={{
                        borderColor: showIsinError
                          ? "rgba(220,38,38,0.35)"
                          : BRAND.line,
                      }}
                      placeholder="IE00BK5BQT80"
                    />
                    {showIsinError ? (
                      <span className="mt-2 block text-xs text-[var(--brand-rose)]">
                        {copy.isinInvalid}
                      </span>
                    ) : null}
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-dim)] md:hidden">
                      {copy.amountLabel}
                    </span>
                    <LocalizedMoneyInput
                      value={row.amount}
                      onValueChange={(amount) =>
                        updateRow(row.id, { amount })
                      }
                      disabled={disabled}
                      className="h-9 w-full rounded-[8px] border bg-[var(--brand-bg-card)] px-3 text-sm font-medium text-[var(--brand-text)] outline-none transition placeholder:text-[var(--brand-text-dim)] focus:ring-4 focus:ring-[rgba(45,212,191,0.14)] disabled:cursor-not-allowed disabled:opacity-60"
                      style={{
                        borderColor: showAmountError
                          ? "rgba(220,38,38,0.35)"
                          : BRAND.line,
                      }}
                      placeholder={copy.amountPlaceholder}
                    />
                    {showAmountError ? (
                      <span className="mt-2 block text-xs text-[var(--brand-rose)]">
                        {copy.amountInvalid}
                      </span>
                    ) : null}
                  </label>

                  <label className="block">
                    <span className="mb-1 block text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--brand-text-dim)] md:hidden">
                      {copy.currencyLabel}
                    </span>
                    <input
                      type="text"
                      value={row.currency}
                      onChange={(event) =>
                        updateRow(row.id, { currency: event.target.value })
                      }
                      disabled={disabled}
                      inputMode="text"
                      autoCapitalize="characters"
                      maxLength={3}
                      spellCheck={false}
                      className="h-9 w-full rounded-[8px] border bg-[var(--brand-bg-card)] px-3 text-sm font-medium uppercase text-[var(--brand-text)] outline-none transition placeholder:text-[var(--brand-text-dim)] focus:ring-4 focus:ring-[rgba(45,212,191,0.14)] disabled:cursor-not-allowed disabled:opacity-60"
                      style={{
                        borderColor: showCurrencyError
                          ? "rgba(220,38,38,0.35)"
                          : BRAND.line,
                      }}
                      placeholder={baseCurrency}
                    />
                    {showCurrencyError ? (
                      <span className="mt-2 block text-xs text-[var(--brand-rose)]">
                        {copy.currencyInvalid}
                      </span>
                    ) : null}
                  </label>

                  <div className="flex items-end">
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      disabled={disabled || rows.length === 1}
                      aria-label={`${copy.remove} ISIN ${index + 1}`}
                      title={copy.remove}
                      className="inline-flex h-9 w-full items-center justify-center rounded-[8px] border bg-[var(--brand-bg-card)] text-sm font-semibold text-[var(--brand-text-muted)] transition hover:bg-[var(--brand-bg)] hover:text-[var(--brand-text)] disabled:cursor-not-allowed disabled:text-[var(--brand-text-dim)] md:w-9"
                      style={{ borderColor: BRAND.line }}
                    >
                      <X size={15} weight="bold" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={addRow}
              disabled={disabled || status === "loading"}
              className="inline-flex items-center justify-center rounded-[12px] border bg-[var(--brand-bg-card)] px-4 py-3 text-sm font-semibold text-[var(--brand-text-muted)] transition hover:bg-[var(--brand-bg)] disabled:cursor-not-allowed disabled:text-[var(--brand-text-dim)]"
              style={{ borderColor: BRAND.line }}
            >
              {copy.addRow}
            </button>

            <button
              type="submit"
              disabled={disabled || status === "loading" || importAmountBelowRecommended}
              className="inline-flex items-center justify-center rounded-[12px] px-5 py-3 text-sm font-semibold text-[#071224] transition disabled:cursor-not-allowed disabled:opacity-50"
              style={primaryBtnStyle()}
            >
              {status === "loading" ? copy.analyzing : copy.analyze}
            </button>
          </div>
        </div>

        {importAmountBelowRecommended ? (
          <div
            className="mt-4 rounded-[12px] border px-4 py-3 text-sm font-semibold text-[var(--brand-amber)]"
            style={{
              borderColor: "rgba(245,158,11,0.24)",
              background: "rgba(245,158,11,0.08)",
            }}
          >
            {minimumAmountMessage}
          </div>
        ) : null}

        {error ? (
          <div
            className="mt-4 rounded-[12px] border px-4 py-3 text-sm text-[var(--brand-rose)]"
            style={{
              borderColor: "rgba(220,38,38,0.18)",
              background: "rgba(248,113,113,0.08)",
            }}
          >
            {error}
          </div>
        ) : null}
      </div>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/portfolio"
            className="inline-flex items-center justify-center rounded-[12px] border bg-[var(--brand-bg-card)] px-5 py-3 text-sm font-semibold text-[var(--brand-text-muted)] transition hover:bg-[var(--brand-bg)]"
            style={{ borderColor: BRAND.line }}
          >
            {copy.back}
          </Link>
        </div>
      </form>
    </>
  );
}
