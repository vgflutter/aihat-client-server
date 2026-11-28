type PortfolioInvalidReason =
  | "missing_input"
  | "missing_base_currency"
  | "missing_amount"
  | "missing_result"
  | "result_error"
  | "missing_holdings"
  | "incomplete_market_data";

type PortfolioValidity =
  | { state: "missing" }
  | {
      state: "valid";
      baseCurrency: string;
      amount: number;
      holdingsCount: number;
    }
  | {
      state: "invalid";
      code: "PORTFOLIO_DATA_INVALID";
      reason: PortfolioInvalidReason;
      message: string;
    };

type PortfolioValidityInput = {
  portfolioInput?: unknown;
  portfolioResult?: unknown;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function normalizeCurrency(value: unknown) {
  const currency = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function finitePositiveNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function invalid(
  reason: PortfolioInvalidReason,
  message: string,
): PortfolioValidity {
  return {
    state: "invalid",
    code: "PORTFOLIO_DATA_INVALID",
    reason,
    message,
  };
}

function isCompleteHolding(value: unknown) {
  if (!isRecord(value)) return false;

  const isin = typeof value.isin === "string" ? value.isin.trim() : "";
  const symbol = typeof value.symbol === "string" ? value.symbol.trim() : "";
  const weight = finitePositiveNumber(value.weight);
  const qty = finitePositiveNumber(value.qty);
  const market = isRecord(value.m) ? value.m : null;
  const calc = isRecord(value.calc) ? value.calc : null;

  if (!isin || !symbol || !weight || !qty || !market || !calc) return false;
  if (!finitePositiveNumber(market.px) || !normalizeCurrency(market.ccy)) {
    return false;
  }
  if (!normalizeCurrency(calc.baseCcy) || !normalizeCurrency(calc.priceCcy)) {
    return false;
  }
  if (!finitePositiveNumber(calc.targetBase)) return false;
  if (!finitePositiveNumber(calc.targetInstr)) return false;
  if (!finitePositiveNumber(calc.fxRate)) return false;

  return true;
}

export function getPortfolioValidity({
  portfolioInput,
  portfolioResult,
}: PortfolioValidityInput): PortfolioValidity {
  const hasInput = isRecord(portfolioInput);
  const hasResult = isRecord(portfolioResult);

  if (!hasInput && !hasResult) return { state: "missing" };
  if (!hasInput) {
    return invalid(
      "missing_input",
      "Portfolio result exists without a valid portfolio input.",
    );
  }

  const baseCurrency = normalizeCurrency(portfolioInput.baseCurrency);
  if (!baseCurrency) {
    return invalid(
      "missing_base_currency",
      "Portfolio input is missing a valid base currency.",
    );
  }

  const amount = finitePositiveNumber(portfolioInput.amount);
  if (!amount) {
    return invalid(
      "missing_amount",
      "Portfolio input is missing a valid investment amount.",
    );
  }

  if (!hasResult) {
    return invalid(
      "missing_result",
      "Portfolio input exists without a complete portfolio result.",
    );
  }

  if (portfolioResult.error) {
    return invalid("result_error", "Portfolio result contains an error.");
  }

  const holdings = Array.isArray(portfolioResult.holdings)
    ? portfolioResult.holdings
    : [];
  if (!holdings.length) {
    return invalid("missing_holdings", "Portfolio result has no holdings.");
  }

  if (!holdings.every(isCompleteHolding)) {
    return invalid(
      "incomplete_market_data",
      "Portfolio holdings must include ISIN, symbol, price, currency, quantity and calculation data.",
    );
  }

  return {
    state: "valid",
    baseCurrency,
    amount,
    holdingsCount: holdings.length,
  };
}
