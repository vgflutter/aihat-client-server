type PerfItem = {
  isin: string | null;
  name: string | null;
  weight: number | null;
  symbol: string | null;
  then?: { px: number | null; ccy: string | null; asOf: string | null };
  now?: { px: number | null; ccy: string | null; asOf: string | null };
  retPctLocal: number | null;
  valuation?: {
    base: string;
    thenBase: number;
    nowBase: number;
    retPctBase: number | null;
  } | null;
};
export type PortfolioPerformance = {
  asOf?: string | null;
  items?: PerfItem[];
};

export type PerformanceDataMethod = {
  mode?: string | null;
  source?: string | null;
  fxIncluded?: boolean | null;
  baseCurrency?: string | null;
  coverage?: number | null;
  limitations?: string[] | null;
};

type PortfolioPerformanceSeriesPoint = {
  date: string;
  value: number | null;
};

export type PortfolioPerformanceSeries = {
  asOf: string;
  base: string;
  range: string;
  mode?: "real" | "simulation";
  coverageWeight?: number | null;
  points: PortfolioPerformanceSeriesPoint[];
  warnings?: string[] | null;
  dataMethod?: PerformanceDataMethod | null;
};
