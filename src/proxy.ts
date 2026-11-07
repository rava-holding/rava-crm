import { NextRequest, NextResponse } from "next/server";
import { CLIENT_COOKIE, SESSION_COOKIE, verifyClientSession, verifySession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

// OAuth discovery/registration paths that MCP clients probe before connecting.
const OAUTH_PROBE = /^\/(\.well-known\/(oauth-[a-z-]+|openid-configuration)|register|authorize|token)(\/|$)/;
const CLIENT_PUBLIC = /^\/(client\/login|api\/client\/(login|verify))(\/|$)/;

// Reachable without a session: login, MCP and upload links (have their own tokens) and health.
const PUBLIC = /^\/(login|api\/auth\/(login|forgot|reset)|api\/mcp|api\/upload|api\/health|api\/font)(\/|$)/;

export async function proxy(request: NextRequest) {
  // Visitor reached Cloudflare over plain http: force https so the Secure session cookie works
  // (308 keeps POST bodies for MCP clients). cf-visitor is only set by Cloudflare, so direct/local requests pass.
  if (/"scheme":\s*"http"/.test(request.headers.get("cf-visitor") ?? "")) {
    const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
    return NextResponse.redirect(`https://${host}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
  }
  // No OAuth here: answer 404 on OAuth discovery/registration paths so Claude.ai and ChatGPT
  // connect to the secret MCP URL without sign-in instead of trying (and failing) OAuth.
  if (OAUTH_PROBE.test(request.nextUrl.pathname)) return new NextResponse("Not found", { status: 404 });
  const path = request.nextUrl.pathname;
  // Client portal: its own cookie and rules. The admin session never opens it and the client session never opens the admin app.
  if (path === "/client" || path.startsWith("/client/") || path.startsWith("/api/client/")) {
    if (CLIENT_PUBLIC.test(path)) return NextResponse.next();
    if (await verifyClientSession(request.cookies.get(CLIENT_COOKIE)?.value)) return NextResponse.next();
    if (path.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
    return redirectTo(request, "/client/login");
  }
  if (PUBLIC.test(path)) return NextResponse.next();
  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  return redirectTo(request, "/login");
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon|icon.svg|apple-touch-icon.png|manifest.webmanifest|brand/).*)"],
};
