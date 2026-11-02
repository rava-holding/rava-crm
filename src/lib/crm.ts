import { db } from "@/db";
import { activities, clientUsers, companies, contacts, files, followups, followupComments, invoices, payments, projects, receivedItems, timeEntries } from "@/db/schema";
import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { daysFromToday, normalizeDate, todayISO } from "@/lib/dates";

// Shared CRM operations used by both the web UI (/api/crm) and the MCP server.

import { ACTIVITY_KINDS, FILE_CATEGORIES, OWNER_SIDES, PRIORITIES, PROJECT_COLORS, PROJECT_STATUSES } from "@/lib/constants";
export { ACTIVITY_KINDS, FILE_CATEGORIES, OWNER_SIDES, PRIORITIES, PROJECT_COLORS, PROJECT_STATUSES };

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

export async function getAll() {
  const [companyRows, projectRows, contactRows, activityRows, followupRows, fileRows, commentRows] = await Promise.all([
    db.select().from(companies).orderBy(asc(companies.name)),
    db.select().from(projects).orderBy(asc(projects.id)),
    db.select().from(contacts).orderBy(desc(contacts.createdAt), desc(contacts.id)),
    db.select().from(activities).orderBy(desc(activities.createdAt), desc(activities.id)),
    db.select().from(followups).orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id)),
    db.select(fileMeta).from(files).orderBy(desc(files.createdAt), desc(files.id)),
    db.select().from(followupComments).orderBy(desc(followupComments.createdAt), desc(followupComments.id)),
  ]);
  return { companies: companyRows, projects: projectRows, contacts: contactRows, activities: activityRows, followups: followupRows, files: fileRows, followupComments: commentRows };
}

export async function listProjects(filter: { status?: string; search?: string } = {}) {
  const conditions = [];
  if (filter.status) conditions.push(eq(projects.status, filter.status));
  if (filter.search) conditions.push(or(ilike(projects.name, `%${filter.search}%`), ilike(projects.client, `%${filter.search}%`), ilike(projects.description, `%${filter.search}%`)));
  return db.select().from(projects).where(conditions.length ? and(...conditions) : undefined).orderBy(asc(projects.id));
}

export async function getProject(id: number) {
  const project = await one(db.select().from(projects).where(eq(projects.id, id)), "پروژه پیدا نشد.");
  const [projectContacts, projectActivities, projectFollowups, projectFiles] = await Promise.all([
    db.select().from(contacts).where(eq(contacts.projectId, id)).orderBy(asc(contacts.id)),
    db.select().from(activities).where(eq(activities.projectId, id)).orderBy(desc(activities.createdAt)),
    db.select().from(followups).where(eq(followups.projectId, id)).orderBy(asc(followups.isDone), asc(followups.dueDate)),
    db.select(fileMeta).from(files).where(eq(files.projectId, id)).orderBy(desc(files.createdAt)),
  ]);
  return { ...project, contacts: projectContacts, activities: projectActivities, followups: projectFollowups, files: projectFiles };
}

export async function searchContacts(search = "") {
  const q = `%${search}%`;
  return db.select().from(contacts)
    .where(search ? or(ilike(contacts.name, q), ilike(contacts.company, q), ilike(contacts.role, q), ilike(contacts.phone, q), ilike(contacts.email, q)) : undefined)
    .orderBy(asc(contacts.name));
}

export type FollowupScope = "open" | "overdue" | "today" | "upcoming" | "done" | "all";
export async function listFollowups(scope: FollowupScope = "open", projectId?: number, ownerSide?: string) {
  const rows = await db.select({ followup: followups, projectName: projects.name, client: projects.client })
    .from(followups).innerJoin(projects, eq(followups.projectId, projects.id))
    .where(projectId ? eq(followups.projectId, projectId) : undefined)
    .orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id));
  const today = todayISO();
  return rows.map(r => ({ ...r.followup, projectName: r.projectName, client: r.client })).filter(f => {
    if (ownerSide && f.ownerSide !== ownerSide) return false;
    if (scope === "all") return true;
    if (scope === "done") return f.isDone;
    if (f.isDone) return false;
    if (scope === "overdue") return !!f.dueDate && f.dueDate < today;
    if (scope === "today") return f.dueDate === today;
    if (scope === "upcoming") return !!f.dueDate && f.dueDate >= today && daysFromToday(f.dueDate) <= 7;
    return true;
  });
}

export async function overview() {
  const [all, open] = await Promise.all([db.select().from(projects), listFollowups("open")]);
  const today = todayISO();
  return {
    today,
    projects: { total: all.length, active: all.filter(p => p.status === "در حال انجام").length, waiting: all.filter(p => p.status === "در انتظار").length, done: all.filter(p => p.status === "تکمیل شده").length },
    followups: {
      overdue: open.filter(f => f.dueDate && f.dueDate < today),
      today: open.filter(f => f.dueDate === today),
      upcoming: open.filter(f => f.dueDate && f.dueDate > today && daysFromToday(f.dueDate) <= 7),
      openCount: open.length,
    },
  };
}

export async function listFiles(filter: { projectId?: number; search?: string } = {}) {
  const conditions = [];
  if (filter.projectId) conditions.push(eq(files.projectId, filter.projectId));
  if (filter.search) conditions.push(or(ilike(files.name, `%${filter.search}%`), ilike(files.category, `%${filter.search}%`), ilike(projects.name, `%${filter.search}%`), ilike(projects.client, `%${filter.search}%`)));
  return db.select({ ...fileMeta, projectName: projects.name, client: projects.client })
    .from(files).innerJoin(projects, eq(files.projectId, projects.id))
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(files.createdAt), desc(files.id));
}

export async function listCompanies(search = "") {
  const q = `%${search}%`;
  return db.select({
    company: companies,
    projectCount: sql<number>`(select count(*)::int from projects p where p.company_id = "companies"."id")`,
    contactCount: sql<number>`(select count(*)::int from contacts c where c.company_id = "companies"."id")`,
    openFollowups: sql<number>`(select count(*)::int from followups f join projects p on p.id = f.project_id where p.company_id = "companies"."id" and not f.is_done)`,
  }).from(companies)
    .where(search ? or(ilike(companies.name, q), ilike(companies.industry, q), ilike(companies.notes, q)) : undefined)
    .orderBy(asc(companies.name))
    .then(rows => rows.map(r => ({ ...r.company, projectCount: r.projectCount, contactCount: r.contactCount, openFollowups: r.openFollowups })));
}

export async function getCompany(id: number) {
  const company = await one(db.select().from(companies).where(eq(companies.id, id)), "شرکت پیدا نشد.");
  const companyProjects = await db.select().from(projects).where(eq(projects.companyId, id)).orderBy(asc(projects.id));
  const ids = companyProjects.map(p => p.id);
  const [companyContacts, openFollowups, recentActivities] = await Promise.all([
    db.select().from(contacts).where(eq(contacts.companyId, id)).orderBy(asc(contacts.name)),
    ids.length ? db.select().from(followups).where(and(inArray(followups.projectId, ids), eq(followups.isDone, false))).orderBy(asc(followups.dueDate)) : [],
    ids.length ? db.select().from(activities).where(inArray(activities.projectId, ids)).orderBy(desc(activities.createdAt)).limit(10) : [],
  ]);
  return { ...company, projects: companyProjects, contacts: companyContacts, openFollowups, recentActivities };
}

export async function getFile(id: number) {
  return one(db.select().from(files).where(eq(files.id, id)), "فایل پیدا نشد.");
}

/* ---------- writes ---------- */

function companyValues(input: Input, partial: boolean) {
  const v: Partial<typeof companies.$inferInsert> = {};
  if (!partial || has(input, "name")) { v.name = text(input.name); if (!v.name) throw new CrmError("نام شرکت الزامی است."); }
  for (const key of ["industry", "phone", "email", "website", "address", "notes"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  for (const key of ["legalName", "nationalId", "economicCode", "registrationNo", "postalCode"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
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
  try {
    const row = await one(db.update(companies).set(v).where(eq(companies.id, id)).returning(), "شرکت پیدا نشد.");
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
    const c = await one(db.select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.id, number(input.companyId))), "شرکت پیدا نشد.");
    return c;
  }
  const nameKey = has(input, "companyName") ? "companyName" : has(input, legacyKey) ? legacyKey : has(input, "companyId") ? "companyId" : null;
  if (!nameKey) return undefined;
  const name = nameKey === "companyId" ? "" : text(input[nameKey]);
  if (!name || name === "بدون کارفرما") return null;
  const [existing] = await db.select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.name, name));
  if (existing) return existing;
  const [created] = await db.insert(companies).values({ name }).onConflictDoNothing().returning({ id: companies.id, name: companies.name });
  return created ?? (await one(db.select({ id: companies.id, name: companies.name }).from(companies).where(eq(companies.name, name)), "ساخت شرکت ممکن نشد."));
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
  return one(db.insert(projects).values(await projectValues(input, false) as typeof projects.$inferInsert).returning(), "ساخت پروژه ممکن نشد.");
}
export async function updateProject(id: number, input: Input) {
  const values = await projectValues(input, true);
  if (!Object.keys(values).length) return one(db.select().from(projects).where(eq(projects.id, id)), "پروژه پیدا نشد.");
  return one(db.update(projects).set(values).where(eq(projects.id, id)).returning(), "پروژه پیدا نشد.");
}

async function projectRef(value: unknown, required: boolean) {
  const id = number(value);
  if (!id) { if (required) throw new CrmError("انتخاب پروژه الزامی است."); return null; }
  await one(db.select({ id: projects.id }).from(projects).where(eq(projects.id, id)), "پروژه پیدا نشد.");
  return id;
}

async function contactValues(input: Input, partial: boolean) {
  const v: Partial<typeof contacts.$inferInsert> = {};
  if (!partial || has(input, "name")) { v.name = text(input.name); if (!v.name) throw new CrmError("نام مخاطب الزامی است."); }
  for (const key of ["role", "phone", "email"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  const company = await resolveCompany(input, "company");
  if (company !== undefined) { v.companyId = company?.id ?? null; v.company = company?.name ?? ""; }
  else if (!partial) { v.companyId = null; v.company = ""; }
  if (!partial || has(input, "projectId")) v.projectId = await projectRef(input.projectId, false);
  return v;
}
export async function createContact(input: Input) {
  return one(db.insert(contacts).values(await contactValues(input, false) as typeof contacts.$inferInsert).returning(), "ساخت مخاطب ممکن نشد.");
}
export async function updateContact(id: number, input: Input) {
  const values = await contactValues(input, true);
  if (!Object.keys(values).length) return one(db.select().from(contacts).where(eq(contacts.id, id)), "مخاطب پیدا نشد.");
  return one(db.update(contacts).set(values).where(eq(contacts.id, id)).returning(), "مخاطب پیدا نشد.");
}

export async function addActivity(input: Input) {
  const projectId = (await projectRef(input.projectId, true))!;
  const title = text(input.title);
  if (!title) throw new CrmError("عنوان الزامی است.");
  return one(db.insert(activities).values({ projectId, title, kind: oneOf(ACTIVITY_KINDS, input.kind, "یادداشت"), content: text(input.content) }).returning(), "ثبت ممکن نشد.");
}

async function followupValues(input: Input, partial: boolean) {
  const v: Partial<typeof followups.$inferInsert> = {};
  if (!partial || has(input, "projectId")) v.projectId = (await projectRef(input.projectId, true))!;
  if (!partial || has(input, "title")) { v.title = text(input.title); if (!v.title) throw new CrmError("عنوان پیگیری الزامی است."); }
  if (!partial || has(input, "dueDate")) v.dueDate = date(input.dueDate);
  if (!partial || has(input, "priority")) v.priority = oneOf(PRIORITIES, input.priority, "معمولی");
  if (!partial || has(input, "ownerSide")) v.ownerSide = oneOf(OWNER_SIDES, input.ownerSide, "team");
  if (!partial || has(input, "assignee")) v.assignee = text(input.assignee);
  if (!partial || has(input, "sharedWithClient")) v.sharedWithClient = Boolean(input.sharedWithClient);
  if (has(input, "isDone")) { v.isDone = Boolean(input.isDone); v.doneByClientUserId = null; v.completedAt = v.isDone ? new Date() : null; }
  return v;
}
export async function createFollowup(input: Input) {
  return one(db.insert(followups).values(await followupValues(input, false) as typeof followups.$inferInsert).returning(), "ساخت پیگیری ممکن نشد.");
}
export async function updateFollowup(id: number, input: Input) {
  return one(db.update(followups).set(await followupValues(input, true)).where(eq(followups.id, id)).returning(), "پیگیری پیدا نشد.");
}
export async function listFollowupComments(followupId: number) {
  return db.select().from(followupComments).where(eq(followupComments.followupId, followupId)).orderBy(desc(followupComments.createdAt), desc(followupComments.id));
}
export async function addFollowupComment(followupId: number, input: Input) {
  const body = text(input.body);
  if (!body) throw new CrmError("متن یادداشت خالی است.");
  const [exists] = await db.select({ id: followups.id }).from(followups).where(eq(followups.id, followupId));
  if (!exists) throw new CrmError("پیگیری پیدا نشد.");
  return one(db.insert(followupComments).values({ followupId, body }).returning(), "ثبت یادداشت ممکن نشد.");
}
export async function setFollowupDone(id: number, isDone: boolean) {
  return one(db.update(followups).set({ isDone, completedAt: isDone ? new Date() : null }).where(eq(followups.id, id)).returning(), "پیگیری پیدا نشد.");
}

export const MAX_FILE_DATA_URL = 7_000_000; // ~5MB file as base64
export async function createFile(input: Input) {
  const projectId = (await projectRef(input.projectId, true))!;
  const name = text(input.name), dataUrl = text(input.dataUrl);
  if (!name || !dataUrl.startsWith("data:")) throw new CrmError("فایل نامعتبر است.");
  if (dataUrl.length > MAX_FILE_DATA_URL) throw new CrmError("حجم فایل باید کمتر از ۵ مگابایت باشد.");
  return one(db.insert(files).values({ projectId, name, mime: text(input.mime) || "application/octet-stream", dataUrl, category: oneOf(FILE_CATEGORIES, input.category, "فایل") }).returning(fileMeta), "ذخیره فایل ممکن نشد.");
}

const tables = { timeEntry: timeEntries, clientUser: clientUsers, company: companies, project: projects, contact: contacts, activity: activities, followup: followups, followupComment: followupComments, file: files, invoice: invoices, payment: payments, receivedItem: receivedItems };
export type Kind = keyof typeof tables;
export async function remove(kind: Kind, id: number) {
  const table = tables[kind];
  await db.delete(table).where(eq(table.id, id));
}
