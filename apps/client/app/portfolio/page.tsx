import PortfolioEntryClient from "@/app/portfolio/PortfolioEntryClient";
import ProposalPageClient from "@/app/portfolio/proposal/ProposalPageClient";

export const dynamic = "force-dynamic";

export default function PortfolioPage() {
  return (
    <ProposalPageClient
      initialPortfolioId={null}
      initialTab="composition"
      emptyFallback={<PortfolioEntryClient />}
      emptyRedirectHref={null}
    />
  );
}
