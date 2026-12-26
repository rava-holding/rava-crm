import { beforeEach, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "@/db";
import { companies, noteCategories, personalCategories, projects } from "@/db/schema";
import { POST as mcpBearerPost } from "@/app/api/mcp/route";
import { POST as mcpTokenPost } from "@/app/api/mcp/[token]/route";
import { NOTE_CATEGORIES, PERSONAL_CATEGORIES } from "@/lib/constants";
import { normalizeDate, normalizeMonth, toJalaliISO } from "@/lib/dates";
import { signConfirm, verifyConfirm } from "@/lib/confirm";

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
let secondProjectId: number;

beforeEach(async () => {
  await db.execute(sql`truncate table audit_log, mcp_confirm_used, report_approvals, report_comments, report_emails, payments, invoice_lines, invoice_deductions, invoices, time_entries, followup_comments, followup_recurrence, followups, workspace_notes, note_categories, personal_categories, activities, contacts, files, received_items, payment_milestones, projects, client_users, companies restart identity cascade`);
  await db.insert(noteCategories).values(NOTE_CATEGORIES.map(name => ({ name })));
  await db.insert(personalCategories).values(PERSONAL_CATEGORIES.map(name => ({ name })));
  [{ id: companyId }] = await db.insert(companies).values({ name: "شرکت یکتانت پارس", invoicePrefix: "YKT" }).returning({ id: companies.id });
  [{ id: projectId }] = await db.insert(projects).values({ name: "پیاده‌سازی سیستم فروش", client: "شرکت یکتانت پارس", companyId }).returning({ id: projects.id });
  [{ id: secondProjectId }] = await db.insert(projects).values({ name: "پشتیبانی فنی", client: "شرکت یکتانت پارس", companyId }).returning({ id: projects.id });
});

describe("MCP-01: strict Bearer auth and anti-cache security headers", () => {
  it("rejects raw Authorization header without Bearer scheme and attaches Cache-Control: no-store", async () => {
    const rawNoScheme = await rawRpc("tools/list", {}, { authorization: TOKEN });
    expect(rawNoScheme.status).toBe(401);
    expect(rawNoScheme.headers.get("cache-control")).toBe("no-store");
    expect(rawNoScheme.headers.get("vary")).toContain("Authorization");

    const basicScheme = await rawRpc("tools/list", {}, { authorization: `Basic ${TOKEN}` });
    expect(basicScheme.status).toBe(401);

    const trailingSpace = await rawRpc("tools/list", {}, { authorization: `Bearer ${TOKEN}  ` });
    expect(trailingSpace.status).toBe(200);
    expect(trailingSpace.headers.get("cache-control")).toBe("no-store");
    expect(trailingSpace.headers.get("vary")).toContain("Authorization");
  });

  it("attaches Cache-Control: no-store and Referrer-Policy: no-referrer on secret-URL endpoint", async () => {
    const bad = await mcpTokenPost(
      new Request("http://localhost/api/mcp/wrong", { method: "POST" }),
      { params: Promise.resolve({ token: "wrong" }) },
    );
    expect(bad.status).toBe(404);
    expect(bad.headers.get("cache-control")).toBe("no-store");
    expect(bad.headers.get("referrer-policy")).toBe("no-referrer");

    const good = await mcpTokenPost(
      new Request(`http://localhost/api/mcp/${TOKEN}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 99, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0" } } }),
      }),
      { params: Promise.resolve({ token: TOKEN }) },
    );
    expect(good.status).toBe(200);
    expect(good.headers.get("cache-control")).toBe("no-store");
    expect(good.headers.get("referrer-policy")).toBe("no-referrer");
    const parsed = parseBody(await good.text());
    expect(parsed.result.serverInfo).toEqual({ name: "rava-crm", version: "2.1.0" });
  });
});

describe("MCP-02: update_time_entry refuses soft-deleted rows", () => {
  it("returns isError when attempting to update a soft-deleted time entry", async () => {
    const created = await callTool("log_time", { projectId, person: "امید", hours: 1.5, description: "تحلیل نیازمندی" });
    expect(created.isError).toBe(false);
    const entryId = created.json.id as number;

    const first = await callTool("delete_time_entry", { id: entryId });
    expect(first.json.status).toBe("confirmation_required");
    const second = await callTool("delete_time_entry", { id: entryId, confirm_token: first.json.confirm_token });
    expect(second.json.status).toBe("deleted");

    const updated = await callTool("update_time_entry", { entryId, description: "تلاش برای ویرایش پس از حذف" });
    expect(updated.isError).toBe(true);
    expect(updated.text).toContain("پیدا نشد");
  });
});

describe("MCP-03: workspace note companyId validation and null unlinking", () => {
  it("validates companyId on create and allows clearing companyId to null on update", async () => {
    const bad = await callTool("create_workspace_note", { body: "یادداشت با شرکت ناموجود", companyId: 99999 });
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain("شرکت پیدا نشد");

    const created = await callTool("create_workspace_note", { body: "تصمیم مهم قرارداد", category: "تصمیم‌ها", companyId, projectId });
    expect(created.isError).toBe(false);
    expect(created.json.companyId).toBe(companyId);
    expect(created.json.updatedAtJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const cleared = await callTool("update_workspace_note", { noteId: created.json.id, companyId: null });
    expect(cleared.isError).toBe(false);
    expect(cleared.json.companyId).toBeNull();
    expect(cleared.json.projectId).toBe(projectId);

    const fetched = await callTool("get_workspace_note", { noteId: created.json.id });
    expect(fetched.isError).toBe(false);
    expect(fetched.json.companyId).toBeNull();
  });
});

describe("MCP-04: update_followup preserves personal finance fields and enforces workspace guards", () => {
  it("keeps personalAmountRial and personalFinanceNote intact on partial updates without workspaceType", async () => {
    const task = await callTool("create_followup", {
      title: "پرداخت قسط مسکن",
      workspaceType: "PERSONAL",
      personalCategory: "مالی شخصی",
      personalAmountRial: 45_000_000,
      personalFinanceNote: "بانک سامان",
    });
    expect(task.isError).toBe(false);
    expect(task.json.personalAmountRial).toBe(45_000_000);

    const renamed = await callTool("update_followup", { followupId: task.json.id, title: "پرداخت قسط مسکن مهر" });
    expect(renamed.isError).toBe(false);
    expect(renamed.json.title).toBe("پرداخت قسط مسکن مهر");
    expect(renamed.json.personalAmountRial).toBe(45_000_000);
    expect(renamed.json.personalFinanceNote).toBe("بانک سامان");

    const done = await callTool("update_followup", { followupId: task.json.id, isDone: true });
    expect(done.isError).toBe(false);
    expect(done.json.personalAmountRial).toBe(45_000_000);
    expect(done.json.completedAtJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("rejects switching a client-linked task directly to PERSONAL and handles empty partial updates", async () => {
    const biz = await callTool("create_followup", { title: "ارسال پروپوزال", projectId });
    expect(biz.isError).toBe(false);

    const noop = await callTool("update_followup", { followupId: biz.json.id });
    expect(noop.isError).toBe(false);
    expect(noop.json.id).toBe(biz.json.id);

    const directSwitch = await callTool("update_followup", { followupId: biz.json.id, workspaceType: "PERSONAL" });
    expect(directSwitch.isError).toBe(true);
    expect(directSwitch.text).toContain("شخصی");

    const unlinkedSwitch = await callTool("update_followup", { followupId: biz.json.id, projectId: null, workspaceType: "PERSONAL" });
    expect(unlinkedSwitch.isError).toBe(false);
    expect(unlinkedSwitch.json.workspaceType).toBe("PERSONAL");
  });

  it("rejects migrating a standalone parent with a client-linked child to PERSONAL", async () => {
    const parent = await callTool("create_followup", { title: "والد بدون مشتری" });
    await callTool("create_followup", { title: "زیرتسک مشتری", parentId: parent.json.id, projectId });
    const migrated = await callTool("migrate_followup_workspace", { followupId: parent.json.id, workspaceType: "PERSONAL", includeChildren: true });
    expect(migrated.isError).toBe(true);
    expect(migrated.text).toContain("زیرتسک");
  });
});

describe("MCP-05: accounting partial updates preserve links, allow null clearing, and preserve validDays=0", () => {
  it("preserves validDays=0 on create_invoice and clears projectId=null on update_invoice", async () => {
    const inv = await callTool("create_invoice", {
      companyId,
      projectId,
      validDays: 0,
      title: "پیش‌فاکتور نقدی",
      lines: [{ description: "مشاوره", unitPrice: 10_000_000 }],
    });
    expect(inv.isError).toBe(false);
    expect(inv.json.validDays).toBe(0);
    expect(inv.json.projectId).toBe(projectId);

    const updated = await callTool("update_invoice", { invoiceId: inv.json.id, projectId: null });
    expect(updated.isError).toBe(false);
    expect(updated.json.projectId).toBeNull();
  });

  it("preserves invoiceId on partial update_payment and allows explicit null unlink", async () => {
    const inv = await callTool("create_invoice", {
      companyId,
      projectId,
      lines: [{ description: "لایسنس", unitPrice: 20_000_000 }],
    });
    const pay = await callTool("record_payment", { invoiceId: inv.json.id, amount: 5_000_000 });
    expect(pay.json.invoiceId).toBe(inv.json.id);

    const movedProject = await callTool("update_payment", { paymentId: pay.json.id, projectId: secondProjectId });
    expect(movedProject.isError).toBe(false);
    expect(movedProject.json.invoiceId).toBe(inv.json.id);
    expect(movedProject.json.projectId).toBe(secondProjectId);

    const noop = await callTool("update_payment", { paymentId: pay.json.id });
    expect(noop.isError).toBe(false);

    const unlinked = await callTool("update_payment", { paymentId: pay.json.id, invoiceId: null, projectId: null });
    expect(unlinked.isError).toBe(false);
    expect(unlinked.json.invoiceId).toBeNull();
    expect(unlinked.json.projectId).toBeNull();
    expect(unlinked.json.companyId).toBe(companyId);
  });

  it("supports clearing projectId=null and Jalali receivedOnJalali on barter items", async () => {
    const item = await callTool("record_received_item", {
      companyId,
      projectId,
      title: "اکانت تبلیغاتی",
      unitPrice: 8_000_000,
      receivedOn: "1405-08-10",
    });
    expect(item.isError).toBe(false);
    expect(item.json.receivedOnJalali).toBe("1405-08-10");

    const cleared = await callTool("update_received_item", { itemId: item.json.id, projectId: null });
    expect(cleared.isError).toBe(false);
    expect(cleared.json.projectId).toBeNull();
    expect(cleared.json.companyId).toBe(companyId);
  });
});

describe("MCP-06: recurring BUSINESS tasks retain projectId/companyId and expand past until", () => {
  it("copies projectId and companyId when materializing a recurring BUSINESS task", async () => {
    const tpl = await callTool("create_followup", {
      title: "گزارش هفتگی ثابت",
      workspaceType: "BUSINESS",
      projectId,
      companyId,
      dueDate: "2026-01-03",
    });
    expect(tpl.isError).toBe(false);
    const rule = await callTool("set_followup_recurrence", {
      templateFollowupId: tpl.json.id,
      freq: "daily",
      interval: 1,
      until: "2026-01-05",
    });
    expect(rule.isError).toBe(false);
    expect(rule.json.untilJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    const list = await callTool("list_followups", { workspaceType: "BUSINESS", scope: "all", projectId });
    expect(list.isError).toBe(false);
    const instances = (list.json as any[]).filter(t => t.recurrenceRuleId === rule.json.id);
    expect(instances).toHaveLength(3);
    expect(instances.every(t => t.projectId === projectId && t.companyId === companyId)).toBe(true);
  });
});

describe("MCP-07: remove_followup_recurrence valid TextContent & existence checks", () => {
  it("returns valid JSON text from remove_followup_recurrence and errors for nonexistent/deleted followups", async () => {
    const tpl = await callTool("create_followup", { title: "چک بکاپ", workspaceType: "PERSONAL" });
    await callTool("set_followup_recurrence", { templateFollowupId: tpl.json.id, freq: "daily" });

    const removed = await callTool("remove_followup_recurrence", { templateFollowupId: tpl.json.id });
    expect(removed.isError).toBe(false);
    expect(removed.json).toEqual({ removed: true, templateFollowupId: tpl.json.id });

    const removedAgain = await callTool("remove_followup_recurrence", { templateFollowupId: tpl.json.id });
    expect(removedAgain.isError).toBe(false);
    expect(removedAgain.json).toEqual({ removed: false, templateFollowupId: tpl.json.id });

    expect((await callTool("get_followup_recurrence", { templateFollowupId: 99999 })).isError).toBe(true);
    expect((await callTool("list_followup_comments", { followupId: 99999 })).isError).toBe(true);
  });
});

describe("MCP-08: deletion blockers, confirm token framing, and direct company openFollowups count", () => {
  it("rejects confirm tokens with extra dot segments", async () => {
    const token = signConfirm("delete_followup", { id: 1 });
    expect(await verifyConfirm("delete_followup", { id: 1 }, `${token}.extra`)).toBe("invalid");
  });

  it("blocks deleting project/company with active workspace notes or direct company followups and counts direct tasks", async () => {
    const directTask = await callTool("create_followup", { title: "پیگیری مستقیم شرکت", companyId });
    const listBefore = await callTool("list_companies", {});
    expect(listBefore.json[0].openFollowups).toBe(1);

    const note = await callTool("create_workspace_note", { body: "نکتهٔ مهم پروژه", projectId, companyId });
    const delProj = await callTool("delete_project", { id: projectId });
    expect(delProj.isError).toBe(true);
    expect(delProj.text).toContain("یادداشت فضای کاری");

    // Soft-delete note and both projects, direct company followup must still block company delete
    const nTok = await callTool("delete_workspace_note", { id: note.json.id });
    await callTool("delete_workspace_note", { id: note.json.id, confirm_token: nTok.json.confirm_token });
    for (const pid of [projectId, secondProjectId]) {
      const pTok = await callTool("delete_project", { id: pid });
      await callTool("delete_project", { id: pid, confirm_token: pTok.json.confirm_token });
    }
    const delCompany = await callTool("delete_company", { id: companyId });
    expect(delCompany.isError).toBe(true);
    expect(delCompany.text).toContain("پیگیری مستقیم");

    // Verify workspaceType is shown in delete_followup summary
    const fPlan = await callTool("delete_followup", { id: directTask.json.id });
    expect(fPlan.json.willDelete.workspaceType).toBe("BUSINESS");
  });
});

describe("MCP-09: strict Jalali/Gregorian date and month validation + enriched withJalali", () => {
  it("rejects impossible calendar dates and invalid months while accepting Persian digits", () => {
    expect(normalizeDate("2026-02-31")).toBeNull();
    expect(normalizeDate("1405-07-31")).toBeNull();
    expect(normalizeDate("2026-10-31garbage")).toBeNull();
    expect(normalizeDate("۱۴۰۵/۰۸/۱۰")).toBe("2026-11-01");
    expect(normalizeMonth("1405-00")).toBeNull();
    expect(normalizeMonth("1405-13")).toBeNull();
    expect(normalizeMonth("۱۴۰۵-۰۸")).toBe("1405-08");
    expect(toJalaliISO("not-a-date")).toBe("");
  });

  it("supports Jalali from/to range filtering and returns byTag on list_time_entries plus todayJalali on overview", async () => {
    await callTool("log_time", { projectId, person: "امید", hours: 2, date: "1405-08-05", description: "طراحی", tags: ["جریان", "نوع: توسعه"] });
    await callTool("log_time", { projectId, person: "سارا", hours: 1, date: "1405-08-20", description: "جلسه", tags: ["نوع: جلسه"] });

    const ranged = await callTool("list_time_entries", { companyId, from: "1405-08-01", to: "1405-08-10" });
    expect(ranged.isError).toBe(false);
    expect(ranged.json.totalHours).toBe(2);
    expect(ranged.json.byTag).toEqual([{ tag: "جریان", hours: 2 }]);
    expect(ranged.json.byTagAll.length).toBeGreaterThanOrEqual(2);

    const persianMonth = await callTool("list_time_entries", { companyId, month: "۱۴۰۵-۰۸" });
    expect(persianMonth.isError).toBe(false);
    expect(persianMonth.json.totalHours).toBe(3);

    const overview = await callTool("crm_overview", {});
    expect(overview.json.todayJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("MCP-10 & MCP-12: new tools, Persian search normalization, resources, prompts & privacy", () => {
  it("supports workspaceType=ALL on list_workspace_notes, Persian/Arabic normalization in search_crm, get_followup, list_activities, delete_followup_comment and list_audit_log", async () => {
    await callTool("create_workspace_note", { body: "یادداشت کاری کیان", workspaceType: "BUSINESS" });
    await callTool("create_workspace_note", { body: "یادداشت شخصی کیان", workspaceType: "PERSONAL" });
    const allNotes = await callTool("list_workspace_notes", { workspaceType: "ALL" });
    expect(allNotes.isError).toBe(false);
    expect(allNotes.json).toHaveLength(2);

    // Arabic ك/ي search matches Persian ک/ی stored records; default workspaceType=BUSINESS hides PERSONAL items
    const bizSearch = await callTool("search_crm", { query: "يكتانت" });
    expect(bizSearch.isError).toBe(false);
    expect(bizSearch.json.companies).toHaveLength(1);

    const kianBiz = await callTool("search_crm", { query: "كيان" });
    expect(kianBiz.json.workspaceNotes).toHaveLength(1);
    expect(kianBiz.json.workspaceNotes[0].workspaceType).toBe("BUSINESS");

    const kianAll = await callTool("search_crm", { query: "كيان", workspaceType: "ALL" });
    expect(kianAll.json.workspaceNotes).toHaveLength(2);

    // get_followup with subtask + internal comment + delete_followup_comment two-step confirm
    const parent = await callTool("create_followup", { title: "بازبینی قرارداد یکتانت", projectId });
    await callTool("create_followup", { title: "چک بند جریمه", parentId: parent.json.id });
    const comment = await callTool("add_followup_comment", { followupId: parent.json.id, body: "تماس گرفته شد" });
    const detail = await callTool("get_followup", { followupId: parent.json.id });
    expect(detail.isError).toBe(false);
    expect(detail.json.subtasks).toHaveLength(1);
    expect(detail.json.comments).toHaveLength(1);

    const delCommentPlan = await callTool("delete_followup_comment", { id: comment.json.id });
    expect(delCommentPlan.json.status).toBe("confirmation_required");
    const delCommentDone = await callTool("delete_followup_comment", { id: comment.json.id, confirm_token: delCommentPlan.json.confirm_token });
    expect(delCommentDone.json.status).toBe("deleted");
    expect((await callTool("list_followup_comments", { followupId: parent.json.id })).json).toHaveLength(0);

    // list_activities + list_audit_log
    const act = await callTool("log_activity", { projectId, kind: "جلسه", title: "جلسهٔ کیک‌آف" });
    const acts = await callTool("list_activities", { companyId, kind: "جلسه", search: "كيك" });
    expect(acts.json).toHaveLength(1);
    expect(acts.json[0].id).toBe(act.json.id);

    const actPlan = await callTool("delete_activity", { id: act.json.id });
    await callTool("delete_activity", { id: act.json.id, confirm_token: actPlan.json.confirm_token });
    const audit = await callTool("list_audit_log", { entity: "activity" });
    expect(audit.isError).toBe(false);
    expect(audit.json.length).toBeGreaterThanOrEqual(1);
    expect(audit.json[0].atJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);

    // get_company includes isPrimary & lastLoginAt
    const invite = { companyId, email: "cto@example.com", name: "مدیر فنی" };
    const ask = await callTool("invite_client_user", invite);
    await callTool("invite_client_user", { ...invite, confirm_token: ask.json.confirm_token });
    const comp = await callTool("get_company", { companyId });
    expect(comp.json.clientUsers[0]).toMatchObject({ email: "cto@example.com", isPrimary: true });
    expect("lastLoginAt" in comp.json.clientUsers[0]).toBe(true);
  });

  it("emits valid object JSON Schemas for every registered MCP tool including string month fields", async () => {
    const listed = await rawRpc("tools/list");
    expect(listed.status).toBe(200);
    expect(listed.msg.error).toBeUndefined();
    const tools = listed.msg.result.tools as { name: string; inputSchema: { type?: string; properties?: Record<string, { type?: string }> } }[];
    expect(tools.length).toBeGreaterThanOrEqual(60);
    for (const t of tools) {
      expect(t.inputSchema?.type, `tool ${t.name} must expose object schema`).toBe("object");
    }
    const lte = tools.find(t => t.name === "list_time_entries");
    expect(lte?.inputSchema?.properties?.month?.type).toBe("string");
    expect(lte?.inputSchema?.properties?.from?.type).toBe("string");
    expect(lte?.inputSchema?.properties?.to?.type).toBe("string");
    const lwn = tools.find(t => t.name === "list_workspace_notes");
    expect(lwn?.inputSchema?.properties?.workspaceType).toBeDefined();
    expect(tools.map(t => t.name)).toEqual(expect.arrayContaining([
      "search_crm", "get_followup", "list_activities", "get_workspace_note", "delete_followup_comment", "list_audit_log",
    ]));
  });

  it("exposes MCP resources and prompts and preserves client report privacy over preview_weekly_report with tag filter", async () => {
    const resList = await rawRpc("resources/list");
    const uris = (resList.msg.result.resources as { uri: string }[]).map(r => r.uri);
    expect(uris).toEqual(expect.arrayContaining(["crm://overview", "crm://reference/enums"]));

    const enumsRes = await rawRpc("resources/read", { uri: "crm://reference/enums" });
    const enumsJson = JSON.parse(enumsRes.msg.result.contents[0].text);
    expect(enumsJson.workspaceFilters).toEqual(["BUSINESS", "PERSONAL", "ALL"]);

    const promptList = await rawRpc("prompts/list");
    const promptNames = (promptList.msg.result.prompts as { name: string }[]).map(p => p.name);
    expect(promptNames).toEqual(expect.arrayContaining(["daily_briefing", "meeting_followup", "client_report_draft"]));

    const briefing = await rawRpc("prompts/get", { name: "daily_briefing", arguments: { workspaceType: "ALL" } });
    expect(briefing.msg.result.messages[0].content.text).toContain("crm_overview");

    // Privacy check on preview_weekly_report with tag filter
    await callTool("log_time", { projectId, person: "مریم-عضو-مخفی-تیم", hours: 2, date: "1405-08-05", description: "بهینه‌سازی گزارش", tags: ["جریان"] });
    await callTool("create_followup", { title: "کار-مخفی-شخصی-کاربر", workspaceType: "PERSONAL", personalAmountRial: 77_000_000 });
    const preview = await callTool("preview_weekly_report", { companyId, weekStart: "1405-08-05", tag: "جریان" });
    expect(preview.isError).toBe(false);
    expect(preview.json.totalHours).toBe(2);
    expect(preview.json.period.startJalali).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(preview.text).not.toContain("مریم-عضو-مخفی-تیم");
    expect(preview.text).not.toContain("کار-مخفی-شخصی-کاربر");
    expect(preview.text).not.toContain("byPerson");
    expect(preview.text).not.toContain("byTagAll");
  });
});

it("retains barter history and counts only active rows in balances", async () => {
  const item = await callTool("record_received_item", {
    companyId, projectId, title: "کالا", quantity: 2, unitPrice: 1000, receivedOn: "1400-01-01",
  });
  const itemId = item.json.id;
  const change = (status: string, changedOn = "1400-01-02") =>
    callTool("change_received_status", { itemId, status, changedOn, reason: "آزمایش" });
  const balance = async () => (await callTool("get_balances", { companyId })).json[0].receivedInKind;
  expect(await balance()).toBe(2000);
  expect((await change("returned", "1399-01-01")).isError).toBe(true);
  expect((await change("returned")).json).toMatchObject({ status: "returned", originalTotal: 2000, total: 0 });
  expect(await balance()).toBe(0);
  expect((await change("returned")).isError).toBe(true);
  expect((await callTool("update_received_item", { itemId, unitPrice: 1 })).isError).toBe(true);
  expect((await change("received")).json.total).toBe(2000);
  expect(await balance()).toBe(2000);
  expect((await change("void")).json.total).toBe(0);
  const rows = (await callTool("list_received_items", { projectId })).json;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ id: itemId, total: 0, originalTotal: 2000, statusHistory: [
    { status: "returned", changedOnJalali: "1400-01-02" }, { status: "received" }, { status: "void" },
  ] });
  expect(await balance()).toBe(0);
});
