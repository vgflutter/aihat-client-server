import { proxyBackendPost } from "@/app/api/bff/_lib/backend";

export async function POST(req: Request) {
  return proxyBackendPost(
    req,
    "/api/v1/portfolio/rebalance/constrained-alternative",
    {
      requirePremium: true,
    },
  );
}
