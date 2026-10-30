import { NextRequest } from "next/server";
import { sendAdminResetLink } from "@/lib/admin-auth";
import { redirectTo } from "@/lib/redirect";

export const dynamic = "force-dynamic";

// Always answers the same way, so the page never reveals whether mail is set up or the limit was hit.
export async function POST(request: NextRequest) {
  try { await sendAdminResetLink(); } catch (error) { console.error("admin reset mail failed", error); }
  return redirectTo(request, "/login/forgot?sent=1");
}
