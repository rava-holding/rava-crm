import { NextRequest } from "next/server";
import { redirectTo } from "@/lib/redirect";
import { createLoginToken } from "@/lib/portal";
import { mailConfigured, sendLoginEmail } from "@/lib/email";
import { crossOriginResponse, readForm, requestError } from "@/lib/request-security";
import { limitRequest } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const done = () => redirectTo(request, "/client/login?sent=1");
  try {
    const limit = await limitRequest(request, "client-login", 10, 15 * 60_000);
    if (!limit.allowed) return done();
    const form = await readForm(request);
    const created = await createLoginToken(String(form.get("email") ?? ""));
    if (created && mailConfigured()) await sendLoginEmail(created.user.email, created.user.name, created.token);
  } catch (error) { const invalid = requestError(error); if (invalid) return invalid; console.error("client login email failed", error); }
  await new Promise(r => setTimeout(r, 400));
  return done();
}
