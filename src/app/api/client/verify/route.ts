import { NextRequest } from "next/server";
import { CLIENT_COOKIE, CLIENT_SESSION_DAYS, createClientSession } from "@/lib/auth";
import { consumeLoginToken } from "@/lib/portal";
import { redirectTo } from "@/lib/redirect";
import { crossOriginResponse, readForm, requestError } from "@/lib/request-security";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

// Email scanners may GET links. Only an explicit POST from the confirmation page consumes a token.
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return redirectTo(request, "/client/login?error=link");
  return redirectTo(request, `/client/login?token=${encodeURIComponent(token)}`);
}

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  try {
    const limit = await limitRequest(request, "client-verify", 10, 15 * 60_000);
    if (!limit.allowed) return Response.json({ error: "تلاش‌های زیاد؛ کمی بعد دوباره امتحان کنید." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
    const form = await readForm(request);
    const token = String(form.get("token") ?? "");
    const user = /^[A-Za-z0-9_-]{43}$/.test(token) ? await consumeLoginToken(token) : null;
    if (!user) return redirectTo(request, "/client/login?error=link");
    const response = redirectTo(request, "/client");
    response.cookies.set(CLIENT_COOKIE, await createClientSession(user.email), { httpOnly: true, sameSite: "lax", path: "/", maxAge: CLIENT_SESSION_DAYS * 86_400, secure: process.env.NODE_ENV === "production" });
    return response;
  } catch (error) { return requestError(error) ?? Response.json({ error: "ورود ممکن نشد." }, { status: 500 }); }
}
