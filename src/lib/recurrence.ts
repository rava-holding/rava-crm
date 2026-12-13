import { and, eq, gte, inArray, isNull, lt, ne, or, sql } from "drizzle-orm";
import { actor, db, taskInput } from "@/db";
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

type Rule = typeof followupRecurrence.$inferSelect;

/** Dates (ISO) this rule still has to materialize up to `today`, plus whether the scan reached `today` (false when capped). */
export function occurrenceDates(rule: Rule, templateDue: string, today: string) {
  const anchor = templateDue || rule.lastExpandedOn || today;
  const from = rule.lastExpandedOn ? shiftDays(rule.lastExpandedOn, 1) : anchor;
  if (from > today) return { dates: [] as string[], scannedToToday: false };
  const out: string[] = [];
  let capped = false;
  for (const day of daysInclusive(from, today)) {
    if (rule.until && day > rule.until) break;
    if (matchesRule(rule, day, anchor)) out.push(day);
    if (out.length >= MAX_INSTANCES_PER_RULE) { capped = true; break; }
  }
  return { dates: out, scannedToToday: !capped };
}

/** Rules that may still need new occurrences (active rules, or expired rules not fully expanded through `until`). */
const pendingRulesWhere = (today: string) => or(
  and(lt(followupRecurrence.lastExpandedOn, today), or(eq(followupRecurrence.until, ""), gte(followupRecurrence.until, today))),
  and(ne(followupRecurrence.until, ""), lt(followupRecurrence.until, today), lt(followupRecurrence.lastExpandedOn, followupRecurrence.until)),
);

const pendingRules = (today: string) => db.select({ rule: followupRecurrence, template: followups })
  .from(followupRecurrence)
  .innerJoin(followups, and(eq(followups.id, followupRecurrence.templateFollowupId), isNull(followups.deletedAt)))
  .where(pendingRulesWhere(today));

const ADVISORY_LOCK = 727_001;

async function expand() {
  const today = todayISO();
  // Fast path: no transaction, no writes. This runs on every dashboard load / list_followups call.
  if (!(await pendingRules(today)).length) return 0;

  return db.transaction(async tx => {
    // Two server processes (or a restart overlap) must not both insert the same occurrence.
    await tx.execute(sql`select pg_advisory_xact_lock(${ADVISORY_LOCK})`);
    const rows = await tx.select({ rule: followupRecurrence, template: followups })
      .from(followupRecurrence)
      .innerJoin(followups, and(eq(followups.id, followupRecurrence.templateFollowupId), isNull(followups.deletedAt)))
      .where(pendingRulesWhere(today));
    const plans = rows.map(({ rule, template }) => {
      const horizon = rule.until && rule.until < today ? rule.until : today;
      return { rule, template, ...occurrenceDates(rule, template.dueDate, horizon) };
    });
    const allDates = [...new Set(plans.flatMap(p => p.dates))];
    const ruleIds = plans.filter(p => p.dates.length).map(p => p.rule.id);

    // One query for "which occurrences already exist" instead of one per (rule, date).
    const existing = new Set<string>();
    if (ruleIds.length && allDates.length) {
      const found = await tx.select({ rule: followups.recurrenceRuleId, due: followups.dueDate }).from(followups)
        .where(and(inArray(followups.recurrenceRuleId, ruleIds), inArray(followups.dueDate, allDates), isNull(followups.deletedAt)));
      for (const f of found) existing.add(`${f.rule}|${f.due}`);
    }

    const values: (typeof followups.$inferInsert)[] = [];
    for (const { rule, template, dates } of plans) {
      const personal = isPersonalWorkspace(template.workspaceType);
      for (const dueDate of dates) {
        if (existing.has(`${rule.id}|${dueDate}`)) continue;
        values.push({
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
          createdBy: template.createdBy, assigneeId: template.assigneeId, assignedBy: template.assignedBy,
          sharedWithClient: false,
          dueDate,
          recurrenceRuleId: rule.id,
          parentId: template.parentId,
          status: "باز",
          isDone: false,
        });
      }
    }
    for (let i = 0; i < values.length; i += 500) await tx.insert(actor() ? taskInput : followups).values(values.slice(i, i + 500));

    // Advance the cursor. When the scan reached today with no (more) matches we still move it to today, otherwise a rule with
    // no occurrence in the window would be re-scanned from its anchor on every single request.
    for (const p of plans) {
      const next = p.scannedToToday ? today : p.dates[p.dates.length - 1];
      if (next && next !== p.rule.lastExpandedOn) await tx.update(followupRecurrence).set({ lastExpandedOn: next }).where(eq(followupRecurrence.id, p.rule.id));
    }
    return values.length;
  });
}

let inflight: Promise<number> | null = null;

/** Materializes due recurring tasks. Concurrent callers in one process share a single run (no duplicate inserts, no stampede). */
export function expandRecurringFollowups() {
  if(actor()) return expand();
  inflight ??= expand().finally(() => { inflight = null; });
  return inflight;
}
