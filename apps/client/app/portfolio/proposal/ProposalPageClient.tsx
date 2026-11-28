"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import InternalPageFrame from "@/components/InternalPageFrame";
import BrandProgressBar from "@/components/BrandProgressBar";
import type { PerformanceDataMethod } from "@/types/performance";
import type { PortfolioDocDTO, PortfolioListItemDTO } from "@/types/portfolio";
import { PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import { useUiCopy } from "@/components/i18n/UiLocaleProvider";
import {
  buildProposalPageCacheKey,
  readProposalPageCache,
  readProposalPageMemoryCache,
  writeProposalPageCache,
} from "@/lib/portfolio/proposal-page-cache";
import type {
  PortfolioGeographicAllocationResponse,
  PortfolioLiquidityAnalysisResponse,
  PortfolioSectorAllocationResponse,
  PortfolioVolatilityResponse,
} from "@/services/portfolioService";
import ProposalClient, {
  type PortfolioHealthCheckPayload,
  type ProposalTabKey,
} from "./ProposalClient";

type AccountPayload = {
  user?: {
    profile?: string | null;
  } | null;
};

type PerformanceSummary = {
  base: string;
  investedAmount: number | null;
  currentValue: number | null;
  pnlPct: number | null;
  pnlValue: number | null;
  updatedAt: string | null;
  coverageWeight: number | null;
  holdingsCount: number;
  dataMethod?: PerformanceDataMethod | null;
};

type PeriodicPlan = {
  amount: number;
  frequency: "monthly" | "quarterly" | "yearly";
  currency: string | null;
  initialAmount: number | null;
};

type ProfileChangeNotice = {
  profileUpdatedAt: string;
  portfolioUpdatedAt: string;
};

type LoadedProposal = {
  data: PortfolioDocDTO;
  isPremium: boolean;
  initialCurrentVol: PortfolioVolatilityResponse | null;
  initialCurrentGeo: PortfolioGeographicAllocationResponse | null;
  initialCurrentLiquidity: PortfolioLiquidityAnalysisResponse | null;
  initialCurrentSector: PortfolioSectorAllocationResponse | null;
  initialCurrentInvestmentFactors: unknown;
  initialCurrentMacroExposure: unknown;
  performanceSummary: PerformanceSummary | null;
  periodicPlan: PeriodicPlan | null;
  portfolioHealthCheck: PortfolioHealthCheckPayload | null;
  proposalHoldings: Array<{
    name?: string | null;
    symbol?: string | null;
    ticker?: string | null;
    weight: number;
  }> | null;
  profileChangeNotice: ProfileChangeNotice | null;
  portfolioList: PortfolioListItemDTO[];
  portfolioLimitReached: boolean;
};

type LoadState =
  | { status: "loading" }
  | { status: "ready"; cacheKey: string; payload: LoadedProposal }
  | { status: "empty" }
  | { status: "error"; message: string };

const fallbackPortfolio: PortfolioDocDTO = {
  portfolioInput: null,
  portfolioResult: null,
};

function toRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

function normalizeCurrencyCode(value: unknown) {
  const currency = typeof value === "string" ? value.trim().toUpperCase() : "";
  return /^[A-Z]{3}$/.test(currency) ? currency : null;
}

function positiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : null;
}

function normalizePeriodicFrequency(value: unknown) {
  return value === "monthly" || value === "quarterly" || value === "yearly"
    ? value
    : null;
}

function isAfterDate(left: unknown, right: unknown) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftTime = new Date(left).getTime();
  const rightTime = new Date(right).getTime();
  return (
    Number.isFinite(leftTime) &&
    Number.isFinite(rightTime) &&
    leftTime > rightTime
  );
}

async function fetchJson<T>(path: string, init?: RequestInit) {
  const response = await fetch(path, { cache: "no-store", ...init }).catch(
    () => null,
  );
  if (!response?.ok) return null;
  return (await response.json().catch(() => null)) as T | null;
}

async function postJson<T>(path: string, body: unknown) {
  return fetchJson<T>(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

function pickProposalHoldings(data: PortfolioDocDTO) {
  const dataRecord = toRecord(data);
  const portfolioResult = toRecord(dataRecord?.portfolioResult);
  const proposalInResult = toRecord(portfolioResult?.proposal);
  const proposalInData = toRecord(dataRecord?.proposal);

  const rawProposalHoldings =
    proposalInResult?.holdings ??
    portfolioResult?.holdings_proposal ??
    portfolioResult?.holdings ??
    proposalInData?.holdings ??
    null;

  return Array.isArray(rawProposalHoldings)
    ? (rawProposalHoldings as Array<{
        name?: string | null;
        symbol?: string | null;
        ticker?: string | null;
        weight: number;
      }>)
    : null;
}

function hasProposalData(data: PortfolioDocDTO, proposalHoldings: unknown[]) {
  const portfolioResult = toRecord(data.portfolioResult);
  return (
    data.portfolioState === "valid" &&
    !!portfolioResult &&
    !portfolioResult.error &&
    proposalHoldings.length > 0
  );
}

function buildPortfolioQuery(portfolioId: string | null) {
  return portfolioId ? `?portfolioId=${encodeURIComponent(portfolioId)}` : "";
}

export default function ProposalPageClient({
  initialPortfolioId,
  initialTab,
  emptyFallback,
  emptyRedirectHref = "/portfolio",
}: {
  initialPortfolioId: string | null;
  initialTab: ProposalTabKey;
  emptyFallback?: ReactNode;
  emptyRedirectHref?: string | null;
}) {
  const router = useRouter();
  const copy = useUiCopy().portfolioProposal;
  const portfolioQuery = useMemo(
    () => buildPortfolioQuery(initialPortfolioId),
    [initialPortfolioId],
  );
  const proposalCacheKey = useMemo(
    () => buildProposalPageCacheKey(portfolioQuery),
    [portfolioQuery],
  );
  const [state, setState] = useState<LoadState>(() => {
    const cached = readProposalPageMemoryCache<LoadedProposal>(proposalCacheKey);
    return cached
      ? { status: "ready", cacheKey: proposalCacheKey, payload: cached }
      : { status: "loading" };
  });

  useEffect(() => {
    let cancelled = false;
    const cached = readProposalPageCache<LoadedProposal>(proposalCacheKey);

    async function loadProposal() {
      if (cached) {
        setState({ status: "ready", cacheKey: proposalCacheKey, payload: cached });
      } else {
        setState({ status: "loading" });
      }

      try {
        const data =
          (await fetchJson<PortfolioDocDTO>(
            `/api/bff/portfolio${portfolioQuery}`,
          )) ?? fallbackPortfolio;
        const proposalHoldings = pickProposalHoldings(data);

        if (!hasProposalData(data, proposalHoldings ?? [])) {
          if (!cancelled) {
            setState({ status: "empty" });
            if (emptyRedirectHref) {
              router.replace(emptyRedirectHref);
            }
          }
          return;
        }

        const selectedPortfolioBody =
          typeof data.portfolioId === "string" && data.portfolioId
            ? { portfolioId: data.portfolioId }
            : {};

        const [
          accountData,
          riskData,
          walletData,
          currentVol,
          currentGeo,
          currentLiquidity,
          currentSector,
          currentInvestmentFactors,
          currentMacroExposure,
          portfolioHealthCheck,
        ] = await Promise.all([
          fetchJson<AccountPayload>("/api/bff/account/me"),
          fetchJson<Record<string, unknown>>("/api/bff/investor/risk-profile"),
          fetchJson<Record<string, unknown>>(
            `/api/bff/portfolio/performance${portfolioQuery}`,
          ),
          postJson<PortfolioVolatilityResponse>("/api/bff/portfolio/volatility", {
            ...selectedPortfolioBody,
            periodLength: 252,
            annualizationDays: 252,
          }),
          postJson<PortfolioGeographicAllocationResponse>(
            "/api/bff/portfolio/geographic-allocation",
            selectedPortfolioBody,
          ),
          postJson<PortfolioLiquidityAnalysisResponse>(
            "/api/bff/portfolio/liquidity-analysis",
            selectedPortfolioBody,
          ),
          postJson<PortfolioSectorAllocationResponse>(
            "/api/bff/portfolio/sector-allocation",
            selectedPortfolioBody,
          ),
          postJson<unknown>(
            "/api/bff/portfolio/investment-factors",
            selectedPortfolioBody,
          ),
          postJson<unknown>(
            "/api/bff/portfolio/macroeconomic-exposure",
            selectedPortfolioBody,
          ),
          fetchJson<PortfolioHealthCheckPayload>(
            `/api/bff/portfolio/health-check${portfolioQuery}`,
          ),
        ]);

        if (cancelled) return;

        const profileInput = toRecord(riskData?.profileInput);
        const profileUpdatedAt =
          typeof riskData?.updatedAt === "string" ? riskData.updatedAt : null;
        const portfolioUpdatedAt =
          typeof data.updatedAt === "string" ? data.updatedAt : null;
        const profileChangeNotice: ProfileChangeNotice | null =
          profileUpdatedAt &&
          portfolioUpdatedAt &&
          isAfterDate(profileUpdatedAt, portfolioUpdatedAt)
            ? { profileUpdatedAt, portfolioUpdatedAt }
            : null;

        const isPremium =
          String(accountData?.user?.profile ?? "free").toLowerCase() ===
          "premium";

        const wallet = toRecord(walletData?.wallet);
        const investedAmount =
          typeof wallet?.thenBase === "number" ? wallet.thenBase : null;
        const currentValue =
          typeof wallet?.nowBase === "number" ? wallet.nowBase : null;
        const pnlPct =
          typeof wallet?.retPctBase === "number" ? wallet.retPctBase : null;
        const pnlValue =
          typeof investedAmount === "number" &&
          typeof currentValue === "number"
            ? currentValue - investedAmount
            : null;
        const walletBase = normalizeCurrencyCode(walletData?.base);
        const portfolioInput = toRecord(data.portfolioInput);
        const periodicFrequency =
          normalizePeriodicFrequency(portfolioInput?.periodicFrequency) ??
          normalizePeriodicFrequency(profileInput?.periodicFrequency);
        const periodicAmount =
          positiveNumber(portfolioInput?.periodicAmount) ??
          positiveNumber(profileInput?.periodicAmount);
        const periodicCurrency =
          normalizeCurrencyCode(portfolioInput?.baseCurrency) ??
          normalizeCurrencyCode(profileInput?.baseCurrency) ??
          walletBase;
        const periodicInitialAmount =
          positiveNumber(portfolioInput?.amount) ??
          positiveNumber(portfolioInput?.initialAmount) ??
          investedAmount ??
          positiveNumber(profileInput?.initialAmount);
        const periodicPlan: PeriodicPlan | null =
          periodicFrequency && periodicAmount
            ? {
                amount: periodicAmount,
                frequency: periodicFrequency,
                currency: periodicCurrency,
                initialAmount: periodicInitialAmount,
              }
            : null;
        const portfolioResult = toRecord(data.portfolioResult);
        const performanceSummary: PerformanceSummary | null =
          wallet && walletBase
            ? {
                base: walletBase,
                investedAmount,
                currentValue,
                pnlPct,
                pnlValue,
                updatedAt:
                  typeof walletData?.updatedAt === "string"
                    ? walletData.updatedAt
                    : typeof walletData?.asOf === "string"
                      ? walletData.asOf
                      : null,
                coverageWeight:
                  typeof wallet.coverageWeight === "number"
                    ? wallet.coverageWeight
                    : null,
                holdingsCount: Array.isArray(portfolioResult?.holdings)
                  ? portfolioResult.holdings.length
                  : 0,
                dataMethod:
                  walletData?.dataMethod &&
                  typeof walletData.dataMethod === "object"
                    ? (walletData.dataMethod as PerformanceDataMethod)
                    : null,
              }
            : null;

        const payload: LoadedProposal = {
          data,
          isPremium,
          initialCurrentVol: currentVol,
          initialCurrentGeo: currentGeo,
          initialCurrentLiquidity: currentLiquidity,
          initialCurrentSector: currentSector,
          initialCurrentInvestmentFactors: currentInvestmentFactors,
          initialCurrentMacroExposure: currentMacroExposure,
          portfolioHealthCheck,
          performanceSummary,
          periodicPlan,
          proposalHoldings,
          profileChangeNotice,
          portfolioList: Array.isArray(data.portfolioList)
            ? data.portfolioList
            : [],
          portfolioLimitReached: data.portfolioLimitReached === true,
        };

        writeProposalPageCache(proposalCacheKey, payload);
        setState({
          status: "ready",
          cacheKey: proposalCacheKey,
          payload,
        });
      } catch (error) {
        if (!cancelled) {
          setState({
            status: "error",
            message:
              error instanceof Error
                ? error.message
                : "Portfolio data unavailable.",
          });
        }
      }
    }

    void loadProposal();

    return () => {
      cancelled = true;
    };
  }, [emptyRedirectHref, portfolioQuery, proposalCacheKey, router]);

  if (state.status === "ready" && state.cacheKey === proposalCacheKey) {
    return <ProposalClient {...state.payload} initialTab={initialTab} />;
  }

  if (state.status === "empty" && emptyFallback) {
    return <InternalPageFrame active="portfolio">{emptyFallback}</InternalPageFrame>;
  }

  return (
    <InternalPageFrame
      active="portfolio"
      portfolioLocked={false}
      padded={false}
      headerTitle={copy.header.title}
      headerSubtitle={copy.header.subtitle}
    >
      <section className={`${PROPOSAL_CLS.card} mx-auto max-w-3xl p-6 sm:p-8`}>
        <p className="text-sm font-medium text-[var(--brand-text-muted)]">
          {copy.header.title}
        </p>
        <h1 className="mt-2 text-2xl font-extrabold tracking-tight text-[var(--brand-text)]">
          {state.status === "error"
            ? copy.header.unavailableTitle
            : copy.header.title}
        </h1>
        <p className={`mt-3 ${UI_CLS.contentTextLarge}`}>
          {state.status === "error"
            ? state.message
            : state.status === "empty"
              ? copy.header.unavailableBody
              : copy.drawer.loading}
        </p>
        {state.status === "loading" ? (
          <BrandProgressBar
            className="mt-6 max-w-sm"
            label={copy.drawer.loading}
            size="sm"
          />
        ) : (
          <div className="mt-6">
            <Link href="/portfolio" className={PROPOSAL_CLS.outlineBtn}>
              {copy.header.backToPortfolio}
            </Link>
          </div>
        )}
      </section>
    </InternalPageFrame>
  );
}
