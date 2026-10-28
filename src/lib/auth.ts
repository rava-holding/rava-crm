// Single-user auth: a password from ADMIN_PASSWORD and an HMAC-signed session cookie.
// Uses Web Crypto only, so it runs in both the proxy and route handlers.

export const SESSION_COOKIE = "crm_session";
export const SESSION_DAYS = 30;

const encoder = new TextEncoder();
const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 16) throw new Error("SESSION_SECRET (16+ chars) is required");
  return value;
};

async function hmac(value: string) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret()), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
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
