import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { asStaff, db, Forbidden } from "@/db";
import { benefitEntries, staff } from "@/db/schema";
import { inArray, sql } from "drizzle-orm";
import { listBenefits, postBenefit, reverseBenefit } from "@/lib/benefits";
import { todayISO } from "@/lib/dates";
import { createSession, SESSION_COOKIE } from "@/lib/auth";
import { GET, POST } from "@/app/api/benefits/route";
import { POST as mcp } from "@/app/api/mcp/route";
import { NextRequest } from "next/server";

let first: number, second: number;
const as = <T>(id: number, fn: () => Promise<T>) => asStaff({ id, source: "web" }, fn);
const owner = <T>(fn: () => Promise<T>) => as(1, fn);
const input = (userId: number, amount: string, kind: "grant" | "spend" = "grant", extra = {}) => ({
  userId, source: "Test credit", kind, amount, description: "Test transaction",
  day: todayISO(), key: crypto.randomUUID(), ...extra,
});
beforeAll(async () => {
  const members = await db.insert(staff).values([
    { name: "Benefit test A", status: "active" }, { name: "Benefit test B", status: "active" },
  ]).returning({ id: staff.id });
  [first, second] = members.map(m => m.id);
});
afterAll(async () => {
  await db.execute(sql`truncate public.benefit_entries restart identity`);
  if (first && second) {
    await db.execute(sql`delete from public.auth_sessions where subject in (${String(first)}, ${String(second)})`);
    await db.delete(staff).where(inArray(staff.id, [first, second]));
  }
});
describe("Employee benefit ledger", () => {
  it("supports allocation, spend, idempotent retry, and reversal, isolated by source", async () => {
    const grant = input(first, "100000000");
    const a = await owner(() => postBenefit(grant));
    expect((await owner(() => postBenefit(grant))).id).toBe(a.id);
    await expect(owner(() => postBenefit({ ...grant, amount: "200000000" }))).rejects.toThrow();
    const spend = await owner(() => postBenefit(input(first, "25000000", "spend")));
    await expect(owner(() => postBenefit(input(first, "1", "spend", { source: "Other source" })))).rejects.toThrow("اعتبار کافی نیست");
    const r = { entryId: spend.id, key: crypto.randomUUID(), description: "Correct spend", day: todayISO() };
    const reversal = await owner(() => reverseBenefit(r));
    expect((await owner(() => reverseBenefit(r))).id).toBe(reversal.id);
    await expect(owner(() => reverseBenefit({ ...r, key: crypto.randomUUID() }))).rejects.toThrow();
    const report = await as(first, () => listBenefits());
    expect(report.totals).toEqual([{ source: "Test credit", granted: "100000000", spent: "0", balance: "100000000" }]);
    expect(report.entries).toHaveLength(3);
  });
  it("rejects cross-member reads and writes at API, service, and scoped DB layers", async () => {
    await expect(as(second, () => listBenefits({ userId: first }))).rejects.toBeInstanceOf(Forbidden);
    await expect(as(first, () => postBenefit(input(first, "1")))).rejects.toBeInstanceOf(Forbidden);
    const rows = await as(second, () => db.select().from(benefitEntries));
    expect(rows).toEqual([]);
    await expect(as(first, () => db.insert(benefitEntries).values({
      userId: first, actorId: first, source: "Test credit", kind: "grant", amount: BigInt(1),
      day: todayISO(), description: "Unauthorized", requestKey: crypto.randomUUID(),
    }))).rejects.toThrow();
    const req = new NextRequest("http://localhost/api/benefits?userId=" + first);
    req.cookies.set(SESSION_COOKIE, await createSession(second));
    expect((await GET(req)).status).toBe(403);
    const own = new NextRequest("http://localhost/api/benefits");
    own.cookies.set(SESSION_COOKIE, await createSession(first));
    expect((await GET(own)).status).toBe(200);
    expect((await GET(new NextRequest("http://localhost/api/benefits"))).status).toBe(401);
    const write = new NextRequest("http://localhost/api/benefits", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "post", payload: input(first, "1") }) });
    write.cookies.set(SESSION_COOKIE, await createSession(first));
    expect((await POST(write)).status).toBe(403);
  });
  it("serializes concurrent spending, prevents negative balances and immutable history", async () => {
    await owner(() => postBenefit(input(second, "100", "grant")));
    const results = await Promise.allSettled([
      owner(() => postBenefit(input(second, "80", "spend"))),
      owner(() => postBenefit(input(second, "80", "spend"))),
    ]);
    expect(results.filter(x => x.status === "fulfilled")).toHaveLength(1);
    expect((await as(second, () => listBenefits())).totals[0].balance).toBe("20");
    await expect(owner(() => db.execute(sql`delete from benefit_entries where user_id=${second}`))).rejects.toThrow();
  });
  it("exposes the actual MCP tools with the same integer-rial semantics", async () => {
    const res = await mcp(new Request("http://localhost/mcp", {
      method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream",
        authorization: `Bearer ${process.env.MCP_TOKEN}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call",
        params: { name: "list_benefits", arguments: { userId: first } } }),
    }));
    const raw = await res.text();
    const line = raw.split("\n").find(l => l.startsWith("data:"));
    const msg = JSON.parse(line ? line.slice(5) : raw);
    expect(msg.result.isError).not.toBe(true);
    expect(JSON.parse(msg.result.content[0].text).userId).toBe(first);
  });
});
