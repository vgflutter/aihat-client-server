import ProposalPageClient from "./ProposalPageClient";
import type { ProposalTabKey } from "./ProposalClient";

export const dynamic = "force-dynamic";

type ProposalPageProps = {
  searchParams?: Promise<{
    portfolioId?: string | string[];
    tab?: string | string[];
  }>;
};

function firstParam(value?: string | string[]) {
  return Array.isArray(value) ? value[0] : value;
}

function normalizePortfolioId(value?: string) {
  return typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value)
    ? value
    : null;
}

function normalizeTab(value?: string): ProposalTabKey {
  return value === "performance" ||
    value === "composition" ||
    value === "instruments" ||
    value === "analysis"
    ? value
    : "composition";
}

export default async function ProposalPage({ searchParams }: ProposalPageProps) {
  const resolvedSearchParams = (await searchParams) ?? {};

  return (
    <ProposalPageClient
      initialPortfolioId={normalizePortfolioId(
        firstParam(resolvedSearchParams.portfolioId),
      )}
      initialTab={normalizeTab(firstParam(resolvedSearchParams.tab))}
    />
  );
}
