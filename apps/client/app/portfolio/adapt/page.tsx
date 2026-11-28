import Link from "next/link";
import InternalPageFrame from "@/components/InternalPageFrame";
import { PROPOSAL_CLS } from "@/lib/brand";
import { getInitialUiLocale } from "@/lib/i18n/server";
import AdaptProposalClient from "./AdaptProposalClient";
import ContributionPlanClient from "../contribution/ContributionPlanClient";

export const dynamic = "force-dynamic";

type PortfolioAdaptPageProps = {
  searchParams?: Promise<{
    portfolioId?: string | string[];
    ideaIsin?: string | string[];
    mode?: string | string[];
  }>;
};

function normalizePortfolioId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && /^[0-9a-fA-F]{24}$/.test(raw) ? raw : null;
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizeIdeaIsin(value: string | string[] | undefined) {
  const raw = firstValue(value)?.trim().toUpperCase();
  return raw && /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(raw) ? raw : null;
}

export default async function PortfolioAdaptPage({
  searchParams,
}: PortfolioAdaptPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};
  const portfolioId = normalizePortfolioId(resolvedSearchParams.portfolioId);
  const ideaIsin = normalizeIdeaIsin(resolvedSearchParams.ideaIsin);
  const mode =
    firstValue(resolvedSearchParams.mode) === "contribution"
      ? "contribution"
      : "standard";
  const locale = await getInitialUiLocale();
  const query = portfolioId
    ? `portfolioId=${encodeURIComponent(portfolioId)}`
    : "";
  const standardHref = `/portfolio/adapt${query ? `?${query}` : ""}`;
  const contributionHref = `/portfolio/adapt?${
    query ? `${query}&` : ""
  }mode=contribution`;
  const labels =
    locale === "it"
      ? {
          title: "Modifica portafoglio",
          standard: "Modifica strumenti",
          contribution: "Investi nuova liquidità",
        }
      : {
          title: "Modify portfolio",
          standard: "Modify instruments",
          contribution: "Invest new cash",
        };

  return (
    <InternalPageFrame active="portfolio" background="soft" padded={false}>
      <div className="w-full px-4 pt-4 sm:px-6 lg:px-8">
        <div className={`${PROPOSAL_CLS.cardSoft} flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between`}>
          <div className="text-sm font-extrabold text-[var(--brand-text)]">
            {labels.title}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={standardHref}
              className={
                mode === "standard"
                  ? PROPOSAL_CLS.primaryBtn
                  : PROPOSAL_CLS.outlineBtn
              }
            >
              {labels.standard}
            </Link>
            <Link
              href={contributionHref}
              className={
                mode === "contribution"
                  ? PROPOSAL_CLS.primaryBtn
                  : PROPOSAL_CLS.outlineBtn
              }
            >
              {labels.contribution}
            </Link>
          </div>
        </div>
      </div>
      {mode === "contribution" ? (
        <div className="w-full px-4 pb-6 pt-4 sm:px-6 lg:px-8">
          <ContributionPlanClient portfolioId={portfolioId} embedded />
        </div>
      ) : (
        <AdaptProposalClient
          portfolioId={portfolioId}
          prefillIsin={ideaIsin}
        />
      )}
    </InternalPageFrame>
  );
}
