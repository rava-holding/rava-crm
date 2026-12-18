import { beforeEach, afterEach, it, expect, vi } from "vitest";
import { asStaff, db } from "@/db";
import {
  companies,
  projects,
  staff,
  grants,
  payments,
  followups,
} from "@/db/schema";
import { sql } from "drizzle-orm";
import { allowedTotals, write, report } from "@/lib/finance/service";
import { todayISO, addDaysISO } from "@/lib/dates";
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

it.each([true, false])(
  "voids a bounced cheque atomically, cleared=%s",
  async (cleared) => {
    const [co] = await db
      .insert(companies)
      .values({ name: crypto.randomUUID() })
      .returning();
    const [pr] = await db
      .insert(projects)
      .values({ companyId: co.id, name: "test", client: "test" })
      .returning();
    const projectId = pr.id,
      to = await post("account");
    const [pay] = await db
      .insert(payments)
      .values({
        companyId: co.id,
        projectId,
        method: "چک",
        amount: 2000,
        paidOn: todayISO(),
      })
      .returning();
    await post("rule", { projectId, rate: 2000 });
    const claim = await post("claim", { projectId, amount: "2000" });
    const args = { paymentId: pay.id, amount: "2000" };
    const target = cleared
      ? await post("link", {
          ...args,
          projectId,
          to,
          target: claim,
          reference: crypto.randomUUID(),
        })
      : undefined;
    const request = payload("bounce", { ...args, target });
    expect((await rpc("finance_post", request)).isError).toBe(true);
    const preview = await owner(() => write(request));
    expect((await owner(() => report("BUSINESS"))).cash).toBe(
      cleared ? "2000" : "0",
    );
    const commit = { ...request, confirm_token: preview.confirm_token };
    const result = await owner(() => write(commit));
    expect(result.status).toBe("posted");
    expect((await owner(() => write(commit))).replayed).toBe(true);
    const data = await owner(() => report("BUSINESS"));
    expect(data).toMatchObject({
      cash: "0",
      receivable: "2000",
      commissionDue: "0",
    });
    expect(data.pending.some((p) => p.id === pay.id)).toBe(false);
    await expect(
      owner(() => write(payload("reverse", { target: result.id }))),
    ).rejects.toThrow();
    await expect(owner(() => write(payload("bounce", args)))).rejects.toThrow();
  },
);

it("pages older unlinked payments without adding to cash", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const rows = await db
    .insert(payments)
    .values(
      Array.from({ length: 53 }, () => ({
        companyId: co.id,
        amount: 10,
        paidOn: todayISO(),
      })),
    )
    .returning();
  const first = await owner(() => report("BUSINESS"));
  expect(first.pending.length).toBe(50);
  const next = await owner(() =>
    report("BUSINESS", undefined, undefined, first.nextPending!),
  );
  expect(next.pending[0].id).toBe(rows[2].id);
  expect(next.cash).toBe("0");
  expect(
    (
      await rpc("finance_summary", {
        book: "BUSINESS",
        pendingBefore: first.nextPending,
      })
    ).json,
  ).toMatchObject({ pending: next.pending });
  expect((await owner(() => report("PERSONAL"))).pending).toEqual([]);
});

it("matches old cash by settlement day, keeps opening coverage neutral and restores flags", async () => {
  const [co] = await db
    .insert(companies)
    .values({ name: crypto.randomUUID() })
    .returning();
  const [pr] = await db
    .insert(projects)
    .values({ companyId: co.id, name: "test", client: "test" })
    .returning();
  const projectId = pr.id;
  const [early, later] = await db
    .insert(payments)
    .values(
      [-5, -2].map((d) => ({
        companyId: co.id,
        projectId,
        amount: 500,
        paidOn: addDaysISO(d),
      })),
    )
    .returning();
  const to = await post("account", { day: addDaysISO(-4) });
  await post("opening", { to, amount: "1000", day: addDaysISO(-4) });
  await post("rule", { projectId, rate: 2000 });
  const args = { to, amount: "500", projectId, paymentId: early.id };
  await expect(owner(() => write(payload("link", args)))).rejects.toThrow();
  await post("covered", args);
  await post("link", { ...args, paymentId: later.id });
  expect(await owner(() => report("BUSINESS"))).toMatchObject({
    cash: "1500",
    commissionDue: "0",
  });
  vi.stubEnv("RAVA_FINANCE", "0");
  expect((await rpc("finance_summary", { book: "BUSINESS" })).isError).toBe(
    true,
  );
  vi.stubEnv("RAVA_FINANCE", "1");
  expect((await owner(() => report("BUSINESS"))).cash).toBe("1500");
});

it("recovers a lost MCP confirmation and rejects ambiguous amounts", async () => {
  const args = payload("account", { book: "PERSONAL" });
  const preview = (await rpc("finance_post", args)).json as {
    confirm_token: string;
  };
  await rpc("finance_post", { ...args, confirm_token: preview.confirm_token });
  const lookup = await rpc("finance_lookup_request", {
    book: "PERSONAL",
    key: args.key,
  });
  expect(lookup.json).toMatchObject({ status: "posted", kind: "account" });
  expect(
    (await rpc("finance_lookup_request", { book: "BUSINESS", key: args.key }))
      .json,
  ).toMatchObject({ status: "not_found" });
  expect(
    (
      await rpc(
        "finance_post",
        payload("income", { amount: "پنج میلیون", to: 1 }),
      )
    ).isError,
  ).toBe(true);
  expect((await owner(() => report("PERSONAL"))).entries.length).toBe(1);
});

it("tracks two prior debts with no bank or expense impact and independent repayments", async () => {
  const book = "PERSONAL",
    to = await post("account", { book });
  await post("opening", { book, to, amount: "9000" });
  const first = await post("openingDebt", {
    book,
    party: "first",
    due: addDaysISO(-1),
    amount: "6000",
  });
  const second = await post("openingDebt", {
    book,
    party: "second",
    due: addDaysISO(10),
    amount: "6000",
  });
  const view = () => owner(() => report(book));
  const state = await view();
  expect(state).toMatchObject({
    cash: "9000",
    payable: "12000",
    free: "-3000",
    costs: [],
  });
  expect(state.plan.map((x) => x.base)).toEqual(["3000", "-3000"]);
  expect((await owner(() => report("BUSINESS"))).payable).toBe("0");
  const repayment = await post("repay", {
    book,
    target: first,
    from: to,
    amount: "2000",
  });
  expect((await view()).obligations.map((x) => x.remaining)).toEqual([
    "4000",
    "6000",
  ]);
  expect(await view()).toMatchObject({
    cash: "7000",
    free: "-3000",
    costs: [],
  });
  await expect(
    owner(() =>
      write(
        payload("repay", { book, target: first, from: to, amount: "4001" }),
      ),
    ),
  ).rejects.toThrow();
  await expect(
    owner(() => write(payload("reverse", { book, target: first }))),
  ).rejects.toThrow();
  await post("reverse", { book, target: repayment });
  await post("reverse", { book, target: second });
  expect(await view()).toMatchObject({
    cash: "9000",
    payable: "6000",
    costs: [],
  });
  await post("repay", { book, target: first, from: to, amount: "6000" });
  expect(await view()).toMatchObject({ cash: "3000", payable: "0", costs: [] });
});

it("checks linked personal follow-ups and requires the creditor through MCP", async () => {
  const book = "PERSONAL",
    due = addDaysISO(3);
  const [task] = await db
    .insert(followups)
    .values({
      title: "synthetic",
      workspaceType: book,
      createdBy: 1,
      sharedWithClient: false,
      personalAmountRial: 6000,
      dueDate: due,
    })
    .returning();
  const args = payload("openingDebt", {
    book,
    party: "sample",
    amount: "6000",
    due,
    followupId: task.id,
  });
  for (const change of [
    { party: "" },
    { to: 1 },
    { amount: "6001" },
    { due: addDaysISO(4) },
    { book: "BUSINESS" },
  ]) {
    await expect(owner(() => write({ ...args, ...change }))).rejects.toThrow();
  }
  const preview = (await rpc("finance_post", args)).json as {
    confirm_token: string;
  };
  expect(preview.confirm_token).toBeTruthy();
  const commit = { ...args, confirm_token: preview.confirm_token };
  expect((await rpc("finance_post", commit)).json).toMatchObject({
    status: "posted",
  });
  expect((await rpc("finance_post", commit)).json).toMatchObject({
    replayed: true,
  });
  await expect(
    owner(() => write({ ...args, key: "second-attempt" })),
  ).rejects.toThrow();
  expect(await owner(() => report(book))).toMatchObject({
    cash: "0",
    payable: "6000",
    costs: [],
  });
});
