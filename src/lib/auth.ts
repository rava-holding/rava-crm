import { createHash, randomBytes } from "node:crypto";
import { and, eq, gte, lt } from "drizzle-orm";
import { actor, db, demand } from "@/db";
import { authSessions, securityNonces } from "@/db/schema";
import { FILE_CATEGORIES, type FileCategory } from "@/lib/constants";

export const SESSION_COOKIE = "crm_session";
export const CLIENT_COOKIE = "crm_client";
export const SESSION_DAYS = 30;
export const CLIENT_SESSION_DAYS = 30;
export const UPLOAD_LINK_MINUTES = 15;

const encoder = new TextEncoder();
const secret = () => {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error("SESSION_SECRET (32+ chars) is required");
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
  return Buffer.from(sig).toString("hex");
}

/** Constant-time comparison of bounded strings; never compare unbounded attacker input. */
export function safeEqual(a: string, b: string) {
  if (a.length > 512 || b.length > 512) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

const nonce = () => randomBytes(24).toString("hex");
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const validTime = (value: string) => /^\d{13}$/.test(value) && Number(value) > Date.now();
const emailKey = (email: string) => email.trim().toLowerCase();

type SessionKind = "admin" | "client";
async function session(kind: SessionKind, subject = "") {
  const expires = Date.now() + SESSION_DAYS * 86_400_000;
  const id = nonce();
  const body = `v2.${expires}.${id}`;
  const token = `${body}.${await hmac(`${kind}:${body}`)}`;
  await db.delete(authSessions).where(lt(authSessions.expiresAt, new Date()));
  await db.insert(authSessions).values({ id, kind, subject, expiresAt: new Date(expires) });
  return token;
}

async function sessionData(token: string | undefined, kind: SessionKind) {
  if (!token || token.length > 256) return null;
  const parts = token.split(".");
  if (parts.length !== 4) return null;
  const [version, expires, id, sig] = parts;
  if (version !== "v2" || !validTime(expires) || !/^[a-f0-9]{48}$/.test(id) || !/^[a-f0-9]{64}$/.test(sig)) return null;
  if (!safeEqual(sig, await hmac(`${kind}:v2.${expires}.${id}`))) return null;
  const [row] = await db.select().from(authSessions).where(and(eq(authSessions.id, id), eq(authSessions.kind, kind), gte(authSessions.expiresAt, new Date()))).limit(1);
  return row && +row.expiresAt === Number(expires) ? row : null;
}

/** New sessions are unpredictable and server-revocable. Legacy v1 cookies are deliberately rejected. */
export const createSession = (userId = 1) => session("admin", String(userId));
export async function sessionUser(token: string | undefined) {
  const row = await sessionData(token,"admin");
  return row && /^[1-9]\d*$/.test(row.subject) ? Number(row.subject) : null;
}
export async function verifySession(token: string | undefined) { return !!(await sessionUser(token)); }
export async function createClientSession(email: string) {
  const subject = emailKey(email);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(subject) || subject.length > 254) throw new Error("Invalid client email");
  return session("client", subject);
}
export async function verifyClientSession(token: string | undefined) { return (await sessionData(token, "client"))?.subject ?? null; }

export async function revokeSession(token: string | undefined, kind: SessionKind) {
  const row = await sessionData(token, kind);
  if (row) await db.delete(authSessions).where(eq(authSessions.id, row.id));
}

export async function checkPassword(password: string) {
  const expected = process.env.ADMIN_PASSWORD;
  if (!expected || password.length > 256) return false;
  return safeEqual(await hmac(`pw:${password}`), await hmac(`pw:${expected}`));
}

export function checkMcpToken(token: string | null | undefined) {
  const expected = process.env.MCP_TOKEN;
  return !!expected && expected.length >= 24 && !!token && token.length <= 512 && safeEqual(token, expected);
}

/** The nonce is consumed atomically in Postgres, so the link cannot be replayed by parallel requests. */
export async function createUploadToken(projectId: number, category: FileCategory) {
  if (!Number.isSafeInteger(projectId) || projectId <= 0 || !FILE_CATEGORIES.includes(category)) throw new Error("Invalid upload scope");
  const expires = Date.now() + UPLOAD_LINK_MINUTES * 60_000;
  await demand("files.create",projectId);
  if(category==="قرارداد") await demand("contracts.edit",projectId);
  const body = `${expires}.${projectId}.${FILE_CATEGORIES.indexOf(category)}.${nonce()}.${actor()?.id??1}`;
  return `${body}.${await hmac(`upload:${body}`)}`;
}

export async function verifyUploadToken(token: string | undefined) {
  if (!token || token.length > 256) return null;
  const parts = token.split(".");
  if (parts.length !== 6) return null;
  const [expires, projectId, categoryIndex, id, user, sig] = parts;
  if(!/^[1-9]\d{0,9}$/.test(user)) return null;
  if (!validTime(expires) || !/^[1-9]\d{0,9}$/.test(projectId) || !/^[0-2]$/.test(categoryIndex) || !/^[a-f0-9]{48}$/.test(id) || !/^[a-f0-9]{64}$/.test(sig)) return null;
  if (!safeEqual(sig, await hmac(`upload:${expires}.${projectId}.${categoryIndex}.${id}.${user}`))) return null;
  const category = FILE_CATEGORIES[Number(categoryIndex)];
  return category ? { userId:Number(user), projectId: Number(projectId), category, expires: Number(expires), id } : null;
}

export async function consumeUploadToken(token: string) {
  const link = await verifyUploadToken(token);
  if (!link) return null;
  await db.delete(securityNonces).where(lt(securityNonces.expiresAt, new Date()));
  const rows = await db.insert(securityNonces).values({ hash: hash(token), expiresAt: new Date(link.expires) }).onConflictDoNothing().returning({ hash: securityNonces.hash });
  return rows.length ? link : null;
}
