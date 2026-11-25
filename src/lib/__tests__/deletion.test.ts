import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { activities, auditLog, companies, followups, invoices, payments, projects, reportApprovals, reportEmails, timeEntries } from "@/db/schema";
import { POST } from "@/app/api/mcp/route";
import * as portal from "@/lib/portal";
import * as crm from "@/lib/crm";

const TOKEN = process.env.MCP_TOKEN!;
let rpcId = 0;

async function rpc(name: string, args: Record<string, unknown>, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) {
  const res = await POST(new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  }));
  if (res.status !== 200) return { status: res.status } as { status: number; isError?: boolean; text?: string; json?: any };
  const raw = await res.text();
  const line = raw.split("\n").find(l => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : raw);
  const text: string = msg.result.content[0].text;
  let json: any; try { json = JSON.parse(text); } catch { /* plain error text */ }
  return { status: 200, isError: !!msg.result.isError, text, json };
}

/** Runs the two-step flow: asks, then confirms with the returned token. */
async function deleteConfirmed(tool: string, id: number) {
  const first = await rpc(tool, { id });
  expect(first.json?.status).toBe("confirmation_required");
  return rpc(tool, { id, confirm_token: first.json.confirm_token });
}

let companyId: number, projectId: number;
beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followups, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت آزمایشی" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "پروژه آزمایشی", client: "شرکت آزمایشی", companyId }).returning({ id: projects.id });
});

const addEntry = async (workDate: string, minutes = 120) =>
  (await db.insert(timeEntries).values({ projectId, person: "امید", workDate, minutes, description: "کار آزمایشی" }).returning())[0];

describe("task sheet over MCP", () => {
  it("creates independent and nested tasks, rejects cycles, and hides snoozed tasks", async () => {
    const root = (await rpc("create_followup", { title: "تسک مستقل" })).json;
    expect(root).toMatchObject({ projectId: null, companyId: null, status: "باز" });
    const child = (await rpc("create_followup", { title: "زیرتسک مشتری", parentId: root.id, companyId })).json;
    const leaf = (await rpc("create_followup", { title: "زیرتسک پروژه", parentId: child.id, projectId })).json;
    expect(child).toMatchObject({ parentId: root.id, companyId });
    expect(leaf).toMatchObject({ parentId: child.id, projectId });
    expect((await rpc("update_followup", { followupId: root.id, parentId: leaf.id })).isError).toBe(true);
    expect((await rpc("delete_followup", { id: root.id })).isError).toBe(true);

    const list = async (includeSnoozed: boolean) =>
      (await rpc("list_followups", { parentId: child.id, includeSnoozed })).json;
    expect((await rpc("snooze_followup", { followupId: leaf.id, hours: 1 })).json.snoozedUntil).toBeTruthy();
    expect(await list(false)).toEqual([]);
    expect(await list(true)).toMatchObject([{ id: leaf.id, status: "باز" }]);
    expect((await rpc("snooze_followup", { followupId: leaf.id, snoozedUntil: "" })).json.snoozedUntil).toBeNull();
    expect(await list(false)).toMatchObject([{ id: leaf.id }]);
    expect((await rpc("update_followup", { followupId: leaf.id, status: "انجام‌شده" })).json)
      .toMatchObject({ isDone: true, status: "انجام‌شده" });
  });

  it("supports on-hold and cancelled statuses", async () => {
    const t = (await rpc("create_followup", { title: "تسک قابل لغو" })).json;
    expect((await rpc("update_followup", { followupId: t.id, status: "معلق" })).json)
      .toMatchObject({ status: "معلق", isDone: false });
    expect((await rpc("update_followup", { followupId: t.id, status: "لغوشده" })).json)
      .toMatchObject({ status: "لغوشده", isDone: true });
    // cancelled tasks leave the open scope
    expect((await rpc("list_followups", { scope: "open" })).json).toEqual([]);
    expect((await rpc("list_followups", { scope: "all", status: "لغوشده" })).json).toMatchObject([{ id: t.id }]);
    // cancellation is reversible
    expect((await rpc("update_followup", { followupId: t.id, status: "باز" })).json)
      .toMatchObject({ status: "باز", isDone: false });
  });

  it("cancelled work never counts as completed in client reports; on-hold work is not pushed as next", async () => {
    const cancelled = (await rpc("create_followup", { title: "کار لغوشده", projectId, sharedWithClient: true })).json;
    await rpc("update_followup", { followupId: cancelled.id, status: "لغوشده" });
    const done = (await rpc("create_followup", { title: "کار انجام‌شده", projectId, sharedWithClient: true })).json;
    await rpc("update_followup", { followupId: done.id, status: "انجام‌شده" });
    const held = (await rpc("create_followup", { title: "کار معلق", projectId, sharedWithClient: true, ownerSide: "client" })).json;
    await rpc("update_followup", { followupId: held.id, status: "معلق" });
    const report = await portal.buildReport(companyId, { kind: "all" });
    expect(report.completedTasks.map(x => x.id)).toEqual([done.id]);
    expect(report.clientTasksOpen).toHaveLength(0);
  });
});

describe("delete_time_entry", () => {
  it("first call only returns a summary + token and deletes nothing", async () => {
    const e = await addEntry("2026-10-31");
    const r = await rpc("delete_time_entry", { id: e.id });
    expect(r.json.status).toBe("confirmation_required");
    expect(r.json.confirm_token).toBeTruthy();
    expect(r.json.willDelete).toMatchObject({ id: e.id, title: "کار آزمایشی", workDateJalali: "1405-08-09", project: "پروژه آزمایشی", company: "شرکت آزمایشی" });
    expect(await portal.listTimeEntries({ companyId })).toHaveLength(1);
  });

  it("deletes after confirmation, and hours drop from the summary and the report", async () => {
    const keep = await addEntry("2026-10-31", 60);
    const gone = await addEntry("2026-10-31", 120);
    expect((await portal.getTimeSummary(companyId, "1405-08")).monthMinutes).toBe(180);
    const r = await deleteConfirmed("delete_time_entry", gone.id);
    expect(r.json.status).toBe("deleted");
    expect(r.json.deleted.id).toBe(gone.id);
    expect(r.json.deletedAtJalali).toBeTruthy();
    expect((await portal.getTimeSummary(companyId, "1405-08")).monthMinutes).toBe(60);
    expect((await portal.buildReport(companyId, { kind: "all" })).totalMinutes).toBe(60);
    expect((await portal.listTimeEntries({ companyId })).map(x => x.id)).toEqual([keep.id]);
    // soft delete: the row is still there, and the audit log says who/when/what
    expect(await db.select().from(timeEntries)).toHaveLength(2);
    const [log] = await db.select().from(auditLog);
    expect(log).toMatchObject({ actor: "owner-mcp", action: "delete", entity: "timeEntry", entityId: gone.id });
  });

  it("rejects a wrong, reused, or mismatched token", async () => {
    const a = await addEntry("2026-10-31"), b = await addEntry("2026-10-30");
    const first = await rpc("delete_time_entry", { id: a.id });
    expect((await rpc("delete_time_entry", { id: b.id, confirm_token: first.json.confirm_token })).isError).toBe(true);
    expect((await rpc("delete_time_entry", { id: a.id, confirm_token: "garbage" })).isError).toBe(true);
    expect((await rpc("delete_followup", { id: a.id, confirm_token: first.json.confirm_token })).isError).toBe(true);
    expect((await rpc("delete_time_entry", { id: a.id, confirm_token: first.json.confirm_token })).json.status).toBe("deleted");
    const reuse = await rpc("delete_time_entry", { id: a.id, confirm_token: first.json.confirm_token });
    expect(reuse.isError).toBe(true);
    expect(await portal.listTimeEntries({ companyId })).toHaveLength(1);
  });

  it("refuses hours in a month the client approved", async () => {
    const e = await addEntry("2026-10-31");
    await db.insert(reportApprovals).values({ companyId, month: "1405-08", approvedMinutes: 120 });
    const r = await rpc("delete_time_entry", { id: e.id });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("تایید کرده");
    expect(await portal.listTimeEntries({ companyId })).toHaveLength(1);
  });

  it("refuses hours inside an emailed report period", async () => {
    const e = await addEntry("2026-10-31");
    await db.insert(reportEmails).values({ companyId, weekStart: "2026-10-24", weekEnd: "2026-10-30", recipients: "a@b.c", totalMinutes: 0 });
    expect((await rpc("delete_time_entry", { id: e.id })).isError).toBe(false); // 31st is outside that week
    await db.insert(reportEmails).values({ companyId, weekStart: "2026-10-31", weekEnd: "2026-11-06", recipients: "a@b.c", totalMinutes: 120 });
    const r = await rpc("delete_time_entry", { id: e.id });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("ایمیل");
  });
});

describe("chain deletes", () => {
  it("refuses a project that still has an activity, then allows it once empty", async () => {
    const [a] = await db.insert(activities).values({ projectId, title: "جلسه" }).returning();
    const r = await rpc("delete_project", { id: projectId });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("فعالیت");
    expect((await deleteConfirmed("delete_activity", a.id)).json.status).toBe("deleted");
    expect((await deleteConfirmed("delete_project", projectId)).json.status).toBe("deleted");
    expect(await crm.listProjects()).toHaveLength(0);
  });

  it("refuses a company that still has a project", async () => {
    const r = await rpc("delete_company", { id: companyId });
    expect(r.isError).toBe(true);
    expect(r.text).toContain("پروژه");
  });

  it("deleted followups disappear from lists and the client portal", async () => {
    const [f] = await db.insert(followups).values({ projectId, title: "پیگیری", sharedWithClient: true }).returning();
    expect(await crm.listFollowups("all")).toHaveLength(1);
    expect((await deleteConfirmed("delete_followup", f.id)).json.status).toBe("deleted");
    expect(await crm.listFollowups("all")).toHaveLength(0);
    expect((await portal.buildReport(companyId, { kind: "all" })).clientTasksOpen).toHaveLength(0);
  });
});

describe("invoices and payments", () => {
  const invoice = (status: string) => db.insert(invoices).values({ number: `T-${status}`, status, companyId, projectId, issueDate: "2026-10-31" }).returning();
  it("deletes drafts only", async () => {
    const [issued] = await invoice("صادرشده"), [draft] = await invoice("پیش‌نویس");
    expect((await rpc("delete_invoice", { id: issued.id })).isError).toBe(true);
    expect((await deleteConfirmed("delete_invoice", draft.id)).json.status).toBe("deleted");
  });
  it("never deletes registered payments over MCP", async () => {
    const [p] = await db.insert(payments).values({ companyId, paidOn: "2026-10-31", amount: 1000 }).returning();
    const r = await rpc("delete_payment", { id: p.id });
    expect(r.isError).toBe(true);
    expect(await db.select().from(payments)).toHaveLength(1);
  });
});

describe("authorization", () => {
  it("is not reachable without the owner token (client users have no MCP access)", async () => {
    const e = await addEntry("2026-10-31");
    for (const headers of [{} as Record<string, string>, { authorization: "Bearer not-the-token" }, { cookie: "crm_client=whatever" }, { authorization: "Bearer client@example.com" }]) {
      expect((await rpc("delete_time_entry", { id: e.id }, headers)).status).toBe(401);
    }
    expect(await portal.listTimeEntries({ companyId })).toHaveLength(1);
  });
});
