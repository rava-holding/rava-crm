import { NextRequest } from "next/server";
import { redirectTo } from "@/lib/redirect";
import { authenticate } from "@/lib/team-auth";
import { SESSION_COOKIE, SESSION_DAYS, createSession } from "@/lib/auth";
import { readForm, requestError, requestIp } from "@/lib/request-security";
import { clearRateLimit, limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const back = (error: string) => redirectTo(request, `/login?error=${error}`);
    const limit = await limitRequest(request, "admin-login", 8, 15 * 60_000);
    if (!limit.allowed) return back("locked");
    const form = await readForm(request);
    const password = form.get("password");
    const userId = typeof password === "string" ? await authenticate(String(form.get("email") ?? ""),password) : null;
    if (!userId) {
      await new Promise(r => setTimeout(r, 800));
      return back("wrong");
    }
    await clearRateLimit("admin-login", requestIp(request));
    const response = redirectTo(request, "/");
    response.cookies.set(SESSION_COOKIE, await createSession(userId), { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86_400, secure: process.env.NODE_ENV === "production" });
    return response;
  } catch (error) { return requestError(error) ?? Response.json({ error: "ورود ممکن نشد." }, { status: 500 }); }
}
