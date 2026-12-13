import { NextRequest } from "next/server";
import { setStaffPassword } from "@/lib/team-auth";
import { MIN_PASSWORD, resetAdminPassword } from "@/lib/admin-auth";
import { CrmError } from "@/lib/crm";
import { redirectTo } from "@/lib/redirect";
import { crossOriginResponse, readForm, requestError } from "@/lib/request-security";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  try {
    const limit = await limitRequest(request, "admin-reset", 10, 15 * 60_000);
    if (!limit.allowed) return Response.json({ error: "تلاش‌های زیاد؛ کمی بعد دوباره امتحان کنید." }, { status: 429, headers: { "Retry-After": String(limit.retryAfter) } });
    const form = await readForm(request);
    const token = String(form.get("token") ?? ""), password = String(form.get("password") ?? ""), confirm = String(form.get("confirm") ?? "");
    const back = (error: string) => redirectTo(request, `/login/reset?token=${encodeURIComponent(token)}&error=${error}`);
    if (password !== confirm) return back("mismatch");
    try { await (token.startsWith("staff-") ? setStaffPassword(token,password) : resetAdminPassword(token, password)); }
    catch (error) {
      if (error instanceof CrmError) return back(password.length < MIN_PASSWORD ? "short" : "link");
      throw error;
    }
    return redirectTo(request, "/login?reset=ok");
  } catch (error) {
    const invalid = requestError(error);
    if (invalid) return invalid;
    console.error("admin password reset failed", error);
    return redirectTo(request, "/login/reset?error=server");
  }
}
