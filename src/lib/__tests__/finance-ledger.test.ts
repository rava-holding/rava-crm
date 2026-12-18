import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { asStaff, db } from "@/db";
import { companies, projects, staff, grants, payments } from "@/db/schema";
import { sql } from "drizzle-orm";
import { allowedTotals, write, report } from "@/lib/finance/service";
import { todayISO } from "@/lib/dates";
import { POST } from "@/app/api/mcp/route";
import { GET } from "@/app/api/finance/route";
import { NextRequest } from "next/server";
import { createSession, SESSION_COOKIE } from "@/lib/auth";
const TOKEN = process.env.MCP_TOKEN!;
let rpcId = 0;

async function rpc(name: string, args: Record<string, unknown>) {
  const res = await POST(
    new Request("http://localhost/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        authorization: `Bearer ${TOKEN}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: ++rpcId,
        method: "tools/call",
        params: { name, arguments: args },
      }),
    }),
  );
  const raw = await res.text();
  const line = raw.split("\n").find((l) => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : raw);
  const text: string = msg.result.content[0].text;
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { isError: !!msg.result.isError, json, text };
}

const owner = <T>(fn: () => Promise<T>) =>
  asStaff({ id: 1, source: "web" }, fn);
let seq = 0;
beforeEach(async () => {
  vi.stubEnv("RAVA_FINANCE", "1");
  await db.execute(sql`truncate finance_events restart identity`);
});
afterEach(async () => {
  vi.unstubAllEnvs();
  await db.execute(sql`truncate finance_events restart identity`);
});
const payload = (kind: string, args: object = {}) => ({
  kind,
  title: kind,
  day: todayISO(),
  key: "test-key-" + ++seq,
  book: "BUSINESS",
  ...args,
});
async function post(kind: string, args: object = {}) {
  const input = payload(kind, args);
  const preview = await owner(() => write(input));
  const result = await owner(() =>
    write({ ...input, confirm_token: preview.confirm_token }),
  );
  expect(result.status).toBe("posted");
  return result.id!;
}
it("runs the reference installment through the actual CRM", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ name: "finance", client: "test", companyId: co.id })
    .returning();
  const projectId = pr.id,
    to = await post("account");
  await post("opening", { to, amount: "100000000" });
  await post("rule", { projectId, rate: 2000 });
  const target = await post("claim", { amount: "1200000000", projectId });
  await post("claim", { amount: "300000000" });
  await post("receipt", {
    projectId,
    target,
    to,
    reference: crypto.randomUUID(),
    amount: "500000000",
  });
  expect(await owner(() => report("BUSINESS"))).toMatchObject({
    cash: "600000000",
    commissionDue: "100000000",
    receivable: "1000000000",
    free: "500000000",
  });
  await post("commission", { from: to, projectId, amount: "100000000" });
  await post("receipt", {
    projectId,
    target,
    to,
    reference: crypto.randomUUID(),
    amount: "700000000",
  });
  expect(await owner(() => report("BUSINESS"))).toMatchObject({
    cash: "1200000000",
    commissionDue: "140000000",
    receivable: "300000000",
  });
});
it("checks actual MCP preview, replay, and authenticated web read", async () => {
  const a = payload("account", { book: "PERSONAL", title: "private test" });
  const preview = (await rpc("finance_post", a)).json as {
    confirm_token: string;
  };
  expect(preview.confirm_token).toBeTruthy();
  const input = { ...a, confirm_token: preview.confirm_token };
  expect((await rpc("finance_post", input)).json).toMatchObject({
    status: "posted",
  });
  expect((await rpc("finance_post", input)).json).toMatchObject({
    replayed: true,
  });
  const req = new NextRequest("http://localhost/api/finance?book=PERSONAL");
  req.cookies.set(SESSION_COOKIE, await createSession());
  const web = await (await GET(req)).json();
  expect(web.accounts).toHaveLength(1);
  expect(
    (await rpc("finance_summary", { book: "PERSONAL" })).json,
  ).toMatchObject({ accounts: web.accounts });
  expect(
    (await rpc("finance_summary", { book: "BUSINESS" })).text,
  ).not.toContain("private test");
});
it("rejects unscoped, non-owner and disabled reads", async () => {
  await expect(report("PERSONAL")).rejects.toThrow();
  const [user] = await db
    .insert(staff)
    .values({ name: "limited", status: "active" })
    .returning();
  await expect(
    asStaff({ id: user.id, source: "web" }, () => report("PERSONAL")),
  ).rejects.toThrow();
  vi.stubEnv("RAVA_FINANCE", "0");
  await expect(owner(() => report("BUSINESS"))).rejects.toThrow();
});
it("keeps an internal funding transfer neutral", async () => {
  const from = await post("account", { book: "PERSONAL" });
  await post("opening", { book: "PERSONAL", to: from, amount: "100" });
  const to = await post("account");
  await post("funding", { from, to, amount: "40" });
  expect((await owner(() => report("PERSONAL"))).cash).toBe("60");
  expect((await owner(() => report("BUSINESS"))).cash).toBe("40");
});
it("rejects stale approvals, excess spending and closed periods", async () => {
  const to = await post("account");
  const a = payload("opening", { amount: "5", to });
  const preview = await owner(() => write(a));
  await post("opening", { amount: "10", to });
  await expect(
    owner(() => write({ ...a, confirm_token: preview.confirm_token })),
  ).rejects.toThrow();
  await expect(post("expense", { from: to, amount: "11" })).rejects.toThrow();
  const target = await post("expense", { from: to, amount: "8" });
  await post("reverse", { target });
  expect((await owner(() => report("BUSINESS"))).cash).toBe("10");
  await post("close");
  await expect(post("income", { to, amount: "1" })).rejects.toThrow();
});
it("limits project grants to aggregate totals, rechecks revocation", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ name: "project", client: "test", companyId: co.id })
    .returning();
  const [user] = await db
    .insert(staff)
    .values({ name: "viewer", status: "active" })
    .returning();
  const projectId = pr.id,
    memberId = user.id;
  await db.insert(grants).values({ roleId: 4, userId: memberId, projectId });
  const view = () => asStaff({ id: user.id, source: "mcp" }, allowedTotals);
  await post("bill", { amount: "90", projectId });
  expect(await view()).toEqual([]);
  await post("grantRead", { projectId, memberId });
  expect(await view()).toEqual([
    { project_id: projectId, revenue: "0", cost: "90" },
  ]);
  await post("revokeRead", { projectId, memberId });
  expect(await view()).toEqual([]);
});
it("rolls back both sides of a transfer only once", async () => {
  const from = await post("account", { book: "PERSONAL" });
  await post("opening", { book: "PERSONAL", to: from, amount: "100" });
  const to = await post("account");
  const target = await post("funding", { from, to, amount: "25" });
  await post("reverse", { target });
  await expect(post("reverse", { target })).rejects.toThrow();
  expect((await owner(() => report("BUSINESS"))).cash).toBe("0");
  expect((await owner(() => report("PERSONAL"))).cash).toBe("100");
});
it("prevents concurrent replay and restores the obligation on receipt reversal", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ name: "project", client: "test", companyId: co.id })
    .returning();
  const projectId = pr.id,
    to = await post("account");
  const target = await post("claim", { projectId, amount: "200" });
  const a = payload("receipt", {
    projectId,
    to,
    target,
    reference: crypto.randomUUID(),
    amount: "100",
  });
  const { confirm_token } = await owner(() => write(a));
  const results = await Promise.all(
    [0, 1].map(() => owner(() => write({ ...a, confirm_token }))),
  );
  expect(results[0].id).toBe(results[1].id);
  expect((await owner(() => report("BUSINESS"))).cash).toBe("100");
  await expect(
    owner(() => write({ ...a, key: "different-key" })),
  ).rejects.toThrow();
  await post("reverse", { target: results[0].id });
  expect(await owner(() => report("BUSINESS"))).toMatchObject({
    cash: "0",
    receivable: "200",
  });
});

it("requires explicit cheque settlement, binds the preview and prevents duplicate cash", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ name: "test", client: "test", companyId: co.id })
    .returning();
  const projectId = pr.id,
    to = await post("account");
  const [pay] = await db
    .insert(payments)
    .values({
      companyId: co.id,
      projectId,
      method: "چک",
      amount: 1500,
      reference: "CHK",
      paidOn: todayISO(),
    })
    .returning();
  const args = { projectId, to, amount: "1500", paymentId: pay.id };
  await expect(owner(() => write(payload("link", args)))).rejects.toThrow();
  await expect(
    owner(() => write(payload("link", { ...args, reference: "CHK" }))),
  ).rejects.toThrow();
  expect((await owner(() => report("BUSINESS"))).cash).toBe("0");
  const reference = crypto.randomUUID();
  const input = payload("link", { ...args, reference });
  const preview = await owner(() => write(input));
  await db.execute(
    sql`update payments set reference='REVISED' where id=${pay.id}`,
  );
  await expect(
    owner(() => write({ ...input, confirm_token: preview.confirm_token })),
  ).rejects.toThrow();
  const id = await post("link", { ...args, reference });
  expect((await owner(() => report("BUSINESS"))).cash).toBe("1500");
  await expect(
    owner(() =>
      write(payload("receipt", { projectId, to, amount: "1500", reference })),
    ),
  ).rejects.toThrow();
  await post("reverse", { target: id });
  expect((await owner(() => report("BUSINESS"))).cash).toBe("0");
});

it("versions a commission rate with explicit predecessor and preserves accrued fees", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ name: "test", client: "test", companyId: co.id })
    .returning();
  const projectId = pr.id,
    to = await post("account");
  const target = await post("rule", { projectId, rate: 1000 });
  const receive = () =>
    post("receipt", {
      projectId,
      to,
      amount: "1000",
      reference: crypto.randomUUID(),
    });
  await receive();
  await expect(
    owner(() => write(payload("rule", { projectId, rate: 2000 }))),
  ).rejects.toThrow();
  await post("rule", { projectId, target, rate: 2000 });
  await receive();
  expect((await owner(() => report("BUSINESS"))).commissionDue).toBe("300");
  await expect(
    owner(() => write(payload("rule", { projectId, target, rate: 3000 }))),
  ).rejects.toThrow();
});
