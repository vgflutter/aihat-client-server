import type { UiLocale } from "@/lib/i18n/ui-copy";

const NON_NUMERIC_CHARACTERS = /[^\d.,]/g;

function separators(locale: UiLocale) {
  return locale === "it"
    ? { decimal: ",", group: "." }
    : { decimal: ".", group: "," };
}

/**
 * Converts what the user sees into the locale-independent value kept in state.
 * The returned string never contains thousands separators and always uses a dot
 * for the optional decimal separator.
 */
export function normalizeLocalizedMoneyInput(
  rawValue: string,
  locale: UiLocale,
  maximumFractionDigits = 2,
) {
  const cleaned = rawValue.replace(NON_NUMERIC_CHARACTERS, "");
  if (!cleaned) return "";

  const { decimal, group } = separators(locale);
  const decimalOccurrences = cleaned.split(decimal).length - 1;
  const groupOccurrences = cleaned.split(group).length - 1;
  let decimalCharacter: string | null = decimalOccurrences > 0 ? decimal : null;

  // Accept a pasted value written in the other locale when it is unambiguous.
  // A single separator followed by one or two digits is treated as decimal;
  // three trailing digits remain a thousands group (for example 5.000).
  if (!decimalCharacter && groupOccurrences === 1) {
    const trailingDigits = cleaned.split(group)[1]?.replace(/\D/g, "") ?? "";
    if (
      trailingDigits.length > 0 &&
      trailingDigits.length <= maximumFractionDigits
    ) {
      decimalCharacter = group;
    }
  }

  const decimalIndex = decimalCharacter
    ? cleaned.lastIndexOf(decimalCharacter)
    : -1;
  const integerPart = (decimalIndex >= 0
    ? cleaned.slice(0, decimalIndex)
    : cleaned
  ).replace(/\D/g, "");
  const normalizedInteger = integerPart.replace(/^0+(?=\d)/, "") || "0";

  if (decimalIndex < 0 || maximumFractionDigits <= 0) {
    return normalizedInteger;
  }

  const fractionPart = cleaned
    .slice(decimalIndex + 1)
    .replace(/\D/g, "")
    .slice(0, maximumFractionDigits);

  return `${normalizedInteger}.${fractionPart}`;
}

/** Formats a canonical money value without changing its numerical meaning. */
export function formatLocalizedMoneyInput(
  value: string | number | null | undefined,
  locale: UiLocale,
  maximumFractionDigits = 2,
) {
  if (value === null || value === undefined || value === "") return "";

  const rawValue = String(value);
  const canonicalValue =
    typeof value === "number"
      ? Number.isFinite(value)
        ? String(value)
        : ""
      : /^\d+(?:\.\d*)?$/.test(rawValue)
        ? rawValue
        : normalizeLocalizedMoneyInput(
            rawValue,
            rawValue.includes(",") && !rawValue.includes(".") ? "it" : locale,
            maximumFractionDigits,
          );

  if (!canonicalValue) return "";

  const { decimal, group } = separators(locale);
  const [integerPart = "0", fractionPart] = canonicalValue.split(".");
  const groupedInteger = integerPart.replace(/\B(?=(\d{3})+(?!\d))/g, group);

  return fractionPart === undefined
    ? groupedInteger
    : `${groupedInteger}${decimal}${fractionPart}`;
}
