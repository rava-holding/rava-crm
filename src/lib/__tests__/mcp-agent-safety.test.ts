import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { clientUsers, companies, projects } from "@/db/schema";
import { POST as mcpBearerPost } from "@/app/api/mcp/route";
import { todayISO, addDaysISO } from "@/lib/dates";

const TOKEN = process.env.MCP_TOKEN!;
let rpcId = 0;

function parseBody(raw: string) {
  const dataLine = raw.split("\n").map(l => l.trim()).filter(l => l.startsWith("data:")).pop();
  return JSON.parse(dataLine ? dataLine.slice(5).trim() : raw);
}

async function rawRpc(method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }) {
  const res = await mcpBearerPost(new Request("http://localhost/api/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }),
  }));
  const raw = await res.text();
  return { status: res.status, headers: res.headers, raw, msg: res.status === 200 ? parseBody(raw) : null };
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
  const res = await rawRpc("tools/call", { name, arguments: args });
  expect(res.status).toBe(200);
  if (res.msg.error) {
    return { isError: true, protocolError: res.msg.error, text: String(res.msg.error.message ?? ""), json: null as any };
  }
  const content = res.msg.result.content;
  expect(Array.isArray(content)).toBe(true);
  expect(typeof content[0]?.text).toBe("string");
  const text: string = content[0].text;
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* plain text message */ }
  return { isError: !!res.msg.result.isError, protocolError: null, text, json };
}

let companyId: number;
let projectId: number;

beforeEach(async () => {
  await db.execute(sql`truncate table mcp_requests, invoices, invoice_lines, mcp_confirm_used, report_emails, report_comments, client_users, time_entries, followups, activities, projects, companies restart identity cascade`);
  [{ id: companyId }] = await db.insert(companies).values({ name: "Acme" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "P", client: "Acme", companyId }).returning({ id: projects.id });
});

describe("MCP agent safety", () => {
  it("rejects unknown arguments instead of dropping them", async () => {
    const bad = await callTool("create_followup", { title: "t", due: "1405-10-10" });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("due");
    expect((await callTool("list_followups", { scope: "all" })).json).toHaveLength(0);
  });

  it("creates once per requestKey, including concurrent retries", async () => {
    const args = { projectId, hours: 1, description: "work", requestKey: "retry-key-0001" };
    const [a, b] = await Promise.all([callTool("log_time", args), callTool("log_time", args)]);
    expect(a.json.id).toBe(b.json.id);
    expect((await callTool("list_time_entries", { projectId })).json.entryCount).toBe(1);
    expect((await callTool("log_time", { ...args, hours: 2 })).isError).toBe(true);
    // A failed operation does not consume its key.
    const key = "retry-key-0002";
    expect((await callTool("create_followup", { title: "t", projectId: 999, requestKey: key })).isError).toBe(true);
    expect((await callTool("create_followup", { title: "t", projectId, requestKey: key })).isError).toBe(false);
  });

  it("issues an invoice only after confirmation, also with a requestKey", async () => {
    await callTool("update_seller_profile", { name: "Seller", nationalId: "1234567890", address: "Tehran" });
    const args = { companyId, status: "صادرشده", requestKey: "invoice-key-001", lines: [{ description: "x", unitPrice: 1000 }] };
    const ask = await callTool("create_invoice", args);
    expect(ask.json.status).toBe("confirmation_required");
    expect((await callTool("list_invoices", {})).json).toHaveLength(0);
    const done = await callTool("create_invoice", { ...args, confirm_token: ask.json.confirm_token });
    expect(done.json.status).not.toBe("confirmation_required");
    await callTool("create_invoice", args);
    expect(done.isError).toBe(false);
    expect((await callTool("list_invoices", {})).json).toHaveLength(1);
  });

  it("shows later and undated tasks in the overview", async () => {
    await callTool("create_followup", { title: "later", dueDate: addDaysISO(30) });
    await callTool("create_followup", { title: "undated" });
    await callTool("create_followup", { title: "today", dueDate: todayISO() });
    const { followups } = (await callTool("crm_overview", {})).json;
    expect(followups.later.count).toBe(1);
    expect(followups.noDueDate.count).toBe(1);
    expect(followups.today).toHaveLength(1);
  });

  it("pages lists and shortens long activity text", async () => {
    for (let i = 0; i < 3; i++) await callTool("create_followup", { title: "t" + i });
    expect((await callTool("list_followups", { limit: 2 })).json).toHaveLength(2);
    expect((await callTool("list_followups", { limit: 2, offset: 2 })).json).toHaveLength(1);
    const content = "x".repeat(1000);
    const made = await callTool("log_activity", { projectId, title: "m", content });
    const [short] = (await callTool("list_activities", { projectId })).json;
    expect(short.content).toHaveLength(200);
    expect(short.contentTruncated).toBe(true);
    expect((await callTool("get_activity", { activityId: made.json.id })).json.content).toBe(content);
  });

  it("requires a token bound to the input before replying to a client", async () => {
    const args = { companyId, body: "hello" };
    const ask = await callTool("reply_to_report_comment", args);
    expect(ask.json.status).toBe("confirmation_required");
    expect((await callTool("list_report_comments", { companyId })).json).toHaveLength(0);
    const token = ask.json.confirm_token;
    expect((await callTool("reply_to_report_comment", { ...args, body: "changed", confirm_token: token })).isError).toBe(true);
    expect((await callTool("reply_to_report_comment", { ...args, confirm_token: token })).isError).toBe(false);
    expect((await callTool("reply_to_report_comment", { ...args, confirm_token: token })).isError).toBe(true);
  });

  it("asks before emailing a report and binds the token to the recipient", async () => {
    await db.insert(clientUsers).values({ companyId, email: "a@client.test", name: "A", isPrimary: true });
    const ask = await callTool("send_report", { companyId });
    expect(ask.json.status).toBe("confirmation_required");
    expect(ask.json.willDo.to).toBe("a@client.test");
    await db.update(clientUsers).set({ email: "other@client.test" });
    const changed = await callTool("send_report", { companyId, confirm_token: ask.json.confirm_token });
    expect(changed.isError).toBe(true);
  });
});
