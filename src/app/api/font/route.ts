import { VAZIRMATN_WOFF2_BASE64 } from "@/lib/font-data";

// Public (no login): email clients that support web fonts fetch Vazirmatn from here. The font is OFL-licensed.
const FONT = Buffer.from(VAZIRMATN_WOFF2_BASE64, "base64");

export function GET() {
  return new Response(new Uint8Array(FONT), { headers: { "Content-Type": "font/woff2", "Cache-Control": "public, max-age=31536000, immutable", "Access-Control-Allow-Origin": "*" } });
}
