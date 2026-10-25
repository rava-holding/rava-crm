import { NextRequest, NextResponse } from "next/server";
import { SESSION_COOKIE, verifySession } from "@/lib/auth";
import { redirectTo } from "@/lib/redirect";

export async function proxy(request: NextRequest) {
  if (await verifySession(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/")) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  return redirectTo(request, "/login");
}

export const config = {
  // Everything except login, MCP (has its own token), health, and static assets.
  matcher: ["/((?!login|api/auth/login|api/mcp|api/health|_next/static|_next/image|favicon.ico|icon.svg|apple-icon.png).*)"],
};
