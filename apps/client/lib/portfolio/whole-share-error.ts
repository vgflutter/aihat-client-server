import type { UiLocale } from "@/lib/i18n/ui-copy";

type WholeShareAmountPayload = {
  error?: unknown;
  baseCurrency?: unknown;
  holdings?: unknown;
};

const PORTFOLIO_AMOUNT_ERROR_CODES = new Set([
  "PORTFOLIO_AMOUNT_TOO_LOW",
  "PORTFOLIO_AMOUNT_TOO_LOW_FOR_WHOLE_SHARES",
]);

function localeTag(locale: UiLocale) {
  return locale === "it" ? "it-IT" : "en-US";
}

function formatAmount(value: number, currency: string, locale: UiLocale) {
  const formatted = value.toLocaleString(localeTag(locale), {
    maximumFractionDigits: 0,
  });
  return currency ? `${currency} ${formatted}` : formatted;
}

export function formatWholeShareAmountError(
  data: unknown,
  locale: UiLocale,
  baseMessage: string,
) {
  const payload =
    data && typeof data === "object" ? (data as WholeShareAmountPayload) : null;
  const code =
    typeof payload?.error === "string"
      ? payload.error.trim()
      : typeof data === "string"
        ? data.trim()
        : "";

  if (!PORTFOLIO_AMOUNT_ERROR_CODES.has(code)) {
    return null;
  }

  const baseCurrency =
    typeof payload?.baseCurrency === "string" && payload.baseCurrency.trim()
      ? payload.baseCurrency.trim().toUpperCase()
      : "";
  const holdingIssues = Array.isArray(payload?.holdings)
    ? payload.holdings
        .map((holding) => {
          if (!holding || typeof holding !== "object") return null;
          const row = holding as {
            name?: unknown;
            isin?: unknown;
            symbol?: unknown;
            minimumPositionAmount?: unknown;
          };
          const amount =
            typeof row.minimumPositionAmount === "number" &&
            Number.isFinite(row.minimumPositionAmount)
              ? row.minimumPositionAmount
              : null;
          if (amount === null) return null;
          const label =
            typeof row.name === "string" && row.name.trim()
              ? row.name.trim()
              : typeof row.symbol === "string" && row.symbol.trim()
                ? row.symbol.trim()
                : typeof row.isin === "string" && row.isin.trim()
                  ? row.isin.trim()
                  : null;
          return label ? { label, amount } : null;
        })
        .filter((issue): issue is { label: string; amount: number } =>
          Boolean(issue),
        )
    : [];

  if (holdingIssues.length) {
    const details = holdingIssues
      .slice(0, 3)
      .map((issue) =>
        locale === "it"
          ? `${issue.label}: serve circa ${formatAmount(issue.amount, baseCurrency, locale)}`
          : `${issue.label}: about ${formatAmount(issue.amount, baseCurrency, locale)} needed`,
      )
      .join("; ");
    return locale === "it"
      ? `${baseMessage} ${details}.`
      : `${baseMessage} ${details}.`;
  }

  return locale === "it"
    ? `${baseMessage} Alcune posizioni non comprano nemmeno una quota intera.`
    : `${baseMessage} Some positions cannot buy even one whole share.`;
}
