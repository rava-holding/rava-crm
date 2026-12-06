import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { personalCategories } from "@/db/schema";
import { POST } from "@/app/api/mcp/route";
import * as crm from "@/lib/crm";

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
  return JSON.parse(msg.result.content[0].text);
}

beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followup_recurrence, followups, personal_categories, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  await db.insert(personalCategories).values([{ name: "خانواده" }, { name: "سلامت" }]);
});

describe("personal categories", () => {
  it("lists and creates categories via MCP", async () => {
    const list = await rpc("list_personal_categories", {}) as { name: string }[];
    expect(list.map(c => c.name)).toEqual(["خانواده", "سلامت"]);
    const created = await rpc("create_personal_category", { name: "ورزش" }) as { name: string };
    expect(created.name).toBe("ورزش");
    const again = await rpc("create_personal_category", { name: "ورزش" }) as { name: string };
    expect(again.name).toBe("ورزش");
    const list2 = await rpc("list_personal_categories", {}) as { name: string }[];
    expect(list2.map(c => c.name)).toContain("ورزش");
  });

  it("auto-registers category when assigning on PERSONAL followup", async () => {
    await crm.createFollowup({ title: "دویدن", workspaceType: "PERSONAL", personalCategory: "ورزش" });
    const rows = await crm.listPersonalCategories();
    expect(rows.map(r => r.name)).toContain("ورزش");
  });
});