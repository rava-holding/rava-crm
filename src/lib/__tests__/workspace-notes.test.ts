import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { noteCategories } from "@/db/schema";
import { POST } from "@/app/api/mcp/route";
import * as crm from "@/lib/crm";
import { NOTE_CATEGORIES } from "@/lib/constants";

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
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followup_recurrence, followups, workspace_notes, note_categories, personal_categories, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  await db.insert(noteCategories).values(NOTE_CATEGORIES.map(name => ({ name })));
});

describe("workspace notes", () => {
  it("lists categories and creates categorized notes via MCP", async () => {
    const cats = await rpc("list_note_categories", {}) as { name: string }[];
    expect(cats.length).toBeGreaterThanOrEqual(NOTE_CATEGORIES.length);
    const note = await rpc("create_workspace_note", { body: "یادآوری: پیگیری قرارداد آواکتان", category: "پیگیری داخلی" }) as { id: number; category: string; authorSource: string };
    expect(note.category).toBe("پیگیری داخلی");
    expect(note.authorSource).toBe("mcp");
    const listed = await rpc("list_workspace_notes", { category: "پیگیری داخلی" }) as { id: number }[];
    expect(listed.some(n => n.id === note.id)).toBe(true);
  });

  it("ensures new category when creating note from crm", async () => {
    await crm.createWorkspaceNote({ title: "ایده", body: "داشبورد مالی شخصی", category: "ایده و طرح", workspaceType: "PERSONAL" });
    const rows = await crm.listNoteCategories();
    expect(rows.map(r => r.name)).toContain("ایده و طرح");
    const personal = await crm.listWorkspaceNotes({ workspaceType: "PERSONAL" });
    expect(personal).toHaveLength(1);
    expect(personal[0].workspaceType).toBe("PERSONAL");
    expect(personal[0].projectId).toBeNull();
  });
});