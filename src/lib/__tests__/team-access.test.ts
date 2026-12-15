import { authForm, FORM_COOKIE, signForm } from "@/lib/auth-form";
import { sendStaffPasswordReset, staffLinkValid } from "@/lib/team-auth";
import { POST as forgot } from "@/app/api/auth/forgot/route";
import { POST as reset } from "@/app/api/auth/reset/route";
import { POST as login } from "@/app/api/auth/login/route";

import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { NextRequest } from "next/server";
import { eq, sql } from "drizzle-orm";
import { deleteNow } from "@/lib/deletion";
import { reportApprovals } from "@/db/schema";
import { asStaff, db } from "@/db";
import { activities, followups, staff, grants, companies, projects, clientUsers, teamAudit, roles } from "@/db/schema";
import { createSession, SESSION_COOKIE, verifySession } from "@/lib/auth";
import { listReview, teamAction, teamInfo, listNotifications } from "@/lib/team";
import { rotateKey, mcpUser, setStaffPassword, authenticate } from "@/lib/team-auth";
import { GET as dashboard, POST as mutate } from "@/app/api/crm/route";
import { GET as settings } from "@/app/api/settings/mcp/route";
import { POST as rpc } from "@/app/api/mcp/route";
import * as crm from "@/lib/crm";
import * as portal from "@/lib/portal";
import * as accounting from "@/lib/accounting";
import * as mail from "@/lib/email";
import { todayISO, currentMonth } from "@/lib/dates";

const as = <T>(id: number, op: () => Promise<T>) => asStaff({ id, source: "web" }, op);
let manager: number, worker: number, first: number, second: number, company: number;
const req = (token: string, path = "/api/crm", body?: unknown) =>
  new NextRequest("https://crm.example.test" + path, {
    headers: { cookie: SESSION_COOKIE + "=" + token, "content-type": "application/json" },
    ...(body ? { method: "POST", body: JSON.stringify(body) } : {}),
  });
async function call(token: string, name: string, args: Record<string, unknown> = {}) {
  const response = await rpc(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        authorization: "Bearer " + token,
        accept: "application/json, text/event-stream",
        "content-type": "application/json",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } }),
    }),
  );
  const text = await response.text();
  const result = JSON.parse(
    text
      .split("\n")
      .find((l) => l.startsWith("data:"))
      ?.slice(5) ?? text,
  ).result;
  return result.isError ? null : JSON.parse(result.content[0].text);
}
async function cleanup() {
  await db.execute(
    sql`truncate seller_profile,companies,projects,followups,personal_categories,note_categories,workspace_notes,owner_activity_log,auth_sessions,team_audit,team_grants restart identity cascade`,
  );
  await db.execute(sql`delete from staff where id<>1`);
  await db.execute(sql`delete from team_roles where not builtin`);
}
beforeEach(async () => {
  await cleanup();
  [manager, worker] = (
    await db
      .insert(staff)
      .values([
        { name: "Second Admin", email: "second@example.test", status: "active" },
        { name: "Test Worker", email: "worker@example.test", status: "active" },
      ])
      .returning()
  ).map((u) => u.id);
  company = (await db.insert(companies).values({ name: "Example" }).returning())[0].id;
  [first, second] = (
    await db
      .insert(projects)
      .values(
        ["Alpha", "Restricted"].map((name) => ({
          name,
          companyId: company,
          client: "Example",
          contractAmount: 913589,
        })),
      )
      .returning()
  ).map((p) => p.id);
  await db.insert(grants).values([
    { userId: manager, roleId: 1 },
    { userId: worker, roleId: 3, projectId: first },
  ]);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await cleanup();
});

describe("independent accounts and data boundaries", () => {
  it("hides private rows in both directions, including history, and shares just one read-only note", async () => {
    const task = await as(1, () => crm.createFollowup({ title: "owner-secret", workspaceType: "PERSONAL" }));
    await as(1, () => crm.addFollowupComment(task.id, { body: "hidden-thread" }));
    const note = await as(1, () =>
      crm.createWorkspaceNote({ title: "hidden-note", body: "vault", projectId: first, category: "custom-private" }),
    );
    await as(manager, () => crm.createWorkspaceNote({ body: "manager-private" }));
    const [a, b] = await Promise.all([as(1, () => crm.getAll()), as(manager, () => crm.getAll())]);
    expect(JSON.stringify(a)).not.toContain("manager-private");
    expect(JSON.stringify(b)).not.toMatch(/owner-secret|hidden-thread|vault|custom-private/);
    expect(JSON.stringify(await as(manager, () => crm.listDailyActivity()))).not.toMatch(/hidden-note|owner-secret/);
    await as(1, () => teamAction("share", { noteId: note.id, userIds: [manager] }));
    expect((await as(manager, () => crm.getWorkspaceNote(note.id))).body).toBe("vault");
    await expect(as(manager, () => crm.updateWorkspaceNote(note.id, { body: "invalid" }))).rejects.toThrow();
    await expect(as(manager, () => teamAction("share", { noteId: note.id, userIds: [worker] }))).rejects.toThrow();
    await as(1, () => teamAction("share", { noteId: note.id, userIds: [] }));
    await expect(as(manager, () => crm.getWorkspaceNote(note.id))).rejects.toThrow();
  });
  it("enforces project, field and write access in UI, API and MCP including key rotation", async () => {
    const token = await createSession(worker);
    const data = await (await dashboard(req(token))).json();
    expect(data.projects.map((p: { id: number }) => p.id)).toEqual([first]);
    expect(JSON.stringify(data)).not.toMatch(/Restricted|913589|second@example/);
    expect(data.team.manage).toBe(false);
    expect(
      (await mutate(req(token, "/api/crm", { action: "project.update", payload: { id: first, name: "Denied" } })))
        .status,
    ).toBe(403);
    await expect(as(worker, () => portal.buildReport(company, { kind: "all" }))).rejects.toThrow();
    await expect(
      as(worker, () => teamAction("access", { userId: manager, grants: [{ roleId: 3 }] })),
    ).rejects.toThrow();
    expect((await (await settings(req(token))).json()).token).toBe("");
    const key = await as(worker, () => rotateKey());
    expect((await call(key, "list_projects")).map((p: { id: number }) => p.id)).toEqual([first]);
    expect(await call(key, "get_project", { projectId: second })).toBeNull();
    expect((await call(key, "list_team")).me.id).toBe(worker);
    await as(worker, () => rotateKey());
    expect(await mcpUser(key)).toBeNull();
  });
  it("keeps admin operations available and prevents taking over the owner", async () => {
    const p = await as(manager, () => crm.createProject({ name: "Gamma", companyId: company }));
    await as(manager, () => accounting.setProjectContract(p.id, { contractAmount: 1234000 }));
    expect((await as(manager, () => crm.getProject(p.id))).contractAmount).toBe(1234000);
    await expect(as(manager, () => teamAction("status", { userId: 1, status: "disabled" }))).rejects.toThrow();
    const copy = (await as(manager, () =>
      teamAction("role", { name: "Independent", permissions: ["projects.read"] }),
    )) as { id: number };
    await as(manager, () => teamAction("access", { userId: worker, grants: [{ roleId: copy.id, projectId: second }] }));
    expect((await as(worker, () => crm.listProjects())).map((p) => p.id)).toEqual([second]);
    expect((await db.select().from(roles).where(eq(roles.id, 3)))[0].permissions).toContain("time.self");
    expect((await db.select().from(teamAudit)).length).toBeGreaterThan(0);
    const session = await createSession(worker),
      key = await as(worker, () => rotateKey());
    await as(manager, () => teamAction("status", { userId: worker, status: "disabled" }));
    expect(await mcpUser(key)).toBeNull();
    expect(await verifySession(session)).toBe(false);
  });
  it("sends a one-use invitation to a mock transport and activates only that account", async () => {
    vi.spyOn(mail, "mailConfigured").mockReturnValue(true);
    const send = vi.spyOn(mail, "sendMail").mockResolvedValue(undefined);
    const invite = { email: "new@example.test", name: "New", grants: [{ roleId: 3, projectId: first }] };
    const u = (await as(manager, () => teamAction("invite", invite))) as { id: number };
    const link = String(send.mock.calls[0][0].html).match(/staff-[\w-]{43}/)![0];
    const password = "valid-password-for-test";
    expect(await authenticate(invite.email, password)).toBeNull();
    await setStaffPassword(link, password);
    await expect(setStaffPassword(link, password)).rejects.toThrow();
    expect(await authenticate(invite.email, password)).toBe(u.id);
    expect(JSON.stringify(await as(manager, teamInfo))).not.toContain("scrypt$");
  });
  it("sums hours, never exports account IDs or internal text, rejects logging on behalf of someone else", async () => {
    await db.insert(clientUsers).values({ companyId: company, email: "client@example.test", name: "Client" });
    await as(1, () =>
      portal.addTimeEntry({ projectId: first, userId: 1, hours: 2, internalNote: "hidden-owner", description: "work" }),
    );
    await as(worker, () =>
      portal.addTimeEntry({
        projectId: first,
        userId: worker,
        hours: 1,
        internalNote: "hidden-member",
        description: "Support by Test Worker",
        tags: ["کار: Test Worker"],
      }),
    );
    await expect(
      as(worker, () => portal.addTimeEntry({ projectId: first, userId: manager, hours: 1 })),
    ).rejects.toThrow();
    expect(await as(worker, () => portal.listTimeEntries())).toHaveLength(1);
    await as(1, () =>
      crm.createFollowup({
        title: "Review by worker@example.test",
        projectId: first,
        assigneeId: worker,
        sharedWithClient: true,
      }),
    );
    expect((await as(manager, () => portal.buildReport(company, { kind: "all" }))).byPerson).toHaveLength(2);
    const client = await portal.getClientReport("client@example.test", company, currentMonth());
    const report = await as(manager, () => portal.buildClientReport(company, { kind: "all" }));
    expect(client.monthMinutes).toBe(180);
    expect(report.totalMinutes).toBe(180);
    expect(JSON.stringify([client, report])).not.toMatch(
      /Test Worker|worker@example|internalNote|userId|createdBy|hidden-member|hidden-owner/,
    );
  });
});

describe("inbox and per-person day", () => {
  it("assigns on web, completes via RPC, isolates state and tolerates duplicate updates", async () => {
    const t = await as(1, () =>
      crm.createFollowup({ title: "Action", projectId: first, assigneeId: worker, myDayOn: todayISO() }),
    );
    expect(t.myDayOn).toBe(todayISO());
    expect((await as(1, () => crm.listMyDay())).map((item) => item.id)).toEqual([t.id]);
    expect(await as(worker, () => crm.listMyDay())).toHaveLength(0);
    expect((await as(worker, () => crm.getFollowup(t.id))).myDayOn).toBe("");
    await as(worker, () => crm.snoozeFollowup(t.id, { hours: 2 }));
    expect((await as(1, () => crm.getFollowup(t.id))).snoozedUntil).toBeNull();
    await as(1, () => crm.updateFollowup(t.id, { assigneeId: worker }));
    const key = await as(worker, () => rotateKey());
    const inbox = await call(key, "list_notifications");
    expect(inbox.unread).toBe(1);
    await call(key, "mark_notifications_read", { through: inbox.latest });
    expect((await as(worker, listNotifications)).unread).toBe(0);
    for (let i = 0; i < 2; i++)
      expect(await call(key, "update_followup", { followupId: t.id, status: "انجام‌شده" })).toBeTruthy();
    expect((await as(1, listNotifications)).items.map((n) => n.kind)).toEqual(["completed"]);
    expect((await as(manager, listNotifications)).unread).toBe(0);
  });
  it("suppresses self, rolled-back, private, stale and revoked events", async () => {
    await as(1, () => crm.createFollowup({ title: "Private", workspaceType: "PERSONAL", assigneeId: worker }));
    await as(1, () => crm.createFollowup({ title: "Self", assigneeId: 1 }));
    await expect(
      as(1, async () => {
        await crm.createFollowup({ title: "Undo", projectId: first, assigneeId: worker });
        throw new Error("cancel");
      }),
    ).rejects.toThrow("cancel");
    expect((await as(worker, listNotifications)).unread).toBe(0);
    expect((await as(1, listNotifications)).unread).toBe(0);
    const task = await as(1, () => crm.createFollowup({ title: "Task", projectId: first, assigneeId: worker }));
    await as(1, () => crm.updateFollowup(task.id, { assigneeId: manager }));
    expect((await as(worker, listNotifications)).unread).toBe(0);
    await as(1, () => crm.updateFollowup(task.id, { assigneeId: worker }));
    await as(1, () => teamAction("access", { userId: worker, grants: [{ roleId: 3, projectId: second }] }));
    expect((await as(worker, listNotifications)).items).toHaveLength(0);
  });
});
describe("review, revocation and scope precedence", () => {
  it("links legacy rows without rewriting labels, inventing senders, or broadcasting events", async () => {
    const [task] = await db
      .insert(followups)
      .values({ title: "Old task", assignee: "Legacy person", projectId: first })
      .returning();
    const entry = await portal.addTimeEntry({ projectId: first, person: "Legacy person", hours: 1 });
    const [old] = await db
      .insert(activities)
      .values({ projectId: first, ownerReview: true, title: "Check before publishing", content: "Old note" })
      .returning();
    expect(await as(manager, () => crm.listProjectActivities(first))).toHaveLength(0);
    await expect(as(manager, () => listReview({ kind: "task" }))).rejects.toThrow();
    for (const [kind, recordId] of [
      ["task", task.id],
      ["time", entry.id],
      ["activity", old.id],
    ] as const) {
      expect((await as(1, () => listReview({ kind }))).items).toHaveLength(1);
      const input = { kind, recordId, userId: worker, publish: true };
      await expect(as(manager, () => teamAction("reconcile", input))).rejects.toThrow();
      await as(1, () => teamAction("reconcile", input));
      expect((await as(1, () => listReview({ kind }))).items).toHaveLength(0);
    }
    expect((await as(worker, () => portal.listTimeEntries()))[0]).toMatchObject({
      userId: worker,
      person: "Legacy person",
    });
    expect(await as(1, () => crm.getFollowup(task.id))).toMatchObject({
      assigneeId: worker,
      assignee: "Legacy person",
      assignedBy: null,
      createdBy: null,
    });
    expect((await as(worker, listNotifications)).unread).toBe(0);
    expect(await as(manager, () => crm.listProjectActivities(first))).toHaveLength(1);
  });
  it("applies project overrides before company/global roles and never unions their permissions", async () => {
    const limited = (await as(1, () =>
      teamAction("role", { name: "Limited", permissions: ["projects.read", "files.read"] }),
    )) as { id: number };
    const link = await as(1, () =>
      crm.createFile({ name: "notes.txt", projectId: first, dataUrl: "data:text/plain;base64,SGVsbG8=" }),
    );
    await as(1, () =>
      teamAction("access", {
        userId: worker,
        grants: [{ roleId: 2 }, { companyId: company, roleId: 3 }, { projectId: first, roleId: limited.id }],
      }),
    );
    const later = await as(manager, () => crm.createProject({ name: "Later", companyId: company }));
    expect((await as(worker, () => crm.listFiles())).map((f) => f.id)).toEqual([link.id]);
    await expect(as(worker, () => crm.getFile(link.id))).rejects.toThrow();
    await expect(as(worker, () => portal.addTimeEntry({ projectId: first, hours: 1 }))).rejects.toThrow();
    await expect(as(worker, () => crm.updateProject(later.id, { name: "denied" }))).rejects.toThrow();
    await as(worker, () => portal.addTimeEntry({ projectId: later.id, hours: 1 }));
    await expect(as(worker, () => portal.buildReport(company))).rejects.toThrow();
  });
  it("keeps shares scoped, activity logs private and checks permissions again on an existing connection", async () => {
    const note = await as(1, () => crm.createWorkspaceNote({ projectId: first, body: "only first" }));
    const key = await as(worker, () => rotateKey());
    await as(1, () => teamAction("share", { noteId: note.id, userIds: [worker] }));
    expect((await call(key, "get_workspace_note", { noteId: note.id })).body).toBe("only first");
    expect(JSON.stringify(await as(manager, () => listReview({ kind: "audit" })))).not.toContain("note.share");
    await as(manager, () => teamAction("access", { userId: worker, grants: [{ projectId: second, roleId: 3 }] }));
    expect(await call(key, "get_workspace_note", { noteId: note.id })).toBeNull();
    const [a, b] = await Promise.all([
      as(1, () => crm.createPersonalCategory({ name: "Books" })),
      as(manager, () => crm.createPersonalCategory({ name: "Books" })),
    ]);
    expect(a.id).not.toBe(b.id);
  });
  it("keeps the manager's billing and portal workflows and prevents exposing a prior team assignee", async () => {
    await as(manager, () => accounting.updateSeller({ name: "Example vendor" }));
    expect((await as(manager, () => accounting.updateSeller({ name: "Example updated" }))).name).toBe(
      "Example updated",
    );
    expect((await as(worker, accounting.getSeller)).name).toBe("");
    await as(manager, () => portal.inviteClientUser(company, "client@example.test", "Client"));
    const t = await as(manager, () => crm.createFollowup({ title: "Review", projectId: first, assigneeId: worker }));
    await as(manager, () => crm.updateFollowup(t.id, { ownerSide: "client", sharedWithClient: true }));
    expect((await portal.getClientReport("client@example.test", company)).tasks[0]).toMatchObject({
      assignee: "",
      ownerSide: "client",
    });
  });
});

it("does not bypass delete blockers when a private note or an approved period is hidden", async () => {
  await as(1, () => crm.createWorkspaceNote({ title: "Private", body: "Hidden", projectId: first }));
  await expect(as(manager, () => deleteNow("project", first, "owner-web"))).rejects.toThrow();
  expect(await as(manager, () => crm.listProjects())).toHaveLength(2);
  const r = (await as(1, () =>
    teamAction("role", { name: "Time keeper", permissions: ["time.read", "time.delete", "projects.read"] }),
  )) as { id: number };
  await as(manager, () => teamAction("access", { userId: worker, grants: [{ roleId: r.id, projectId: first }] }));
  const entry = await as(1, () => portal.addTimeEntry({ projectId: first, hours: 1 }));
  await db.insert(reportApprovals).values({ companyId: company, month: currentMonth(), approvedMinutes: 60 });
  await expect(as(worker, () => deleteNow("timeEntry", entry.id, "owner-web"))).rejects.toThrow("حذف رکورد کارکرد");
  expect(await as(1, () => portal.listTimeEntries())).toHaveLength(1);
});

const nonce = "n".repeat(43);
function postForm(action: "forgot" | "reset" | "login", fields: Record<string,string>, headers = {}) {
  return new NextRequest("https://crm.example.test/api/auth/" + action, {
    method: "POST", headers: { cookie: FORM_COOKIE + "=" + nonce, ...headers },
    body: new URLSearchParams({ csrf: signForm(action, nonce), ...fields }),
  });
}
it.each(["https://crm.example.test", "null", ""])("checks signed forms with origin %s", async origin => {
  const request = postForm("reset", {}, { ...(origin ? {origin} : {}), "sec-fetch-site":"cross-site" });
  expect(await authForm(request, "reset")).toBeInstanceOf(FormData);
});
it("rejects foreign origins, wrong cookie, missing, expired, wrong-action and forged signatures", async () => {
  for (const request of [
    postForm("forgot", {}, {origin:"https://other.example.test"}),
    postForm("forgot", {}, {cookie:""}),
    postForm("forgot", {csrf:""}),
    postForm("forgot", {csrf:signForm("forgot",nonce,Date.now()-1)}),
    postForm("forgot", {csrf:signForm("login",nonce)}),
    postForm("forgot", {csrf:signForm("forgot","a".repeat(43))}),
  ]) expect((await forgot(request)).status).toBe(403);
});
it("keeps an invitation on mail failure, rotates on success, then permits exactly one activation and login", async () => {
  vi.spyOn(mail,"mailConfigured").mockReturnValue(true);
  const send = vi.spyOn(mail,"sendMail").mockResolvedValue(undefined);
  const email = "invite-flow@example.test";
  await db.insert(staff).values({email,name:"Invite",status:"invited"});
  const link = () => String(send.mock.calls.at(-1)![0].text).match(/staff-[\w-]{43}/)![0];
  await forgot(postForm("forgot",{email}));
  const firstLink = link();
  expect(send.mock.calls[0][0].text).toContain("۲۴");
  send.mockRejectedValueOnce(new Error("mail offline"));
  await forgot(postForm("forgot",{email}));
  expect(await staffLinkValid(firstLink)).toBe(true);
  await forgot(postForm("forgot",{email}));
  expect(await staffLinkValid(firstLink)).toBe(false);
  const token = link(), password = "test-password-1234";
  const results = await Promise.all([1,2].map(()=>reset(postForm("reset",{token,password,confirm:password}))));
  expect(results.filter(r=>r.headers.get("location")?.endsWith("reset=ok"))).toHaveLength(1);
  expect((await login(postForm("login",{email,password}))).headers.get("set-cookie")).toContain(SESSION_COOKIE);
  await sendStaffPasswordReset(email);
  expect(send.mock.calls.at(-1)![0].text).toContain("۳۰");
  await db.update(staff).set({resetUntil:new Date(0)}).where(eq(staff.email,email));
  expect(await staffLinkValid(link())).toBe(false);
  await db.update(staff).set({status:"disabled"}).where(eq(staff.email,email));
  await sendStaffPasswordReset(email);
  await sendStaffPasswordReset("missing@example.test");
  expect(send).toHaveBeenCalledTimes(4);
});
it("does not issue overlapping links or replace a consumed link during delivery", async () => {
  vi.spyOn(mail,"mailConfigured").mockReturnValue(true);
  const send = vi.spyOn(mail,"sendMail").mockResolvedValue(undefined);
  const email = "worker@example.test";
  await sendStaffPasswordReset(email);
  const old = String(send.mock.calls[0][0].text).match(/staff-[\w-]{43}/)![0];
  send.mockImplementationOnce(async () => {
    await expect(sendStaffPasswordReset(email)).rejects.toThrow("در حال ارسال");
    await setStaffPassword(old,"valid-password-test");
  });
  await expect(sendStaffPasswordReset(email)).rejects.toThrow("وضعیت حساب");
  expect(send).toHaveBeenCalledTimes(2);
  expect(await staffLinkValid(String(send.mock.calls[1][0].text).match(/staff-[\w-]{43}/)![0])).toBe(false);
});
