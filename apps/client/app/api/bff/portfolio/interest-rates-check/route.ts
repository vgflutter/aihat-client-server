import { proxyBackendPost } from "@/app/api/bff/_lib/backend";

export async function POST(req: Request) {
  return proxyBackendPost(req, "/api/v1/portfolio/interest-rates-check", {
    requirePremium: true,
  });
}
