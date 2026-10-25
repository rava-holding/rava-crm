import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

// Reachable without a session: login, MCP (has its own token) and health.
const PUBLIC = /^\/(login|api\/auth\/login|api\/mcp|api\/health)(\/|$)/;

export async function proxy(request: NextRequest) {
  // Visitor reached Cloudflare over plain http: force https so the Secure session cookie works
  // (308 keeps POST bodies for MCP clients). cf-visitor is only set by Cloudflare, so direct/local requests pass.
  if (/"scheme":\s*"http"/.test(request.headers.get("cf-visitor") ?? "")) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return NextResponse.redirect(`https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }
  if (PUBLIC.test(request.nextUrl.pathname)) return NextResponse.next();
  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  return redirectTo(request, "/login");
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg).*)"],
};
