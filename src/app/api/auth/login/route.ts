import { NextRequest } from "next/server";
import { redirectTo } from "@/lib/redirect";
import { adminPasswordOk } from "@/lib/admin-auth";
import { SESSION_COOKIE, SESSION_DAYS, createSession } from "@/lib/auth";

// Simple in-memory brute-force guard: 8 failures per IP locks it for 15 minutes.
const failures = new Map<string, { count: number; until: number }>();
const LIMIT = 8, LOCK_MS = 15 * 60_000;

export async function POST(request: NextRequest) {
  const ip = request.headers.get("cf-connecting-ip") || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const back = (error: string) => redirectTo(request, `/login?error=${error}`);
  const entry = failures.get(ip);
  if (entry && entry.count >= LIMIT && entry.until > Date.now()) return back("locked");

  const form = await request.formData();
  if (!(await adminPasswordOk(String(form.get("password") ?? "")))) {
    const count = entry && entry.until > Date.now() ? entry.count + 1 : 1;
    failures.set(ip, { count, until: Date.now() + LOCK_MS });
    await new Promise(r => setTimeout(r, 800));
    return back("wrong");
  }

  failures.delete(ip);
  const response = redirectTo(request, "/");
  response.cookies.set(SESSION_COOKIE, await createSession(), {
    httpOnly: true, sameSite: "lax", path: "/", maxAge: SESSION_DAYS * 86_400,
    secure: process.env.NODE_ENV === "production",
  });
  return response;
}
