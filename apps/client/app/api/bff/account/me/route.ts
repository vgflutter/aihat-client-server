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

    const result = await fetchBackendJson(auth, "/api/v1/users/me", {
      sourceRequest: req,
    });
    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const body = await req.json().catch(() => ({}));
    const result = await fetchBackendJson(auth, "/api/v1/users/preferences", {
      method: "PATCH",
      body,
      sourceRequest: req,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
