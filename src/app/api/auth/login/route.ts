import { NextRequest } from "next/server";
import { redirectTo } from "@/lib/redirect";
import { adminPasswordOk } from "@/lib/admin-auth";
import { SESSION_COOKIE, SESSION_DAYS, createSession } from "@/lib/auth";
import { crossOriginResponse, readForm, requestError, requestIp } from "@/lib/request-security";
import { clearRateLimit, limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  try {
    const back = (error: string) => redirectTo(request, `/login?error=${error}`);
    const limit = await limitRequest(request, "admin-login", 8, 15 * 60_000);
    if (!limit.allowed) return back("locked");
    const form = await readForm(request);
    const password = form.get("password");
    if (typeof password !== "string" || !(await adminPasswordOk(password))) {
      await new Promise(r => setTimeout(r, 800));
      return back("wrong");
    }
    await clearRateLimit("admin-login", requestIp(request));
    const response = redirectTo(request, "/");
    response.cookies.set(SESSION_COOKIE, await createSession(), { httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86_400, secure: process.env.NODE_ENV === "production" });
    return response;
  } catch (error) { return requestError(error) ?? Response.json({ error: "ورود ممکن نشد." }, { status: 500 }); }
}
