import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/db";
import { ownerActivityLog, followups } from "@/db/schema";
import { eq, sql } from "drizzle-orm";
import * as crm from "@/lib/crm";
import { POST } from "@/app/api/mcp/route";
import { todayISO, toJalaliISO } from "@/lib/dates";

let rpcId = 0;
async function rpc(name: string, args: Record<string, unknown>, authenticated = true) {
  const res = await POST(new Request("http://localhost/mcp", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      ...(authenticated ? { authorization: `Bearer ${process.env.MCP_TOKEN}` } : {}),
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  }));
  if (!authenticated) return { status: res.status };
  const raw = await res.text();
  const line = raw.split("\n").find(l => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : raw);
  return { status: res.status, isError: !!msg.result.isError, json: JSON.parse(msg.result.content[0].text) };
}

beforeEach(async () => {
  await db.execute(sql`truncate table owner_activity_log, followups, workspace_notes restart identity cascade`);
});

describe("owner-only daily activity history", () => {
  it("captures task edits and completion exactly once, with rollback and no-op protection", async () => {
    const task = await crm.createFollowup({ title: "پیگیری قرارداد" });
    await crm.updateFollowup(task.id, { dueDate: "2099-01-01" });
    await crm.updateFollowup(task.id, { dueDate: "2099-01-01" });
    await crm.setFollowupDone(task.id, true);
    await expect(db.transaction(async tx => {
      await tx.update(followups).set({ title: "rolled back" }).where(eq(followups.id, task.id));
      throw new Error("rollback");
    })).rejects.toThrow("rollback");
    const result = await crm.listDailyActivity();
    const events = result.events.filter(e => e.entity === "followups" && e.entityId === task.id);
    expect(events.map(e => e.action)).toEqual(["completed", "updated", "created"]);
    expect(events[1].changedFields).toContain("due_date");
    expect(events[1].details.dueDate).toBe("2099-01-01");
    expect(JSON.stringify(events)).not.toContain("rolled back");
  });

  it("keeps personal history and its current context out of BUSINESS scope", async () => {
    const note = await crm.logDailyActivity({ title: "خصوصی", body: "private details", workspaceType: "PERSONAL" });
    const business = await crm.listDailyActivity({ workspaceType: "BUSINESS" });
    expect(JSON.stringify(business)).not.toContain("خصوصی");
    expect(JSON.stringify(business)).not.toContain("private details");
    const personal = await crm.listDailyActivity({ workspaceType: "PERSONAL" });
    const event = personal.events.find(e => e.entity === "workspace_notes" && e.entityId === note.id);
    expect(event).toMatchObject({ workspaceType: "PERSONAL", projectId: null, companyId: null, currentContext: "private details" });
    expect(event?.details).not.toHaveProperty("body");
    const task = await crm.createFollowup({ title: "تسک منتقل‌شده" });
    await crm.migrateFollowupWorkspace(task.id, "PERSONAL");
    expect((await crm.listDailyActivity({ workspaceType: "BUSINESS" })).events.some(e => e.entity === "followups" && e.entityId === task.id)).toBe(false);
  });

  it("uses Tehran midnight and supports stable pagination and Jalali input", async () => {
    await db.insert(ownerActivityLog).values([
      { at: new Date("2026-12-11T20:29:59Z"), entity: "test", entityId: 1, action: "created", workspaceType: "BUSINESS" },
      { at: new Date("2026-12-11T20:30:00Z"), entity: "test", entityId: 2, action: "created", workspaceType: "BUSINESS" },
      { at: new Date("2026-12-12T20:29:59Z"), entity: "test", entityId: 3, action: "created", workspaceType: "BUSINESS" },
      { at: new Date("2026-12-12T20:30:00Z"), entity: "test", entityId: 4, action: "created", workspaceType: "BUSINESS" },
    ]);
    const first = await crm.listDailyActivity({ date: "1405-09-21", limit: 1 });
    expect(first.date).toBe("2026-12-12");
    expect(first.events.map(e => e.entityId)).toEqual([3]);
    expect(first.nextBeforeId).not.toBeNull();
    const second = await crm.listDailyActivity({ date: first.date, limit: 1, beforeId: first.nextBeforeId! });
    expect(second.events.map(e => e.entityId)).toEqual([2]);
    expect(second.nextBeforeId).toBeNull();
    await expect(crm.listDailyActivity({ date: "2026-02-31" })).rejects.toThrow();
  });

  it("exposes the tools through authenticated MCP only", async () => {
    expect((await rpc("list_daily_activity", {}, false)).status).toBe(401);
    const logged = await rpc("log_daily_activity", { title: "انجام کار شخصی", body: "توضیح", workspaceType: "PERSONAL" });
    expect(logged.isError).toBe(false);
    const result = await rpc("list_daily_activity", { date: toJalaliISO(todayISO()), workspaceType: "PERSONAL" });
    expect(result.isError).toBe(false);
    expect(result.json.events).toEqual(expect.arrayContaining([expect.objectContaining({ entity: "workspace_notes", currentContext: "توضیح" })]));
  });
});
