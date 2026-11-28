import InternalPageFrame from "@/components/InternalPageFrame";
import RebalanceClient from "./RebalanceClient";
import Link from "next/link";
import { getInitialUiLocale } from "@/lib/i18n/server";
import { getUiCopy } from "@/lib/i18n/ui-copy";
import { PROPOSAL_CLS } from "@/lib/brand";
import PrintReportButton from "@/components/PrintReportButton";

export const dynamic = "force-dynamic";

type PortfolioRebalancePageProps = {
  searchParams?: Promise<{
    portfolioId?: string | string[];
    recentConfirmed?: string | string[];
  }>;
};

function normalizePortfolioId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && /^[0-9a-fA-F]{24}$/.test(raw) ? raw : null;
}

export default async function PortfolioRebalancePage({
  searchParams,
}: PortfolioRebalancePageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const portfolioId = normalizePortfolioId(resolvedSearchParams.portfolioId);
  const recentConfirmedValue = Array.isArray(
    resolvedSearchParams.recentConfirmed,
  )
    ? resolvedSearchParams.recentConfirmed[0]
    : resolvedSearchParams.recentConfirmed;
  const recentConfirmed = recentConfirmedValue === "1";
  const locale = await getInitialUiLocale();
  const rebalanceCopy = getUiCopy(locale).portfolioRebalance;
  const copy = rebalanceCopy.page;
  const portfolioQuery = portfolioId
    ? `?portfolioId=${encodeURIComponent(portfolioId)}`
    : "";
  const proposalHref = portfolioId
    ? `/portfolio/proposal${portfolioQuery}`
    : "/portfolio/proposal";

  return (
    <InternalPageFrame
      active="portfolio"
      background="soft"
      padded={false}
      headerTitle={copy.title}
      headerSubtitle={copy.intro}
      headerActions={
        <>
          <Link href={proposalHref} className={PROPOSAL_CLS.outlineBtn}>
            ← {rebalanceCopy.loader.backToProposal}
          </Link>
          <PrintReportButton
            label={locale === "it" ? "Stampa" : "Print"}
            reportName="portfolio-rebalancing"
          />
        </>
      }
    >
      <RebalanceClient
        portfolioId={portfolioId}
        recentConfirmed={recentConfirmed}
      />
    </InternalPageFrame>
  );
}
