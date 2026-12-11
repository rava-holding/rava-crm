import { createHash } from "node:crypto";
import { eq, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import { securityRateLimits } from "@/db/schema";
import { requestIp } from "@/lib/request-security";

/** Atomic fixed-window counters shared by all app processes. No untrusted IP is stored. */
export async function rateLimit(scope: string, identity: string, max: number, windowMs: number) {
  const key = createHash("sha256").update(`${scope}:${identity}`).digest("hex");
  const now = new Date();
  await db.delete(securityRateLimits).where(lt(securityRateLimits.resetAt, now));
  const resetAt = new Date(+now + windowMs);
  const result = await db.execute<{ hits: number; reset_at: Date }>(sql`
    insert into security_rate_limits (key, hits, reset_at) values (${key}, 1, ${resetAt})
    on conflict (key) do update set
      hits = case when security_rate_limits.reset_at <= ${now} then 1 else security_rate_limits.hits + 1 end,
      reset_at = case when security_rate_limits.reset_at <= ${now} then ${resetAt} else security_rate_limits.reset_at end
    returning hits, reset_at`);
  const row = result.rows[0]!;
  const hits = Number(row.hits);
  return { allowed: hits <= max, retryAfter: Math.max(1, Math.ceil((+row.reset_at - +now) / 1000)) };
}

export const limitRequest = (request: Request, scope: string, max: number, windowMs: number) => rateLimit(scope, requestIp(request), max, windowMs);
export async function clearRateLimit(scope: string, identity: string) {
  const key = createHash("sha256").update(`${scope}:${identity}`).digest("hex");
  await db.delete(securityRateLimits).where(eq(securityRateLimits.key, key));
}
export async function cleanupSecurityState() {
  const now = new Date();
  await db.delete(securityRateLimits).where(lt(securityRateLimits.resetAt, now));
}
