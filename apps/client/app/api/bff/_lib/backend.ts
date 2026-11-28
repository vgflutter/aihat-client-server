import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { SignJWT } from "jose";


type SearchParamsInput =
  | URLSearchParams
  | Record<string, string | number | boolean | null | undefined>;

type BackendJsonInit = Omit<RequestInit, "body" | "headers"> & {
  body?: unknown;
  headers?: HeadersInit;
  searchParams?: SearchParamsInput;
  sourceRequest?: Request;
};

type ProxyPostOptions = {
  requirePremium?: boolean;
  mapBody?: (body: unknown) => unknown;
};

export type BffAuthContext = {
  email: string;
  token: string;
  headers: Headers;
};

export async function readJsonSafe(response: Response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return { _raw: text };
  }
}

export function bffErrorResponse(error: unknown) {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "BFF error")
      : "BFF error";

  return NextResponse.json({ error: message }, { status: 500 });
}

export function unauthorizedResponse() {
  return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
}

export function premiumRequiredResponse() {
  return NextResponse.json({ error: "Premium required" }, { status: 403 });
}

export function mustEnv(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing env var ${name}`);
  return value;
}

export function e2eHeadersFromRequest(req: Request) {
  const headers = new Headers();
  const testRunId = req.headers.get("x-e2e-test-run-id")?.trim();
  if (testRunId) headers.set("X-E2E-Test-Run-Id", testRunId);
  return headers;
}

async function makeInternalJwt(payload: Record<string, unknown>) {
  const secret = new TextEncoder().encode(mustEnv("INTERNAL_JWT_SECRET"));
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuer("lazylizard-next")
    .setAudience("lazylizard-express")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(secret);
}

export async function requireBffAuth(): Promise<BffAuthContext | null> {
  const store = await cookies();
  if (!process.env.UNMATT_SESSION_TOKEN || store.get("unmatt_session")?.value !== process.env.UNMATT_SESSION_TOKEN) return null;
  const selected = store.get("unmatt_project")?.value || "personal";
  const projectId = /^[a-z0-9-]{1,60}$/.test(selected) ? selected : "personal";
  const email = `${projectId}@local.unmatt.invalid`;
  const token = await makeInternalJwt({ sub: email, email, projectId });
  const headers = new Headers({ Authorization: `Bearer ${token}` });

  return { email, token, headers };
}

export function backendUrl(path: string, searchParams?: SearchParamsInput) {
  const baseUrl = mustEnv("API_BASE_URL").replace(/\/$/, "");
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const url = new URL(`${baseUrl}${normalizedPath}`);

  if (searchParams instanceof URLSearchParams) {
    searchParams.forEach((value, key) => url.searchParams.set(key, value));
  } else if (searchParams) {
    Object.entries(searchParams).forEach(([key, value]) => {
      if (value !== null && value !== undefined) {
        url.searchParams.set(key, String(value));
      }
    });
  }

  return url;
}

export async function fetchBackendJson(
  auth: BffAuthContext,
  path: string,
  init: BackendJsonInit = {},
) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${auth.token}`);
  const testRunId = init.sourceRequest
    ?.headers.get("x-e2e-test-run-id")
    ?.trim();
  if (testRunId) headers.set("X-E2E-Test-Run-Id", testRunId);

  let body: BodyInit | undefined;
  if (init.body !== undefined) {
    headers.set("Content-Type", headers.get("Content-Type") ?? "application/json");
    body =
      typeof init.body === "string" || init.body instanceof FormData
        ? init.body
        : JSON.stringify(init.body);
  }

  const response = await fetch(backendUrl(path, init.searchParams), {
    ...init,
    headers,
    body,
    cache: init.cache ?? "no-store",
  });
  const data = await readJsonSafe(response);

  return { response, data };
}

export async function requireBffPremium(_auth: BffAuthContext) { return true; }

export function proxyBackendJsonResponse(
  result: Awaited<ReturnType<typeof fetchBackendJson>>,
) {
  return NextResponse.json(result.data, { status: result.response.status });
}

export async function proxyBackendPost(
  req: Request,
  path: string,
  options: ProxyPostOptions = {},
) {
  try {
    const auth = await requireBffAuth();
    if (!auth) return unauthorizedResponse();
    if (options.requirePremium && !(await requireBffPremium(auth))) {
      return premiumRequiredResponse();
    }

    const rawBody = await req.json().catch(() => ({}));
    const body = options.mapBody ? options.mapBody(rawBody) : rawBody;
    const result = await fetchBackendJson(auth, path, {
      method: "POST",
      body,
      sourceRequest: req,
    });

    return proxyBackendJsonResponse(result);
  } catch (error) {
    return bffErrorResponse(error);
  }
}
