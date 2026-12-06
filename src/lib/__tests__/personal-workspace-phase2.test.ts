import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, followups, projects } from "@/db/schema";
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
  return { isError: !!msg.result.isError, json: JSON.parse(text) };
}

let projectId: number, companyId: number;

beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followup_recurrence, followups, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت آزمایشی" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "پروژه", client: "شرکت", companyId }).returning({ id: projects.id });
});

describe("personal workspace phase 2", () => {
  it("stores personal finance on PERSONAL tasks only", async () => {
    const row = await crm.createFollowup({ title: "حقوق خانواده", workspaceType: "PERSONAL", personalAmountRial: 12_000_000, personalFinanceNote: "اجاره" });
    expect(row.personalAmountRial).toBe(12_000_000);
    const biz = await crm.createFollowup({ title: "کاری", projectId, personalAmountRial: 99, personalFinanceNote: "x" });
    expect(biz.personalAmountRial).toBeNull();
    expect(biz.personalFinanceNote).toBe("");
  });

  it("never exposes personal finance fields in client reports", async () => {
    await crm.createFollowup({ title: "مخفی مالی", workspaceType: "PERSONAL", personalAmountRial: 9_999_999, personalFinanceNote: "رمز" });
    const report = await portal.buildReport(companyId, { kind: "all" });
    const blob = JSON.stringify(report);
    expect(blob).not.toContain("۹۹۹۹۹۹۹");
    expect(blob).not.toContain("9999999");
    expect(blob).not.toContain("رمز");
  });

  it("materializes daily recurring instances via list_followups", async () => {
    const template = await crm.createFollowup({ title: "دارو", workspaceType: "PERSONAL", dueDate: todayISO() });
    await crm.setFollowupRecurrence(template.id, { freq: "daily", interval: 1 });
    const list = (await rpc("list_followups", { scope: "all", workspaceType: "PERSONAL" })).json as { title: string; recurrenceRuleId: number | null }[];
    expect(list.filter(t => t.title === "دارو").length).toBeGreaterThanOrEqual(1);
    expect(list.some(t => t.recurrenceRuleId != null)).toBe(true);
  });
});