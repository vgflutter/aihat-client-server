import InternalPageFrame from "@/components/InternalPageFrame";
import AnalysisClient from "./AnalysisClient";
import PrintReportButton from "@/components/PrintReportButton";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { PROPOSAL_CLS } from "@/lib/brand";
import { getInitialUiLocale } from "@/lib/i18n/server";
import { getUiCopy } from "@/lib/i18n/ui-copy";
import { getServerOrigin } from "@/lib/server/origin";
import type { PortfolioDocDTO } from "@/types/portfolio";

export const dynamic = "force-dynamic";

type AccountPayload = {
  user?: {
    profile?: string | null;
  } | null;
};

function toRecord(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
}

type AnalysisPageProps = {
  searchParams?: Promise<{
    portfolioId?: string | string[];
  }>;
};

function normalizePortfolioId(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return typeof raw === "string" && /^[0-9a-fA-F]{24}$/.test(raw) ? raw : null;
}

export default async function AnalysisPage({ searchParams }: AnalysisPageProps) {
  const origin = await getServerOrigin();
  const resolvedSearchParams = (await searchParams) ?? {};
  const portfolioId = normalizePortfolioId(resolvedSearchParams.portfolioId);
  const portfolioQuery = portfolioId
    ? `?portfolioId=${encodeURIComponent(portfolioId)}`
    : "";
  const proposalHref = portfolioId
    ? `/portfolio/proposal${portfolioQuery}`
    : "/portfolio/proposal";
  const locale = await getInitialUiLocale();
  const analysisCopy = getUiCopy(locale).portfolioAnalysis;

  const ck = await cookies();
  const cookieHeader = ck
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  const fallback: PortfolioDocDTO = {
    portfolioInput: null,
    portfolioResult: null,
  };

  const [portfolioRes, accountRes] = await Promise.all([
    fetch(`${origin}/api/bff/portfolio${portfolioQuery}`, {
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: "no-store",
    }),
    fetch(`${origin}/api/bff/account/me`, {
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: "no-store",
    }),
  ]);

  const data: PortfolioDocDTO = portfolioRes.ok
    ? await portfolioRes.json().catch(() => fallback)
    : fallback;

  const accountData: AccountPayload = accountRes.ok
    ? await accountRes.json().catch(() => ({}))
    : {};

  const resultRecord = toRecord(toRecord(data)?.portfolioResult);
  const holdings = Array.isArray(resultRecord?.holdings)
    ? resultRecord.holdings
    : [];

  if (!holdings.length) {
    redirect("/portfolio");
  }

  const isPremium =
    String(accountData?.user?.profile ?? "free").toLowerCase() === "premium";

  return (
    <InternalPageFrame
      active="portfolio"
      background="soft"
      padded={false}
      headerTitle={analysisCopy.title}
      headerSubtitle={analysisCopy.subtitle}
      headerActions={
        <>
          <Link href={proposalHref} className={PROPOSAL_CLS.outlineBtn}>
            ← {analysisCopy.backToProposalShort}
          </Link>
          {isPremium ? (
            <PrintReportButton
              label={locale === "it" ? "Stampa" : "Print"}
              reportName="portfolio-diagnosis"
            />
          ) : null}
        </>
      }
    >
      <AnalysisClient isPremium={isPremium} portfolioId={data.portfolioId ?? portfolioId} />
    </InternalPageFrame>
  );
}
