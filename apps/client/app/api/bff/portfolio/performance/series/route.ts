import { NextRequest, NextResponse } from "next/server";
import {
  bffErrorResponse,
  fetchBackendJson,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export async function GET(request: NextRequest) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const range = request.nextUrl.searchParams.get("range") ?? "YTD";
    const normalizedRange = range.trim().toUpperCase();
    const mode = request.nextUrl.searchParams.get("mode") ?? "real";
    const portfolioId = request.nextUrl.searchParams.get("portfolioId")?.trim();
    const upstreamRange =
      normalizedRange === "3A"
        ? "3Y"
        : normalizedRange === "5A"
          ? "5Y"
          : range;
    const result = await fetchBackendJson(
      auth,
      "/api/v1/portfolio/performance/series",
      {
        searchParams: {
          range: upstreamRange,
          mode,
          portfolioId: portfolioId || undefined,
        },
        sourceRequest: request,
      },
    );

    return NextResponse.json(result.data, { status: result.response.status });
  } catch (error) {
    return bffErrorResponse(error);
  }
}
