import {
  bffErrorResponse,
  fetchBackendJson,
  proxyBackendJsonResponse,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export async function GET(request: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const { searchParams } = new URL(request.url);
    const result = await fetchBackendJson(
      auth,
      "/api/v1/portfolio/performance/snapshot",
      {
        searchParams: {
          start: searchParams.get("start"),
          end: searchParams.get("end"),
          portfolioId: searchParams.get("portfolioId")?.trim() || undefined,
        },
        sourceRequest: request,
      },
    );

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
