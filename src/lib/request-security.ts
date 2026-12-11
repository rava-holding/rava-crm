import { isIP } from "node:net";

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "SAMEORIGIN",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'",
} as const;

export function cookieValue(request: Request, name: string) {
  const cookie = request.headers.get("cookie") ?? "";
  if (cookie.length > 8192) return undefined;
  for (const part of cookie.split(";")) {
    const index = part.indexOf("=");
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    try { return decodeURIComponent(part.slice(index + 1).trim()); } catch { return undefined; }
  }
  return undefined;
}

function appHost() {
  if (!process.env.APP_URL) return null;
  try { return new URL(process.env.APP_URL).host; } catch { return null; }
}

function refererMatchesApp(request: Request) {
  const host = appHost();
  const referer = request.headers.get("referer");
  if (!host || !referer) return false;
  try { return new URL(referer).host === host; } catch { return false; }
}

function originMatchesApp(request: Request, origin: string) {
  try {
    const source = new URL(origin);
    if (source.protocol !== "https:" && source.protocol !== "http:") return false;
    const host = appHost();
    if (host && source.host === host) return true;
    const url = new URL(request.url);
    const reqHost = (request.headers.get("host") ?? url.host).split(",")[0]?.trim() ?? url.host;
    const bareHost = reqHost.includes(":") ? reqHost.slice(0, reqHost.indexOf(":")) : reqHost;
    return source.host === bareHost && (source.protocol === url.protocol || source.protocol === "https:");
  } catch { return false; }
}

/** A browser-controlled Origin must match this request or the configured public origin. CLI requests need no Origin. */
export function sameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  const fetchSite = request.headers.get("sec-fetch-site");
  // Classic HTML form posts (login) may omit Origin, send Origin: null, or mark Sec-Fetch-Site: cross-site while Referer stays on-app.
  if (request.method === "POST" && refererMatchesApp(request)) return true;
  if (!origin) return fetchSite !== "cross-site";
  if (origin === "null") return false;
  return originMatchesApp(request, origin);
}

export function crossOriginResponse(request: Request) {
  return sameOrigin(request) ? null : Response.json({ error: "درخواست از مبدا مجاز نیست." }, { status: 403, headers: { "Cache-Control": "no-store" } });
}

/** Forwarded IPs are trusted ONLY when the reverse proxy is configured to overwrite them. */
export function requestIp(request: Request) {
  if (process.env.TRUST_PROXY === "1") {
    const candidates = [request.headers.get("cf-connecting-ip"), request.headers.get("x-real-ip"), request.headers.get("x-forwarded-for")?.split(",")[0]?.trim()];
    for (const value of candidates) if (value && isIP(value)) return value;
  }
  return "untrusted-or-local";
}

export class RequestError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function readLimitedBody(request: Request, maxBytes: number) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > maxBytes)) throw new RequestError(413, "حجم درخواست بیش از حد مجاز است.");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new RequestError(413, "حجم درخواست بیش از حد مجاز است."); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  const result = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength; }
  return result;
}

export async function readJson(request: Request, maxBytes = 7_100_000): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new RequestError(415, "نوع درخواست باید application/json باشد.");
  const bytes = await readLimitedBody(request, maxBytes);
  let value: unknown;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new RequestError(400, "درخواست JSON نامعتبر است."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new RequestError(400, "درخواست نامعتبر است.");
  return value as Record<string, unknown>;
}

export async function readForm(request: Request, maxBytes = 16_384) {
  const type = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/x-www-form-urlencoded" && type !== "multipart/form-data") throw new RequestError(415, "نوع فرم نامعتبر است.");
  const bytes = await readLimitedBody(request, maxBytes);
  try { return await new Response(new Uint8Array(bytes), { headers: { "Content-Type": request.headers.get("content-type")! } }).formData(); }
  catch { throw new RequestError(400, "فرم نامعتبر است."); }
}

export function requestError(error: unknown) {
  return error instanceof RequestError ? Response.json({ error: error.message }, { status: error.status, headers: { "Cache-Control": "no-store" } }) : null;
}

/** User-provided external links may never execute javascript/data/file URLs. */
export function safeExternalUrl(value: string, allowBare = false) {
  const raw = value.trim();
  if (!raw || /[\u0000-\u0020\\]/.test(raw) || raw.startsWith("//")) return null;
  const candidate = /^https?:\/\//i.test(raw) ? raw : allowBare && /^[^/:?#]+\.[^/:?#]+(?::\d+)?(?:[/?#].*)?$/.test(raw) ? `https://${raw}` : "";
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

export function safeFilename(name: string) {
  return name.normalize("NFC").replace(/[\u0000-\u001f\u007f/\\]/g, "_").replace(/^\.+/, "").slice(0, 180).trim() || "file";
}

export function attachmentDisposition(name: string) {
  const safe = safeFilename(name);
  return `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(safe).replace(/'/g, "%27")}`;
}

export function safeDownloadMime(name: string, mime: string) {
  if (/\.(html?|xhtml|svg|xml|js|mjs|css|swf)$/i.test(name) || /(?:html|svg|xml|javascript|x-sh|ecmascript)/i.test(mime)) return "application/octet-stream";
  return /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;\s*charset=[a-z0-9-]+)?$/i.test(mime) ? mime : "application/octet-stream";
}
