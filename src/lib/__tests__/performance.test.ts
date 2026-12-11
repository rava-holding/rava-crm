import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db, pool } from "@/db";
import { activities, companies, followupComments, followupRecurrence, followups, projects, reportComments, reportEmails, timeEntries } from "@/db/schema";
import { GET } from "@/app/api/crm/route";
import { SESSION_COOKIE, createSession } from "@/lib/auth";
import * as crm from "@/lib/crm";
import * as portal from "@/lib/portal";
import * as accounting from "@/lib/accounting";
import { expandRecurringFollowups } from "@/lib/recurrence";
import { currentMonth, jalaliMonthRange, shiftMonth, todayISO } from "@/lib/dates";
import { DASHBOARD_TIME_MONTHS } from "@/lib/constants";

// Regression guards for the performance work: payload shape (lazy data), query counts (no N+1) and recurrence idempotency.

let companyId: number, projectId: number;
const daysAgo = (n: number) => { const d = new Date(`${todayISO()}T12:00:00`); d.setDate(d.getDate() - n); return d.toISOString().slice(0, 10); };

beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followup_recurrence, followups, workspace_notes, note_categories, personal_categories, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت پرفورمنس" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "پروژه", client: "شرکت پرفورمنس", companyId }).returning({ id: projects.id });
});
afterEach(() => vi.restoreAllMocks());

async function adminGet(path: string) {
  const req = new NextRequest(`http://localhost${path}`);
  req.cookies.set(SESSION_COOKIE, await createSession());
  return GET(req);
}

/**
 * Counts pooled checkouts: every standalone statement (pg-pool's `query` checks a client out) and every transaction is exactly one.
 * Statements inside a transaction share its checkout, so they are not counted separately.
 */
async function countQueries<T>(fn: () => Promise<T>) {
  let n = 0;
  const connect = pool.connect.bind(pool) as (...args: unknown[]) => unknown;
  vi.spyOn(pool, "connect").mockImplementation(((...args: unknown[]) => { n++; return connect(...args); }) as never);
  const value = await fn();
  vi.restoreAllMocks();
  return { n, value };
}

describe("recurrence expansion", () => {
  async function recurringTemplate(title: string, freq: string, dueDaysAgo: number) {
    const t = await crm.createFollowup({ title, workspaceType: "PERSONAL", dueDate: daysAgo(dueDaysAgo) });
    await crm.setFollowupRecurrence(t.id, { freq, interval: 1 });
    return t;
  }

  it("creates each due occurrence exactly once, even for concurrent callers and repeated calls", async () => {
    const t = await recurringTemplate("دارو", "daily", 9);
    await Promise.all([expandRecurringFollowups(), expandRecurringFollowups(), expandRecurringFollowups()]);
    await expandRecurringFollowups();
    const rows = await db.select().from(followups).where(sql`${followups.recurrenceRuleId} is not null`);
    // template is due 9 days ago and already counts as the first day: occurrences for today-9 … today (inclusive) = 10 days.
    expect(rows.length).toBe(10);
    expect(new Set(rows.map(r => r.dueDate)).size).toBe(rows.length);
    const [rule] = await db.select().from(followupRecurrence);
    expect(rule.templateFollowupId).toBe(t.id);
    expect(rule.lastExpandedOn).toBe(todayISO());
  });

  it("does no writes and a single query when nothing is pending", async () => {
    await recurringTemplate("دارو", "daily", 2);
    await expandRecurringFollowups();
    const { n } = await countQueries(() => expandRecurringFollowups());
    expect(n).toBe(1);
  });

  it("advances the cursor even when a rule has no occurrence in the window (no re-scan from the anchor every request)", async () => {
    // Yearly rule anchored ~100 days ago: no occurrence between the anchor and today except the anchor itself.
    await recurringTemplate("سالانه", "yearly", 100);
    await expandRecurringFollowups();
    await db.update(followupRecurrence).set({ lastExpandedOn: daysAgo(50) });
    await expandRecurringFollowups();
    const [rule] = await db.select().from(followupRecurrence);
    expect(rule.lastExpandedOn).toBe(todayISO());
  });

  it("query count does not grow with the number of recurring rules (was an N+1)", async () => {
    const measure = async (rules: number) => {
      await db.execute(sql`truncate table followup_recurrence, followups restart identity cascade`);
      for (let i = 0; i < rules; i++) await recurringTemplate(`قانون ${i}`, "daily", 5);
      return (await countQueries(() => expandRecurringFollowups())).n;
    };
    const few = await measure(2);
    const many = await measure(15);
    expect(many).toBe(few);
  });
});

describe("dashboard payload", () => {
  it("does not ship activities, and sends only the newest comment of each task", async () => {
    await db.insert(activities).values([{ projectId, title: "جلسه ۱" }, { projectId, title: "جلسه ۲" }]);
    const task = await crm.createFollowup({ title: "کار", projectId });
    await db.insert(followupComments).values([{ followupId: task.id, body: "قدیمی", createdAt: new Date(Date.now() - 60_000) }, { followupId: task.id, body: "جدید" }]);

    const all = await crm.getAll();
    expect("activities" in all).toBe(false);
    expect(all.followupComments.map(c => c.body)).toEqual(["جدید"]);

    // ...and the lazy endpoints return the full data.
    const act = await (await adminGet(`/api/crm?scope=activities&projectId=${projectId}`)).json();
    expect(act.activities.map((a: { title: string }) => a.title).sort()).toEqual(["جلسه ۱", "جلسه ۲"]);
    const thread = await (await adminGet(`/api/crm?scope=comments&followupId=${task.id}`)).json();
    expect(thread.comments.map((c: { body: string }) => c.body)).toEqual(["جدید", "قدیمی"]);
  });

  it("windows time entries to recent months but keeps month/person/tag lookups complete, and older months load on demand", async () => {
    const oldDate = daysAgo(400), recentDate = daysAgo(1);
    await db.insert(timeEntries).values([
      { projectId, person: "علی", workDate: oldDate, minutes: 60, tags: ["قدیمی"] },
      { projectId, person: "سارا", workDate: recentDate, minutes: 90, tags: ["جدید", "قدیمی"] },
    ]);
    const data = await portal.getPortalAdminData();
    expect(data.timeEntries.map(e => e.workDate)).toEqual([recentDate]);
    expect(data.timeMeta.months).toContain(portal.jalaliMonthOf(oldDate));
    expect(data.timeMeta.people).toEqual(["سارا", "علی"].sort());
    expect(data.timeMeta.tags[0]).toBe("قدیمی"); // used twice → first

    const month = portal.jalaliMonthOf(oldDate);
    const res = await (await adminGet(`/api/crm?scope=time&month=${month}`)).json();
    expect(res.timeEntries.map((e: { workDate: string }) => e.workDate)).toEqual([oldDate]);
    expect((await adminGet("/api/crm?scope=time&month=bad")).status).toBe(400);
  });

  it("month filter in SQL returns exactly what the in-memory month filter would", async () => {
    const dates = Array.from({ length: 70 }, (_, i) => daysAgo(i * 3));
    await db.insert(timeEntries).values(dates.map(workDate => ({ projectId, person: "x", workDate, minutes: 30 })));
    const everything = await portal.listTimeEntries();
    for (const month of [currentMonth(), shiftMonth(currentMonth(), -1), shiftMonth(currentMonth(), -3)]) {
      const viaSql = (await portal.listTimeEntries({ month })).map(e => e.id).sort((a, b) => a - b);
      const viaJs = everything.filter(e => portal.jalaliMonthOf(e.workDate) === month).map(e => e.id).sort((a, b) => a - b);
      expect(viaSql).toEqual(viaJs);
      expect(viaSql.length).toBeGreaterThan(0);
    }
    expect(jalaliMonthRange("nope")).toBeNull();
    expect(DASHBOARD_TIME_MONTHS).toBeGreaterThan(1);
  });

  it("monthMinutesByCompany and listTags agree with the entries", async () => {
    await db.insert(timeEntries).values([
      { projectId, person: "a", workDate: todayISO(), minutes: 60, tags: ["x", "y"] },
      { projectId, person: "b", workDate: todayISO(), minutes: 30, tags: ["x"] },
      { projectId, person: "b", workDate: daysAgo(500), minutes: 30, tags: ["z"] },
    ]);
    expect((await portal.monthMinutesByCompany())[companyId]).toBe(90);
    expect(await portal.listTags()).toEqual([{ name: "x", uses: 2 }, { name: "y", uses: 1 }, { name: "z", uses: 1 }]);
  });

  it("keeps only the last 12 thread comments per company and the latest report email per company", async () => {
    await db.insert(reportComments).values(Array.from({ length: 20 }, (_, i) => ({ companyId, month: "1405-01", authorKind: "owner", authorName: "o", body: `c${i}`, createdAt: new Date(Date.now() + i * 1000) })));
    await db.insert(reportEmails).values([
      { companyId, weekStart: "2026-01-01", weekEnd: "2026-01-07", recipients: "a@b.c", totalMinutes: 1, sentAt: new Date(Date.now() - 5000) },
      { companyId, weekStart: "2026-01-08", weekEnd: "2026-01-14", recipients: "a@b.c", totalMinutes: 2, sentAt: new Date() },
    ]);
    const data = await portal.getPortalAdminData();
    expect(data.reportComments.map(c => c.body)).toEqual(Array.from({ length: 12 }, (_, i) => `c${i + 8}`));
    expect(data.reportEmails).toHaveLength(1);
    expect(data.reportEmails[0].totalMinutes).toBe(2);
    expect("rn" in data.reportComments[0]).toBe(false);
  });

  it("dashboard query count is constant w.r.t. data volume (no per-row queries)", async () => {
    const run = () => countQueries(async () => { await Promise.all([crm.getAll(), portal.getPortalAdminData(), accounting.getAccountingData()]); });
    const small = (await run()).n;
    for (let i = 0; i < 30; i++) {
      const [c] = await db.insert(companies).values({ name: `شرکت ${i}` }).returning({ id: companies.id });
      const [p] = await db.insert(projects).values({ name: `p${i}`, client: "x", companyId: c.id }).returning({ id: projects.id });
      const t = await crm.createFollowup({ title: `t${i}`, projectId: p.id });
      await db.insert(followupComments).values({ followupId: t.id, body: "x" });
      await db.insert(timeEntries).values({ projectId: p.id, person: "x", workDate: todayISO(), minutes: 30 });
    }
    const big = (await run()).n;
    expect(big).toBe(small);
    expect(big).toBeLessThanOrEqual(30);
  });
});
