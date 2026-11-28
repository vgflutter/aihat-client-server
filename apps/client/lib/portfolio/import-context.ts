import type { PortfolioSetup } from "@/types/portfolio";
import { normalizePortfolioPreferenceThemeIds } from "@/lib/portfolio/preference-themes";

export const PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY =
  "portfolio-import-context-v1";
const PORTFOLIO_IMPORT_CONTEXT_TTL_MS = 30 * 60 * 1000;

type ImportPortfolioInput = Pick<
  PortfolioSetup,
  | "objective"
  | "horizonBucket"
  | "riskUsage"
  | "incomeNeed"
  | "risk"
  | "plannedWithdrawals"
  | "periodicFrequency"
  | "periodicAmount"
  | "geos"
  | "instruments"
  | "yieldPreference"
  | "currencyHedge"
  | "allocation"
  | "preferenceTags"
  | "note"
  | "baseCurrency"
  | "amount"
>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function finitePositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

function nonEmptyStringArray(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const rows = value.filter(isNonEmptyString).map((item) => item.trim());
  return rows.length ? rows : undefined;
}

function preferenceTagArray(value: unknown) {
  const rows = normalizePortfolioPreferenceThemeIds(value);
  return rows.length ? rows : undefined;
}

function sanitizePlannedWithdrawals(value: unknown) {
  if (!Array.isArray(value)) return undefined;
  const rows = value.filter(isRecord);
  return rows.length ? rows : undefined;
}

export function sanitizeImportPortfolioInput(
  input: unknown,
): Partial<ImportPortfolioInput> | null {
  if (!isRecord(input)) return null;

  const portfolioInput: Partial<ImportPortfolioInput> = {};
  const objective = input.objective;
  const horizonBucket = input.horizonBucket;
  const riskUsage = input.riskUsage;
  const incomeNeed = input.incomeNeed;
  const risk = input.risk;
  const instruments = input.instruments;
  const yieldPreference = input.yieldPreference;
  const periodicFrequency = input.periodicFrequency;
  const periodicAmount = finitePositiveNumber(input.periodicAmount);
  const currencyHedge = input.currencyHedge;
  const allocation = input.allocation;
  const preferenceTags = preferenceTagArray(input.preferenceTags);
  const note = input.note;
  const baseCurrency = input.baseCurrency;
  const amount = finitePositiveNumber(input.amount);
  const geos = nonEmptyStringArray(input.geos);
  const plannedWithdrawals = sanitizePlannedWithdrawals(input.plannedWithdrawals);

  if (isNonEmptyString(objective)) portfolioInput.objective = objective as PortfolioSetup["objective"];
  if (isNonEmptyString(horizonBucket)) {
    portfolioInput.horizonBucket = horizonBucket as PortfolioSetup["horizonBucket"];
  }
  if (isNonEmptyString(riskUsage)) portfolioInput.riskUsage = riskUsage as PortfolioSetup["riskUsage"];
  if (isNonEmptyString(incomeNeed)) portfolioInput.incomeNeed = incomeNeed as PortfolioSetup["incomeNeed"];
  if (isNonEmptyString(risk)) portfolioInput.risk = risk as PortfolioSetup["risk"];
  if (plannedWithdrawals) {
    portfolioInput.plannedWithdrawals =
      plannedWithdrawals as PortfolioSetup["plannedWithdrawals"];
  }
  if (geos) portfolioInput.geos = geos as PortfolioSetup["geos"];
  if (isNonEmptyString(instruments)) portfolioInput.instruments = instruments as PortfolioSetup["instruments"];
  if (isNonEmptyString(yieldPreference)) {
    portfolioInput.yieldPreference = yieldPreference as PortfolioSetup["yieldPreference"];
  }
  if (isNonEmptyString(periodicFrequency)) {
    portfolioInput.periodicFrequency = periodicFrequency as PortfolioSetup["periodicFrequency"];
  }
  if (periodicAmount !== undefined) portfolioInput.periodicAmount = periodicAmount;
  if (isNonEmptyString(currencyHedge)) {
    portfolioInput.currencyHedge = currencyHedge as PortfolioSetup["currencyHedge"];
  }
  if (isRecord(allocation)) {
    portfolioInput.allocation = allocation as PortfolioSetup["allocation"];
  }
  if (preferenceTags) portfolioInput.preferenceTags = preferenceTags;
  if (isNonEmptyString(note)) portfolioInput.note = note.trim();
  if (isNonEmptyString(baseCurrency)) portfolioInput.baseCurrency = baseCurrency as PortfolioSetup["baseCurrency"];
  if (amount !== undefined) portfolioInput.amount = amount;

  return Object.keys(portfolioInput).length ? portfolioInput : null;
}

export function writePortfolioImportContext(input: unknown) {
  if (typeof window === "undefined") return;

  const portfolioInput = sanitizeImportPortfolioInput(input);
  if (!portfolioInput) {
    window.sessionStorage.removeItem(PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY);
    return;
  }

  window.sessionStorage.setItem(
    PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY,
    JSON.stringify({ portfolioInput, createdAt: new Date().toISOString() }),
  );
}

export function readPortfolioImportContext() {
  if (typeof window === "undefined") return null;

  const raw = window.sessionStorage.getItem(PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY);
  if (!raw) return null;

  window.sessionStorage.removeItem(PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY);

  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return null;

    const createdAtMs =
      typeof parsed.createdAt === "string"
        ? Date.parse(parsed.createdAt)
        : Number.NaN;
    const ageMs = Date.now() - createdAtMs;
    if (
      !Number.isFinite(createdAtMs) ||
      ageMs < 0 ||
      ageMs > PORTFOLIO_IMPORT_CONTEXT_TTL_MS
    ) {
      return null;
    }

    return sanitizeImportPortfolioInput(parsed.portfolioInput);
  } catch {
    return null;
  }
}

export function clearPortfolioImportContext() {
  if (typeof window === "undefined") return;
  window.sessionStorage.removeItem(PORTFOLIO_IMPORT_CONTEXT_STORAGE_KEY);
}
