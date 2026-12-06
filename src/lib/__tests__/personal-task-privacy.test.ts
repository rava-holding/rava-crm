import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, followups, projects } from "@/db/schema";
import { eq } from "drizzle-orm";
import { POST } from "@/app/api/mcp/route";
import * as portal from "@/lib/portal";
import * as crm from "@/lib/crm";
import { todayISO } from "@/lib/dates";

const TOKEN = process.env.MCP_TOKEN!;
let rpcId = 0;

async function rpc(name: string, args: Record<string, unknown>) {
  const res = await POST(new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  }));
  const raw = await res.text();
  const line = raw.split("\n").find(l => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : raw);
  const text: string = msg.result.content[0].text;
  let json: unknown;
  try { json = JSON.parse(text); } catch { json = text; }
  return { isError: !!msg.result.isError, json, text };
}

let companyId: number, projectId: number;
const SECRET_TITLE = "کار شخصی مخفی نباید در گزارش باشد";

beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followups, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت آزمایشی" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "پروژه آزمایشی", client: "شرکت آزمایشی", companyId }).returning({ id: projects.id });
});

describe("personal workspace privacy", () => {
  it("list_followups without workspaceType omits PERSONAL tasks", async () => {
    const personal = (await rpc("create_followup", { title: SECRET_TITLE, workspaceType: "PERSONAL" })).json as { id: number };
    (await rpc("create_followup", { title: "تسک کاری", projectId })).json;
    const list = (await rpc("list_followups", { scope: "all" })).json as { id: number; title: string }[];
    expect(list.map(t => t.id)).not.toContain(personal.id);
    expect(list.some(t => t.title === SECRET_TITLE)).toBe(false);
    const personalList = (await rpc("list_followups", { scope: "all", workspaceType: "PERSONAL" })).json as { id: number }[];
    expect(personalList.map(t => t.id)).toContain(personal.id);
  });

  it("list_followups with workspaceType ALL includes both BUSINESS and PERSONAL", async () => {
    const personal = (await rpc("create_followup", { title: SECRET_TITLE, workspaceType: "PERSONAL" })).json as { id: number };
    const biz = (await rpc("create_followup", { title: "تسک کاری", projectId })).json as { id: number };
    const all = (await rpc("list_followups", { scope: "all", workspaceType: "ALL" })).json as { id: number }[];
    const ids = all.map(t => t.id);
    expect(ids).toContain(personal.id);
    expect(ids).toContain(biz.id);
  });

  it("PERSONAL tasks never appear in client reports even if sharedWithClient is requested", async () => {
    await crm.createFollowup({ title: SECRET_TITLE, workspaceType: "PERSONAL", sharedWithClient: true });
    const biz = await crm.createFollowup({ title: "کار مشترک با کارفرما", projectId, sharedWithClient: true });
    const report = await portal.buildReport(companyId, { kind: "all" });
    const titles = [...report.clientTasksOpen, ...report.completedTasks, ...report.teamTasksNext].map(t => t.title);
    expect(titles).toContain("کار مشترک با کارفرما");
    expect(titles).not.toContain(SECRET_TITLE);
    expect([...report.clientTasksOpen, ...report.teamTasksNext, ...report.completedTasks].map(t => t.id)).toContain(biz.id);
    const [row] = await db.select({ sharedWithClient: followups.sharedWithClient }).from(followups).where(eq(followups.title, SECRET_TITLE));
    expect(row?.sharedWithClient).toBe(false);
  });

  it("my_day scope only works for PERSONAL workspace", async () => {
    const today = todayISO();
    await crm.createFollowup({ title: "پین امروز", workspaceType: "PERSONAL", myDayOn: today });
    await crm.createFollowup({ title: "موعد امروز", workspaceType: "PERSONAL", dueDate: today });
    await crm.createFollowup({ title: "فردا", workspaceType: "PERSONAL", dueDate: "2099-01-01" });
    expect((await rpc("list_followups", { scope: "my_day", workspaceType: "BUSINESS" })).isError).toBe(true);
    const day = (await rpc("list_followups", { scope: "my_day", workspaceType: "PERSONAL" })).json as { title: string }[];
    expect(day.map(t => t.title).sort()).toEqual(["موعد امروز", "پین امروز"].sort());
  });

  it("migration moves orphan BUSINESS tasks to PERSONAL and clears client links", async () => {
    const orphan = (await rpc("create_followup", { title: "تسک یتیم", sharedWithClient: true })).json as { id: number };
    const candidates = (await rpc("list_followup_migration_candidates", {})).json as { id: number }[];
    expect(candidates.map(c => c.id)).toContain(orphan.id);
    const migrated = (await rpc("migrate_followup_workspace", { followupId: orphan.id, workspaceType: "PERSONAL", includeChildren: true })).json as { workspaceType: string; projectId: null; sharedWithClient: boolean };
    expect(migrated).toMatchObject({ workspaceType: "PERSONAL", projectId: null, sharedWithClient: false });
    expect((await crm.listFollowupMigrationCandidates()).map(r => r.id)).not.toContain(orphan.id);
  });
});