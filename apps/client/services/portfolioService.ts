// AiHat/aihat/services/portfolioService.ts

// ---------- Types ----------

export type VolHolding = {
  symbol: string; // ✅ ticker only
  weight: number; // accepts 25 or 0.25 (backend normalizes)
  isin?: string | null;
  name?: string | null;
};

export type VolatilityBand = {
  code: "low" | "normal" | "high" | "very_high" | (string & {});
  label: string;
  source?: string;
  periodLength?: number;
  annualizationDays?: number;
};

export type PortfolioVolatilityResponse = {
  // metadata
  method: string; // e.g. "simple_asset_vol_map"
  periodLength: number; // rolling window length (e.g. 252)
  timeframe: string; // e.g. "1day"
  annualizationDays: number; // e.g. 252

  // ✅ map for UI
  assetsBySymbol: Record<
    string,
    {
      weight: number; // normalized 0..1
      volAnnualized: number | null; // null if failed/skipped
    }
  >;

  // ✅ summaries (annualized)
  meanVolAnnualized: number | null; // simple mean across valid assets
  weightedMeanVolAnnualized: number | null; // sum(w * vol) across valid assets
  portfolioVolAnnualizedDiag: number | null; // sqrt(sum(w^2 * vol^2)) across valid assets
  volatilityBand?: VolatilityBand | null;

  // diagnostics
  okSymbols: string[]; // assets included in summaries
  skipped: Array<{
    symbol: string;
    error: unknown;
    details?: unknown;
  }>;
};

export type PortfolioCompositionDataSource = {
  provider: string;
  requestedSymbol: string;
  sourceSymbol: string;
  isin: string;
  section: "holdings" | "sectorWeightings" | "regionWeightings";
  recordUpdatedAt: string | null;
  compositionAsOf: string | null;
  legacyRecord: boolean;
  fallback: boolean;
  coveragePct: number;
};

export type PortfolioGeographicAllocationResponse = {
  dataSources?: PortfolioCompositionDataSource[];
  asOf: string;
  method: string;
  baseCurrency?: string | null;
  byRegion: Array<{ region: string; weight: number }>;
  coveragePct: number;
  okSymbols: string[];
  skipped: Array<{ symbol: string; error: unknown; details?: unknown }>;
};

export type PortfolioLiquidityAnalysisResponse = {
  asOf: string;
  method: string;
  baseCurrency?: string | null;
  byBucket: Array<{
    bucket: "High Liquidity" | "Medium Liquidity" | "Low Liquidity" | string;
    weight: number;
    holdings: number;
  }>;
  bySymbol: Array<{
    symbol: string;
    weight: number;
    bucket: "High Liquidity" | "Medium Liquidity" | "Low Liquidity" | string;
    averageVolume?: number | null;
    volume?: number | null;
    price?: number | null;
    currency?: string | null;
    averageDailyTurnover?: number | null;
  }>;
  coveragePct: number;
  okSymbols: string[];
  skipped: Array<{ symbol: string; error: unknown; details?: unknown }>;
  thresholds?: {
    highMinAverageDailyTurnover?: number;
    mediumMinAverageDailyTurnover?: number;
  };
};

export type PortfolioSectorAllocationResponse = {
  dataSources?: PortfolioCompositionDataSource[];
  asOf: string;
  method: string;
  baseCurrency?: string | null;
  bySector: Array<{ sector: string; weight: number }>;
  bySymbol: Array<{
    symbol: string;
    weight: number;
    source: string;
    dominantSector?: string | null;
  }>;
  bySource: Array<{ source: string; weight: number }>;
  coveragePct: number;
  okSymbols: string[];
  skipped: Array<{ symbol: string; error: unknown; details?: unknown }>;
};

export type PortfolioXrayResponse = {
  dataSources?: PortfolioCompositionDataSource[];
  computedAt: string;
  method: string;
  matchingMethod: string;
  equityPortfolioWeightPct: number;
  coveredPortfolioWeightPct: number;
  coveragePct: number;
  analyzedEtfs: Array<{
    symbol: string;
    name: string;
    portfolioWeightPct: number;
    holdingsCoveragePct: number;
  }>;
  directEquitiesCount: number;
  companyExposures: Array<{
    name: string;
    symbol: string | null;
    directPct: number;
    viaEtfPct: number;
    totalPct: number;
    sourceEtfs: Array<{ symbol: string; weightPct: number }>;
  }>;
  concentration: {
    top5Pct: number;
    top10Pct: number;
  };
  overlaps: Array<{
    leftSymbol: string;
    leftName: string;
    rightSymbol: string;
    rightName: string;
    overlapPct: number;
    sharedCompanies: number;
    leftHoldingsCoveragePct: number;
    rightHoldingsCoveragePct: number;
  }>;
  skipped: Array<{ symbol: string; reason: string }>;
};

export type PortfolioMacroeconomicExposureResponse = {
  asOf: string;
  model: string;
  exposures: Array<{
    key: "cyclical" | "defensive" | (string & {});
    label: string;
    weight: number;
  }>;
  coveragePct: number;
  matchedHoldings: number;
  skipped: Array<{
    isin?: string;
    symbol?: string;
    categoryId?: string;
    error: unknown;
    details?: unknown;
  }>;
};

type FetchVolParams = {
  periodLength?: number; // e.g. 252
  annualizationDays?: number; // e.g. 252
  holdings?: VolHolding[]; // if omitted -> backend uses saved portfolio
};

type FetchGeoParams = {
  portfolioId?: string | null;
  holdings?: VolHolding[]; // if omitted -> backend uses saved portfolio
};

type FetchLiquidityParams = {
  holdings?: VolHolding[]; // if omitted -> backend uses saved portfolio
};

type FetchSectorParams = {
  portfolioId?: string | null;
  holdings?: VolHolding[]; // if omitted -> backend uses saved portfolio
};

type FetchXrayParams = {
  holdings?: VolHolding[];
  portfolioId?: string | null;
};

type FetchMacroParams = {
  holdings?: VolHolding[]; // if omitted -> backend uses saved portfolio
};

// ---------- Helpers ----------

async function safeReadJson(res: Response) {
  const text = await res.text().catch(() => "");
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---------- Volatility via BFF (fetch) ----------

export async function fetchPortfolioVolatility(
  params?: FetchVolParams,
): Promise<PortfolioVolatilityResponse> {
  const body: {
    periodLength: number;
    annualizationDays: number;
    holdings?: VolHolding[];
  } = {
    periodLength: params?.periodLength ?? 252,
    annualizationDays: params?.annualizationDays ?? 252,
  };

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }

  const res = await fetch("/api/bff/portfolio/volatility", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    // cookie-based auth => ensure cookies go along
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) ||
      (errBody &&
      typeof errBody === "object" &&
      "message" in errBody &&
      typeof (errBody as { message?: unknown }).message === "string"
        ? (errBody as { message: string }).message
        : null) ||
      `Volatility request failed (${res.status})`;
    const e = new Error(msg) as Error & {
      status?: number;
      details?: unknown;
    };
    e.status = res.status;
    e.details =
      errBody &&
      typeof errBody === "object" &&
      "details" in errBody &&
      (errBody as { details?: unknown }).details !== undefined
        ? (errBody as { details?: unknown }).details
        : errBody ?? null;
    throw e;
  }

  const data = (await safeReadJson(res)) as PortfolioVolatilityResponse | null;
  if (!data) throw new Error("Volatility response is not valid JSON.");
  return data;
}

export async function fetchPortfolioGeographicAllocation(
  params?: FetchGeoParams,
): Promise<PortfolioGeographicAllocationResponse> {
  const body: { holdings?: VolHolding[]; portfolioId?: string } = {};

  if (params?.portfolioId) body.portfolioId = params.portfolioId;

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }

  const res = await fetch("/api/bff/portfolio/geographic-allocation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) ||
      (errBody &&
      typeof errBody === "object" &&
      "message" in errBody &&
      typeof (errBody as { message?: unknown }).message === "string"
        ? (errBody as { message: string }).message
        : null) ||
      `Geographic allocation request failed (${res.status})`;
    const e = new Error(msg) as Error & {
      status?: number;
      details?: unknown;
    };
    e.status = res.status;
    e.details =
      errBody &&
      typeof errBody === "object" &&
      "details" in errBody &&
      (errBody as { details?: unknown }).details !== undefined
        ? (errBody as { details?: unknown }).details
        : errBody ?? null;
    throw e;
  }

  const data =
    (await safeReadJson(res)) as PortfolioGeographicAllocationResponse | null;
  if (!data) throw new Error("Geographic allocation response is not valid JSON.");
  return data;
}

export async function fetchPortfolioLiquidityAnalysis(
  params?: FetchLiquidityParams,
): Promise<PortfolioLiquidityAnalysisResponse> {
  const body: { holdings?: VolHolding[] } = {};

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }

  const res = await fetch("/api/bff/portfolio/liquidity-analysis", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) ||
      (errBody &&
      typeof errBody === "object" &&
      "message" in errBody &&
      typeof (errBody as { message?: unknown }).message === "string"
        ? (errBody as { message: string }).message
        : null) ||
      `Liquidity analysis request failed (${res.status})`;
    const e = new Error(msg) as Error & {
      status?: number;
      details?: unknown;
    };
    e.status = res.status;
    e.details =
      errBody &&
      typeof errBody === "object" &&
      "details" in errBody &&
      (errBody as { details?: unknown }).details !== undefined
        ? (errBody as { details?: unknown }).details
        : errBody ?? null;
    throw e;
  }

  const data =
    (await safeReadJson(res)) as PortfolioLiquidityAnalysisResponse | null;
  if (!data) throw new Error("Liquidity analysis response is not valid JSON.");
  return data;
}

export async function fetchPortfolioMacroeconomicExposure(
  params?: FetchMacroParams,
): Promise<PortfolioMacroeconomicExposureResponse> {
  const body: { holdings?: VolHolding[] } = {};

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }

  const res = await fetch("/api/bff/portfolio/macroeconomic-exposure", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) ||
      (errBody &&
      typeof errBody === "object" &&
      "message" in errBody &&
      typeof (errBody as { message?: unknown }).message === "string"
        ? (errBody as { message: string }).message
        : null) ||
      `Macroeconomic exposure request failed (${res.status})`;
    const e = new Error(msg) as Error & {
      status?: number;
      details?: unknown;
    };
    e.status = res.status;
    e.details =
      errBody &&
      typeof errBody === "object" &&
      "details" in errBody &&
      (errBody as { details?: unknown }).details !== undefined
        ? (errBody as { details?: unknown }).details
        : errBody ?? null;
    throw e;
  }

  const data =
    (await safeReadJson(res)) as PortfolioMacroeconomicExposureResponse | null;
  if (!data) {
    throw new Error("Macroeconomic exposure response is not valid JSON.");
  }
  return data;
}

export async function fetchPortfolioSectorAllocation(
  params?: FetchSectorParams,
): Promise<PortfolioSectorAllocationResponse> {
  const body: { holdings?: VolHolding[]; portfolioId?: string } = {};

  if (params?.portfolioId) body.portfolioId = params.portfolioId;

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }

  const res = await fetch("/api/bff/portfolio/sector-allocation", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) ||
      (errBody &&
      typeof errBody === "object" &&
      "message" in errBody &&
      typeof (errBody as { message?: unknown }).message === "string"
        ? (errBody as { message: string }).message
        : null) ||
      `Sector allocation request failed (${res.status})`;
    const e = new Error(msg) as Error & {
      status?: number;
      details?: unknown;
    };
    e.status = res.status;
    e.details =
      errBody &&
      typeof errBody === "object" &&
      "details" in errBody &&
      (errBody as { details?: unknown }).details !== undefined
        ? (errBody as { details?: unknown }).details
        : errBody ?? null;
    throw e;
  }

  const data = (await safeReadJson(res)) as PortfolioSectorAllocationResponse | null;
  if (!data) throw new Error("Sector allocation response is not valid JSON.");
  return data;
}

export async function fetchPortfolioXray(
  params?: FetchXrayParams,
): Promise<PortfolioXrayResponse> {
  const body: { holdings?: VolHolding[]; portfolioId?: string } = {};

  if (Array.isArray(params?.holdings) && params.holdings.length > 0) {
    body.holdings = params.holdings;
  }
  if (params?.portfolioId && params.portfolioId !== "current") {
    body.portfolioId = params.portfolioId;
  }

  const res = await fetch("/api/bff/portfolio/xray", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    credentials: "include",
    cache: "no-store",
  });

  if (!res.ok) {
    const errBody = await safeReadJson(res);
    const msg =
      (errBody &&
      typeof errBody === "object" &&
      "error" in errBody &&
      typeof (errBody as { error?: unknown }).error === "string"
        ? (errBody as { error: string }).error
        : null) || `Portfolio X-Ray request failed (${res.status})`;
    throw new Error(msg);
  }

  const data = (await safeReadJson(res)) as PortfolioXrayResponse | null;
  if (!data) throw new Error("Portfolio X-Ray response is not valid JSON.");
  return data;
}
