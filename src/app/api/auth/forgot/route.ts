import { NextRequest } from "next/server";
import { isOwner, sendStaffLink } from "@/lib/team-auth";
import { readForm } from "@/lib/request-security";
import { sendAdminResetLink } from "@/lib/admin-auth";
import { redirectTo } from "@/lib/redirect";
import { crossOriginResponse } from "@/lib/request-security";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const done = () => redirectTo(request, "/login/forgot?sent=1");
  try {
    const limit = await limitRequest(request, "admin-forgot", 5, 15 * 60_000);
    if (limit.allowed) {
      const email = String((await readForm(request)).get("email") ?? "");
      if(isOwner(email)) await sendAdminResetLink();
      else await sendStaffLink(email);
    }
  } catch (error) { console.error("admin reset mail failed", error); }
  return done();
}
