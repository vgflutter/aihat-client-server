// src/types/portfolio.ts

import type { PortfolioPreferenceThemeId } from "@/lib/portfolio/preference-themes";

type PortfolioRisk = "conservative" | "balanced" | "aggressive";
export type PortfolioObjective =
  | "capital_preservation"
  | "moderate_growth"
  | "long_term_growth"
  | "income"
  | "cash_parking"
  | "mixed_or_unsure";
export type HorizonBucket = "lt_12m" | "1_3y" | "3_7y" | "gt_7y";
type WithdrawalProbability = "certain" | "probable" | "possible";
export type RiskUsage =
  | "auto"
  | "profile_consistent"
  | "more_defensive"
  | "capital_protection"
  | "all_equity";
export type IncomeNeed = "none" | "nice_to_have" | "important" | "unknown";
export type YieldPreference = "accumulation" | "distribution" | "dont_know";
export type Geo =
  "global" | "switzerland" | "usa" | "europe" | "emerging" | "asia";
export type BaseCurrency = "CHF" | "EUR" | "USD" | "GBP";

export type CurrencyHedge =
  | "dont_know"
  | "none"
  | "bonds_only"
  | "reduce_fx_risk";
export type Instruments = "dont_know" | "etf_only" | "etf_plus_bonds";

export type Allocation = {
  equities?: number;
  bonds?: number;
  commodities?: number;
  cash?: number;
};

export type PlannedWithdrawal = {
  amount?: number;
  date?: string;
  probability?: WithdrawalProbability;
};

export type PortfolioRiskProfileInfo = {
  profile: {
    code: string;
    label: string;
  };
  constructionPolicy: {
    limits: Record<string, number | undefined>;
  };
};

export type PortfolioSetup = {
  objective?: PortfolioObjective;
  horizonBucket?: HorizonBucket;
  plannedWithdrawals?: PlannedWithdrawal[];
  riskUsage?: RiskUsage;
  incomeNeed?: IncomeNeed;
  risk?: PortfolioRisk;
  amount?: number;
  periodicFrequency?: "none" | "monthly" | "quarterly" | "yearly";
  periodicAmount?: number;

  yieldPreference?: YieldPreference;
  geos?: Geo[];
  baseCurrency?: BaseCurrency;

  allocation?: Allocation;
  currencyHedge?: CurrencyHedge;
  instruments?: Instruments;

  preferenceTags?: PortfolioPreferenceThemeId[];
  note?: string;
};

export type InvestorDefaults = {
  initialAmount?: number;
  periodicFrequency?: "none" | "monthly" | "quarterly" | "yearly";
  periodicAmount?: number;
  baseCurrency?: BaseCurrency;
  riskProfile?: PortfolioRiskProfileInfo | null;
};

// types/portfolio.ts

export type PortfolioHolding = {
  isin: string;
  name: string;
  weight: number; // 0..100 (percent)
  amount?: number | null;
  amountBase?: number | null;
  symbol?: string | null;
  ticker?: string | null;
  qty?: number | null;
  allocation?: number | null;
  weightPct?: number | null;
  currency?: string | null;
  assetClass?: string | null;
  categoryId?: string | null;
  classificationSource?: string | null;
  classificationConfidence?: string | null;
  productType?: string | null;
  securityType?: string | null;
  documentSection?: string | null;
  m?: {
    px?: number | null;
    ccy?: string | null;
    asOf?: string | null;
    ex?: string | null;
  } | null;
  calc?: {
    baseCcy?: string | null;
    priceCcy?: string | null;
    targetBase?: number | null;
    targetInstr?: number | null;
    qty?: number | null;
    price?: number | null;
    fxRate?: number | null;
    fxPair?: string | null;
    fxAsOf?: string | null;
    cashLeftInstr?: number | null;
  } | null;
  taxonomy?: {
    categoryId?: string | null;
    assetClass?: string | null;
    role?: string | null;
  } | null;
};

export type PortfolioExecutionHolding = {
  isin?: string | null;
  targetWeightPct?: number | null;
  realizedWeightPct?: number | null;
  weightDriftPct?: number | null;
  targetAmountBase?: number | null;
  investedAmountBase?: number | null;
  residualCashBase?: number | null;
  quantity?: number | null;
  unitPrice?: number | null;
  priceCurrency?: string | null;
};

export type PortfolioCashExecution = {
  targetWeightPct?: number | null;
  investedWeightPct?: number | null;
  residualContributionPct?: number | null;
  realizedWeightPct?: number | null;
  driftPct?: number | null;
  unallocatedResidualPct?: number | null;
};

export type PortfolioExecution = {
  version: number;
  complete: boolean;
  baseCurrency?: string | null;
  capitalBase?: number | null;
  investedAmountBase?: number | null;
  executionResidualCashBase?: number | null;
  executionResidualCashPct?: number | null;
  cashExecution?: PortfolioCashExecution | null;
  holdings: PortfolioExecutionHolding[];
};

export type PortfolioPolicyAlignmentIssue = {
  code: string;
  actualPct?: number | null;
  allowedPct?: number | null;
  expectedPct?: number | null;
  mode?: string | null;
  baseCurrency?: string | null;
  actualMismatchPct?: number | null;
  unverifiedPct?: number | null;
  holdings?: Array<{
    isin?: string | null;
    weightPct?: number | null;
    reason?: string | null;
  }>;
};

export type PortfolioPolicyAlignmentReview = {
  version: number;
  status: "aligned" | "outside_policy" | "not_assessed";
  assessmentMode: "disclosure_only";
  holdingsModified: false;
  violations: PortfolioPolicyAlignmentIssue[];
  preferenceDeviations: PortfolioPolicyAlignmentIssue[];
};

export type PortfolioSourceImportReview = {
  version: number;
  status: "completed" | "completed_with_exclusions";
  assessmentMode: "post_generation_disclosure";
  excludedHoldings: Array<{
    isin?: string | null;
    name?: string | null;
    sourceWeightPct?: number | null;
    sourceAmountBase?: number | null;
    reason:
      | "USER_REQUESTED_EXCLUSION"
      | "UNRESOLVABLE_INSTRUMENT"
      | "EXCLUDED_BY_FX_POLICY"
      | "RECOGNIZED_NOT_SELECTED";
  }>;
  addedHoldings?: Array<{
    isin?: string | null;
    name?: string | null;
    proposedWeightPct?: number | null;
    proposedAmountBase?: number | null;
  }>;
  excludedWeightPct: number;
  excludedAmountBase: number;
  capitalReallocated: boolean;
  userConsent: {
    mode: "explicit_improve_action";
    confirmed: true;
  };
};

export type PortfolioPreferenceAlignmentReview = {
  version: number;
  status: "aligned" | "deviations" | "not_assessed";
  assessmentMode: "disclosure_only" | "retry_once_then_disclosure";
  recognizedPreferences: Array<{
    tag: string;
    candidateIsins: string[];
    candidateLabels: string[];
    represented: boolean;
    representedBy: string[];
    reasonCode?:
      | "ELIGIBLE_NOT_SELECTED"
      | "NO_ELIGIBLE_CANDIDATE_AFTER_RULES"
      | null;
  }>;
  deviations: Array<{
    code: "EXPLICIT_PREFERENCE_NOT_REPRESENTED" | string;
    tag: string;
    candidateIsins: string[];
    candidateLabels: string[];
    reasonCode?:
      | "ELIGIBLE_NOT_SELECTED"
      | "NO_ELIGIBLE_CANDIDATE_AFTER_RULES"
      | string
      | null;
  }>;
};

export type PortfolioResult = {
  summary_en: string;
  strategy_en: string;
  asset_allocation: {
    equities: number;
    bonds: number;
    commodities: number;
    cash: number;
    structured_products?: number;
  };
  holdings: PortfolioHolding[];
  execution?: PortfolioExecution | null;
  policyAlignmentReview?: PortfolioPolicyAlignmentReview | null;
  sourceImportReview?: PortfolioSourceImportReview | null;
  preferenceAlignmentReview?: PortfolioPreferenceAlignmentReview | null;
  productCost?: {
    annualRatePct: number | null;
    annualAmount: number | null;
    currency: string | null;
    coveragePct: number | null;
    coveredHoldingsCount: number;
    totalHoldingsCount: number;
  } | null;
  strengths: string[];
  future_watchouts: string[];
  warnings: string[];
  error: PortfolioError | null;
};

export type PortfolioDocDTO = {
  portfolioId?: string | null;
  defaultPortfolioId?: string | null;
  portfolioInput: unknown;
  portfolioMeta?: {
    origin?: "imported" | "manual";
    importMethod?: "generic_file" | "manual_isin" | "csv" | "pdf";
    importMode?: "as_imported" | "unmatt_improved";
  } | null;
  portfolioState?: "missing" | "valid";
  portfolioDataIssue?: {
    code: "PORTFOLIO_DATA_INVALID";
    reason: string;
    message: string;
  } | null;
  portfolioResult: PortfolioResult | null;
  portfolioList?: PortfolioListItemDTO[];
  portfolioCount?: number;
  portfolioLimit?: number;
  portfolioLimitReached?: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type PortfolioListItemDTO = {
  id: string;
  isDefault?: boolean;
  portfolioInput: unknown;
  portfolioMeta?: PortfolioDocDTO["portfolioMeta"];
  portfolioState?: "missing" | "valid";
  portfolioDataIssue?: PortfolioDocDTO["portfolioDataIssue"];
  portfolioResult: PortfolioResult | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

type PortfolioError = { code: string; message: string };
