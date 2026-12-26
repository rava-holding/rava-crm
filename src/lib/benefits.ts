import { and, desc, eq, lt, sql } from "drizzle-orm";
import { z } from "zod";
import { actor, db, Forbidden } from "@/db";
import { benefitEntries, staff } from "@/db/schema";
import { CrmError } from "./crm";
import { normalizeDate, todayISO } from "./dates";

const id = z.number().int().positive().max(2147483647);
const label = z.string().trim().min(1).max(100);
const common = {
  key: z.string().trim().min(8).max(100),
  day: z.string().optional(),
  description: z.string().trim().min(1).max(300),
};
export const benefitQuery = z.object({ userId: id.optional(), before: id.optional() }).strict();
export const benefitPost = z.object({
  ...common, userId: id, source: label, kind: z.enum(["grant", "spend"]),
  amount: z.string().regex(/^[1-9][0-9]{0,17}$/),
}).strict();
export const benefitReverse = z.object({ ...common, entryId: id }).strict();
const fields = {
  id: benefitEntries.id, userId: benefitEntries.userId, source: benefitEntries.source,
  kind: benefitEntries.kind, amount: sql<string>`${benefitEntries.amount}::text`,
  day: benefitEntries.day, description: benefitEntries.description,
  reversalOf: benefitEntries.reversalOf, createdAt: benefitEntries.createdAt,
};
function current() {
  const identity = actor();
  if (!identity) throw new Forbidden();
  return identity.id;
}
function owner() {
  if (current() !== 1) throw new Forbidden();
}
function dayOf(day?: string) {
  const normalized = day === undefined ? todayISO() : normalizeDate(day);
  if (!normalized || normalized > todayISO()) throw new CrmError("تاریخ تراکنش معتبر نیست.");
  return normalized;
}
export async function listBenefits(input: z.infer<typeof benefitQuery> = {}) {
  const me = current();
  const { userId = me, before } = benefitQuery.parse(input);
  if (me !== 1 && userId !== me) throw new Forbidden();
  const [member] = await db.select({ id: staff.id, name: staff.name }).from(staff).where(eq(staff.id, userId));
  if (!member) throw new CrmError("عضو پیدا نشد.");
  // Consistent totals and page while an owner is posting to this account.
  await db.execute(sql`select pg_advisory_xact_lock_shared(174263, ${userId})`);
  // Totals use the entire journal, while history is bounded and cursor-paginated.
  const totals = await db.select({
    source: benefitEntries.source,
    granted: sql<string>`coalesce(sum(case when ${benefitEntries.kind}='grant' and ${benefitEntries.reversalOf} is null then ${benefitEntries.amount} when ${benefitEntries.kind}='spend' and ${benefitEntries.reversalOf} is not null then -${benefitEntries.amount} else 0 end),0)::text`,
    spent: sql<string>`coalesce(sum(case when ${benefitEntries.kind}='spend' and ${benefitEntries.reversalOf} is null then ${benefitEntries.amount} when ${benefitEntries.kind}='grant' and ${benefitEntries.reversalOf} is not null then -${benefitEntries.amount} else 0 end),0)::text`,
    balance: sql<string>`sum(case when ${benefitEntries.kind}='grant' then ${benefitEntries.amount} else -${benefitEntries.amount} end)::text`,
  }).from(benefitEntries).where(eq(benefitEntries.userId, userId)).groupBy(benefitEntries.source).orderBy(benefitEntries.source);
  const rows = await db.select(fields).from(benefitEntries)
    .where(and(eq(benefitEntries.userId, userId), before ? lt(benefitEntries.id, before) : undefined))
    .orderBy(desc(benefitEntries.id)).limit(51);
  const entries = rows.slice(0, 50);
  return { userId, canManage: me === 1, totals, entries, nextBefore: rows.length > 50 ? entries[49].id : null };
}
type Posting = z.infer<typeof benefitPost> & { reversalOf?: number };
async function append(input: Posting) {
  owner();
  const day = dayOf(input.day);
  await db.execute(sql`select pg_advisory_xact_lock(174263, ${input.userId})`);
  const [prior] = await db.select(fields).from(benefitEntries).where(eq(benefitEntries.requestKey, input.key));
  if (prior) {
    if (prior.userId !== input.userId || prior.source !== input.source || prior.kind !== input.kind ||
        prior.amount !== input.amount || (input.day !== undefined && prior.day !== day) || prior.description !== input.description ||
        prior.reversalOf !== (input.reversalOf ?? null))
      throw new CrmError("شناسه درخواست قبلاً برای تراکنش دیگری استفاده شده است.");
    return prior;
  }
  if (input.reversalOf) {
    const [existing] = await db.select({ id: benefitEntries.id }).from(benefitEntries)
      .where(eq(benefitEntries.reversalOf, input.reversalOf));
    if (existing) throw new CrmError("این تراکنش قبلاً برگشت داده شده است.");
  } else {
    const [member] = await db.select({ status: staff.status }).from(staff).where(eq(staff.id, input.userId));
    if (member?.status !== "active") throw new CrmError("عضو فعال نیست.");
  }
  if (input.kind === "spend") {
    const [row] = await db.select({ balance: sql<string>`coalesce(sum(case when ${benefitEntries.kind}='grant' then ${benefitEntries.amount} else -${benefitEntries.amount} end),0)::text` })
      .from(benefitEntries).where(and(eq(benefitEntries.userId, input.userId), eq(benefitEntries.source, input.source)));
    if (BigInt(input.amount) > BigInt(row.balance)) throw new CrmError("اعتبار کافی نیست.");
  }
  const [entry] = await db.insert(benefitEntries).values({
    actorId: 1, userId: input.userId, source: input.source, kind: input.kind,
    amount: BigInt(input.amount), day, description: input.description,
    requestKey: input.key, reversalOf: input.reversalOf,
  }).returning(fields);
  return entry;
}
export async function postBenefit(input: unknown) {
  owner();
  return append(benefitPost.parse(input));
}
export async function reverseBenefit(input: unknown) {
  owner();
  const args = benefitReverse.parse(input);
  const [original] = await db.select(fields).from(benefitEntries).where(eq(benefitEntries.id, args.entryId));
  if (!original || original.reversalOf) throw new CrmError("تراکنش قابل برگشت نیست.");
  return append({
    ...args, userId: original.userId, source: original.source,
    kind: original.kind === "grant" ? "spend" : "grant",
    amount: original.amount, reversalOf: original.id,
  });
}
