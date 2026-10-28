import { NextRequest } from "next/server";
import { redirectTo } from "@/lib/redirect";
import { createLoginToken } from "@/lib/portal";
import { mailConfigured, sendLoginEmail } from "@/lib/email";

// Same reply whether or not the email is known, so nobody can probe which emails are clients.
const hits = new Map<string, { count: number; since: number }>();
const LIMIT = 10, WINDOW_MS = 15 * 60_000;

export async function POST(request: NextRequest) {
  const done = () => redirectTo(request, "/client/login?sent=1");
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const now = Date.now();
  const h = hits.get(ip);
  if (h && now - h.since < WINDOW_MS) { if (++h.count > LIMIT) return done(); } else hits.set(ip, { count: 1, since: now });

  const form = await request.formData();
  try {
    const created = await createLoginToken(String(form.get("email") ?? ""));
    if (created && mailConfigured()) await sendLoginEmail(created.user.email, created.user.name, created.token);
  } catch (error) { console.error("client login email failed", error); }
  await new Promise(r => setTimeout(r, 400));
  return done();
}
