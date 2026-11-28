const MAX_PORTFOLIOS_PER_USER = 2;

export function getPortfolioCount(value: unknown) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(0, Math.trunc(value))
    : 0;
}

export function getPortfolioLimit(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : MAX_PORTFOLIOS_PER_USER;
}

export function isPortfolioLimitReached(
  count: number,
  limit = MAX_PORTFOLIOS_PER_USER,
) {
  return count >= limit;
}
