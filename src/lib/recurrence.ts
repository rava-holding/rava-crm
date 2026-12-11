import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { followups, followupRecurrence } from "@/db/schema";
import { dateToISO, toDate, toJalaliISO, todayISO } from "@/lib/dates";
import { isPersonalWorkspace } from "@/lib/workspace";

function shiftDays(iso: string, days: number) {
  const d = toDate(iso);
  d.setDate(d.getDate() + days);
  return dateToISO(d);
}

const MAX_INSTANCES_PER_RULE = 60;

/** Iranian week: Saturday = 0 … Friday = 6 (matches weekRange in dates.ts). */
export function iranianWeekday(iso: string) {
  const d = toDate(iso);
  return (d.getDay() + 1) % 7;
}

function* daysInclusive(start: string, end: string) {
  let cur = start;
  while (cur <= end) {
    yield cur;
    cur = shiftDays(cur, 1);
  }
}

function matchesRule(rule: typeof followupRecurrence.$inferSelect, iso: string, anchor: string) {
  const interval = Math.max(1, rule.interval);
  if (rule.freq === "daily") {
    const diff = Math.round((+toDate(iso) - +toDate(anchor)) / 86_400_000);
    return diff >= 0 && diff % interval === 0;
  }
  if (rule.freq === "weekly") {
    const days = rule.byWeekday.length ? rule.byWeekday : [iranianWeekday(anchor)];
    if (!days.includes(iranianWeekday(iso))) return false;
    const weeks = Math.floor((+toDate(iso) - +toDate(anchor)) / (7 * 86_400_000));
    return weeks >= 0 && weeks % interval === 0;
  }
  const j = toJalaliISO(iso);
  const [jy, jm, jd] = j.split("-").map(Number);
  const [ay, am, ad] = toJalaliISO(anchor).split("-").map(Number);
  if (rule.freq === "monthly") {
    const day = rule.byJalaliDay || ad || jd;
    if (jd !== day) return false;
    const months = (jy - ay) * 12 + (jm - am);
    return months >= 0 && months % interval === 0;
  }
  if (rule.freq === "yearly") {
    if (jm !== am || jd !== ad) return false;
    const years = jy - ay;
    return years >= 0 && years % interval === 0;
  }
  return false;
}

function occurrenceDates(rule: typeof followupRecurrence.$inferSelect, templateDue: string, today: string) {
  const anchor = templateDue || rule.lastExpandedOn || today;
  const from = rule.lastExpandedOn ? shiftDays(rule.lastExpandedOn, 1) : anchor;
  if (from > today) return [];
  const out: string[] = [];
  for (const day of daysInclusive(from, today)) {
    if (rule.until && day > rule.until) break;
    if (matchesRule(rule, day, anchor)) out.push(day);
    if (out.length >= MAX_INSTANCES_PER_RULE) break;
  }
  return out;
}

export async function expandRecurringFollowups() {
  const today = todayISO();
  const rules = await db.select().from(followupRecurrence);
  let created = 0;
  for (const rule of rules) {
    const [template] = await db.select().from(followups).where(and(eq(followups.id, rule.templateFollowupId), isNull(followups.deletedAt)));
    if (!template) continue;
    const horizon = rule.until && rule.until < today ? rule.until : today;
    const dates = occurrenceDates(rule, template.dueDate, horizon);
    if (!dates.length) continue;
    for (const dueDate of dates) {
      const [exists] = await db.select({ id: followups.id }).from(followups)
        .where(and(eq(followups.recurrenceRuleId, rule.id), eq(followups.dueDate, dueDate), isNull(followups.deletedAt)));
      if (exists) continue;
      const personal = isPersonalWorkspace(template.workspaceType);
      await db.insert(followups).values({
        title: template.title,
        workspaceType: template.workspaceType,
        projectId: personal ? null : template.projectId,
        companyId: personal ? null : template.companyId,
        personalCategory: template.personalCategory,
        personalAmountRial: personal ? template.personalAmountRial : null,
        personalFinanceNote: personal ? template.personalFinanceNote : "",
        priority: template.priority,
        ownerSide: template.ownerSide,
        assignee: template.assignee,
        sharedWithClient: false,
        dueDate,
        recurrenceRuleId: rule.id,
        parentId: template.parentId,
        status: "باز",
        isDone: false,
      });
      created++;
    }
    await db.update(followupRecurrence).set({ lastExpandedOn: dates[dates.length - 1] }).where(eq(followupRecurrence.id, rule.id));
  }
  return created;
}
