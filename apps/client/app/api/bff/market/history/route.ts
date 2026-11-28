import { NextResponse } from "next/server";
import {
  bffErrorResponse,
  fetchBackendJson,
  proxyBackendJsonResponse,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

// GET /api/bff/market/history?symbol=DBXT.DE&adj=dividend&maxPoints=450
export async function GET(request: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const { searchParams } = new URL(request.url);
    const symbol = searchParams.get("symbol")?.trim();
    const isin = searchParams.get("isin")?.trim();
    const adj = searchParams.get("adj")?.trim();
    const maxPoints = searchParams.get("maxPoints")?.trim();

    if (!symbol && !isin) {
      return NextResponse.json(
        { error: "MISSING_SYMBOL_OR_ISIN" },
        { status: 400 },
      );
    }

    const result = await fetchBackendJson(auth, "/api/v1/market/history", {
      searchParams: { symbol, isin, adj, maxPoints },
      sourceRequest: request,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
