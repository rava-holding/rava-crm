import { actor, asStaff, db, projectInput, taskInput } from "@/db";
import { staff, taskPrefs, activities, auditLog, clientUsers, companies, contacts, files, followups, followupComments, followupRecurrence, invoices, noteCategories, payments, personalCategories, projects, receivedItems, timeEntries, workspaceNotes, ownerActivityLog } from "@/db/schema";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { normalizeSearch } from "@/lib/tags";
import { daysFromToday, normalizeDate, todayISO, toJalaliISO } from "@/lib/dates";

// Shared CRM operations used by both the web UI (/api/crm) and the MCP server.

import { ACTIVITY_KINDS, FILE_CATEGORIES, NOTE_CATEGORIES, isTaskClosed, OWNER_SIDES, PERSONAL_CATEGORIES, PRIORITIES, PROJECT_COLORS, PROJECT_STATUSES, RECURRENCE_FREQS, TASK_STATUSES, WORKSPACE_ALL, WORKSPACE_TYPES, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL, type RecurrenceFreq, type WorkspaceType } from "@/lib/constants";
import { expandRecurringFollowups, iranianWeekday } from "@/lib/recurrence";
import { isPersonalWorkspace } from "@/lib/workspace";
import { safeFilename } from "@/lib/request-security";
import { safeExternalUrl } from "@/lib/url";
import { validateDataUrl } from "@/lib/file-content";

function matchesQuery(query: string | undefined, ...fields: (string | null | undefined)[]) {
  const needle = normalizeSearch(query ?? "");
  if (!needle) return true;
  return fields.some(f => f && normalizeSearch(f).includes(needle));
}

function applyPersonalInvariants(v: Partial<typeof followups.$inferInsert>, effectiveWorkspace = v.workspaceType) {
  if (!isPersonalWorkspace(effectiveWorkspace)) {
    if (v.workspaceType === WORKSPACE_BUSINESS) v.personalCategory = "";
    v.personalAmountRial = null;
    v.personalFinanceNote = "";
    return;
  }
  if (v.projectId != null || v.companyId != null) throw new CrmError("تسک شخصی نمی‌تواند به شرکت یا پروژه وصل باشد.");
  v.projectId = null;
  v.companyId = null;
  v.sharedWithClient = false;
  v.ownerSide = "team";
  v.assignee = "";
}

export function assertBusinessFollowup(row: { workspaceType?: string }) {
  if (isPersonalWorkspace(row.workspaceType)) throw new CrmError("این کار مربوط به فضای شخصی است.");
}
export { ACTIVITY_KINDS, FILE_CATEGORIES, NOTE_CATEGORIES, OWNER_SIDES, PERSONAL_CATEGORIES, PRIORITIES, PROJECT_COLORS, PROJECT_STATUSES, RECURRENCE_FREQS, TASK_STATUSES, WORKSPACE_TYPES, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL };

export class CrmError extends Error {}

export type Input = Record<string, unknown>;
export const text = (value: unknown) => typeof value === "string" ? value.trim() : typeof value === "number" ? String(value) : "";
export const number = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
export const has = (input: Input, key: string) => input[key] !== undefined && input[key] !== null;
export const oneOf = <T extends readonly string[]>(list: T, value: unknown, fallback: T[number]): T[number] => list.includes(text(value)) ? text(value) : fallback;
export function date(value: unknown) {
  const normalized = normalizeDate(value);
  if (normalized === null) throw new CrmError("تاریخ نامعتبر است. قالب درست: 1405-08-10 یا 2026-10-31");
  return normalized;
}
export async function one<T>(rows: Promise<T[]>, message: string) {
  const [row] = await rows;
  if (!row) throw new CrmError(message);
  return row;
}

const fileMeta = { id: files.id, projectId: files.projectId, name: files.name, mime: files.mime, category: files.category, createdAt: files.createdAt };

/* ---------- reads ---------- */

export async function getAll(opts: { workspaceType?: WorkspaceType } = {}) {
  await expandRecurringFollowups();
  const followupWhere = opts.workspaceType ? and(isNull(followups.deletedAt), eq(followups.workspaceType, opts.workspaceType)) : isNull(followups.deletedAt);
  const [companyRows, projectRows, contactRows, followupRows, fileRows, commentRows, recurrenceRows, categoryRows, noteCategoryRows, workspaceNoteRows] = await Promise.all([
    db.select().from(companies).where(isNull(companies.deletedAt)).orderBy(asc(companies.name)),
    db.select().from(projects).where(isNull(projects.deletedAt)).orderBy(asc(projects.id)),
    db.select().from(contacts).where(isNull(contacts.deletedAt)).orderBy(desc(contacts.createdAt), desc(contacts.id)),
    db.select().from(followups).where(followupWhere).orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id)),
    db.select(fileMeta).from(files).where(isNull(files.deletedAt)).orderBy(desc(files.createdAt), desc(files.id)),
    // Only the NEWEST comment of each task (the task list previews it). The full thread loads on demand via listFollowupComments.
    db.selectDistinctOn([followupComments.followupId], getTableColumns(followupComments)).from(followupComments)
      .innerJoin(followups, eq(followupComments.followupId, followups.id)).where(isNull(followups.deletedAt))
      .orderBy(followupComments.followupId, desc(followupComments.createdAt), desc(followupComments.id))
      .then(r => r.sort((a, b) => +b.createdAt - +a.createdAt || b.id - a.id)),
    db.select().from(followupRecurrence),
    db.select().from(personalCategories).orderBy(asc(personalCategories.name)),
    db.select().from(noteCategories).orderBy(asc(noteCategories.name)),
    db.select().from(workspaceNotes).where(isNull(workspaceNotes.deletedAt)).orderBy(desc(workspaceNotes.pinned), desc(workspaceNotes.updatedAt), desc(workspaceNotes.id)),
  ]);
  return { companies: companyRows, projects: projectRows, contacts: contactRows, followups: followupRows, files: fileRows, followupComments: commentRows, followupRecurrences: recurrenceRows, personalCategories: categoryRows, noteCategories: noteCategoryRows, workspaceNotes: workspaceNoteRows };
}

/** Timeline of one project, newest first. Loaded on demand (the dashboard payload no longer carries every activity of every project). */
export async function listProjectActivities(projectId: number) {
  return db.select().from(activities).where(and(eq(activities.projectId, projectId), isNull(activities.deletedAt))).orderBy(desc(activities.createdAt), desc(activities.id));
}

export async function listProjects(filter: { status?: string; search?: string } = {}) {
  const conditions: SQL[] = [isNull(projects.deletedAt)];
  if (filter.status) conditions.push(eq(projects.status, filter.status));
  const rows = await db.select().from(projects).where(and(...conditions)).orderBy(asc(projects.id));
  return filter.search ? rows.filter(p => matchesQuery(filter.search, p.name, p.client, p.description)) : rows;
}

export async function getProject(id: number) {
  const project = await one(db.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  const [projectContacts, projectActivities, projectFollowups, projectFiles] = await Promise.all([
    db.select().from(contacts).where(and(eq(contacts.projectId, id), isNull(contacts.deletedAt))).orderBy(asc(contacts.id)),
    db.select().from(activities).where(and(eq(activities.projectId, id), isNull(activities.deletedAt))).orderBy(desc(activities.createdAt)),
    db.select().from(followups).where(and(eq(followups.projectId, id), eq(followups.workspaceType, WORKSPACE_BUSINESS), isNull(followups.deletedAt))).orderBy(asc(followups.isDone), asc(followups.dueDate)),
    db.select(fileMeta).from(files).where(and(eq(files.projectId, id), isNull(files.deletedAt))).orderBy(desc(files.createdAt)),
  ]);
  return { ...project, contacts: projectContacts, activities: projectActivities, followups: projectFollowups, files: projectFiles };
}

export async function searchContacts(search = "") {
  const rows = await db.select().from(contacts).where(isNull(contacts.deletedAt)).orderBy(asc(contacts.name));
  return search ? rows.filter(c => matchesQuery(search, c.name, c.company, c.role, c.phone, c.email)) : rows;
}

export type FollowupScope = "open" | "overdue" | "today" | "upcoming" | "done" | "all" | "my_day";
export type FollowupWorkspaceScope = WorkspaceType | typeof WORKSPACE_ALL;
export type FollowupFilter = { projectId?: number; companyId?: number; parentId?: number; status?: string; includeSnoozed?: boolean; workspaceType?: FollowupWorkspaceScope; personalCategory?: string; search?: string; expandRecurrence?: boolean };

function passesMyDay(f: { myDayOn: string; dueDate: string; isDone: boolean; snoozedUntil: Date | null }, today: string, now: number) {
  if (f.isDone) return false;
  if (f.snoozedUntil && +f.snoozedUntil > now) return false;
  return f.myDayOn === today || f.dueDate === today;
}

/** The per-user inbox can span both spaces without changing the existing PERSONAL-only my_day scope. */
export async function listMyDay(workspaceType: WorkspaceType | "ALL" = WORKSPACE_BUSINESS) {
  const today = todayISO(), now = Date.now();
  return (await listFollowups("open", undefined, undefined, { workspaceType })).filter(f => passesMyDay(f, today, now));
}

export async function listFollowups(scope: FollowupScope = "open", projectId?: number, ownerSide?: string, filter: FollowupFilter = {}) {
  if (filter.expandRecurrence !== false) await expandRecurringFollowups();
  const pid = projectId ?? filter.projectId;
  const workspaceType = filter.workspaceType ?? WORKSPACE_BUSINESS;
  if (scope === "my_day" && workspaceType !== WORKSPACE_PERSONAL) throw new CrmError("فیلتر «روز من» فقط برای تسک‌های شخصی است.");
  const rows = await db.select({ followup: followups, projectName: projects.name, client: projects.client, projectCompanyId: projects.companyId, projectDeletedAt: projects.deletedAt })
    .from(followups).leftJoin(projects, eq(followups.projectId, projects.id))
    .where(and(
      isNull(followups.deletedAt),
      workspaceType === WORKSPACE_ALL ? undefined : eq(followups.workspaceType, workspaceType),
      pid ? eq(followups.projectId, pid) : undefined,
      filter.parentId ? eq(followups.parentId, filter.parentId) : undefined,
      filter.personalCategory ? eq(followups.personalCategory, filter.personalCategory) : undefined,
    ))
    .orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id));
  const today = todayISO();
  const now = Date.now();
  return rows.filter(r => !r.projectDeletedAt).map(r => ({ ...r.followup, companyId: r.followup.companyId ?? r.projectCompanyId, projectName: r.projectName, client: r.client })).filter(f => {
    if (filter.companyId && f.companyId !== filter.companyId) return false;
    if (filter.status && f.status !== filter.status) return false;
    if (filter.search && !matchesQuery(filter.search, f.title, f.projectName, f.client, f.personalCategory, f.assignee)) return false;
    if (!filter.includeSnoozed && f.snoozedUntil && +f.snoozedUntil > now && !f.isDone) return false;
    if (ownerSide && f.ownerSide !== ownerSide) return false;
    if (scope === "all") return true;
    if (scope === "done") return f.isDone;
    if (scope === "my_day") return passesMyDay(f, today, now);
    if (f.isDone) return false;
    if (scope === "overdue") return !!f.dueDate && f.dueDate < today;
    if (scope === "today") return f.dueDate === today;
    if (scope === "upcoming") return !!f.dueDate && f.dueDate >= today && daysFromToday(f.dueDate) <= 7;
    return true;
  });
}

const firstOf = <T>(rows: T[]) => ({ count: rows.length, first: rows.slice(0, 10) });

function followupBuckets(open: Awaited<ReturnType<typeof listFollowups>>) {
  const today = todayISO();
  const now = Date.now();
  return {
    overdue: open.filter(f => f.dueDate && f.dueDate < today),
    today: open.filter(f => f.dueDate === today),
    upcoming: open.filter(f => f.dueDate && f.dueDate > today && daysFromToday(f.dueDate) <= 7),
    myDay: open.filter(f => passesMyDay(f, today, now)),
    // Everything else, so no open task is invisible in the overview.
    later: firstOf(open.filter(f => f.dueDate && f.dueDate > today && daysFromToday(f.dueDate) > 7)),
    noDueDate: firstOf(open.filter(f => !f.dueDate)),
    openCount: open.length,
  };
}

export async function overview(workspaceType?: FollowupWorkspaceScope) {
  const [all, openBusiness, openPersonal] = await Promise.all([
    db.select().from(projects).where(isNull(projects.deletedAt)),
    listFollowups("open", undefined, undefined, { workspaceType: WORKSPACE_BUSINESS }),
    listFollowups("open", undefined, undefined, { workspaceType: WORKSPACE_PERSONAL }),
  ]);
  const today = todayISO();
  const base = {
    today,
    projects: { total: all.length, active: all.filter(p => p.status === "در حال انجام").length, waiting: all.filter(p => p.status === "در انتظار").length, done: all.filter(p => p.status === "تکمیل شده").length },
    followups: followupBuckets(openBusiness),
    personal: { followups: followupBuckets(openPersonal) },
  };
  if (workspaceType === WORKSPACE_BUSINESS) {
    const { personal: _p, ...rest } = base;
    void _p;
    return rest;
  }
  if (workspaceType === WORKSPACE_PERSONAL) return { today, personal: base.personal };
  return base; // omitted workspaceType or ALL → کار + شخصی
}

export async function listPersonalCategories() {
  return db.select().from(personalCategories).orderBy(asc(personalCategories.name));
}

export async function createPersonalCategory(input: Input) {
  const name = text(input.name);
  if (!name) throw new CrmError("نام دسته الزامی است.");
  if (name.length > 80) throw new CrmError("نام دسته حداکثر ۸۰ کاراکتر است.");
  const [existing] = await db.select().from(personalCategories).where(eq(personalCategories.name, name));
  if (existing) return existing;
  return one(db.insert(personalCategories).values({ name }).returning(), "افزودن دسته ممکن نشد.");
}

async function ensurePersonalCategory(name: string) {
  const n = text(name);
  if (!n) return;
  const [existing] = await db.select({ id: personalCategories.id }).from(personalCategories).where(eq(personalCategories.name, n));
  if (!existing) await db.insert(personalCategories).values({ name: n });
}

export async function listNoteCategories() {
  return db.select().from(noteCategories).orderBy(asc(noteCategories.name));
}

export async function createNoteCategory(input: Input) {
  const name = text(input.name);
  if (!name) throw new CrmError("نام دسته الزامی است.");
  if (name.length > 80) throw new CrmError("نام دسته حداکثر ۸۰ کاراکتر است.");
  const [existing] = await db.select().from(noteCategories).where(eq(noteCategories.name, name));
  if (existing) return existing;
  return one(db.insert(noteCategories).values({ name }).returning(), "افزودن دسته یادداشت ممکن نشد.");
}

async function ensureNoteCategory(name: string) {
  const n = text(name);
  if (!n) return;
  const [existing] = await db.select({ id: noteCategories.id }).from(noteCategories).where(eq(noteCategories.name, n));
  if (!existing) await db.insert(noteCategories).values({ name: n });
}

function applyWorkspaceNoteInvariants(v: Partial<typeof workspaceNotes.$inferInsert>) {
  if (isPersonalWorkspace(v.workspaceType)) {
    v.projectId = null;
    v.companyId = null;
  }
}

export type WorkspaceNoteFilter = { workspaceType?: FollowupWorkspaceScope; category?: string; search?: string; projectId?: number; companyId?: number };

export async function listWorkspaceNotes(filter: WorkspaceNoteFilter = {}) {
  const conditions: SQL[] = [isNull(workspaceNotes.deletedAt)];
  if (filter.workspaceType && filter.workspaceType !== WORKSPACE_ALL) conditions.push(eq(workspaceNotes.workspaceType, filter.workspaceType));
  if (filter.category) conditions.push(eq(workspaceNotes.category, filter.category));
  if (filter.projectId) conditions.push(eq(workspaceNotes.projectId, filter.projectId));
  if (filter.companyId) conditions.push(eq(workspaceNotes.companyId, filter.companyId));
  const rows = await db.select().from(workspaceNotes).where(and(...conditions)).orderBy(desc(workspaceNotes.pinned), desc(workspaceNotes.updatedAt), desc(workspaceNotes.id));
  return filter.search ? rows.filter(n => matchesQuery(filter.search, n.title, n.body, n.category)) : rows;
}

export async function getWorkspaceNote(id: number) {
  return one(db.select().from(workspaceNotes).where(and(eq(workspaceNotes.id, id), isNull(workspaceNotes.deletedAt))), "یادداشت پیدا نشد.");
}

function noteTitleFromInput(input: Input) {
  const title = text(input.title);
  if (title) return title;
  const body = text(input.body);
  if (!body) throw new CrmError("عنوان یا متن یادداشت الزامی است.");
  const first = body.split(/\n/)[0]?.trim() || body.slice(0, 80);
  return first.length > 120 ? `${first.slice(0, 117)}…` : first;
}

export async function createWorkspaceNote(input: Input) {
  const title = noteTitleFromInput(input);
  const body = text(input.body);
  const workspaceType = oneOf(WORKSPACE_TYPES, input.workspaceType, WORKSPACE_BUSINESS);
  const category = text(input.category) || "متفرقه";
  const projectId = workspaceType === WORKSPACE_PERSONAL ? null : await projectRef(input.projectId, false);
  const companyId = workspaceType === WORKSPACE_PERSONAL ? null : await companyRef(input.companyId);
  const v: typeof workspaceNotes.$inferInsert = {
    title,
    body,
    category,
    workspaceType,
    projectId,
    companyId,
    pinned: input.pinned === true || input.pinned === 1 || input.pinned === "1",
    authorSource: text(input.authorSource) === "mcp" ? "mcp" : "owner",
  };
  applyWorkspaceNoteInvariants(v);
  await ensureNoteCategory(v.category!);
  return one(db.insert(workspaceNotes).values(v).returning(), "ثبت یادداشت ممکن نشد.");
}

export async function updateWorkspaceNote(id: number, input: Input) {
  const [row] = await db.select().from(workspaceNotes).where(and(eq(workspaceNotes.id, id), isNull(workspaceNotes.deletedAt)));
  if (!row) throw new CrmError("یادداشت پیدا نشد.");
  const partial = Object.keys(input).some(k => input[k] !== undefined);
  const v: Partial<typeof workspaceNotes.$inferInsert> = { updatedAt: new Date() };
  if (!partial || has(input, "title")) v.title = text(input.title) || row.title;
  if (!partial || has(input, "body")) v.body = has(input, "body") ? text(input.body) : row.body;
  if (!partial || has(input, "category")) {
    v.category = text(input.category) || row.category;
    if (v.category) await ensureNoteCategory(v.category);
  }
  if (!partial || has(input, "workspaceType")) v.workspaceType = oneOf(WORKSPACE_TYPES, input.workspaceType, row.workspaceType as WorkspaceType);
  if (!partial || has(input, "pinned")) v.pinned = input.pinned === true || input.pinned === 1 || input.pinned === "1";
  if (!partial || has(input, "projectId") || input.projectId === null) v.projectId = await projectRef(input.projectId, false);
  if (!partial || has(input, "companyId") || input.companyId === null) v.companyId = await companyRef(input.companyId);
  if (has(input, "authorSource") && text(input.authorSource) === "mcp") v.authorSource = "mcp";
  applyWorkspaceNoteInvariants({ ...row, ...v });
  if (isPersonalWorkspace(v.workspaceType ?? row.workspaceType)) {
    v.projectId = null;
    v.companyId = null;
  }
  return one(db.update(workspaceNotes).set(v).where(and(eq(workspaceNotes.id, id), isNull(workspaceNotes.deletedAt))).returning(), "ذخیره یادداشت ممکن نشد.");
}

export async function listFollowupMigrationCandidates() {
  return db.select().from(followups).where(and(
    eq(followups.workspaceType, WORKSPACE_BUSINESS),
    isNull(followups.projectId),
    isNull(followups.companyId),
    isNull(followups.deletedAt),
  )).orderBy(desc(followups.id));
}

export async function migrateFollowupWorkspace(id: number, workspaceType: WorkspaceType, includeChildren = false) {
  const row = await one(db.select().from(followups).where(and(eq(followups.id, id), isNull(followups.deletedAt))), "تسک پیدا نشد.");
  const visited = new Set<number>([id]);
  const linkedChildren: number[] = [];
  if (includeChildren) {
    const collect = async (parentId: number) => {
      const kids = await db.select({ id: followups.id, projectId: followups.projectId, companyId: followups.companyId }).from(followups).where(and(eq(followups.parentId, parentId), isNull(followups.deletedAt)));
      for (const k of kids) {
        if (visited.has(k.id)) continue;
        visited.add(k.id);
        if (k.projectId != null || k.companyId != null) linkedChildren.push(k.id);
        await collect(k.id);
      }
    };
    await collect(id);
  }
  const ids = [...visited];
  if (workspaceType === WORKSPACE_PERSONAL && (row.projectId != null || row.companyId != null || linkedChildren.length > 0)) {
    throw new CrmError("تسک یا زیرتسک وصل به مشتری را نمی‌توان مستقیم شخصی کرد؛ ابتدا پیوند را حذف کنید.");
  }
  const patch: Partial<typeof followups.$inferInsert> = { workspaceType, personalFinanceNote:"",personalAmountRial:null,personalCategory:"" };
  if (workspaceType === WORKSPACE_PERSONAL) {
    patch.projectId = null;
    patch.companyId = null;
    patch.sharedWithClient = false;
    patch.ownerSide = "team";
    patch.assignee = "";
  }
  await db.update(followups).set(patch).where(inArray(followups.id, ids));
  return one(db.select().from(followups).where(eq(followups.id, id)), "تسک پیدا نشد.");
}

export async function listFiles(filter: { projectId?: number; search?: string } = {}) {
  const conditions: SQL[] = [isNull(files.deletedAt), isNull(projects.deletedAt)];
  if (filter.projectId) conditions.push(eq(files.projectId, filter.projectId));
  const rows = await db.select({ ...fileMeta, projectName: projects.name, client: projects.client })
    .from(files).innerJoin(projects, eq(files.projectId, projects.id))
    .where(and(...conditions))
    .orderBy(desc(files.createdAt), desc(files.id));
  return filter.search ? rows.filter(f => matchesQuery(filter.search, f.name, f.category, f.projectName, f.client)) : rows;
}

export async function listCompanies(search = "") {
  const rows = await db.select({
    company: companies,
    projectCount: sql<number>`(select count(*)::int from projects p where p.company_id = "companies"."id" and p.deleted_at is null)`,
    contactCount: sql<number>`(select count(*)::int from contacts c where c.company_id = "companies"."id" and c.deleted_at is null)`,
    openFollowups: sql<number>`(select count(*)::int from followups f left join projects p on p.id = f.project_id where ((f.project_id is not null and p.company_id = "companies"."id" and p.deleted_at is null) or (f.project_id is null and f.company_id = "companies"."id")) and f.deleted_at is null and f.workspace_type = 'BUSINESS' and not f.is_done)`,
  }).from(companies)
    .where(isNull(companies.deletedAt))
    .orderBy(asc(companies.name));
  const mapped = rows.map(r => ({ ...r.company, projectCount: r.projectCount, contactCount: r.contactCount, openFollowups: r.openFollowups }));
  return search ? mapped.filter(c => matchesQuery(search, c.name, c.industry, c.notes, c.legalName)) : mapped;
}

export async function getFollowup(id: number) {
  const [row] = await db.select({ followup: followups, projectName: projects.name, client: projects.client, projectCompanyId: projects.companyId, projectDeletedAt: projects.deletedAt })
    .from(followups).leftJoin(projects, eq(followups.projectId, projects.id))
    .where(and(eq(followups.id, id), isNull(followups.deletedAt)));
  if (!row || row.projectDeletedAt) throw new CrmError("تسک پیدا نشد.");
  const [subtasks, comments, [recurrence]] = await Promise.all([
    db.select().from(followups).where(and(eq(followups.parentId, id), isNull(followups.deletedAt))).orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id)),
    db.select().from(followupComments).where(eq(followupComments.followupId, id)).orderBy(desc(followupComments.createdAt), desc(followupComments.id)),
    db.select().from(followupRecurrence).where(eq(followupRecurrence.templateFollowupId, id)),
  ]);
  return { ...row.followup, companyId: row.followup.companyId ?? row.projectCompanyId, projectName: row.projectName, client: row.client, subtasks, comments, recurrence: recurrence ?? null };
}

export async function getActivity(id: number) {
  const [row] = await db.select({ activity: activities, projectName: projects.name, client: projects.client })
    .from(activities).innerJoin(projects, eq(activities.projectId, projects.id))
    .where(and(eq(activities.id, id), isNull(activities.deletedAt), isNull(projects.deletedAt)));
  if (!row) throw new CrmError("فعالیت پیدا نشد.");
  return { ...row.activity, projectName: row.projectName, client: row.client };
}

export async function listActivities(filter: { projectId?: number; companyId?: number; kind?: string; search?: string; limit?: number } = {}) {
  const conditions: SQL[] = [isNull(activities.deletedAt), isNull(projects.deletedAt)];
  if (filter.projectId) conditions.push(eq(activities.projectId, filter.projectId));
  if (filter.companyId) conditions.push(eq(projects.companyId, filter.companyId));
  if (filter.kind) conditions.push(eq(activities.kind, filter.kind));
  const limit = Math.min(200, Math.max(1, Math.round(filter.limit ?? 50)));
  const rows = await db.select({ activity: activities, projectName: projects.name, client: projects.client, companyId: projects.companyId })
    .from(activities).innerJoin(projects, eq(activities.projectId, projects.id))
    .where(and(...conditions))
    .orderBy(desc(activities.createdAt), desc(activities.id));
  const mapped = rows.map(r => ({ ...r.activity, projectName: r.projectName, client: r.client, companyId: r.companyId }));
  const filtered = filter.search ? mapped.filter(a => matchesQuery(filter.search, a.title, a.content, a.projectName, a.client)) : mapped;
  return filtered.slice(0, limit);
}

export async function searchCrm(query: string, opts: { workspaceType?: FollowupWorkspaceScope; limit?: number } = {}) {
  const q = text(query);
  if (!q) throw new CrmError("عبارت جستجو الزامی است.");
  const limit = Math.min(50, Math.max(1, Math.round(opts.limit ?? 10)));
  const workspaceType = opts.workspaceType ?? WORKSPACE_BUSINESS;
  const noteWorkspace = workspaceType === WORKSPACE_ALL ? undefined : workspaceType;
  const [matchedCompanies, matchedProjects, matchedContacts, matchedFollowups, matchedActivities, matchedNotes, matchedFiles] = await Promise.all([
    workspaceType === WORKSPACE_PERSONAL ? [] : listCompanies(q),
    workspaceType === WORKSPACE_PERSONAL ? [] : listProjects({ search: q }),
    workspaceType === WORKSPACE_PERSONAL ? [] : searchContacts(q),
    listFollowups("all", undefined, undefined, { workspaceType, search: q, includeSnoozed: true, expandRecurrence: false }),
    workspaceType === WORKSPACE_PERSONAL ? [] : listActivities({ search: q, limit }),
    listWorkspaceNotes({ workspaceType: noteWorkspace, search: q }),
    workspaceType === WORKSPACE_PERSONAL ? [] : listFiles({ search: q }),
  ]);
  return {
    query: q,
    workspaceType,
    companies: matchedCompanies.slice(0, limit).map(c => ({ id: c.id, name: c.name, industry: c.industry, projectCount: c.projectCount, openFollowups: c.openFollowups })),
    projects: matchedProjects.slice(0, limit).map(p => ({ id: p.id, name: p.name, client: p.client, companyId: p.companyId, status: p.status, dueDate: p.dueDate })),
    contacts: matchedContacts.slice(0, limit).map(c => ({ id: c.id, name: c.name, role: c.role, company: c.company, phone: c.phone, email: c.email })),
    followups: matchedFollowups.slice(0, limit).map(f => ({ id: f.id, title: f.title, workspaceType: f.workspaceType, status: f.status, isDone: f.isDone, dueDate: f.dueDate, projectName: f.projectName, personalCategory: f.personalCategory })),
    activities: matchedActivities.slice(0, limit).map(a => ({ id: a.id, projectId: a.projectId, projectName: a.projectName, kind: a.kind, title: a.title, createdAt: a.createdAt })),
    workspaceNotes: matchedNotes.slice(0, limit).map(n => ({ id: n.id, title: n.title, category: n.category, workspaceType: n.workspaceType, pinned: n.pinned, updatedAt: n.updatedAt })),
    files: matchedFiles.slice(0, limit).map(f => ({ id: f.id, name: f.name, category: f.category, projectId: f.projectId, projectName: f.projectName })),
  };
}

export async function listAuditLog(filter: { entity?: string; limit?: number } = {}) {
  const limit = Math.min(100, Math.max(1, Math.round(filter.limit ?? 30)));
  const where = filter.entity ? eq(auditLog.entity, filter.entity) : undefined;
  const rows = await db.select().from(auditLog).where(where).orderBy(desc(auditLog.at), desc(auditLog.id)).limit(limit);
  return rows.map(r => ({
    id: r.id,
    at: r.at,
    actor: r.actor,
    action: r.action,
    entity: r.entity,
    entityId: r.entityId,
    summary: r.snapshot && typeof r.snapshot === "object" && "summary" in r.snapshot ? r.snapshot.summary : r.snapshot,
  }));
}

export async function getCompany(id: number) {
  const company = await one(db.select().from(companies).where(and(eq(companies.id, id), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  const companyProjects = await db.select().from(projects).where(and(eq(projects.companyId, id), isNull(projects.deletedAt))).orderBy(asc(projects.id));
  const ids = companyProjects.map(p => p.id);
  const [companyContacts, openFollowups, recentActivities] = await Promise.all([
    db.select().from(contacts).where(and(eq(contacts.companyId, id), isNull(contacts.deletedAt))).orderBy(asc(contacts.name)),
    db.select().from(followups).where(and(or(ids.length ? inArray(followups.projectId, ids) : undefined, eq(followups.companyId, id)), eq(followups.workspaceType, WORKSPACE_BUSINESS), eq(followups.isDone, false), isNull(followups.deletedAt))).orderBy(asc(followups.dueDate)),
    ids.length ? db.select().from(activities).where(and(inArray(activities.projectId, ids), isNull(activities.deletedAt))).orderBy(desc(activities.createdAt)).limit(10) : [],
  ]);
  return { ...company, projects: companyProjects, contacts: companyContacts, openFollowups, recentActivities };
}

export async function getFile(id: number) {
  const readable = actor() ? sql`crm_scope.allowed('files.download',${files.projectId})` : undefined;
  return one(db.select().from(files).where(and(eq(files.id, id), isNull(files.deletedAt), readable)), "فایل پیدا نشد.");
}

/* ---------- writes ---------- */

function companyValues(input: Input, partial: boolean) {
  const v: Partial<typeof companies.$inferInsert> = {};
  if (!partial || has(input, "name")) { v.name = text(input.name); if (!v.name) throw new CrmError("نام شرکت الزامی است."); }
  for (const key of ["industry", "phone", "email", "website", "address", "notes"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  for (const key of ["legalName", "nationalId", "economicCode", "registrationNo", "postalCode"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  if (v.website && !safeExternalUrl(v.website, true)) throw new CrmError("وب‌سایت باید یک آدرس http یا https معتبر باشد.");
  if (!partial || has(input, "invoicePrefix")) {
    v.invoicePrefix = text(input.invoicePrefix).toUpperCase();
    if (!/^[A-Z0-9]{0,8}$/.test(v.invoicePrefix)) throw new CrmError("پیشوند شمارهٔ فاکتور فقط حروف و ارقام لاتین (حداکثر ۸ کاراکتر) است، مثلاً AVK.");
  }
  if (has(input, "monthlyCapHours") || input.monthlyCapHours === null) {
    const cap = text(input.monthlyCapHours) === "" ? null : Math.round(number(input.monthlyCapHours));
    if (cap !== null && (cap < 1 || cap > 744)) throw new CrmError("سقف ساعت ماهانه باید بین ۱ تا ۷۴۴ باشد.");
    v.monthlyCapHours = cap;
  }
  if (!partial || has(input, "approvalNotRequired")) v.approvalNotRequired = Boolean(input.approvalNotRequired);
  return v;
}
const isDuplicate = (e: unknown) => (e as { code?: string; cause?: { code?: string } })?.code === "23505" || (e as { cause?: { code?: string } })?.cause?.code === "23505";
export async function createCompany(input: Input) {
  try { return await one(db.insert(companies).values(companyValues(input, false) as typeof companies.$inferInsert).returning(), "ساخت شرکت ممکن نشد."); }
  catch (e) { if (isDuplicate(e)) throw new CrmError("شرکتی با این نام وجود دارد."); throw e; }
}
export async function updateCompany(id: number, input: Input) {
  const v = companyValues(input, true);
  if (!Object.keys(v).length) return one(db.select().from(companies).where(and(eq(companies.id, id), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  try {
    const row = await one(db.update(companies).set(v).where(and(eq(companies.id, id), isNull(companies.deletedAt))).returning(), "شرکت پیدا نشد.");
    // Keep the denormalized names in sync.
    if (v.name) await Promise.all([
      db.update(projects).set({ client: v.name }).where(eq(projects.companyId, id)),
      db.update(contacts).set({ company: v.name }).where(eq(contacts.companyId, id)),
    ]);
    return row;
  } catch (e) { if (isDuplicate(e)) throw new CrmError("شرکتی با این نام وجود دارد."); throw e; }
}

/**
 * Resolves the company for a project/contact from companyId, or companyName (legacy: client/company text):
 * an existing company with that name is reused, otherwise one is created.
 * Returns undefined when the input mentions no company field, null to clear it.
 */
async function resolveCompany(input: Input, legacyKey: "client" | "company"): Promise<{ id: number; name: string } | null | undefined> {
  if (input.companyId === null) return null;
  if (has(input, "companyId") && number(input.companyId)) {
    const c = await one(db.select({ id: companies.id, name: companies.name }).from(companies).where(and(eq(companies.id, number(input.companyId)), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
    return c;
  }
  const nameKey = has(input, "companyName") ? "companyName" : has(input, legacyKey) ? legacyKey : has(input, "companyId") ? "companyId" : null;
  if (!nameKey) return undefined;
  const name = nameKey === "companyId" ? "" : text(input[nameKey]);
  if (!name || name === "بدون کارفرما") return null;
  const [existing] = await db.select({ id: companies.id, name: companies.name }).from(companies).where(and(eq(companies.name, name), isNull(companies.deletedAt)));
  if (existing) return existing;
  const [created] = await db.insert(companies).values({ name }).onConflictDoNothing().returning({ id: companies.id, name: companies.name });
  return created ?? (await one(db.select({ id: companies.id, name: companies.name }).from(companies).where(and(eq(companies.name, name), isNull(companies.deletedAt))), "ساخت شرکت ممکن نشد."));
}

async function projectValues(input: Input, partial: boolean) {
  const v: Partial<typeof projects.$inferInsert> = {};
  if (!partial || has(input, "name")) { v.name = text(input.name); if (!v.name) throw new CrmError("نام پروژه الزامی است."); }
  const company = await resolveCompany(input, "client");
  if (company !== undefined) { v.companyId = company?.id ?? null; v.client = company?.name ?? "بدون کارفرما"; }
  else if (!partial) { v.companyId = null; v.client = "بدون کارفرما"; }
  if (!partial || has(input, "description")) v.description = text(input.description);
  if (!partial || has(input, "status")) v.status = oneOf(PROJECT_STATUSES, input.status, "در حال انجام");
  if (!partial || has(input, "progress")) v.progress = Math.max(0, Math.min(100, Math.round(number(input.progress))));
  if (!partial || has(input, "dueDate")) v.dueDate = date(input.dueDate);
  if (!partial || has(input, "color")) v.color = /^#[0-9a-f]{6}$/i.test(text(input.color)) ? text(input.color) : PROJECT_COLORS[0];
  return v;
}
export async function createProject(input: Input) {
  return one(db.insert(actor() ? projectInput : projects).values(await projectValues(input, false) as typeof projects.$inferInsert).returning(), "ساخت پروژه ممکن نشد.");
}
export async function updateProject(id: number, input: Input) {
  const values = await projectValues(input, true);
  if (!Object.keys(values).length) return one(db.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  return one(db.update(projects).set(values).where(and(eq(projects.id, id), isNull(projects.deletedAt))).returning(), "پروژه پیدا نشد.");
}

async function projectRef(value: unknown, required: boolean) {
  const id = number(value);
  if (!id) { if (required) throw new CrmError("انتخاب پروژه الزامی است."); return null; }
  await one(db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  return id;
}

async function contactValues(input: Input, partial: boolean) {
  const v: Partial<typeof contacts.$inferInsert> = {};
  if (!partial || has(input, "name")) { v.name = text(input.name); if (!v.name) throw new CrmError("نام مخاطب الزامی است."); }
  for (const key of ["role", "phone", "email"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  const company = await resolveCompany(input, "company");
  if (company !== undefined) { v.companyId = company?.id ?? null; v.company = company?.name ?? ""; }
  else if (!partial) { v.companyId = null; v.company = ""; }
  if (!partial || has(input, "projectId") || input.projectId === null) v.projectId = await projectRef(input.projectId, false);
  return v;
}
export async function createContact(input: Input) {
  return one(db.insert(contacts).values(await contactValues(input, false) as typeof contacts.$inferInsert).returning(), "ساخت مخاطب ممکن نشد.");
}
export async function updateContact(id: number, input: Input) {
  const values = await contactValues(input, true);
  if (!Object.keys(values).length) return one(db.select().from(contacts).where(and(eq(contacts.id, id), isNull(contacts.deletedAt))), "مخاطب پیدا نشد.");
  return one(db.update(contacts).set(values).where(and(eq(contacts.id, id), isNull(contacts.deletedAt))).returning(), "مخاطب پیدا نشد.");
}

export async function addActivity(input: Input) {
  const projectId = (await projectRef(input.projectId, true))!;
  const title = text(input.title);
  if (!title) throw new CrmError("عنوان الزامی است.");
  return one(db.insert(activities).values({ projectId, title, kind: oneOf(ACTIVITY_KINDS, input.kind, "یادداشت"), content: text(input.content) }).returning(), "ثبت ممکن نشد.");
}

async function companyRef(value: unknown) {
  const id = number(value);
  if (!id) return null;
  await one(db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, id), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  return id;
}
/** A parent must exist and must not be the task itself or one of its descendants. */
async function parentRef(value: unknown, selfId?: number) {
  const id = number(value);
  if (!id) return null;
  if (selfId && id === selfId) throw new CrmError("تسک نمی‌تواند زیرتسک خودش باشد.");
  let cursor: number | null = id;
  const visited = new Set<number>();
  while (cursor) {
    if (visited.has(cursor)) throw new CrmError("زنجیرهٔ تسک‌های والد حلقه دارد.");
    visited.add(cursor);
    const [row]: { id: number; parentId: number | null }[] = await db.select({ id: followups.id, parentId: followups.parentId }).from(followups).where(and(eq(followups.id, cursor), isNull(followups.deletedAt)));
    if (!row) throw new CrmError("تسک والد پیدا نشد.");
    if (selfId && row.parentId === selfId) throw new CrmError("تسک نمی‌تواند زیرتسکِ زیرتسک خودش باشد.");
    cursor = row.parentId;
  }
  return id;
}
/** ISO datetime, or `hours` / `days` from now. null clears. */
export function snoozeUntil(input: Input): Date | null | undefined {
  if (has(input, "snoozedUntil")) {
    const raw = input.snoozedUntil;
    if (raw === "" || raw === null) return null;
    const d = new Date(String(raw));
    if (Number.isNaN(+d)) throw new CrmError("زمان اسنوز نامعتبر است (قالب ISO مثل 2026-11-22T17:00:00+03:30).");
    return d;
  }
  if (has(input, "hours")) return new Date(Date.now() + number(input.hours) * 3_600_000);
  if (has(input, "days")) return new Date(Date.now() + number(input.days) * 86_400_000);
  return undefined;
}
async function followupValues(input: Input, partial: boolean, selfId?: number) {
  const v: Partial<typeof followups.$inferInsert> = {};
  let cur: { ownerSide:string; assigneeId:number|null; assignee:string; workspaceType: string; projectId: number | null; companyId: number | null; parentId: number | null } | undefined;
  if (partial && selfId) {
    [cur] = await db.select({ ownerSide:followups.ownerSide, assigneeId:followups.assigneeId, assignee:followups.assignee, workspaceType: followups.workspaceType, projectId: followups.projectId, companyId: followups.companyId, parentId: followups.parentId })
      .from(followups).where(and(eq(followups.id, selfId), isNull(followups.deletedAt)));
    if (!cur) throw new CrmError("تسک پیدا نشد.");
  }
  let effectiveWorkspace = has(input, "workspaceType")
    ? oneOf(WORKSPACE_TYPES, input.workspaceType, WORKSPACE_BUSINESS)
    : ((cur?.workspaceType as WorkspaceType | undefined) ?? WORKSPACE_BUSINESS);
  if (!partial || has(input, "workspaceType")) v.workspaceType = effectiveWorkspace;
  if (has(input, "parentId") || input.parentId === null) v.parentId = await parentRef(input.parentId, selfId);
  const effectiveParentId = has(input, "parentId") || input.parentId === null ? (v.parentId ?? null) : (cur?.parentId ?? null);
  if (effectiveParentId) {
    const [parent] = await db.select({ workspaceType: followups.workspaceType }).from(followups).where(and(eq(followups.id, effectiveParentId), isNull(followups.deletedAt)));
    if (parent && (v.workspaceType || has(input, "workspaceType")) && parent.workspaceType !== effectiveWorkspace) throw new CrmError("زیرتسک باید همان فضای کاری والد را داشته باشد.");
    if (parent && !has(input, "workspaceType") && v.parentId) { v.workspaceType = parent.workspaceType; effectiveWorkspace = parent.workspaceType as WorkspaceType; }
  }
  const personal = isPersonalWorkspace(effectiveWorkspace);
  if (!personal) {
    if (!partial || has(input, "projectId") || input.projectId === null) v.projectId = await projectRef(input.projectId, false);
    if (!partial || has(input, "companyId") || input.companyId === null) v.companyId = await companyRef(input.companyId);
  } else {
    const nextProject = has(input, "projectId") || input.projectId === null ? input.projectId : cur?.projectId;
    const nextCompany = has(input, "companyId") || input.companyId === null ? input.companyId : cur?.companyId;
    if (nextProject != null || nextCompany != null) throw new CrmError("تسک شخصی نمی‌تواند به شرکت یا پروژه وصل باشد.");
    if (has(input, "projectId") || input.projectId === null || has(input, "workspaceType")) v.projectId = null;
    if (has(input, "companyId") || input.companyId === null || has(input, "workspaceType")) v.companyId = null;
  }
  if (!partial || has(input, "title")) { v.title = text(input.title); if (!v.title) throw new CrmError("عنوان تسک الزامی است."); }
  if (!partial || has(input, "dueDate")) v.dueDate = date(input.dueDate);
  if (!partial || has(input, "priority")) v.priority = oneOf(PRIORITIES, input.priority, "معمولی");
  if (!personal) {
    if (!partial || has(input, "ownerSide")) v.ownerSide = oneOf(OWNER_SIDES, input.ownerSide, "team");
    if (!partial || has(input, "assignee")) v.assignee = text(input.assignee);
    const side = v.ownerSide ?? cur?.ownerSide;
    if (cur && side !== cur.ownerSide && (!has(input,"assignee") || v.assignee === cur.assignee)) v.assignee = "";
    if (side === "client" && (v.ownerSide || has(input,"assigneeId"))) {
      v.assigneeId = null;
    } else if (has(input, "assigneeId") || input.assigneeId === null) {
      v.assigneeId = number(input.assigneeId) || null;
      if (v.assigneeId) {
        const member = await one(db.select({name:staff.name}).from(staff).where(and(eq(staff.id,v.assigneeId),eq(staff.status,"active"))),"همکار فعال پیدا نشد.");
        v.assignee = v.assigneeId === 1 ? process.env.OWNER_NAME || member.name : member.name;
      } else v.assignee = cur?.assigneeId ? "" : text(input.assignee);
    } else if (cur?.assigneeId && has(input,"assignee")) {
      v.assignee = cur.assignee; // Anonymous text must not replace a linked account's label.
    }
    if (!partial || has(input, "sharedWithClient")) v.sharedWithClient = Boolean(input.sharedWithClient);
  }
  if (!partial || has(input, "personalCategory")) v.personalCategory = text(input.personalCategory);
  if (personal && v.personalCategory) await ensurePersonalCategory(v.personalCategory);
  if (has(input, "myDayOn") || input.myDayOn === "") {
    v.myDayOn = input.myDayOn === "" || input.myDayOn === null ? "" : date(input.myDayOn);
  }
  if (personal) {
    if (has(input, "personalAmountRial") || input.personalAmountRial === null || input.personalAmountRial === "") {
      const raw = input.personalAmountRial;
      v.personalAmountRial = raw === "" || raw == null ? null : Math.round(number(raw));
    }
    if (!partial || has(input, "personalFinanceNote")) v.personalFinanceNote = text(input.personalFinanceNote);
  }
  const snooze = snoozeUntil(input);
  if (snooze !== undefined) v.snoozedUntil = snooze;
  const status = has(input, "status") ? oneOf(TASK_STATUSES, input.status, "باز") : has(input, "isDone") ? (input.isDone ? "انجام‌شده" : "باز") : undefined;
  if (status) { v.status = status; v.isDone = isTaskClosed(status); v.doneByClientUserId = null; v.completedAt = v.isDone ? new Date() : null; if (v.isDone) v.snoozedUntil = null; }
  applyPersonalInvariants(v, effectiveWorkspace);
  return v;
}
type TaskPatch = Partial<typeof followups.$inferInsert>;
async function saveTaskPreferences(taskId: number, patch: TaskPatch) {
  const userId = actor()!.id;
  const {myDayOn,snoozedUntil}=patch;
  const where=and(eq(followups.id,taskId),isNull(followups.deletedAt));
  const task = await one(db.select().from(followups).where(where),"تسک پیدا نشد.");
  if (myDayOn===undefined && snoozedUntil===undefined) return task;
  await db.insert(taskPrefs).values({taskId,userId,myDayOn,snoozedUntil})
    .onConflictDoUpdate({target:[taskPrefs.taskId,taskPrefs.userId],set:{myDayOn,snoozedUntil}});
  return one(db.select().from(followups).where(where),"تسک پیدا نشد.");
}
export async function createFollowup(input: Input): Promise<typeof followups.$inferSelect> {
  if(!actor()) return asStaff({id:1,source:"web"},()=>createFollowup(input));
  const v = await followupValues(input, false);
  if (v.parentId && !isPersonalWorkspace(v.workspaceType) && !("projectId" in input) && !("companyId" in input)) {
    const [p] = await db.select({ projectId: followups.projectId, companyId: followups.companyId, workspaceType: followups.workspaceType }).from(followups).where(eq(followups.id, v.parentId));
    if (p && !isPersonalWorkspace(p.workspaceType)) { v.projectId = p.projectId; v.companyId = p.companyId; }
    if (p) v.workspaceType = p.workspaceType;
    applyPersonalInvariants(v);
  }
  const { myDayOn, snoozedUntil, ...values } = v;
  const [saved] = await db.insert(taskInput).values(values as typeof taskInput.$inferInsert).returning({ id: taskInput.id });
  return saveTaskPreferences(saved.id, { myDayOn, snoozedUntil });
}
export async function updateFollowup(id: number, input: Input) {
  const hasAny = Object.values(input).some(val => val !== undefined);
  if (!hasAny) return one(db.select().from(followups).where(and(eq(followups.id, id), isNull(followups.deletedAt))), "تسک پیدا نشد.");
  const values = await followupValues(input, true, id);
  if (actor()) {
    const {myDayOn,snoozedUntil,...patch}=values;
    if (!has(input,"workspaceType") && !has(input,"personalAmountRial") && !has(input,"personalFinanceNote")) {
      delete patch.personalFinanceNote;
      delete patch.personalAmountRial;
    }
    if(Object.keys(patch).length) await db.update(followups).set(patch).where(and(eq(followups.id,id),isNull(followups.deletedAt)));
    return saveTaskPreferences(id,{myDayOn,snoozedUntil});
  }
  if (!Object.keys(values).length) return one(db.select().from(followups).where(and(eq(followups.id, id), isNull(followups.deletedAt))), "تسک پیدا نشد.");
  return one(db.update(followups).set(values).where(and(eq(followups.id, id), isNull(followups.deletedAt))).returning(), "تسک پیدا نشد.");
}
export async function snoozeFollowup(id: number, input: Input) {
  const until = snoozeUntil(input);
  if (until === undefined) throw new CrmError("زمان اسنوز را مشخص کنید (snoozedUntil، hours یا days).");
  if(actor()) return saveTaskPreferences(id,{snoozedUntil:until});
  return one(db.update(followups).set({ snoozedUntil: until }).where(and(eq(followups.id, id), isNull(followups.deletedAt))).returning(), "تسک پیدا نشد.");
}
export async function listFollowupComments(followupId: number) {
  await one(db.select({ id: followups.id }).from(followups).where(and(eq(followups.id, followupId), isNull(followups.deletedAt))), "پیگیری پیدا نشد.");
  return db.select().from(followupComments).where(eq(followupComments.followupId, followupId)).orderBy(desc(followupComments.createdAt), desc(followupComments.id));
}
export async function getFollowupComment(commentId: number) {
  const [row] = await db.select({ comment: followupComments, followupTitle: followups.title })
    .from(followupComments).innerJoin(followups, eq(followupComments.followupId, followups.id))
    .where(and(eq(followupComments.id, commentId), isNull(followups.deletedAt)));
  if (!row) throw new CrmError("یادداشت پیگیری پیدا نشد.");
  return { ...row.comment, followupTitle: row.followupTitle };
}
export async function deleteFollowupComment(commentId: number) {
  const existing = await getFollowupComment(commentId);
  await db.delete(followupComments).where(eq(followupComments.id, commentId));
  return existing;
}
export async function addFollowupComment(followupId: number, input: Input) {
  const body = text(input.body);
  if (!body) throw new CrmError("متن یادداشت خالی است.");
  const [exists] = await db.select({ id: followups.id }).from(followups).where(and(eq(followups.id, followupId), isNull(followups.deletedAt)));
  if (!exists) throw new CrmError("پیگیری پیدا نشد.");
  return one(db.insert(followupComments).values({ followupId, body }).returning(), "ثبت یادداشت ممکن نشد.");
}
export async function setFollowupRecurrence(templateFollowupId: number, input: Input) {
  const freq = text(input.freq) as RecurrenceFreq;
  if (!RECURRENCE_FREQS.includes(freq)) throw new CrmError("تکرار نامعتبر است (daily / weekly / monthly / yearly).");
  const [template] = await db.select().from(followups).where(and(eq(followups.id, templateFollowupId), isNull(followups.deletedAt)));
  if (!template) throw new CrmError("تسک الگو پیدا نشد.");
  if (template.recurrenceRuleId) throw new CrmError("تسک‌های ساخته‌شده از تکرار نمی‌توانند الگو باشند.");
  const anchor = template.dueDate || todayISO();
  const row = {
    templateFollowupId,
    freq,
    interval: Math.max(1, number(input.interval) || 1),
    byWeekday: Array.isArray(input.byWeekday) ? input.byWeekday.map(n => Number(n)).filter(n => n >= 0 && n <= 6) : (freq === "weekly" ? [iranianWeekday(anchor)] : []),
    byJalaliDay: Math.min(31, Math.max(1, number(input.byJalaliDay) || Number(toJalaliISO(anchor).slice(8, 10)) || 1)),
    until: input.until === "" || input.until == null ? "" : date(input.until),
    lastExpandedOn: "",
  };
  const [existing] = await db.select().from(followupRecurrence).where(eq(followupRecurrence.templateFollowupId, templateFollowupId));
  if (existing) return one(db.update(followupRecurrence).set(row).where(eq(followupRecurrence.id, existing.id)).returning(), "ذخیره تکرار ممکن نشد.");
  return one(db.insert(followupRecurrence).values(row).returning(), "ذخیره تکرار ممکن نشد.");
}

export async function removeFollowupRecurrence(templateFollowupId: number) {
  await one(db.select({ id: followups.id }).from(followups).where(and(eq(followups.id, templateFollowupId), isNull(followups.deletedAt))), "تسک پیدا نشد.");
  const deleted = await db.delete(followupRecurrence).where(eq(followupRecurrence.templateFollowupId, templateFollowupId)).returning({ id: followupRecurrence.id });
  return { removed: deleted.length > 0, templateFollowupId };
}

export async function getFollowupRecurrence(templateFollowupId: number) {
  await one(db.select({ id: followups.id }).from(followups).where(and(eq(followups.id, templateFollowupId), isNull(followups.deletedAt))), "تسک پیدا نشد.");
  const [rule] = await db.select().from(followupRecurrence).where(eq(followupRecurrence.templateFollowupId, templateFollowupId));
  return rule ?? null;
}

export async function setFollowupDone(id: number, isDone: boolean) {
  return one(db.update(followups).set({ isDone, status: isDone ? "انجام‌شده" : "باز", completedAt: isDone ? new Date() : null, ...(isDone && !actor() ? { snoozedUntil: null } : {}) }).where(and(eq(followups.id, id), isNull(followups.deletedAt))).returning(), "پیگیری پیدا نشد.");
}

export const MAX_FILE_DATA_URL = 7_000_000; // ~5MB file as base64
export async function createFile(input: Input) {
  const projectId = (await projectRef(input.projectId, true))!;
  const name = safeFilename(text(input.name)), dataUrl = text(input.dataUrl);
  if (dataUrl.length > MAX_FILE_DATA_URL) throw new CrmError("حجم فایل باید کمتر از ۵ مگابایت باشد.");
  if (!name || !validateDataUrl(dataUrl, MAX_FILE_DATA_URL)) throw new CrmError("فایل نامعتبر است؛ داده باید یک data URL معتبر با base64 باشد.");
  const mime = text(input.mime);
  const safeMime = /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+(?:;\s*charset=[a-z0-9-]+)?$/i.test(mime) ? mime : "application/octet-stream";
  return one(db.insert(files).values({ projectId, name, mime: safeMime, dataUrl, category: oneOf(FILE_CATEGORIES, input.category, "فایل") }).returning(fileMeta), "ذخیره فایل ممکن نشد.");
}

const tables = { timeEntry: timeEntries, clientUser: clientUsers, company: companies, project: projects, contact: contacts, activity: activities, followup: followups, followupComment: followupComments, file: files, invoice: invoices, payment: payments, receivedItem: receivedItems, workspaceNote: workspaceNotes };
export type Kind = keyof typeof tables;
export async function remove(kind: Kind, id: number) {
  // Entities with a deletedAt column are soft-deleted through src/lib/deletion.ts (same rules as the MCP tools).
  const { SOFT_KINDS, deleteNow } = await import("@/lib/deletion");
  if ((SOFT_KINDS as readonly string[]).includes(kind)) { await deleteNow(kind as typeof SOFT_KINDS[number], id, "owner-web"); return; }
  const table = tables[kind];
  await db.delete(table).where(eq(table.id, id));
}


/** Owner-only history of persisted operations, not a claim that the owner performed each action.
 *  Date filters use Tehran calendar days; the stored timestamp is UTC (see db/index.ts).
 *  Live context is intentionally not an immutable copy of private note bodies.
 */
export async function listDailyActivity(input: {
  date?: string;
  workspaceType?: FollowupWorkspaceScope;
  limit?: number;
  beforeId?: number;
} = {}) {
  const day = input.date === undefined ? todayISO() : date(input.date);
  if (!day) throw new CrmError("تاریخ الزامی است.");
  const workspaceType = input.workspaceType ?? WORKSPACE_ALL;
  if (workspaceType !== WORKSPACE_ALL && workspaceType !== WORKSPACE_BUSINESS && workspaceType !== WORKSPACE_PERSONAL)
    throw new CrmError("نوع فضای کاری نامعتبر است.");
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new CrmError("تعداد رویداد باید بین ۱ و ۱۰۰ باشد.");
  if (input.beforeId !== undefined && (!Number.isSafeInteger(input.beforeId) || input.beforeId <= 0))
    throw new CrmError("شناسه صفحه نامعتبر است.");

  const log = ownerActivityLog;
  const conditions: SQL[] = [
    sql`${log.at} >= ((${day}::date::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')`,
    sql`${log.at} < (((${day}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') AT TIME ZONE 'UTC')`,
  ];
  if (workspaceType !== WORKSPACE_ALL) conditions.push(eq(log.workspaceType, workspaceType));
  if (input.beforeId !== undefined) conditions.push(lt(log.id, input.beforeId));
  // A formerly business task/note may subsequently become personal; hide old business
  // events from the BUSINESS view too. Personal events never acquire business links.
  if (workspaceType === WORKSPACE_BUSINESS) conditions.push(sql`
    coalesce(${followups.workspaceType}, 'BUSINESS') <> 'PERSONAL'
    AND coalesce(${workspaceNotes.workspaceType}, 'BUSINESS') <> 'PERSONAL'
  `);
  const rows = await db.select({
    ...getTableColumns(log),
    currentContext: sql<string | null>`case
      when ${activities.deletedAt} is null and ${activities.id} is not null then left(${activities.content}, 2000)
      when ${workspaceNotes.deletedAt} is null and ${workspaceNotes.workspaceType} = ${log.workspaceType} then left(${workspaceNotes.body}, 2000)
      when ${timeEntries.deletedAt} is null and ${timeEntries.id} is not null then left(${timeEntries.description}, 2000)
      when ${followups.deletedAt} is null and ${followups.workspaceType} = ${log.workspaceType} then left(${followupComments.body}, 2000)
      else null end`,
  }).from(log)
    .leftJoin(activities, and(eq(log.entity, "activities"), eq(log.entityId, activities.id)))
    .leftJoin(workspaceNotes, and(eq(log.entity, "workspace_notes"), eq(log.entityId, workspaceNotes.id)))
    .leftJoin(timeEntries, and(eq(log.entity, "time_entries"), eq(log.entityId, timeEntries.id)))
    .leftJoin(followupComments, and(eq(log.entity, "followup_comments"), eq(log.entityId, followupComments.id)))
    .leftJoin(followups, or(
      and(eq(log.entity, "followups"), eq(log.entityId, followups.id)),
      and(eq(log.entity, "followup_comments"), sql`${followups.id} = (${log.details}->>'followupId')::integer`),
    ))
    .where(and(...conditions)).orderBy(desc(log.id)).limit(limit + 1);
  const events = rows.slice(0, limit);
  return {
    date: day,
    workspaceType,
    events,
    nextBeforeId: rows.length > limit ? events[events.length - 1].id : null,
    coverage: "Committed mutations after activity-log migration only; no reconstructed history. Current context may have changed since the event. Actual work dates and record timestamps differ; generated tasks and client actions are not owner accomplishments.",
  };
}

/** For real-world activity without another CRM record, use a private workspace note.
 *  Do not call when the same fact is already represented by a task/meeting/time record.
 */
export async function logDailyActivity(input: Input) {
  return createWorkspaceNote({ ...input, category: "فعالیت روزانه", authorSource: "mcp" });
}

export { vaultStatus, vaultDirectory, requestVault, decideVaultAddition } from "./owner-vault";

export { benefitQuery, benefitPost, benefitReverse, listBenefits, postBenefit, reverseBenefit } from "./benefits";
