import InternalPageFrame from "@/components/InternalPageFrame";
import ImportPortfolioReviewClient from "./ImportPortfolioReviewClient";

export const dynamic = "force-dynamic";

export default function PortfolioImportReviewPage() {
  return (
    <InternalPageFrame active="portfolio">
      <ImportPortfolioReviewClient />
    </InternalPageFrame>
  );
}
