import { NextResponse } from "next/server";

// Builds the absolute URL from forwarded headers so redirects stay https behind the Cloudflare tunnel.
export function redirectTo(request: Request, path: string) {
  const headers = request.headers;
  const host = headers.get("x-forwarded-host") ?? headers.get("host");
  const proto = headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(request.url).protocol.replace(":", "");
  return NextResponse.redirect(new URL(path, host ? `${proto}://${host}` : request.url), 303);
}
