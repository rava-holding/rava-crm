import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import { lt } from "drizzle-orm";
import { actor, db } from "@/db";
import { mcpConfirmUsed } from "@/db/schema";

/**
 * confirm_token for risky MCP tools (same idea as the Triboon CRM tools): an HMAC-signed token bound to the tool
 * and a digest of its arguments, valid for 10 minutes and usable once. The "used" nonces live in the DB because the
 * MCP handler is stateless and may run on several processes.
 */
const TTL_MS = 10 * 60_000;

function key() {
  const secret = process.env.MCP_TOKEN || "";
  if (secret.length < 24) throw new Error("MCP_TOKEN is not configured");
  return Buffer.from(hkdfSync("sha256", secret, "rava-crm", "mcp-confirm:"+(actor()?.id??1), 32));
}

const stable = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

export function argsDigest(args: Record<string, unknown>) {
  const { confirm_token: _omit, ...rest } = args;
  return createHmac("sha256", "args").update(stable(rest)).digest("hex");
}

export function signConfirm(tool: string, args: Record<string, unknown>) {
  const payload = Buffer.from(JSON.stringify({ tool, digest: argsDigest(args), exp: Date.now() + TTL_MS, n: randomBytes(8).toString("hex") })).toString("base64url");
  return `${payload}.${createHmac("sha256", key()).update(payload).digest("base64url")}`;
}

export type ConfirmResult = "ok" | "invalid" | "expired" | "used";
export async function verifyConfirm(tool: string, args: Record<string, unknown>, token: string): Promise<ConfirmResult> {
  const parts = token.split(".");
  if (parts.length !== 2 || token.length > 2048 || !parts[0] || !parts[1]) return "invalid";
  const [payload, sig] = parts;
  if (!/^[A-Za-z0-9_-]+$/.test(payload) || !/^[A-Za-z0-9_-]{43}$/.test(sig)) return "invalid";
  const good = createHmac("sha256", key()).update(payload).digest("base64url");
  if (sig.length !== good.length || !timingSafeEqual(Buffer.from(sig), Buffer.from(good))) return "invalid";
  let p: { tool: string; digest: string; exp: number; n: string };
  try { p = JSON.parse(Buffer.from(payload, "base64url").toString()); } catch { return "invalid"; }
  if (!Number.isFinite(p.exp) || typeof p.n !== "string" || !/^[a-f0-9]{16}$/.test(p.n)) return "invalid";
  if (p.tool !== tool || p.digest !== argsDigest(args)) return "invalid";
  if (p.exp < Date.now()) return "expired";
  await db.delete(mcpConfirmUsed).where(lt(mcpConfirmUsed.expiresAt, new Date()));
  const inserted = await db.insert(mcpConfirmUsed).values({ nonce: p.n, expiresAt: new Date(p.exp) }).onConflictDoNothing().returning({ nonce: mcpConfirmUsed.nonce });
  return inserted.length ? "ok" : "used";
}

export const confirmError = (r: Exclude<ConfirmResult, "ok">) =>
  r === "expired" ? "توکن تأیید منقضی شده؛ ابزار را بدون confirm_token صدا بزنید تا خلاصهٔ تازه بگیرید."
  : r === "used" ? "این توکن تأیید قبلاً مصرف شده."
  : "توکن تأیید با این آرگومان‌ها نمی‌خواند؛ آرگومان‌ها را عوض نکنید یا دوباره تأیید بگیرید.";
