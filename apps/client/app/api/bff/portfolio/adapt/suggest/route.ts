import { proxyBackendPost } from "@/app/api/bff/_lib/backend";

function withAdaptMode(body: unknown) {
  return {
    ...(body && typeof body === "object" && !Array.isArray(body) ? body : {}),
    mode: "adapt",
  };
}

export async function POST(req: Request) {
  return proxyBackendPost(req, "/api/v1/portfolio/rebalance/suggest", {
    requirePremium: true,
    mapBody: withAdaptMode,
  });
}
