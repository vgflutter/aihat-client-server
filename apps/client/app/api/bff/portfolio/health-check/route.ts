import {
  bffErrorResponse,
  fetchBackendJson,
  proxyBackendJsonResponse,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export async function GET(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const url = new URL(req.url);
    const portfolioId = url.searchParams.get("portfolioId")?.trim();
    const backendPath = portfolioId
      ? `/api/v1/portfolio/health-check?portfolioId=${encodeURIComponent(portfolioId)}`
      : "/api/v1/portfolio/health-check";

    const result = await fetchBackendJson(auth, backendPath, {
      sourceRequest: req,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
