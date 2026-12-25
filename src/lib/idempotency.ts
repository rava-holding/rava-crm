import { and, eq, lt, sql } from "drizzle-orm";
import { actor, db } from "@/db";
import { mcpRequests } from "@/db/schema";
import { argsDigest } from "./confirm";
import { CrmError } from "./crm";

const KEEP_DAYS = 7;

/**
 * Runs a create operation at most once per (account, tool, requestKey). A retry with the same input gets the
 * stored result back. Must be called inside asStaff: the lock and the stored row commit with the operation.
 */
export async function once(tool: string, key: string, args: Record<string, unknown>, operation: () => Promise<unknown>) {
  const userId = actor()!.id;
  const digest = argsDigest(args);
  await db.execute(sql`select pg_advisory_xact_lock(174264, hashtext(${`${userId}:${tool}:${key}`}))`);
  await db.delete(mcpRequests).where(lt(mcpRequests.createdAt, new Date(Date.now() - KEEP_DAYS * 86_400_000)));
  const [prior] = await db.select().from(mcpRequests)
    .where(and(eq(mcpRequests.userId, userId), eq(mcpRequests.tool, tool), eq(mcpRequests.key, key)));
  if (prior) {
    if (prior.digest !== digest) throw new CrmError("این requestKey قبلاً برای درخواست دیگری استفاده شده است.");
    return { ...(prior.result as object), replayed: true };
  }
  const result = await operation();
  // Asking for confirmation creates nothing, so it must not consume the key.
  if ((result as { status?: string }).status === "confirmation_required") return result;
  await db.insert(mcpRequests).values({ userId, tool, key, digest, result });
  return result;
}
