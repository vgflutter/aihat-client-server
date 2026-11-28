import { loadAvatarDraft, onboardingEnabled } from '@/lib/onboarding/server';
import { safePortfolioReturnTo } from "@/lib/portfolio/context-recovery";
import InternalPageFrame from "@/components/InternalPageFrame";
import InvestorClient from "./InvestorClient";
import { cookies } from "next/headers";
import { getServerOrigin } from "@/lib/server/origin";

export const dynamic = "force-dynamic";

export default async function InvestorPage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string; onboardingSession?: string; onboardingStatus?: string; returnTo?: string }>;
}) {
  const origin = await getServerOrigin();

  // ✅ costruisci cookie header (cookies().toString NON esiste)
  const cookieHeader = (await cookies())
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");

  const res = await fetch(`${origin}/api/bff/investor/risk-profile`, {
    headers: { cookie: cookieHeader }, // ✅ fondamentale
    cache: "no-store",
  });

  const data = res.ok ? await res.json() : null;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const startInEditMode = resolvedSearchParams?.mode === "edit";
  const avatar = await loadAvatarDraft(resolvedSearchParams?.onboardingSession, resolvedSearchParams?.onboardingStatus);

  return (
    <InternalPageFrame active="investor" padded={false}>
      <InvestorClient
        avatarEnabled={onboardingEnabled()}
        avatarAnswers={avatar.draft?.riskAnswers}
        avatarError={avatar.error}
        avatarAbandoned={avatar.abandoned}
        initialAnswers={data?.answers ?? null}
        initialScores={data?.scores ?? null}
        initialResult={data?.result ?? null}
        initialProfileReady={data?.aiReallocationProfileReady === true}
        startInEditMode={startInEditMode}
        returnTo={safePortfolioReturnTo(resolvedSearchParams.returnTo)}
      />
    </InternalPageFrame>
  );
}
