import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

type ContributionPageProps = {
  searchParams?: Promise<{
    portfolioId?: string | string[];
  }>;
};

function normalizePortfolioId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && /^[0-9a-fA-F]{24}$/.test(raw) ? raw : null;
}

export default async function ContributionPage({
  searchParams,
}: ContributionPageProps) {
  const params = (await searchParams) ?? {};
  const portfolioId = normalizePortfolioId(params.portfolioId);
  const query = portfolioId
    ? `portfolioId=${encodeURIComponent(portfolioId)}&`
    : "";
  redirect(`/portfolio/adapt?${query}mode=contribution`);
}
