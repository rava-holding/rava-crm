import { authForm } from "@/lib/auth-form";
import { NextRequest } from "next/server";
import { isOwner, sendStaffPasswordReset } from "@/lib/team-auth";
import { sendAdminResetLink } from "@/lib/admin-auth";
import { redirectTo } from "@/lib/redirect";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const done = () => redirectTo(request, "/login/forgot?sent=1");
  const form = await authForm(request, "forgot");
  if (form instanceof Response) return form;
  try {
    const limit = await limitRequest(request, "admin-forgot", 5, 15 * 60_000);
    if (limit.allowed) {
      const email = String(form.get("email") ?? "");
      if(isOwner(email)) await sendAdminResetLink();
      else await sendStaffPasswordReset(email);
    }
  } catch { console.error("auth.mail.failed"); }
  return done();
}
