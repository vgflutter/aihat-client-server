import { NextResponse } from "next/server";
import {
  bffErrorResponse,
  fetchBackendJson,
  proxyBackendJsonResponse,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

// GET /api/bff/market/profile?symbol=DBXT.DE
export async function GET(request: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get("symbol")?.trim();
    const isin = searchParams.get("isin")?.trim();

    if (!symbol && !isin) {
      return NextResponse.json(
        { error: "MISSING_SYMBOL_OR_ISIN" },
        { status: 400 },
      );
    }

    const result = await fetchBackendJson(auth, "/api/v1/market/profile", {
      searchParams: { symbol, isin },
      sourceRequest: request,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
