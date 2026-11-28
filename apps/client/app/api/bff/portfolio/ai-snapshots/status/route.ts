import {
  bffErrorResponse,
  fetchBackendJson,
  premiumRequiredResponse,
  proxyBackendJsonResponse,
  requireBffAuth,
  requireBffPremium,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export async function GET(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();
    if (!(await requireBffPremium(auth))) return premiumRequiredResponse();

    const url = new URL(req.url);
    const portfolioId = url.searchParams.get("portfolioId")?.trim();
    const backendPath = portfolioId
      ? `/api/v1/portfolio/ai-snapshots/status?portfolioId=${encodeURIComponent(portfolioId)}`
      : "/api/v1/portfolio/ai-snapshots/status";

    const result = await fetchBackendJson(
      auth,
      backendPath,
      { sourceRequest: req },
    );

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
