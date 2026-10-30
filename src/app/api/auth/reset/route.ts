import { NextRequest } from "next/server";
import { resetAdminPassword } from "@/lib/admin-auth";
import { CrmError } from "@/lib/crm";
import { redirectTo } from "@/lib/redirect";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const form = await request.formData();
  const token = String(form.get("token") ?? ""), password = String(form.get("password") ?? ""), confirm = String(form.get("confirm") ?? "");
  const back = (error: string) => redirectTo(request, `/login/reset?token=${encodeURIComponent(token)}&error=${error}`);
  if (password !== confirm) return back("mismatch");
  try { await resetAdminPassword(token, password); }
  catch (error) {
    if (error instanceof CrmError) return back(password.length < 8 ? "short" : "link");
    console.error("admin password reset failed", error);
    return back("server");
  }
  return redirectTo(request, "/login?reset=ok");
}
