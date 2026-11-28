const STORAGE_KEY = "unmatt:portfolio-idea-simulation:v1";
const MAX_AGE_MS = 10 * 60 * 1000;

type IdeaSimulationContext = {
  createdAt: number;
  portfolioId: string;
  isin: string;
  amount: number;
};

function canUseSessionStorage() {
  return typeof window !== "undefined" && Boolean(window.sessionStorage);
}

export function saveIdeaSimulationContext({
  portfolioId,
  isin,
  amount,
}: {
  portfolioId: string;
  isin: string;
  amount: number;
}) {
  if (!canUseSessionStorage()) return false;
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        createdAt: Date.now(),
        portfolioId,
        isin: isin.trim().toUpperCase(),
        amount,
      } satisfies IdeaSimulationContext),
    );
    return true;
  } catch {
    return false;
  }
}

export function consumeIdeaSimulationContext({
  portfolioId,
  isin,
}: {
  portfolioId: string | null;
  isin: string;
}) {
  if (!canUseSessionStorage()) return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<IdeaSimulationContext>;
    const normalizedIsin = isin.trim().toUpperCase();
    if (
      !portfolioId ||
      parsed.portfolioId !== portfolioId ||
      parsed.isin !== normalizedIsin ||
      !Number.isFinite(parsed.amount) ||
      Number(parsed.amount) <= 0 ||
      !Number.isFinite(parsed.createdAt) ||
      Date.now() - Number(parsed.createdAt) > MAX_AGE_MS
    ) {
      return null;
    }
    return { amount: Number(parsed.amount) };
  } catch {
    try {
      window.sessionStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage access is best effort and must never block navigation.
    }
    return null;
  }
}
