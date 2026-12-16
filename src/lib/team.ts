import { and, desc, eq, inArray, isNull, lt, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { actor, db, Forbidden, can, demand } from "@/db";
import {
  activities,
  timeEntries,
  authSessions,
  companies,
  followups,
  grants,
  notifications,
  noteShares,
  projects,
  roles,
  staff,
  teamAudit,
  workspaceNotes,
} from "@/db/schema";
import { capabilities, type TeamInfo } from "./permissions";
import { CrmError, one } from "./crm";
import { isOwner, sendStaffLink } from "./team-auth";
import { OWNER_NAME } from "./portal";

const id = z.number().int().positive();
const label = z.string().trim().min(1).max(100);
const targets = z
  .array(
    z
      .object({ roleId: id, companyId: id.nullish(), projectId: id.nullish() })
      .refine((g) => !g.projectId || !g.companyId),
  )
  .min(1)
  .max(250);
export const operations = {
  reconcile: z.object({
    kind: z.enum(["task", "time", "activity"]),
    recordId: id,
    userId: id.optional(),
    publish: z.boolean().optional(),
  }),
  invite: z.object({ name: label, email: z.email().max(254).toLowerCase(), grants: targets }),
  access: z.object({ userId: id, grants: targets }),
  status: z.object({ userId: id, status: z.enum(["active", "disabled", "resend"]) }),
  role: z.object({ roleId: id.optional(), name: label, permissions: z.array(z.string()).max(80) }),
  share: z.object({ noteId: id, userIds: z.array(id).max(250) }),
  read: z
    .object({ ids: z.array(id).min(1).max(250).optional(), through: id.optional() })
    .refine((v) => !!v.ids !== !!v.through),
  reassign: z.object({ from: id, to: id }),
};
function current() {
  const user = actor();
  if (!user) throw new Forbidden();
  return user;
}
async function audit(action: string, targetId: number) {
  const { id: actorId, source } = current();
  await db.insert(teamAudit).values({ actorId, source, action, targetId });
}
const grantFields = {
  roleId: grants.roleId,
  companyId: grants.companyId,
  projectId: grants.projectId,
  userId: grants.userId,
};
export async function teamInfo(): Promise<TeamInfo> {
  const { id } = current();
  const manage = await can("team.manage");
  const directory = await db
    .select({ id: staff.id, name: staff.name, email: staff.email, status: staff.status })
    .from(staff)
    .where(manage ? undefined : eq(staff.status, "active"))
    .orderBy(staff.id);
  const people = directory
    .filter((d) => d.status === "active")
    .map((d) => ({ id: d.id, name: d.id === 1 ? OWNER_NAME : d.name }));
  const me = people.find((p) => p.id === id);
  if (!me) throw new Forbidden();
  const assignments = await db
    .select(grantFields)
    .from(grants)
    .where(manage ? undefined : eq(grants.userId, id));
  const owned = assignments.filter((a) => a.userId === id);
  const available = await db
    .select()
    .from(roles)
    .where(
      manage
        ? undefined
        : inArray(
            roles.id,
            owned.map((g) => g.roleId),
          ),
    )
    .orderBy(roles.id);
  const shares = await db
    .select({ noteId: noteShares.noteId, userId: noteShares.userId })
    .from(noteShares)
    .innerJoin(workspaceNotes, eq(workspaceNotes.id, noteShares.noteId))
    .where(and(eq(workspaceNotes.ownerId, id), isNull(workspaceNotes.deletedAt)));
  return {
    me,
    manage,
    people,
    roles: available,
    grants: owned,
    shares,
    users: manage
      ? directory.map((d) => ({
          ...d,
          name: d.id === 1 ? OWNER_NAME : d.name,
          email: d.email ?? "",
          grants: assignments.filter((g) => g.userId === d.id),
        }))
      : [],
  };
}

export async function listNotifications(before?: number, unreadOnly = false) {
  const { id } = current();
  const visible = and(
    eq(notifications.recipientId, id),
    isNull(followups.deletedAt),
    eq(followups.workspaceType, "BUSINESS"),
  );
  const items = await db
    .select({
      id: notifications.id,
      taskId: followups.id,
      title: followups.title,
      kind: notifications.kind,
      actorId: notifications.actorId,
      name: staff.name,
      createdAt: notifications.createdAt,
      readAt: notifications.readAt,
    })
    .from(notifications)
    .innerJoin(followups, eq(followups.id, notifications.taskId))
    .innerJoin(staff, eq(staff.id, notifications.actorId))
    .where(
      and(
        visible,
        before ? lt(notifications.id, before) : undefined,
        unreadOnly ? isNull(notifications.readAt) : undefined,
      ),
    )
    .orderBy(desc(notifications.id))
    .limit(51);
  const [stats] = await db
    .select({
      unread: sql<number>`count(*) filter (where ${notifications.readAt} is null)::int`,
      latest: sql<number | null>`max(${notifications.id})`,
    })
    .from(notifications)
    .innerJoin(followups, eq(followups.id, notifications.taskId))
    .where(visible);
  return {
    ...stats,
    nextBefore: items.length > 50 ? items[49].id : null,
    items: items.slice(0, 50).map((i) => ({ ...i, name: i.actorId === 1 ? OWNER_NAME : i.name })),
  };
}
async function markRead(input: z.infer<typeof operations.read>) {
  const { id } = current();
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.recipientId, id),
        isNull(notifications.readAt),
        input.ids ? inArray(notifications.id, input.ids) : sql`${notifications.id} <= ${input.through}`,
        inArray(
          notifications.taskId,
          db
            .select({ id: followups.id })
            .from(followups)
            .where(and(isNull(followups.deletedAt), eq(followups.workspaceType, "BUSINESS"))),
        ),
      ),
    )
    .returning({ id: notifications.id });
  return { count: updated.length };
}

async function share({ noteId, userIds }: z.infer<typeof operations.share>) {
  const uid = current().id;
  const note = await one(
    db
      .select()
      .from(workspaceNotes)
      .where(and(eq(workspaceNotes.id, noteId), eq(workspaceNotes.ownerId, uid), isNull(workspaceNotes.deletedAt)))
      .for("update"),
    "فقط نویسنده می‌تواند دسترسی بدهد.",
  );
  const ids = [...new Set(userIds)].filter((x) => x !== uid);
  if (ids.length) {
    const members = await db
      .select({ id: staff.id })
      .from(staff)
      .where(
        and(
          inArray(staff.id, ids),
          eq(staff.status, "active"),
          note.projectId
            ? sql`crm_scope.allowed('projects.read',${note.projectId},null,${staff.id})`
            : note.companyId
              ? sql`crm_scope.allowed('companies.read',null,${note.companyId},${staff.id})`
              : undefined,
        ),
      );
    if (members.length !== ids.length) throw new CrmError("همکار انتخاب‌شده به این پروژه یا شرکت دسترسی ندارد.");
  }
  await db.delete(noteShares).where(eq(noteShares.noteId, noteId));
  if (ids.length) await db.insert(noteShares).values(ids.map((userId) => ({ userId, noteId })));
  await audit("note.share", noteId);
  return { noteId, userIds: ids };
}

// Only a global administrator with full delegation rights may manage grants.
// Do not let a role with narrower project exceptions mint an unrestricted account.
async function assertManager() {
  await demand("team.manage");
  if (current().id === 1) return;
  const g = await db
    .select({ projectId: grants.projectId, companyId: grants.companyId, perms: roles.permissions })
    .from(grants)
    .innerJoin(roles, eq(roles.id, grants.roleId))
    .where(eq(grants.userId, current().id));
  if (
    g.length !== 1 ||
    g[0].projectId ||
    g[0].companyId ||
    Object.keys(capabilities).some((k) => !g[0].perms.includes(k))
  )
    throw new Forbidden();
}
function editable(userId: number) {
  if (userId === 1 || userId === current().id) throw new Forbidden();
}
async function saveGrants(userId: number, items: z.infer<typeof targets>) {
  editable(userId);
  const existing = await db.select().from(roles);
  const seen = new Set<string>();
  for (const g of items) {
    const role = existing.find((r) => r.id === g.roleId);
    const key = g.projectId ? "p" + g.projectId : g.companyId ? "c" + g.companyId : "all";
    if (!role || seen.has(key)) throw new CrmError("نقش نامعتبر است یا محدوده تکرار شده است.");
    seen.add(key);
    if (role.permissions.includes("team.manage") && (key !== "all" || items.length !== 1))
      throw new CrmError("مدیر کاربران فقط در سطح کل راوا قابل انتخاب است.");
  }
  const projectIds = items.flatMap((g) => (g.projectId ? [g.projectId] : []));
  const companyIds = items.flatMap((g) => (g.companyId ? [g.companyId] : []));
  if (projectIds.length) {
    const rows = await db
      .select({ id: projects.id })
      .from(projects)
      .where(and(inArray(projects.id, projectIds), isNull(projects.deletedAt)));
    if (rows.length !== projectIds.length) throw new CrmError("پروژه نامعتبر است.");
  }
  if (companyIds.length) {
    const rows = await db
      .select({ id: companies.id })
      .from(companies)
      .where(and(inArray(companies.id, companyIds), isNull(companies.deletedAt)));
    if (rows.length !== companyIds.length) throw new CrmError("شرکت نامعتبر است.");
  }
  await db.delete(grants).where(eq(grants.userId, userId));
  await db.insert(grants).values(items.map((g) => ({ ...g, userId })));
  await audit("user.access", userId);
}
async function saveRole({ roleId, name, permissions }: z.infer<typeof operations.role>) {
  const list = [...new Set(permissions)];
  if (list.some((k) => !Object.hasOwn(capabilities, k)) || !list.length)
    throw new CrmError("حداقل یک مجوز معتبر انتخاب کنید.");
  if (list.includes("team.manage") && list.length !== Object.keys(capabilities).length)
    throw new CrmError("مدیریت کاربران فقط برای نقش با دسترسی کامل مجاز است.");
  if (roleId) {
    const existing = await one(db.select().from(roles).where(eq(roles.id, roleId)), "نقش پیدا نشد.");
    if (existing.builtin || existing.permissions.includes("team.manage") || list.includes("team.manage"))
      throw new CrmError("از نقش مدیریتی یا پایه یک نسخه جدید بسازید.");
  }
  const values = { name, permissions: list };
  const [r] = roleId
    ? await db.update(roles).set(values).where(eq(roles.id, roleId)).returning()
    : await db.insert(roles).values(values).returning();
  await audit(roleId ? "role.update" : "role.create", r.id);
  return r;
}
async function changeStatus({ userId, status }: z.infer<typeof operations.status>) {
  editable(userId);
  const u = await one(db.select().from(staff).where(eq(staff.id, userId)).for("update"), "کاربر پیدا نشد.");
  if (status === "resend") {
    if (u.status !== "invited") throw new CrmError("دعوت فعالی وجود ندارد.");
    await sendStaffLink(u.email!, true);
  } else {
    const next = status === "active" && !u.passwordHash ? "invited" : status;
    await db
      .update(staff)
      .set({ status: next, apiHash: null, resetHash: null, resetUntil: null })
      .where(eq(staff.id, userId));
    await db.delete(authSessions).where(and(eq(authSessions.kind, "admin"), eq(authSessions.subject, String(userId))));
    if (next === "invited") await sendStaffLink(u.email!, true);
  }
  await audit("user." + status, userId);
  return { userId };
}

export const reviewQuery = z.object({ kind: z.enum(["task", "time", "activity", "audit"]), before: id.optional() });
export async function listReview(input: z.infer<typeof reviewQuery>) {
  const { kind, before } = reviewQuery.parse(input);
  const limit = 25;
  if (kind === "audit") {
    await assertManager();
    const rows = await db
      .select()
      .from(teamAudit)
      .where(and(ne(teamAudit.action, "note.share"), before ? lt(teamAudit.id, before) : undefined))
      .orderBy(desc(teamAudit.id))
      .limit(limit + 1);
    return { items: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].id : null };
  }
  if (current().id !== 1) throw new Forbidden();
  const rows =
    kind === "activity"
      ? await db
          .select({
            id: activities.id,
            title: activities.title,
            details: activities.content,
            projectId: activities.projectId,
          })
          .from(activities)
          .where(
            and(
              eq(activities.ownerReview, true),
              isNull(activities.deletedAt),
              before ? lt(activities.id, before) : undefined,
            ),
          )
          .orderBy(desc(activities.id))
          .limit(limit + 1)
      : kind === "time"
        ? await db
            .select({
              id: timeEntries.id,
              title: timeEntries.person,
              details: sql<string>`concat(${timeEntries.workDate},' · ',${timeEntries.minutes},' دقیقه · ',${timeEntries.description})`,
              projectId: timeEntries.projectId,
            })
            .from(timeEntries)
            .where(
              and(
                isNull(timeEntries.userId),
                isNull(timeEntries.deletedAt),
                before ? lt(timeEntries.id, before) : undefined,
              ),
            )
            .orderBy(desc(timeEntries.id))
            .limit(limit + 1)
        : await db
            .select({
              id: followups.id,
              title: followups.title,
              details: followups.assignee,
              projectId: followups.projectId,
            })
            .from(followups)
            .where(
              and(
                isNull(followups.assigneeId),
                eq(followups.workspaceType, "BUSINESS"),
                eq(followups.ownerSide, "team"),
                ne(followups.assignee, ""),
                isNull(followups.deletedAt),
                before ? lt(followups.id, before) : undefined,
              ),
            )
            .orderBy(desc(followups.id))
            .limit(limit + 1);
  return { items: rows.slice(0, limit), next: rows.length > limit ? rows[limit - 1].id : null };
}
async function reconcile({ kind, recordId, userId, publish }: z.infer<typeof operations.reconcile>) {
  if (current().id !== 1) throw new Forbidden();
  const stale = "این مورد دیگر در صف بررسی نیست.";
  if (kind === "activity") {
    if (!publish) throw new CrmError("برای انتشار، تأیید مالک لازم است.");
    await one(
      db
        .update(activities)
        .set({ ownerReview: false })
        .where(and(eq(activities.id, recordId), eq(activities.ownerReview, true), isNull(activities.deletedAt)))
        .returning({ id: activities.id }),
      stale,
    );
  } else {
    if (!userId) throw new CrmError("همکار را مشخص کنید.");
    await one(
      db
        .select({ id: staff.id })
        .from(staff)
        .where(and(eq(staff.id, userId), eq(staff.status, "active"))),
      "همکار فعال پیدا نشد.",
    );
    if (kind === "time") {
      await one(
        db
          .update(timeEntries)
          .set({ userId })
          .where(and(eq(timeEntries.id, recordId), isNull(timeEntries.userId), isNull(timeEntries.deletedAt)))
          .returning({ id: timeEntries.id }),
        stale,
      );
    } else {
      // Linking history is not a new task delegation. Preserve labels and unknown creators.
      await db.execute(sql`select set_config('rava.reconcile','on',true)`);
      await one(
        db
          .update(followups)
          .set({ assigneeId: userId })
          .where(
            and(
              eq(followups.id, recordId),
              eq(followups.workspaceType, "BUSINESS"),
              eq(followups.ownerSide, "team"),
              isNull(followups.assigneeId),
              ne(followups.assignee, ""),
              isNull(followups.deletedAt),
            ),
          )
          .returning({ id: followups.id }),
        stale,
      );
      await db.execute(sql`select set_config('rava.reconcile','off',true)`);
    }
  }
  await audit("review." + kind, recordId);
  return { kind, recordId, userId };
}

export async function teamAction(name: string, payload: unknown) {
  if (!Object.hasOwn(operations, name)) throw new CrmError("عملیات نامعتبر است.");
  if (name === "read") return markRead(operations.read.parse(payload));
  if (name === "share") return share(operations.share.parse(payload));
  if (name === "reconcile") return reconcile(operations.reconcile.parse(payload));
  await db.execute(sql`select pg_advisory_xact_lock(hashtext('rava-team-management'))`);
  await assertManager();
  if (name === "role") return saveRole(operations.role.parse(payload));
  if (name === "status") return changeStatus(operations.status.parse(payload));
  if (name === "reassign") {
    const { from, to } = operations.reassign.parse(payload);
    if (from === to) throw new CrmError("همکار دیگری را انتخاب کنید.");
    const person = await one(
      db
        .select()
        .from(staff)
        .where(and(eq(staff.id, to), eq(staff.status, "active"))),
      "همکار فعال پیدا نشد.",
    );
    const rows = await db
      .update(followups)
      .set({ assigneeId: to, assignee: to === 1 ? OWNER_NAME : person.name })
      .where(
        and(
          eq(followups.assigneeId, from),
          eq(followups.workspaceType, "BUSINESS"),
          eq(followups.isDone, false),
          isNull(followups.deletedAt),
        ),
      )
      .returning({ id: followups.id });
    await audit("user.reassign", from);
    return { count: rows.length };
  }
  if (name === "invite") {
    const { name: displayName, email, grants: items } = operations.invite.parse(payload);
    if (isOwner(email)) throw new CrmError("این ایمیل برای مالک رزرو شده است.");
    const [existing] = await db
      .select({ name: staff.name, status: staff.status })
      .from(staff)
      .where(eq(staff.email, email))
      .limit(1);
    if (existing) {
      throw new CrmError(
        existing.status === "invited"
          ? `«${existing.name}» با این ایمیل قبلاً دعوت شده است. فرم دعوت را ببندید؛ در لیست «اعضای تیم» دیده می‌شود و از همان‌جا «ارسال مجدد» بزنید.`
          : `«${existing.name}» با این ایمیل از قبل عضو است. فرم را ببندید و در لیست «اعضای تیم» ببینید.`,
      );
    }
    const [u] = await db
      .insert(staff)
      .values({ name: displayName, email, status: "invited" })
      .returning({ id: staff.id });
    await saveGrants(u.id, items);
    await sendStaffLink(email, true);
    await audit("user.invite", u.id);
    return u;
  }
  const { userId, grants: items } = operations.access.parse(payload);
  await one(db.select({ id: staff.id }).from(staff).where(eq(staff.id, userId)), "کاربر پیدا نشد.");
  await saveGrants(userId, items);
  return { userId };
}
