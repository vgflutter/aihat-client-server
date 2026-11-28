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

    const result = await fetchBackendJson(auth, "/api/v1/universe/catalog", {
      sourceRequest: req,
    });
    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
