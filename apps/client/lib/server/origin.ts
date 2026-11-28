import { headers } from "next/headers";

export async function getServerOrigin(): Promise<string> {
  const requestHeaders = await headers();
  const host =
    requestHeaders.get("x-forwarded-host") ??
    requestHeaders.get("host") ??
    "localhost:3001";
  const proto = requestHeaders.get("x-forwarded-proto") ?? "http";

  return process.env.NEXTAUTH_URL || `${proto}://${host}`;
}
