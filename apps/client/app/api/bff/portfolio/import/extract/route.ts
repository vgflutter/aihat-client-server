import { NextResponse } from "next/server";
import {
  backendUrl,
  bffErrorResponse,
  e2eHeadersFromRequest,
  readJsonSafe,
  requireBffAuth,
  unauthorizedResponse,
} from "@/app/api/bff/_lib/backend";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json(
        { error: "Invalid multipart request." },
        { status: 400 },
      );
    }

    const headers = e2eHeadersFromRequest(req);
    headers.set("Authorization", `Bearer ${auth.token}`);

    const response = await fetch(backendUrl("/api/v1/portfolio/import/extract"), {
      method: "POST",
      headers,
      body: formData,
      cache: "no-store",
    });
    const data = await readJsonSafe(response);

    return NextResponse.json(data, { status: response.status });
  } catch (error) {
    return bffErrorResponse(error);
  }
}
