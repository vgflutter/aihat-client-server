import InternalPageFrame from "@/components/InternalPageFrame";
import { PROPOSAL_CLS, UI_CLS } from "@/lib/brand";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import PortfolioImportMethodSwitcher from "./PortfolioImportMethodSwitcher";
import { getInitialUiLocale } from "@/lib/i18n/server";
import { getUiCopy } from "@/lib/i18n/ui-copy";
import { getServerOrigin } from "@/lib/server/origin";
import {
  getPortfolioCount,
  getPortfolioLimit,
  isPortfolioLimitReached,
} from "@/lib/portfolio/limits";
import PortfolioLimitReachedNotice from "../PortfolioLimitReachedNotice";

export const dynamic = "force-dynamic";

export default async function PortfolioImportPage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string }>;
}) {
  const params = await searchParams;
  const forceNewPortfolio = params?.mode === "new";
  const locale = await getInitialUiLocale();
  const copy = getUiCopy(locale).portfolioImport.page;
  const origin = await getServerOrigin();

  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  const portfolioRes = await fetch(`${origin}/api/bff/portfolio`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: "no-store",
  });

  const portfolioData = portfolioRes.ok
    ? await portfolioRes.json().catch(() => null)
    : null;
  const portfolioCount = getPortfolioCount(portfolioData?.portfolioCount);
  const portfolioLimit = getPortfolioLimit(portfolioData?.portfolioLimit);
  const portfolioLimitReached =
    portfolioData?.portfolioLimitReached === true ||
    isPortfolioLimitReached(portfolioCount, portfolioLimit);

  if (portfolioData?.portfolioState === "valid" && !forceNewPortfolio) {
    redirect("/portfolio/proposal");
  }

  if (portfolioLimitReached) {
    return (
      <InternalPageFrame active="portfolio">
        <PortfolioLimitReachedNotice
          count={portfolioCount}
          limit={portfolioLimit}
          premiumRequired={portfolioData?.premiumRequired === true}
          locale={locale}
        />
      </InternalPageFrame>
    );
  }

  const initialBaseCurrency =
    typeof portfolioData?.investorDefaults?.profileInput?.baseCurrency ===
    "string"
      ? portfolioData.investorDefaults.profileInput.baseCurrency
      : null;

  return (
    <InternalPageFrame active="portfolio">
      <section className={`${PROPOSAL_CLS.card} p-6 sm:p-8`}>
        <div className="max-w-3xl">
          <p className="text-sm font-medium text-[var(--brand-text-muted)]">
            {copy.eyebrow}
          </p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-[var(--brand-text)] sm:text-4xl">
            {copy.title}
          </h1>
          <p className={`mt-3 ${UI_CLS.contentTextLarge}`}>
            {copy.intro}
          </p>
        </div>

        <PortfolioImportMethodSwitcher
          initialBaseCurrency={initialBaseCurrency}
        />
      </section>
    </InternalPageFrame>
  );
}
