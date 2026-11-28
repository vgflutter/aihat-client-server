import {
  bffErrorResponse, fetchBackendJson, proxyBackendJsonResponse,
  requireBffAuth, unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export async function GET(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();
    const portfolioId = new URL(req.url).searchParams.get("portfolioId");
    return proxyBackendJsonResponse(await fetchBackendJson(auth, "/api/v1/portfolio/context", {
      searchParams: { portfolioId }, sourceRequest: req,
    }));
  } catch (error) { return bffErrorResponse(error); }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();
    return proxyBackendJsonResponse(await fetchBackendJson(auth, "/api/v1/portfolio/context", {
      method: "PATCH", body: await req.json().catch(() => ({})), sourceRequest: req,
    }));
  } catch (error) { return bffErrorResponse(error); }
}
