import { NextResponse } from "next/server";
import {
  bffErrorResponse,
  fetchBackendJson,
  proxyBackendJsonResponse,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";
import { getPortfolioValidity } from "@/lib/portfolio/validity";

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function normalizePortfolioDoc(raw: unknown) {
  const record = asRecord(raw);
  const id =
    typeof record?.id === "string"
      ? record.id
      : typeof record?.portfolioId === "string"
        ? record.portfolioId
        : null;
  const portfolioInput = record?.portfolioInput ?? null;
  const portfolioResult = record?.result ?? record?.portfolioResult ?? null;
  const portfolioValidity = getPortfolioValidity({
    portfolioInput,
    portfolioResult,
  });
  const hasValidPortfolio = portfolioValidity.state === "valid";

  return {
    portfolioId: id,
    id: id ?? undefined,
    isDefault: record?.isDefault === true,
    portfolioInput: hasValidPortfolio ? portfolioInput : null,
    portfolioMeta: hasValidPortfolio ? record?.portfolioMeta ?? null : null,
    portfolioResult: hasValidPortfolio ? portfolioResult : null,
    portfolioState: hasValidPortfolio ? "valid" : "missing",
    portfolioDataIssue:
      portfolioValidity.state === "invalid" ? portfolioValidity : null,
    updatedAt: record?.updatedAt ?? null,
    createdAt: record?.createdAt ?? null,
  };
}

// GET /api/bff/portfolio  -> chiama GET /api/v1/portfolio
export async function GET(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const url = new URL(req.url);
    const portfolioId = url.searchParams.get("portfolioId")?.trim();
    const backendPath = portfolioId
      ? `/api/v1/portfolio?portfolioId=${encodeURIComponent(portfolioId)}`
      : "/api/v1/portfolio";

    const { response, data: raw } = await fetchBackendJson(
      auth,
      backendPath,
      { sourceRequest: req },
    );
    const rawRecord = asRecord(raw);
    const normalized = normalizePortfolioDoc(raw);
    const portfolioList = Array.isArray(rawRecord?.portfolios)
      ? rawRecord.portfolios
          .map((item) => normalizePortfolioDoc(item))
          .filter((item) => typeof item.id === "string")
      : [];
    const hasValidPortfolio = normalized.portfolioState === "valid";

    // Normalizzo i nomi per il frontend (PortfolioPage/Client)
    return NextResponse.json(
      {
        investorDefaults: rawRecord?.investorDefaults ?? {}, // se il backend non li manda, rimane {}
        ...normalized,
        portfolioList,
        defaultPortfolioId:
          typeof rawRecord?.defaultPortfolioId === "string"
            ? rawRecord.defaultPortfolioId
            : null,
        portfolioCount:
          typeof rawRecord?.portfolioCount === "number"
            ? rawRecord.portfolioCount
            : hasValidPortfolio
              ? 1
              : 0,
        portfolioLimit:
          typeof rawRecord?.portfolioLimit === "number"
            ? rawRecord.portfolioLimit
            : 2,
        portfolioLimitReached: rawRecord?.portfolioLimitReached === true,
        premiumRequired: rawRecord?.premiumRequired === true,
        updatedAt: rawRecord?.updatedAt ?? null,
        createdAt: rawRecord?.createdAt ?? null,
      },
      { status: response.status }
    );
  } catch (error) {
    return bffErrorResponse(error);
  }
}

// POST /api/bff/portfolio -> chiama POST /api/v1/portfolio (salvataggio)
export async function POST(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const body = await req.json().catch(() => ({}));

    const result = await fetchBackendJson(auth, "/api/v1/portfolio", {
      method: "POST",
      body,
      sourceRequest: req,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const url = new URL(req.url);
    const portfolioId = url.searchParams.get("portfolioId")?.trim();
    const backendPath = portfolioId
      ? `/api/v1/portfolio?portfolioId=${encodeURIComponent(portfolioId)}`
      : "/api/v1/portfolio";

    const result = await fetchBackendJson(auth, backendPath, {
      method: "DELETE",
      sourceRequest: req,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
