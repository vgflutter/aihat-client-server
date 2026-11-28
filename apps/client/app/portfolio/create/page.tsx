import { loadAvatarDraft, onboardingEnabled } from '@/lib/onboarding/server';
import type {
  BaseCurrency,
  InvestorDefaults,
  PortfolioRiskProfileInfo,
} from "../../../types/portfolio";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import InternalPageFrame from "@/components/InternalPageFrame";
import { getInitialUiLocale } from "@/lib/i18n/server";
import { getServerOrigin } from "@/lib/server/origin";
import {
  getPortfolioCount,
  getPortfolioLimit,
  isPortfolioLimitReached,
} from "@/lib/portfolio/limits";
import PortfolioLimitReachedNotice from "../PortfolioLimitReachedNotice";
import OnboardingClient from "./OnboardingClient";

export const dynamic = "force-dynamic";

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeBaseCurrency(value: unknown): BaseCurrency | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim().toUpperCase();
  if (
    normalized === "CHF" ||
    normalized === "EUR" ||
    normalized === "USD" ||
    normalized === "GBP"
  ) {
    return normalized;
  }
  return undefined;
}

function baseCurrencyFromRiskAnswers(
  answers: unknown,
): BaseCurrency | undefined {
  if (!isRecord(answers)) return undefined;
  const answer = answers.financialBaseCurrency;
  if (typeof answer === "string") return normalizeBaseCurrency(answer);
  if (!isRecord(answer)) return undefined;
  return normalizeBaseCurrency(answer.answerId);
}

function riskProfileInfoFromResult(
  result: unknown,
): PortfolioRiskProfileInfo | null {
  if (!isRecord(result)) return null;
  if (!isRecord(result.profile) || !isRecord(result.constructionPolicy))
    return null;
  if (
    typeof result.profile.code !== "string" ||
    typeof result.profile.label !== "string"
  )
    return null;
  const limits = isRecord(result.constructionPolicy.limits)
    ? Object.entries(result.constructionPolicy.limits).reduce<
        Record<string, number | undefined>
      >((acc, [key, value]) => {
        if (typeof value === "number") acc[key] = value;
        return acc;
      }, {})
    : {};

  return {
    profile: { code: result.profile.code, label: result.profile.label },
    constructionPolicy: { limits },
  };
}

export default async function PortfolioCreatePage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string; onboardingSession?: string; onboardingStatus?: string }>;
}) {
  const params = await searchParams;
  const forceNewPortfolio = params?.mode === "new";
  const origin = await getServerOrigin();

  const cookieStore = await cookies();
  const cookieHeader = cookieStore
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  const res = await fetch(`${origin}/api/bff/portfolio`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: "no-store",
  });
  const riskRes = await fetch(`${origin}/api/bff/investor/risk-profile`, {
    headers: cookieHeader ? { cookie: cookieHeader } : {},
    cache: "no-store",
  });

  const data = res.ok ? await res.json().catch(() => null) : null;
  const riskData = riskRes.ok ? await riskRes.json().catch(() => null) : null;
  const locale = await getInitialUiLocale();
  const portfolioCount = getPortfolioCount(data?.portfolioCount);
  const portfolioLimit = getPortfolioLimit(data?.portfolioLimit);
  const portfolioLimitReached =
    data?.portfolioLimitReached === true ||
    isPortfolioLimitReached(portfolioCount, portfolioLimit);

  if (data?.portfolioState === "valid" && !forceNewPortfolio) {
    redirect("/portfolio/proposal");
  }

  if (portfolioLimitReached) {
    return (
      <InternalPageFrame active="portfolio">
        <PortfolioLimitReachedNotice
          count={portfolioCount}
          limit={portfolioLimit}
          premiumRequired={data?.premiumRequired === true}
          locale={locale}
        />
      </InternalPageFrame>
    );
  }

  const investorDefaults: InvestorDefaults = {
    initialAmount: data?.investorDefaults?.profileInput?.initialAmount,
    baseCurrency:
      baseCurrencyFromRiskAnswers(riskData?.answers) ??
      normalizeBaseCurrency(
        data?.investorDefaults?.profileInput?.baseCurrency,
      ) ??
      "CHF",
    riskProfile:
      riskProfileInfoFromResult(riskData?.result) ??
      riskProfileInfoFromResult(data?.investorDefaults?.result),
  };

  const avatar = await loadAvatarDraft(params?.onboardingSession, params?.onboardingStatus);
  return (
    <OnboardingClient
      avatarEnabled={onboardingEnabled()}
      avatarDraft={avatar.draft}
      avatarError={avatar.error}
      avatarAbandoned={avatar.abandoned}
      investorDefaults={investorDefaults}
      hasSavedRiskProfile={Boolean(
        riskData?.result ?? data?.investorDefaults?.result,
      )}
      initialRiskAnswers={
        riskData?.answers ??
        riskData?.profileInput ??
        data?.investorDefaults?.answers ??
        null
      }
      initialProfileInput={
        riskData?.profileInput ?? data?.investorDefaults?.profileInput ?? null
      }
    />
  );
}
