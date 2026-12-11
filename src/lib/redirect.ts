import { NextResponse } from "next/server";

/** Internal redirects use APP_URL or the request URL as base so middleware never emits relative Location (Next 16 rejects them). */
export function redirectTo(request: Request, path: string) {
  if (!path.startsWith("/") || path.startsWith("//") || /[\u0000-\u0020\\]/.test(path)) throw new Error("Invalid internal redirect");
  let base = request.url;
  if (process.env.APP_URL) {
    try { base = new URL(process.env.APP_URL).origin; } catch { /* keep request.url */ }
  }
  const location = new URL(path, base.endsWith("/") ? base : `${base}/`).toString();
  return new NextResponse(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
