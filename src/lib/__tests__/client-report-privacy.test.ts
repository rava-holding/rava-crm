import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { clientUsers, companies, followups, projects, reportComments, timeEntries } from "@/db/schema";
import { CLIENT_COOKIE, SESSION_COOKIE, createClientSession, createSession } from "@/lib/auth";
import { proxy } from "@/proxy";
import { POST as mcpPost } from "@/app/api/mcp/route";
import { GET as clientReportGet } from "@/app/api/client/report/route";
import { GET as adminReportGet } from "@/app/api/report/route";
import * as portal from "@/lib/portal";
import { reportPdfHtml } from "@/lib/pdf";
import { reportHtml, reportSummaryText } from "@/lib/weekly";
import { formatHours, type PeriodKind } from "@/lib/dates";

process.env.SESSION_SECRET ??= "test-session-secret-0123456789abcdef";

const TOKEN = process.env.MCP_TOKEN!;
const TEAM_MEMBERS = ["محمد اجرایی", "سروش پشتیبان", "امید داخلی", "کیارش همکار"];
const PERIODS: PeriodKind[] = ["week", "month", "quarter", "all", "custom"];

let rpcId = 0;
async function rpc(name: string, args: Record<string, unknown>) {
  const res = await mcpPost(new Request("http://localhost/mcp", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream", authorization: `Bearer ${TOKEN}` },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  }));
  const raw = await res.text();
  const line = raw.split("\n").find(l => l.startsWith("data:"));
  const msg = JSON.parse(line ? line.slice(5) : raw);
  return JSON.parse(msg.result.content[0].text);
}

function assertNoTeamIdentities(serialized: string, forbidden = TEAM_MEMBERS) {
  for (const name of forbidden) expect(serialized).not.toContain(name);
}

describe("client report privacy (unit rendering)", () => {
  const entries = [
    { id: 1, projectId: 10, workDate: "2026-11-28", person: "محمد اجرایی", minutes: 90, description: "بهبود زیرساخت سامانه", tags: ["نوع: توسعه", "یکتانت"], projectName: "پروژه الف", companyId: 1, companyName: "شرکت نمونه" },
    { id: 2, projectId: 11, workDate: "2026-12-01", person: "سروش پشتیبان", minutes: 120, description: "رفع باگ گزارش‌ها", tags: ["نوع: رفع باگ"], projectName: "پروژه ب", companyId: 1, companyName: "شرکت نمونه" },
    { id: 3, projectId: 10, workDate: "2026-12-03", person: "امید داخلی", minutes: 60, description: "همراهی فنی و دیپلوی", tags: [], projectName: "پروژه الف", companyId: 1, companyName: "شرکت نمونه" },
  ] as unknown as portal.Report["entries"];

  function mockReport(kind: PeriodKind, sectionBy: string | null) {
    const by = sectionBy ? { kind: sectionBy === "project" ? "project" : "group", key: sectionBy } as const : null;
    return {
      company: { id: 1, name: "شرکت نمونه", approvalNotRequired: true },
      period: { kind, title: "گزارش", label: "۷ تا ۱۳ آذر ۱۴۰۵", start: "2026-11-28", end: "2026-12-04" },
      week: { start: "2026-11-28", end: "2026-12-04" },
      tag: null,
      entries,
      totalMinutes: 270,
      byPerson: [
        { name: "سروش پشتیبان", minutes: 120 },
        { name: "محمد اجرایی", minutes: 90 },
        { name: "امید داخلی", minutes: 60 },
      ],
      byTag: portal.groupByTag(entries),
      byTagAll: portal.groupByTagAll(entries),
      tagGroups: portal.buildTagGroups(entries),
      sectionBy: by,
      sections: by ? portal.buildSections(entries, by) : null,
      projects: [
        { name: "پروژه الف", minutes: 150, items: ["بهبود زیرساخت سامانه", "همراهی فنی و دیپلوی"], moreItems: 0 },
        { name: "پروژه ب", minutes: 120, items: ["رفع باگ گزارش‌ها"], moreItems: 0 },
      ],
      byMonth: [],
      approvals: [],
      activities: { available: [], included: [] },
      completedTasks: [
        { id: 10, title: "تکمیل ماژول قراردادها", dueDate: "", isDone: true, status: "انجام‌شده", priority: "معمولی", ownerSide: "team", assignee: "کیارش همکار", projectName: "پروژه الف", doneByClient: false, completedAt: null },
      ],
      clientTasksOpen: [
        { id: 11, title: "ارسال دسترسی سرور", dueDate: "", isDone: false, status: "باز", priority: "معمولی", ownerSide: "client", assignee: "مدیر مشتری", projectName: "پروژه الف", doneByClient: false, completedAt: null },
      ],
      teamTasksNext: [],
      month: { key: "1405-09", label: "آذر ۱۴۰۵", minutes: 270, capMinutes: null, overCap: false, approval: null },
      alreadySentAt: null,
    } as unknown as portal.Report;
  }

  for (const kind of PERIODS) {
    it(`removes all team member identities and person column in PDF for period=${kind}`, () => {
      for (const sec of [null, "نوع", "project"]) {
        const html = reportPdfHtml(mockReport(kind, sec));
        expect(html).not.toContain("<th>نفر</th>");
        expect(html).not.toContain("سهم هر نفر");
        assertNoTeamIdentities(html);
        // Layout gives wider description column (4 columns instead of 5) and keeps work content.
        expect(html).toContain('<colgroup><col style="width:12%"><col style="width:18%"><col style="width:8%"><col></colgroup>');
        if (sec) expect(html).toContain('<td colspan="2">جمع</td>');
        expect(html).toContain("بهبود زیرساخت سامانه");
        expect(html).toContain("رفع باگ گزارش‌ها");
        expect(html).toContain("تکمیل ماژول قراردادها");
        expect(html).toContain(formatHours(270));
      }
    });

    it(`removes team breakdown from email HTML and summary text for period=${kind}`, () => {
      const r = mockReport(kind, null);
      const summary = reportSummaryText(r);
      expect(summary).not.toContain("سهم هر نفر");
      assertNoTeamIdentities(summary);
      expect(summary).toContain("پروژه الف");

      for (const pdf of [true, false]) {
        const emailHtml = reportHtml(r, "", summary, { pdf });
        expect(emailHtml).not.toContain("سهم هر نفر");
        assertNoTeamIdentities(emailHtml);
        expect(emailHtml).toContain("پروژه الف");
        if (!pdf) expect(emailHtml).toContain("بهبود زیرساخت سامانه");
      }
    });
  }
});

describe("client report privacy (server-side DB, APIs, proxy & MCP)", () => {
  let companyId: number;
  let projectA: number;
  let projectB: number;

  beforeEach(async () => {
    await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_comments, report_approvals, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followups, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
    [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت تست محرمانگی" }).returning({ id: companies.id });
    [{ id: projectA }] = await db.insert(projects).values({ name: "سامانه اصلی", client: "شرکت تست محرمانگی", companyId }).returning({ id: projects.id });
    [{ id: projectB }] = await db.insert(projects).values({ name: "هوش مصنوعی", client: "شرکت تست محرمانگی", companyId }).returning({ id: projects.id });
    await db.insert(clientUsers).values({ companyId, email: "client@example.com", name: "نماینده مشتری", isPrimary: true });

    await db.insert(timeEntries).values([
      { projectId: projectA, person: "محمد اجرایی", workDate: "2026-11-28", minutes: 90, description: "توسعه ماژول اول", tags: ["نوع: توسعه"] },
      { projectId: projectB, person: "سروش پشتیبان", workDate: "2026-12-01", minutes: 120, description: "بهینه‌سازی سرویس", tags: ["نوع: نگهداری"] },
      { projectId: projectA, person: "امید داخلی", workDate: "2026-12-03", minutes: 60, description: "انتشار نسخه جدید", tags: ["نوع: توسعه"] },
    ]);

    await db.insert(followups).values([
      { projectId: projectA, title: "بررسی لاگ‌ها", ownerSide: "team", assignee: "کیارش همکار", sharedWithClient: true, isDone: true, status: "انجام‌شده", completedAt: new Date("2026-12-01T10:00:00Z") },
      { projectId: projectA, title: "برنامه هفته آینده", ownerSide: "team", assignee: "کیارش همکار", sharedWithClient: true, isDone: false, status: "باز" },
      { projectId: projectA, title: "تایید مدارک توسط کارفرما", ownerSide: "client", assignee: "مدیر مشتری", sharedWithClient: true, isDone: false, status: "باز" },
    ]);

    await db.insert(reportComments).values({ companyId, month: "1405-09", authorKind: "owner", authorName: "محمد اجرایی", body: "پاسخ تست" });
  });

  it("buildClientReport strips all team identities across all 5 period kinds while keeping hours & descriptions", async () => {
    for (const kind of PERIODS) {
      const opts: portal.ReportOptions = kind === "custom"
        ? { kind, from: "2026-11-28", until: "2026-12-04", sectionBy: "نوع" }
        : { kind, anchor: "2026-12-01", sectionBy: "نوع" };
      const r = await portal.buildClientReport(companyId, opts);
      expect(r).not.toHaveProperty("byPerson");
      expect(r).not.toHaveProperty("byTagAll");
      expect(r.totalMinutes).toBe(270);
      expect(r.entries.length).toBe(3);
      for (const entry of r.entries) expect(entry).not.toHaveProperty("person");
      for (const sec of r.sections ?? []) for (const entry of sec.entries) expect(entry).not.toHaveProperty("person");
      for (const task of [...r.completedTasks, ...r.teamTasksNext]) expect(task.assignee).toBe("");
      expect(r.clientTasksOpen[0]?.assignee).toBe("مدیر مشتری");
      assertNoTeamIdentities(JSON.stringify(r));
    }
  });

  it("GET /api/client/report strips byPerson, entry.person, team assignee, and normalizes owner comment authorName", async () => {
    const cookie = await createClientSession("client@example.com");
    const req = new NextRequest(`http://localhost/api/client/report?companyId=${companyId}&month=1405-09`);
    req.cookies.set(CLIENT_COOKIE, cookie);
    const res = await clientReportGet(req);
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json).not.toHaveProperty("byPerson");
    expect(json).not.toHaveProperty("byTagAll");
    expect(json.entries).toHaveLength(3);
    for (const e of json.entries) expect(e).not.toHaveProperty("person");
    const teamTasks = json.tasks.filter((t: { ownerSide: string }) => t.ownerSide === "team");
    expect(teamTasks).toHaveLength(2);
    for (const t of teamTasks) expect(t.assignee).toBe("");
    expect(json.comments[0].authorName).toBe(portal.OWNER_NAME);
    assertNoTeamIdentities(JSON.stringify(json));
  });

  it("GET /api/report strips team identities by default while internal=1 keeps them for managerial views", async () => {
    const admin = await createSession();
    const adminRequest = (query: string) => { const req = new NextRequest(`http://localhost/api/report?companyId=${companyId}&${query}`); req.cookies.set(SESSION_COOKIE, admin); return req; };
    const clientJson = await (await adminReportGet(adminRequest(`kind=week&anchor=2026-12-01&sectionBy=${encodeURIComponent("نوع")}`))).json();
    expect(clientJson).not.toHaveProperty("byPerson");
    expect(clientJson.charts).not.toHaveProperty("people");
    for (const e of clientJson.entries) expect(e).not.toHaveProperty("person");
    assertNoTeamIdentities(JSON.stringify(clientJson));

    const internalJson = await (await adminReportGet(adminRequest("kind=week&anchor=2026-12-01&internal=1"))).json();
    expect(internalJson.byPerson).toHaveLength(3);
    expect(internalJson.charts.people).toContain("سهم هر نفر");
    expect(internalJson.entries.map((e: { person: string }) => e.person)).toContain("محمد اجرایی");
  });

  it("proxy and route auth block client sessions from accessing admin report, CRM, files, invoices, or MCP APIs", async () => {
    const cookie = await createClientSession("client@example.com");
    for (const path of [`/api/report?companyId=${companyId}`, `/api/report?companyId=${companyId}&internal=1`, "/api/crm", "/api/files/1", "/api/invoice/1"]) {
      const req = new NextRequest(`http://localhost${path}`);
      req.cookies.set(CLIENT_COOKIE, cookie);
      const res = await proxy(req);
      expect(res.status).toBe(401);
    }
    const mcpRes = await mcpPost(new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: `${CLIENT_COOKIE}=${encodeURIComponent(cookie)}` },
      body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "tools/list" }),
    }));
    expect(mcpRes.status).toBe(401);
  });

  it("MCP preview_report and preview_weekly_report omit team identities while internal time tools preserve them", async () => {
    for (const period of PERIODS) {
      const args = period === "custom" ? { companyId, period, from: "2026-11-28", until: "2026-12-04" } : { companyId, period, anchor: "2026-12-01" };
      const preview = await rpc("preview_report", args);
      expect(preview).not.toHaveProperty("byPerson");
      expect(preview.totalHours).toBe(4.5);
      assertNoTeamIdentities(JSON.stringify(preview));
    }

    const weeklyPreview = await rpc("preview_weekly_report", { companyId, weekStart: "2026-11-28" });
    expect(weeklyPreview).not.toHaveProperty("byPerson");
    assertNoTeamIdentities(JSON.stringify(weeklyPreview));

    // Internal tools and database rows stay untouched for management.
    const summary = await rpc("get_time_summary", { companyId, month: "1405-09" });
    expect(summary.byPerson).toHaveLength(3);
    const list = await rpc("list_time_entries", { companyId, month: "1405-09" });
    expect(list.entries.map((e: { person: string }) => e.person)).toContain("محمد اجرایی");
  });
});
