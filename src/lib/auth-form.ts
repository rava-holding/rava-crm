import { createHmac, timingSafeEqual } from "node:crypto";
import { cookieValue, readForm, requestError } from "./request-security";
import { redirectTo } from "./redirect";

export const FORM_COOKIE = process.env.NODE_ENV === "production" ? "__Host-rava-form" : "rava-form";
export const validNonce = (value?: string) => !!value && /^[\w-]{43}$/.test(value);
type Action = "login" | "forgot" | "reset";
export function signForm(action: Action, nonce: string, until = Date.now() + 3600000) {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("Missing session secret");
  const mac = createHmac("sha256", secret).update(`auth-form:${action}:${nonce}:${until}`).digest("base64url");
  return until + "." + mac;
}

export async function authForm(request: Request, action: Action) {
  const origin = request.headers.get("origin");
  const site = request.headers.get("sec-fetch-site");
  const browser = request.headers.get("accept")?.includes("text/html");
  const fail = (reason: string, status = 403) => {
    console.warn("auth.form", { action, reason, origin: !origin ? "missing" : origin === "null" ? "opaque" : "present",
      site: ["same-origin","same-site","cross-site","none"].includes(site ?? "") ? site : "unknown", referer: request.headers.has("referer") });
    if (browser && reason === "origin") return new Response('<html lang="fa" dir="rtl"><meta charset="utf-8"><p>مبدأ درخواست معتبر نیست. صفحهٔ ورود را دوباره باز کنید.</p><a href="/login">ورود</a></html>', { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control":"no-store" } });
    if (browser) return redirectTo(request, (action === "login" ? "/login" : "/login/forgot") + "?error=form");
    return Response.json({ error: "فرم معتبر نیست. صفحه را دوباره باز کنید." }, { status });
  };
  if (origin && origin !== "null" && origin !== new URL(process.env.APP_URL || request.url).origin) return fail("origin");
  try {
    const form = await readForm(request);
    const nonce = cookieValue(request, FORM_COOKIE);
    const token = String(form.get("csrf") ?? "");
    const until = Number(token.split(".")[0]);
    if (!nonce || !validNonce(nonce) || !/^\d{13}\.[\w-]{43}$/.test(token) || until <= Date.now() ||
        !timingSafeEqual(Buffer.from(token), Buffer.from(signForm(action, nonce, until)))) return fail("csrf");
    console.info("auth.form", { action, result: "verified" });
    return form;
  } catch (error) {
    const invalid = requestError(error);
    if (!invalid) throw error;
    return fail("body", invalid.status);
  }
}
