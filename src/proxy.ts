import { randomBytes } from "node:crypto";
import { FORM_COOKIE, validNonce } from "@/lib/auth-form";
import { NextRequest, NextResponse } from "next/server";
import { CLIENT_COOKIE, SESSION_COOKIE, verifyClientSession, verifySession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

const OAUTH_PROBE = /^\/(\.well-known\/(oauth-[a-z-]+|openid-configuration)|register|authorize|token)(\/|$)/;
const CLIENT_PUBLIC = /^\/(client\/login|api\/client\/(login|verify))(\/|$)/;
const PUBLIC = /^\/(login|api\/auth\/(login|forgot|reset)|api\/mcp|api\/upload|api\/health|api\/font)(\/|$)/;

export async function proxy(request: NextRequest) {
  // HTTPS upgrade uses only configured APP_URL; never redirect to attacker-controlled forwarded headers.
  if (/"scheme":\s*"http"/.test(request.headers.get("cf-visitor") ?? "") && process.env.APP_URL) {
    try {
      const canonical = new URL(process.env.APP_URL);
      if (canonical.protocol === "https:") return NextResponse.redirect(`${canonical.origin}${request.nextUrl.pathname}${request.nextUrl.search}`, 308);
    } catch { /* fail closed: never redirect to an untrusted host */ }
  }
  const path = request.nextUrl.pathname;
  if (OAUTH_PROBE.test(path)) return new NextResponse("Not found", { status: 404 });
  if (path === "/client" || path.startsWith("/client/") || path.startsWith("/api/client/")) {
    if (CLIENT_PUBLIC.test(path)) return NextResponse.next();
    if (await verifyClientSession(request.cookies.get(CLIENT_COOKIE)?.value)) return NextResponse.next();
    if (path.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
    return redirectTo(request, "/client/login");
  }
  if (/^\/login(?:\/(?:forgot|reset))?\/?$/.test(path) && request.method === "GET") {
    const current = request.cookies.get(FORM_COOKIE)?.value;
    if (!validNonce(current)) {
      const nonce = randomBytes(32).toString("base64url");
      request.cookies.set(FORM_COOKIE, nonce);
      const response = NextResponse.next({ request: { headers: request.headers } });
      response.cookies.set(FORM_COOKIE, nonce, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/" });
      return response;
    }
  }
  if (PUBLIC.test(path)) return NextResponse.next();
  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (path.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  return redirectTo(request, "/login");
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon|icon.svg|apple-touch-icon.png|manifest.webmanifest|brand/|security-pr/).*)"] };
