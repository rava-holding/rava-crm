import { createHash, randomBytes } from "node:crypto";
import { db, actor, can, Forbidden } from "@/db";
import { and, asc, desc, eq, getTableColumns, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { staff, activities, authSessions, clientUsers, companies, followups, loginTokens, projects, reportApprovals, reportComments, reportEmails, timeEntries } from "@/db/schema";
import { CrmError, date, has, number, one, text, type Input } from "@/lib/crm";
import { groupValues, parseSectionBy, parseTag, type SectionBy } from "@/lib/tags";
import { MINUTES_STEP, currentMonth, dateToISO, jalaliMonth, jalaliMonthRange, monthLabel, normalizeMonth, parseDuration, periodRange, shiftMonth, todayISO, weekRange, type Period, type PeriodKind } from "@/lib/dates";
import { DASHBOARD_TIME_MONTHS, TASK_CANCELLED, TASK_ON_HOLD, WORKSPACE_BUSINESS } from "@/lib/constants";
import { assertBusinessFollowup } from "@/lib/crm";

// Time tracking, the client portal (users, approvals, comments, shared tasks) and the weekly report data.

export const OWNER_NAME = process.env.OWNER_NAME || "امید شجاعی";
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const sha = (value: string) => createHash("sha256").update(value).digest("hex");

/* ---------- time entries ---------- */

export const MAX_TAGS = 5;
export const MAX_TAG_LENGTH = 30;
export const UNTAGGED = "بدون برچسب";
/** Accepts an array or a comma/newline separated string; trims, drops empties and duplicates. */
export function normalizeTags(value: unknown): string[] {
  const list = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[,،\n]/) : [];
  const tags = [...new Set(list.map(t => text(t).replace(/\s+/g, " ")).filter(Boolean))];
  if (tags.some(t => t.length > MAX_TAG_LENGTH)) throw new CrmError(`هر برچسب حداکثر ${MAX_TAG_LENGTH} حرف باشد.`);
  if (tags.length > MAX_TAGS) throw new CrmError(`هر ورودی حداکثر ${MAX_TAGS} برچسب دارد.`);
  return tags;
}

async function entryValues(input: Input, partial: boolean) {
  const v: Partial<typeof timeEntries.$inferInsert> = {};
  if (!partial || has(input, "projectId")) {
    const projectId = number(input.projectId);
    if (!projectId) throw new CrmError("انتخاب پروژه الزامی است.");
    await one(db.select({ id: projects.id }).from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
    v.projectId = projectId;
  }
  const requester = actor();
  if (has(input,"internalNote")) v.internalNote = text(input.internalNote);
  if (requester && (!partial || has(input,"userId") || has(input,"person"))) {
    const id = number(input.userId) || requester.id;
    const member = await one(db.select({name:staff.name}).from(staff).where(and(eq(staff.id,id),eq(staff.status,"active"))),"همکار پیدا نشد.");
    const label = id===1 ? OWNER_NAME : member.name;
    // Keep an explicit legacy person label for a manager recording historical hours.
    const manual = !number(input.userId) && text(input.person) && (partial || text(input.person)!==label) && await can("time.edit",v.projectId);
    v.userId = manual ? null : id;
    v.person = manual ? text(input.person) : label;
  } else if (!partial || has(input, "person")) { v.person = text(input.person); if (!v.person) throw new CrmError("نام نفر الزامی است."); }
  if (!partial || has(input, "hours") || has(input, "minutes")) {
    const minutes = has(input, "minutes") ? Math.round(number(input.minutes)) : parseDuration(input.hours);
    if (!minutes || minutes < MINUTES_STEP || minutes > 1440) throw new CrmError("مدت نامعتبر است. حداقل نیم‌ساعت و حداکثر ۲۴ ساعت در یک ورودی.");
    if (minutes % MINUTES_STEP !== 0) throw new CrmError("کمترین واحد ساعت، نیم‌ساعت است. مثال: ۱ یا ۱.۵ یا ۲.");
    v.minutes = minutes;
  }
  if (!partial || has(input, "workDate")) v.workDate = date(input.workDate) || todayISO();
  if (!partial || has(input, "description")) v.description = text(input.description) || "خدمات پروژه";
  if (has(input, "tags")) v.tags = normalizeTags(input.tags);
  return v;
}

export async function addTimeEntry(input: Input) {
  return one(db.insert(timeEntries).values(await entryValues(input, false) as typeof timeEntries.$inferInsert).returning(), "ثبت ساعت ممکن نشد.");
}
function monthKey(value: string | undefined) {
  if (!value) return undefined;
  const normalized = normalizeMonth(value);
  if (!normalized) throw new CrmError("ماه نامعتبر است. قالب درست: 1405-08");
  return normalized;
}

export async function updateTimeEntry(id: number, input: Input) {
  const values = { ...(await entryValues(input, true)), updatedAt: new Date() };
  return one(db.update(timeEntries).set(values).where(and(eq(timeEntries.id, id), isNull(timeEntries.deletedAt))).returning(), "ورودی پیدا نشد.");
}

export type TimeFilter = { companyId?: number; projectId?: number; person?: string; tag?: string; month?: string; from?: string; to?: string };
export async function listTimeEntries(f: TimeFilter = {}) {
  const from = f.from ? date(f.from) : "";
  const to = f.to ? date(f.to) : "";
  if (from && to && from > to) throw new CrmError("تاریخ شروع باید قبل از تاریخ پایان باشد.");
  const month = monthKey(f.month);
  const conditions = [isNull(timeEntries.deletedAt), isNull(projects.deletedAt)];
  if (f.companyId) conditions.push(eq(projects.companyId, f.companyId));
  if (f.projectId) conditions.push(eq(timeEntries.projectId, f.projectId));
  if (f.person) conditions.push(eq(timeEntries.person, f.person));
  if (from) conditions.push(gte(timeEntries.workDate, from));
  if (to) conditions.push(lte(timeEntries.workDate, to));
  const range = month ? jalaliMonthRange(month) : null;
  if (range) conditions.push(gte(timeEntries.workDate, range.from), lte(timeEntries.workDate, range.to));
  const rows = await db.select({ entry: timeEntries, projectName: projects.name, companyId: projects.companyId, companyName: companies.name })
    .from(timeEntries).innerJoin(projects, eq(timeEntries.projectId, projects.id)).leftJoin(companies, eq(projects.companyId, companies.id))
    .where(and(...conditions))
    .orderBy(desc(timeEntries.workDate), desc(timeEntries.id));
  return rows.map(r => ({ ...r.entry, projectName: r.projectName, companyId: r.companyId, companyName: r.companyName ?? "" }))
    .filter(e => !month || jalaliMonth(e.workDate) === month)
    .filter(e => !f.tag || (f.tag === UNTAGGED ? e.tags.length === 0 : e.tags.includes(f.tag.trim())));
}

type Entry = Awaited<ReturnType<typeof listTimeEntries>>[number];
function group(entries: Entry[], key: (e: Entry) => string) {
  const map = new Map<string, number>();
  for (const e of entries) map.set(key(e), (map.get(key(e)) ?? 0) + e.minutes);
  return [...map].map(([name, minutes]) => ({ name, minutes })).sort((a, b) => b.minutes - a.minutes);
}

/** Minutes per tag, old behaviour: every raw tag (grouped ones like «نوع: جلسه» included). An entry with several tags counts under each; untagged entries are listed under «بدون برچسب» once any tag is in use. */
export function groupByTagAll(entries: Entry[]) {
  if (!entries.some(e => e.tags.length)) return [];
  const map = new Map<string, number>();
  for (const e of entries) for (const t of e.tags.length ? e.tags : [UNTAGGED]) map.set(t, (map.get(t) ?? 0) + e.minutes);
  return [...map].map(([name, minutes]) => ({ name, minutes })).sort((a, b) => b.minutes - a.minutes);
}

/** Minutes per PLAIN tag (no «group: value» tags; those are in tagGroups). Entries with no tag at all are listed under «بدون برچسب» once any plain tag is in use. */
export function groupByTag(entries: Entry[]) {
  const plain = (e: Entry) => [...new Set(e.tags.map(parseTag).filter(p => p.group === null && p.value).map(p => p.value))];
  if (!entries.some(e => plain(e).length)) return [];
  const map = new Map<string, number>();
  for (const e of entries) for (const t of e.tags.length ? plain(e) : [UNTAGGED]) map.set(t, (map.get(t) ?? 0) + e.minutes);
  return [...map].map(([name, minutes]) => ({ name, minutes })).sort((a, b) => b.minutes - a.minutes);
}

export type TagGroupRows = { group: string; rows: { name: string; minutes: number }[]; missingMinutes: number; hasOverlap: boolean };

/** One breakdown per tag group («نوع», «درخواست»…) found in the entries. An entry with two values of one group counts under both (hasOverlap); an entry without the group goes to missingMinutes. */
export function buildTagGroups(entries: Entry[]): TagGroupRows[] {
  const names = new Set<string>();
  for (const e of entries) for (const t of e.tags) { const g = parseTag(t).group; if (g) names.add(g); }
  return [...names].map(group => {
    const map = new Map<string, number>();
    let missingMinutes = 0, hasOverlap = false;
    for (const e of entries) {
      const values = groupValues(e.tags, group);
      if (!values.length) { missingMinutes += e.minutes; continue; }
      if (values.length > 1) hasOverlap = true;
      for (const v of values) map.set(v, (map.get(v) ?? 0) + e.minutes);
    }
    return { group, rows: [...map].map(([name, minutes]) => ({ name, minutes })).sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "fa")), missingMinutes, hasOverlap };
  }).sort((a, b) => b.rows.reduce((x, r) => x + r.minutes, 0) - a.rows.reduce((x, r) => x + r.minutes, 0) || a.group.localeCompare(b.group, "fa"));
}

export const OTHER_SECTION = "سایر";
export type ReportSection = { name: string; minutes: number; isOther: boolean; entries: Entry[] };

/** Splits entries into sections so every entry is in exactly ONE section (the sum of sections equals the total). By group: the alphabetically first value decides; no value → «سایر». By `tag:X`: entries with that plain tag vs «سایر». Sorted by hours, «سایر» last. */
export function buildSections(entries: Entry[], by: SectionBy): ReportSection[] {
  const buckets = new Map<string, Entry[]>();
  const other: Entry[] = [];
  for (const e of entries) {
    let name: string | undefined;
    if (by.kind === "project") name = e.projectName || undefined;
    else if (by.kind === "group") name = groupValues(e.tags, by.key)[0];
    else name = e.tags.some(t => { const p = parseTag(t); return p.group === null && p.value === by.key; }) ? by.key : undefined;
    if (name === undefined) other.push(e); else buckets.set(name, [...(buckets.get(name) ?? []), e]);
  }
  const sum = (list: Entry[]) => list.reduce((a, e) => a + e.minutes, 0);
  const sections: ReportSection[] = [...buckets].map(([name, list]) => ({ name, minutes: sum(list), isOther: false, entries: list }))
    .sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, "fa"));
  if (other.length) sections.push({ name: OTHER_SECTION, minutes: sum(other), isOther: true, entries: other });
  return sections;
}

/** Every tag already used (most used first), for suggestions. */
export async function listTags() {
  // Aggregated in Postgres: no need to ship every time entry to Node just to count tags.
  const { rows } = await db.execute<{ name: string; uses: number }>(sql`
    select t.name, count(*)::int as uses
    from ${timeEntries} e
    join ${projects} p on p.id = e.project_id and p.deleted_at is null
    cross join lateral unnest(e.tags) as t(name)
    where e.deleted_at is null
    group by t.name
    order by uses desc, t.name`);
  return rows.map(r => ({ name: r.name, uses: Number(r.uses) }));
}

export async function getTimeSummary(companyId: number, month?: string, tag?: string) {
  const company = await one(db.select().from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  const entries = await listTimeEntries({ companyId });
  const key = monthKey(month) || currentMonth();
  const monthAll = entries.filter(e => jalaliMonth(e.workDate) === key);
  // The cap and approval always look at all hours; a tag filter only narrows the breakdowns below.
  const monthMinutes = monthAll.reduce((a, e) => a + e.minutes, 0);
  const inMonth = tag ? monthAll.filter(e => tag === UNTAGGED ? e.tags.length === 0 : e.tags.includes(tag.trim())) : monthAll;
  const capMinutes = company.monthlyCapHours ? company.monthlyCapHours * 60 : null;
  const months = group(entries, e => jalaliMonth(e.workDate)).sort((a, b) => b.name.localeCompare(a.name)).map(m => ({ month: m.name, label: monthLabel(m.name), minutes: m.minutes }));
  return {
    company: { id: company.id, name: company.name, monthlyCapHours: company.monthlyCapHours, approvalNotRequired: company.approvalNotRequired },
    month: key, monthLabel: monthLabel(key),
    totalMinutes: entries.reduce((a, e) => a + e.minutes, 0), monthMinutes, capMinutes,
    overCap: capMinutes !== null && monthMinutes > capMinutes,
    tag: tag?.trim() || null, tagMinutes: tag ? inMonth.reduce((a, e) => a + e.minutes, 0) : null,
    byPerson: group(inMonth, e => e.person), byProject: group(inMonth, e => e.projectName), byTag: groupByTag(monthAll), byTagAll: groupByTagAll(monthAll), tagGroups: buildTagGroups(monthAll), months,
  };
}

/** Minutes logged this Jalali month per company id (for company lists). */
export async function monthMinutesByCompany(month = currentMonth()) {
  const entries = await listTimeEntries({ month });
  const map: Record<number, number> = {};
  for (const e of entries) if (e.companyId && jalaliMonth(e.workDate) === month) map[e.companyId] = (map[e.companyId] ?? 0) + e.minutes;
  return map;
}

/* ---------- client users and email login ---------- */

export async function listClientUsers(companyId: number) {
  return db.select().from(clientUsers).where(eq(clientUsers.companyId, companyId)).orderBy(desc(clientUsers.isPrimary), asc(clientUsers.id));
}
export async function inviteClientUser(companyId: number, emailInput: unknown, name: unknown) {
  const email = text(emailInput).toLowerCase();
  if (!EMAIL.test(email)) throw new CrmError("ایمیل نامعتبر است.");
  await one(db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  const hasPrimary = (await db.select({ id: clientUsers.id }).from(clientUsers).where(and(eq(clientUsers.companyId, companyId), eq(clientUsers.isPrimary, true))).limit(1)).length > 0;
  const [row] = await db.insert(clientUsers).values({ companyId, email, name: text(name), isPrimary: !hasPrimary }).onConflictDoNothing().returning();
  if (!row) throw new CrmError("این ایمیل از قبل برای این شرکت ثبت شده است.");
  return row;
}

/** Makes one client user the company's main recipient (To:); everyone else stays CC. */
export async function setPrimaryClientUser(companyId: number, userId: number) {
  await one(db.select({ id: clientUsers.id }).from(clientUsers).where(and(eq(clientUsers.id, userId), eq(clientUsers.companyId, companyId))), "کاربر پیدا نشد.");
  await db.update(clientUsers).set({ isPrimary: false }).where(eq(clientUsers.companyId, companyId));
  return one(db.update(clientUsers).set({ isPrimary: true }).where(eq(clientUsers.id, userId)).returning(), "کاربر پیدا نشد.");
}

/** Removes a client user's access; if they were the main recipient, the next user takes over. */
export async function deleteClientUser(userId: number) {
  await db.transaction(async tx => {
    const [user] = await tx.delete(clientUsers).where(eq(clientUsers.id, userId)).returning();
    if (!user) return;
    if (user.isPrimary) {
      const [next] = await tx.select({ id: clientUsers.id }).from(clientUsers).where(eq(clientUsers.companyId, user.companyId)).orderBy(asc(clientUsers.id)).limit(1);
      if (next) await tx.update(clientUsers).set({ isPrimary: true }).where(eq(clientUsers.id, next.id));
    }
    const remaining = await tx.select({ id: clientUsers.id }).from(clientUsers).where(eq(clientUsers.email, user.email)).limit(1);
    if (!remaining.length) await tx.delete(authSessions).where(and(eq(authSessions.kind, "client"), eq(authSessions.subject, user.email)));
  });
}

const TOKEN_TTL_MS = 15 * 60_000;
const MAX_LINKS_PER_HOUR = 5;

/** Quotas are serialized per email to prevent parallel requests bypassing the hourly limit. */
export async function createLoginToken(emailInput: unknown) {
  const email = text(emailInput).toLowerCase();
  if (!EMAIL.test(email) || email.length > 254) return null;
  return db.transaction(async tx => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`client-login:${email}`}))`);
    const [user] = await tx.select().from(clientUsers).where(eq(clientUsers.email, email)).orderBy(asc(clientUsers.id)).limit(1);
    if (!user) return null;
    const ids = (await tx.select({ id: clientUsers.id }).from(clientUsers).where(eq(clientUsers.email, email))).map(r => r.id);
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(loginTokens)
      .where(and(inArray(loginTokens.clientUserId, ids), gte(loginTokens.createdAt, new Date(Date.now() - 3_600_000))));
    if (n >= MAX_LINKS_PER_HOUR) return null;
    const token = randomBytes(32).toString("base64url");
    await tx.insert(loginTokens).values({ tokenHash: sha(token), clientUserId: user.id, expiresAt: new Date(Date.now() + TOKEN_TTL_MS) });
    return { token, user };
  });
}

/** Marks the token used and updates login time in one transaction. */
export async function consumeLoginToken(token: string) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return db.transaction(async tx => {
    const [row] = await tx.update(loginTokens).set({ usedAt: new Date() })
      .where(and(eq(loginTokens.tokenHash, sha(token)), isNull(loginTokens.usedAt), gte(loginTokens.expiresAt, new Date())))
      .returning({ clientUserId: loginTokens.clientUserId });
    if (!row) return null;
    const [user] = await tx.update(clientUsers).set({ lastLoginAt: new Date() }).where(eq(clientUsers.id, row.clientUserId)).returning();
    return user ?? null;
  });
}

/** Companies a client email may open. */
export async function clientCompanies(email: string) {
  return db.select({ companyId: companies.id, name: companies.name }).from(clientUsers)
    .innerJoin(companies, eq(clientUsers.companyId, companies.id)).where(and(eq(clientUsers.email, email.toLowerCase()), isNull(companies.deletedAt))).orderBy(asc(companies.name));
}
async function clientUser(email: string, companyId: number) {
  return one(db.select({ user: clientUsers }).from(clientUsers).innerJoin(companies, eq(clientUsers.companyId, companies.id))
    .where(and(eq(clientUsers.email, email.toLowerCase()), eq(clientUsers.companyId, companyId), isNull(companies.deletedAt)))
    .then(rows => rows.map(r => r.user)), "به این شرکت دسترسی ندارید.");
}

/* ---------- report (shared by the client portal and the owner) ---------- */

async function approvalFor(companyId: number, month: string, currentMinutes: number) {
  const [a] = await db.select().from(reportApprovals).where(and(eq(reportApprovals.companyId, companyId), eq(reportApprovals.month, month))).orderBy(desc(reportApprovals.approvedAt)).limit(1);
  if (!a) return null;
  return { by: a.approverName || a.approverEmail, email: a.approverEmail, at: a.approvedAt, approvedMinutes: a.approvedMinutes, changedSince: a.approvedMinutes !== currentMinutes };
}

export async function listReportComments(companyId: number, month?: string) {
  await one(db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  const key = monthKey(month);
  const rows = await db.select().from(reportComments).where(eq(reportComments.companyId, companyId)).orderBy(asc(reportComments.createdAt));
  return rows.filter(c => !key || c.month === key || c.taskId !== null);
}

export async function getReportStatus(companyId: number, month: string) {
  const key = monthKey(month) || currentMonth();
  const summary = await getTimeSummary(companyId, key);
  return { month: key, monthLabel: monthLabel(key), monthMinutes: summary.monthMinutes, capMinutes: summary.capMinutes, overCap: summary.overCap, approval: await approvalFor(companyId, key, summary.monthMinutes) };
}

async function sharedTasks(companyId: number) {
  const rows = await db.select({ task: followups, projectName: projects.name }).from(followups)
    .innerJoin(projects, eq(followups.projectId, projects.id))
    .where(and(eq(projects.companyId, companyId), eq(followups.workspaceType, WORKSPACE_BUSINESS), eq(followups.sharedWithClient, true), isNull(followups.deletedAt), isNull(projects.deletedAt)))
    .orderBy(asc(followups.isDone), asc(followups.dueDate), desc(followups.id));
  // Only the fields a client may see; execution team assignees are strictly internal.
  return rows.map(r => ({ id: r.task.id, title: r.task.title, dueDate: r.task.dueDate, isDone: r.task.isDone, status: r.task.status, priority: r.task.priority, ownerSide: r.task.ownerSide, assignee: r.task.ownerSide === "client" ? r.task.assignee : "", projectName: r.projectName, doneByClient: r.task.doneByClientUserId !== null, completedAt: r.task.completedAt }));
}

/** Everything a client may see for a company. Never returns team member identities, notes, contacts, amounts or non-shared tasks. */
async function clientReportComments(companyId: number, month: string) {
  const [comments, tasks, entries] = await Promise.all([listReportComments(companyId, month), sharedTasks(companyId), listTimeEntries({ companyId })]);
  const taskIds = new Set(tasks.map(t => t.id));
  const entryIds = new Set(entries.map(e => e.id));
  return comments.filter(c => (!c.taskId || taskIds.has(c.taskId)) && (!c.entryId || entryIds.has(c.entryId)));
}

export async function getClientReport(email: string, companyId: number, month?: string) {
  const user = await clientUser(email, companyId);
  const summary = await getTimeSummary(companyId, month);
  const rows = await listTimeEntries({ companyId, month: summary.month });
  const entries = rows
    .map(e => ({ id: e.id, workDate: e.workDate, projectName: e.projectName, minutes: e.minutes, description: e.description, tags: e.tags }));
  const [tasks, comments, approval] = await Promise.all([sharedTasks(companyId), clientReportComments(companyId, summary.month), approvalFor(companyId, summary.month, summary.monthMinutes)]);
  return redactTeamText({
    viewer: { name: user.name, email: user.email },
    company: summary.company,
    month: summary.month,
    monthLabel: summary.monthLabel,
    totalMinutes: summary.totalMinutes,
    monthMinutes: summary.monthMinutes,
    capMinutes: summary.capMinutes,
    overCap: summary.overCap,
    tag: summary.tag,
    tagMinutes: summary.tagMinutes,
    byProject: summary.byProject,
    byTag: summary.byTag,
    tagGroups: summary.tagGroups,
    months: summary.months,
    entries,
    tasks,
    comments: comments.map(c => ({ id: c.id, month: c.month, entryId: c.entryId, taskId: c.taskId, authorKind: c.authorKind, authorName: c.authorKind === "owner" ? OWNER_NAME : c.authorName, body: c.body, createdAt: c.createdAt })),
    approval,
  }, rows.map(e => e.person));
}

export async function approveMonth(email: string, companyId: number, month: string) {
  const user = await clientUser(email, companyId);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new CrmError("ماه نامعتبر است.");
  const summary = await getTimeSummary(companyId, month);
  if (summary.company.approvalNotRequired) throw new CrmError("برای این شرکت تایید ساعت‌ها لازم نیست.");
  if (!summary.monthMinutes) throw new CrmError("در این ماه ساعتی برای تایید ثبت نشده است.");
  const [row] = await db.insert(reportApprovals).values({ companyId, month, clientUserId: user.id, approverName: user.name, approverEmail: user.email, approvedMinutes: summary.monthMinutes }).returning();
  return { ...row, companyName: summary.company.name, monthLabel: summary.monthLabel };
}

type CommentInput = { month?: string; entryId?: number; taskId?: number; body: unknown };
async function checkTarget(companyId: number, c: CommentInput) {
  if (c.entryId) {
    const entries = await listTimeEntries({ companyId });
    if (!entries.some(e => e.id === c.entryId)) throw new CrmError("ورودی پیدا نشد.");
  }
  if (c.taskId) {
    const tasks = await sharedTasks(companyId);
    if (!tasks.some(t => t.id === c.taskId)) throw new CrmError("کار پیدا نشد.");
  }
}
async function insertComment(companyId: number, c: CommentInput, author: { kind: "client" | "owner"; name: string; clientUserId?: number }) {
  const body = text(c.body);
  if (!body) throw new CrmError("متن کامنت خالی است.");
  if (body.length > 2000) throw new CrmError("کامنت حداکثر ۲۰۰۰ کاراکتر باشد.");
  await checkTarget(companyId, c);
  return one(db.insert(reportComments).values({ companyId, month: monthKey(c.month) || currentMonth(), entryId: c.entryId || null, taskId: c.taskId || null, authorKind: author.kind, authorName: author.name, clientUserId: author.clientUserId ?? null, body }).returning(), "ثبت کامنت ممکن نشد.");
}
export async function addClientComment(email: string, companyId: number, c: CommentInput) {
  const user = await clientUser(email, companyId);
  const row = await insertComment(companyId, c, { kind: "client", name: user.name || user.email, clientUserId: user.id });
  const [company] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId));
  return { ...row, companyName: company?.name ?? "" };
}
export async function addOwnerComment(companyId: number, c: CommentInput) {
  await one(db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  return insertComment(companyId, c, { kind: "owner", name: OWNER_NAME });
}

/** A client ticks off (or reopens) a task that is theirs and shared with them. */
export async function clientToggleTask(email: string, taskId: number, isDone: boolean) {
  const [row] = await db.select({ task: followups, companyId: projects.companyId }).from(followups).innerJoin(projects, eq(followups.projectId, projects.id)).where(and(eq(followups.id, taskId), isNull(followups.deletedAt), isNull(projects.deletedAt)));
  if (!row || !row.companyId) throw new CrmError("کار پیدا نشد.");
  assertBusinessFollowup(row.task);
  const user = await clientUser(email, row.companyId);
  if (row.task.ownerSide !== "client" || !row.task.sharedWithClient) throw new CrmError("این کار برعهده‌ی شما نیست.");
  await db.update(followups).set({
    isDone,
    status: isDone ? "انجام‌شده" : "باز",
    doneByClientUserId: isDone ? user.id : null,
    completedAt: isDone ? new Date() : null,
    ...(isDone ? { snoozedUntil: null } : {}),
  }).where(eq(followups.id, taskId));
  return { id: taskId, title: row.task.title, isDone, by: user.name || user.email, companyId: row.companyId };
}

/* ---------- reports: week / month / season / whole engagement / custom range ---------- */

/** `until` is the end of a custom period (not the email recipient). */
export type ReportOptions = { kind?: PeriodKind; anchor?: string; from?: string; until?: string; activityIds?: number[]; tag?: string; sectionBy?: string };

export async function buildReport(companyId: number, opts: ReportOptions = {}) {
  if(actor() && !(await db.execute(sql`select crm_scope.can_report(${companyId}) ok`)).rows[0].ok) throw new Forbidden();
  const company = await one(db.select().from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  const kind = opts.kind ?? "week";
  // Dates may arrive as Jalali ("1405-08-03") or Gregorian; everything below works with Gregorian "YYYY-MM-DD".
  opts = { ...opts, anchor: date(opts.anchor) || undefined, from: date(opts.from) || undefined, until: date(opts.until) || undefined };
  if (kind === "custom" && opts.from && opts.until && opts.from > opts.until) throw new CrmError("تاریخ شروع باید قبل از تاریخ پایان باشد.");

  const allActivities = await db.select({ a: activities, projectName: projects.name }).from(activities)
    .innerJoin(projects, eq(activities.projectId, projects.id)).where(and(eq(projects.companyId, companyId), isNull(activities.deletedAt), isNull(projects.deletedAt))).orderBy(asc(activities.createdAt));
  const allEntries = await listTimeEntries({ companyId });
  let period: Period;
  if (kind === "all" || (kind === "custom" && !opts.from)) {
    const projectRows = await db.select({ createdAt: projects.createdAt }).from(projects).where(and(eq(projects.companyId, companyId), isNull(projects.deletedAt)));
    const firsts = [...projectRows.map(p => dateToISO(p.createdAt)), ...allActivities.map(x => dateToISO(x.a.createdAt)), ...allEntries.map(e => e.workDate)].sort();
    period = periodRange(kind, { from: opts.from || firsts[0] || todayISO(), to: opts.until });
  } else period = periodRange(kind, { anchor: opts.anchor, from: opts.from, to: opts.until });

  const periodEntries = allEntries.filter(e => e.workDate >= period.start && e.workDate <= period.end);
  // A tag filter narrows the whole report to that tag; byTag always shows the tags of what is in the report.
  const tag = opts.tag?.trim() || null;
  const entries = tag ? periodEntries.filter(e => tag === UNTAGGED ? e.tags.length === 0 : e.tags.includes(tag)) : periodEntries;
  const totalMinutes = entries.reduce((a, e) => a + e.minutes, 0);
  const sectionBy = parseSectionBy(opts.sectionBy);
  const sections = sectionBy ? buildSections(entries, sectionBy) : null;
  const projectsWork = group(entries, e => e.projectName).map(p => {
    const seen = new Set<string>();
    const items = entries.filter(e => e.projectName === p.name).map(e => e.description.trim()).filter(d => d && !seen.has(d) && seen.add(d));
    return { name: p.name, minutes: p.minutes, items: items.slice(0, 8), moreItems: Math.max(0, items.length - 8) };
  });
  const byMonth = group(entries, e => jalaliMonth(e.workDate)).sort((a, b) => a.name.localeCompare(b.name)).map(m => ({ month: m.name, label: monthLabel(m.name), minutes: m.minutes }));

  const inPeriod = allActivities.filter(x => { const d = dateToISO(x.a.createdAt); return d >= period.start && d <= period.end; });
  const wanted = new Set(opts.activityIds ?? []);
  const available = inPeriod.map(x => ({ id: x.a.id, projectName: x.projectName, kind: x.a.kind, title: x.a.title, date: dateToISO(x.a.createdAt), length: x.a.content.length }));
  const included = inPeriod.filter(x => wanted.has(x.a.id)).map(x => ({ id: x.a.id, projectName: x.projectName, kind: x.a.kind, title: x.a.title, content: x.a.content, date: dateToISO(x.a.createdAt) }));

  const summary = await getTimeSummary(companyId, jalaliMonth(period.end));
  const tasks = await sharedTasks(companyId);
  const horizon = kind === "week" ? weekRange(new Date(new Date(period.end + "T12:00:00").getTime() + 4 * 86_400_000).toISOString().slice(0, 10)).end : "9999";
  const completedTasks = tasks.filter(t => t.isDone && t.status !== TASK_CANCELLED && (t.completedAt ? (dateToISO(t.completedAt) >= period.start && dateToISO(t.completedAt) <= period.end) : kind === "all"));
  const approvals = await Promise.all(byMonth.map(async m => ({ month: m.month, label: m.label, minutes: m.minutes, approval: await approvalFor(companyId, m.month, m.minutes) })));
  const [lastSent] = await db.select().from(reportEmails).where(and(eq(reportEmails.companyId, companyId), eq(reportEmails.weekStart, period.start), eq(reportEmails.weekEnd, period.end))).orderBy(desc(reportEmails.sentAt)).limit(1);

  return {
    company: { id: company.id, name: company.name, approvalNotRequired: company.approvalNotRequired },
    period, week: { start: period.start, end: period.end },
    tag, entries, totalMinutes, byPerson: group(entries, e => e.person), byTag: groupByTag(entries), byTagAll: groupByTagAll(entries), tagGroups: buildTagGroups(entries), sectionBy, sections, projects: projectsWork, byMonth, approvals,
    activities: { available, included },
    completedTasks,
    clientTasksOpen: tasks.filter(t => t.ownerSide === "client" && !t.isDone && t.status !== TASK_ON_HOLD),
    teamTasksNext: tasks.filter(t => t.ownerSide === "team" && !t.isDone && t.status !== TASK_ON_HOLD && (!t.dueDate || t.dueDate <= horizon)),
    month: { key: summary.month, label: summary.monthLabel, minutes: summary.monthMinutes, capMinutes: summary.capMinutes, overCap: summary.overCap, approval: await approvalFor(companyId, summary.month, summary.monthMinutes) },
    alreadySentAt: lastSent?.sentAt ?? null,
  };
}
export type Report = Awaited<ReturnType<typeof buildReport>>;
export type WeeklyReport = Report;
export type ClientTimeEntry = Omit<Entry, "person" | "createdBy" | "userId" | "internalNote" | "createdAt" | "updatedAt" | "deletedAt">;
export type ClientReportSection = { name: string; minutes: number; isOther: boolean; entries: ClientTimeEntry[] };
export type ClientReport = Omit<Report, "byPerson" | "byTagAll" | "entries" | "sections"> & {
  entries: ClientTimeEntry[];
  sections: ClientReportSection[] | null;
};

function stripEntryPerson(e: Entry | ClientTimeEntry): ClientTimeEntry {
  return { id: e.id, projectId: e.projectId, workDate: e.workDate, minutes: e.minutes, description: e.description, tags: e.tags, projectName: e.projectName, companyId: e.companyId, companyName: e.companyName };
}

/** Strips all Rava execution team member identities (person, byPerson, internal task assignees) before any client-facing output. */
export function toClientReport(r: Report | ClientReport): ClientReport {
  const raw = r as Report & { byPerson?: unknown; byTagAll?: unknown };
  const { byPerson: _bp, byTagAll: _bta, ...rest } = raw;
  void _bp;
  void _bta;
  return {
    ...rest,
    entries: r.entries.map(stripEntryPerson),
    sections: r.sections ? r.sections.map(s => ({ name: s.name, minutes: s.minutes, isOther: s.isOther, entries: s.entries.map(stripEntryPerson) })) : null,
    completedTasks: r.completedTasks.map(t => ({ ...t, assignee: t.ownerSide === "client" ? t.assignee : "" })),
    teamTasksNext: r.teamTasksNext.map(t => ({ ...t, assignee: t.ownerSide === "client" ? t.assignee : "" })),
  };
}

// Public projections contain free text in several places (chart labels, summaries,
// task titles, activities and comments). Scrub known names and email addresses
// only after projection, without rewriting historical text or comment target IDs.
export async function redactTeamText<T>(payload: T, historical: string[] = []): Promise<T> {
  const members = await db.select({ name: staff.name, email: staff.email }).from(staff);
  const names = [OWNER_NAME, ...historical, ...members.flatMap(m => [m.name, m.email ?? ""])];
  const labels = [...new Set(names.map(s => s.trim()).filter(Boolean))].sort((a,b) => b.length - a.length);
  const patterns = labels.map(label => {
    const literal = label.replace(/[.*+?^$()|[\]\\]/g, "\\$&").replace(/\s+/g, "[\\s\\u200c]+");
    return label.length < 3 ? "(?<![\\p{L}\\p{N}])" + literal + "(?![\\p{L}\\p{N}])" : literal;
  });
  const matcher = new RegExp(patterns.join("|"), "giu");
  const metadata = new Set(["viewer", "authorName", "authorKind", "ownerSide", "status", "priority",
    "kind", "workDate", "start", "end", "monthKey", "dueDate", "date"]);
  function visit(value: unknown): unknown {
    if (typeof value === "string") return value.replace(matcher, "تیم راوا");
    if (Array.isArray(value)) return value.map(visit);
    if (!value || typeof value !== "object" || value instanceof Date) return value;
    return Object.fromEntries(Object.entries(value).map(([key,v]) => [key, metadata.has(key) ? v : visit(v)]));
  }
  return visit(payload) as T;
}


export async function buildClientReport(companyId: number, opts: ReportOptions = {}): Promise<ClientReport> {
  const report = await buildReport(companyId, opts);
  return redactTeamText(toClientReport(report), report.entries.map(e => e.person));
}

export const buildWeeklyReport = (companyId: number, weekStart?: string) => buildReport(companyId, { kind: "week", anchor: weekStart });

export async function recordReportEmail(companyId: number, week: { start: string; end: string }, recipients: string[], totalMinutes: number, note: string) {
  await db.insert(reportEmails).values({ companyId, weekStart: week.start, weekEnd: week.end, recipients: recipients.join(", "), totalMinutes, note });
}
export async function lastReportEmail(companyId: number) {
  const [row] = await db.select().from(reportEmails).where(eq(reportEmails.companyId, companyId)).orderBy(desc(reportEmails.sentAt)).limit(1);
  return row ?? null;
}

/* ---------- admin data for the web app ---------- */

/** How many report-thread comments per company the company page shows. */
const THREAD_COMMENTS = 12;

/** Jalali month key ("1405-08") of a Gregorian ISO date. */
export const jalaliMonthOf = jalaliMonth;

/** Small lookups the UI needs across ALL time entries (month picker, person/tag suggestions) without loading every entry. */
export async function timeMeta() {
  const [dates, people, tags] = await Promise.all([
    db.selectDistinct({ d: timeEntries.workDate }).from(timeEntries).innerJoin(projects, and(eq(timeEntries.projectId, projects.id), isNull(projects.deletedAt))).where(isNull(timeEntries.deletedAt)),
    db.selectDistinct({ p: timeEntries.person }).from(timeEntries).innerJoin(projects, and(eq(timeEntries.projectId, projects.id), isNull(projects.deletedAt))).where(isNull(timeEntries.deletedAt)),
    listTags(),
  ]);
  return {
    months: [...new Set(dates.map(r => jalaliMonth(r.d)))].sort().reverse(),
    people: people.map(r => r.p).sort(),
    tags: tags.map(t => t.name), // most used first
  };
}

export async function getPortalAdminData() {
  const windowStart = jalaliMonthRange(shiftMonth(currentMonth(), -(DASHBOARD_TIME_MONTHS - 1)))?.from;
  const ranked = db.select({ ...getTableColumns(reportComments), rn: sql<number>`row_number() over (partition by ${reportComments.companyId} order by ${reportComments.createdAt} desc, ${reportComments.id} desc)`.as("rn") }).from(reportComments).as("ranked");
  const [entries, meta, users, threads, approvals, lastEmails] = await Promise.all([
    listTimeEntries({ from: windowStart }),
    timeMeta(),
    db.select().from(clientUsers).orderBy(asc(clientUsers.id)),
    // Only the visible tail of each company's thread (it used to ship every comment ever written).
    db.select().from(ranked).where(lte(ranked.rn, THREAD_COMMENTS)).orderBy(asc(ranked.createdAt), asc(ranked.id)),
    db.select().from(reportApprovals).orderBy(desc(reportApprovals.approvedAt)),
    // The UI only shows the most recent report email per company.
    db.selectDistinctOn([reportEmails.companyId]).from(reportEmails).orderBy(reportEmails.companyId, desc(reportEmails.sentAt), desc(reportEmails.id)),
  ]);
  const comments = threads.map(({ rn: _rn, ...c }) => c);
  const emails = lastEmails.sort((a, b) => +b.sentAt - +a.sentAt || b.id - a.id);
  return { timeEntries: entries, timeMeta: meta, clientUsers: users, reportComments: comments, reportApprovals: approvals, reportEmails: emails };
}
