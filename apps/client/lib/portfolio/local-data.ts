import { CONTEXT_RECOVERY_STORAGE_PREFIX } from "@/lib/portfolio/context-recovery";
import { clearPortfolioImportContext } from "@/lib/portfolio/import-context";
import { clearProposalPageCache } from "@/lib/portfolio/proposal-page-cache";

export const PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY =
  "portfolio-import-review-v2";
export const PORTFOLIO_CHAT_STORAGE_PREFIX = "portfolio-chat:";

function bestEffort(action: () => void) {
  try {
    action();
  } catch {
    // Local cleanup must never block logout.
  }
}

export function clearPortfolioLocalData() {
  bestEffort(() => clearProposalPageCache());

  if (typeof window === "undefined") return;

  bestEffort(() => {
    window.sessionStorage.removeItem(PORTFOLIO_IMPORT_REVIEW_STORAGE_KEY);
  });
  bestEffort(() => clearPortfolioImportContext());
  bestEffort(() => {
    const storage = window.sessionStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(CONTEXT_RECOVERY_STORAGE_PREFIX)) storage.removeItem(key);
    }
  });
  bestEffort(() => {
    const storage = window.localStorage;
    for (let index = storage.length - 1; index >= 0; index -= 1) {
      const key = storage.key(index);
      if (key?.startsWith(PORTFOLIO_CHAT_STORAGE_PREFIX)) {
        storage.removeItem(key);
      }
    }
  });
}
