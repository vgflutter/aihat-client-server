import type { PortfolioSetup } from "@/types/portfolio";

export const CONTEXT_RECOVERY_STORAGE_PREFIX = "portfolio-context-recovery:";
const RECOVERY_TTL_MS = 60 * 60 * 1000;
export const CONTEXT_FIELDS = ["objective", "horizonBucket", "riskUsage"] as const;
export type ContextField = (typeof CONTEXT_FIELDS)[number];
export type PortfolioContextInput = Pick<PortfolioSetup, ContextField>;
export type ContextRecoveryIssue = {
  error: string;
  message?: string;
  missingFields?: string[];
  nextSteps?: string[];
};
export type PortfolioContextResponse = {
  portfolioId: string;
  portfolioInput: PortfolioSetup;
  profile: { code: string; label: string } | null;
  contextStatus: { ready: boolean; missingFields: string[]; nextSteps: string[] };
  contextVersion: string;
};

export function contextRecoveryIssue(payload: unknown): ContextRecoveryIssue | null {
  if (!payload || typeof payload !== "object") return null;
  const value = payload as Record<string, unknown>;
  const error = value.code ?? value.error;
  if (error !== "PORTFOLIO_AI_REALLOCATION_CONTEXT_REQUIRED" &&
      error !== "PORTFOLIO_AI_REALLOCATION_REFRESH_REQUIRED") return null;
  return {
    error,
    message: typeof value.message === "string" ? value.message : undefined,
    missingFields: Array.isArray(value.missingFields)
      ? value.missingFields.filter((field): field is string => typeof field === "string") : [],
    nextSteps: Array.isArray(value.nextSteps)
      ? value.nextSteps.filter((step): step is string => typeof step === "string") : [],
  };
}

// Allow only the three operation screens; never accept an external redirect.
export function safePortfolioReturnTo(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.startsWith("//") || /[\\\r\n]/.test(value)) return null;
  try {
    const url = new URL(value, "https://portfolio.invalid");
    if (url.origin !== "https://portfolio.invalid" || ![
      "/portfolio/rebalance", "/portfolio/adapt", "/portfolio/import/review",
    ].includes(url.pathname)) return null;
    return `${url.pathname}${url.search}`;
  } catch { return null; }
}

type StoredRecovery = { issue: ContextRecoveryIssue; draft?: unknown; createdAt: number };

export function readContextRecovery(scope: string): StoredRecovery | null {
  if (typeof window === "undefined") return null;
  try {
    const key = `${CONTEXT_RECOVERY_STORAGE_PREFIX}${scope}`;
    const raw = window.sessionStorage.getItem(key);
    if (!raw) return null;
    const value = JSON.parse(raw) as StoredRecovery;
    if (!contextRecoveryIssue(value.issue) || !Number.isFinite(value.createdAt) ||
        Date.now() - value.createdAt < 0 || Date.now() - value.createdAt > RECOVERY_TTL_MS) {
      window.sessionStorage.removeItem(key);
      return null;
    }
    return value;
  } catch { return null; }
}

export function writeContextRecovery(scope: string, issue: ContextRecoveryIssue, draft?: unknown) {
  window.sessionStorage.setItem(`${CONTEXT_RECOVERY_STORAGE_PREFIX}${scope}`,
    JSON.stringify({ issue, draft, createdAt: Date.now() }));
}

export function clearContextRecovery(scope: string) {
  if (typeof window !== "undefined") {
    window.sessionStorage.removeItem(`${CONTEXT_RECOVERY_STORAGE_PREFIX}${scope}`);
  }
}
