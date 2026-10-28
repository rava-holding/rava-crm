import { NextRequest } from "next/server";
import { CLIENT_COOKIE, CLIENT_SESSION_DAYS, createClientSession } from "@/lib/auth";
import { consumeLoginToken } from "@/lib/portal";
import { redirectTo } from "@/lib/redirect";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const user = token.length > 20 ? await consumeLoginToken(token) : null;
  if (!user) return redirectTo(request, "/client/login?error=link");
  const response = redirectTo(request, "/client");
  response.cookies.set(CLIENT_COOKIE, await createClientSession(user.email), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: CLIENT_SESSION_DAYS * 86_400, secure: process.env.NODE_ENV === "production",
  });
  return response;
}
