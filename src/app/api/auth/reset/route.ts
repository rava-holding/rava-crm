import { authForm } from "@/lib/auth-form";
import { NextRequest } from "next/server";
import { setStaffPassword } from "@/lib/team-auth";
import { MIN_PASSWORD, resetAdminPassword } from "@/lib/admin-auth";
import { CrmError } from "@/lib/crm";
import { redirectTo } from "@/lib/redirect";
import { requestError } from "@/lib/request-security";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const form = await authForm(request, "reset");
  if (form instanceof Response) return form;
  try {
    const limit = await limitRequest(request, "admin-reset", 10, 15 * 60_000);
    const token = String(form.get("token") ?? ""), password = String(form.get("password") ?? ""), confirm = String(form.get("confirm") ?? "");
    const back = (error: string) => redirectTo(request, `/login/reset?token=${encodeURIComponent(token)}&error=${error}`);
    if (!limit.allowed) return back("locked");
    if (password !== confirm) return back("mismatch");
    if (!password.trim() || password.length > 256) return back("invalid");
    try { await (token.startsWith("staff-") ? setStaffPassword(token,password) : resetAdminPassword(token, password)); }
    catch (error) {
      if (error instanceof CrmError) return back(password.length < MIN_PASSWORD ? "short" : "link");
      throw error;
    }
    console.info("auth.password.saved", { staff: token.startsWith("staff-") });
    return redirectTo(request, "/login?reset=ok");
  } catch (error) {
    const invalid = requestError(error);
    if (invalid) return invalid;
    console.error("auth.reset.failed");
    return redirectTo(request, "/login/reset?error=server");
  }
}
