import { NextResponse } from "next/server";

/** Relative redirects cannot be poisoned by Host/X-Forwarded-Host and preserve the browser's origin. */
export function redirectTo(_request: Request, path: string) {
  if (!path.startsWith("/") || path.startsWith("//") || /[\u0000-\u0020\\]/.test(path)) throw new Error("Invalid internal redirect");
  return new NextResponse(null, { status: 303, headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
}
