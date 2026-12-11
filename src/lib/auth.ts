// Single-user auth: a password from ADMIN_PASSWORD and an HMAC-signed session cookie.
// Uses Web Crypto only, so it runs in both the proxy and route handlers.
import { FILE_CATEGORIES, type FileCategory } from "@/lib/constants";

export const SESSION_COOKIE = "crm_session";
export const SESSION_DAYS = 30;

const encoder = new TextEncoder();
const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) throw new Error("SESSION_SECRET (16+ chars) is required");
  return value;
};

// The proxy verifies the session on every request (pages, assets-less API calls, MCP): import the key once per secret, not once per call.
let cachedKey: { secret: string; key: Promise<CryptoKey> } | null = null;
function hmacKey() {
  const s = secret();
  if (cachedKey?.secret !== s) cachedKey = { secret: s, key: crypto.subtle.importKey("raw", encoder.encode(s), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]) };
  return cachedKey.key;
}

async function hmac(value: string) {
  const key = await hmacKey();
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(value));
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, "0")).join("");
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function createSession() {
  const expires = Date.now() + SESSION_DAYS * 86_400_000;
  return `${expires}.${await hmac(`session:${expires}`)}`;
}

export async function verifySession(token: string | undefined) {
  if (!token) return false;
  const [expires, sig] = token.split(".");
  if (!expires || !sig || Number(expires) < Date.now()) return false;
  return safeEqual(sig, await hmac(`session:${expires}`));
}

export async function checkPassword(password: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected) return false;
  // Compare digests so length differences leak nothing.
  return safeEqual(await hmac(`pw:${password}`), await hmac(`pw:${expected}`));
}

export function checkMcpToken(token: string | null | undefined) {
  const expected = process.env.MCP_TOKEN;
  return !!expected && expected.length >= 24 && !!token && safeEqual(token, expected);
}

/* ---------- one-time-ish upload links (MCP create_upload_link → curl -F file=@...) ---------- */

export const UPLOAD_LINK_MINUTES = 15;

/** Signed token that lets one request upload a file to one project/category until it expires (URL-safe: the category is stored as its index). */
export async function createUploadToken(projectId: number, category: FileCategory) {
  const expires = Date.now() + UPLOAD_LINK_MINUTES * 60_000;
  const body = `${expires}.${projectId}.${FILE_CATEGORIES.indexOf(category)}`;
  return `${body}.${await hmac(`upload:${body}`)}`;
}

/** Returns the project and category when the token is valid and not expired, otherwise null. */
export async function verifyUploadToken(token: string | undefined) {
  const parts = token?.split(".") ?? [];
  if (parts.length !== 4) return null;
  const [expires, projectId, categoryIndex, sig] = parts;
  if (!(Number(expires) >= Date.now()) || !safeEqual(sig, await hmac(`upload:${expires}.${projectId}.${categoryIndex}`))) return null;
  const category = FILE_CATEGORIES[Number(categoryIndex)];
  return category ? { projectId: Number(projectId), category, expires: Number(expires) } : null;
}

/* ---------- client portal session (separate cookie; never grants access to the admin app) ---------- */

export const CLIENT_COOKIE = "crm_client";
export const CLIENT_SESSION_DAYS = 30;

export async function createClientSession(email: string) {
  const expires = Date.now() + CLIENT_SESSION_DAYS * 86_400_000;
  // Dots are escaped too: "." separates the cookie parts.
  const body = `${expires}.${encodeURIComponent(email.toLowerCase()).replace(/\./g, "%2E")}`;
  return `${body}.${await hmac(`client:${body}`)}`;
}

/** Returns the client's email when the cookie is valid, otherwise null. */
export async function verifyClientSession(token: string | undefined) {
  if (!token) return null;
  const parts = token.split(".");
  if (parts.length !== 3) return null;
  const [expires, rawEmail, sig] = parts;
  if (Number(expires) < Date.now()) return null;
  if (!safeEqual(sig, await hmac(`client:${expires}.${rawEmail}`))) return null;
  try { return decodeURIComponent(rawEmail); } catch { return null; }
}
