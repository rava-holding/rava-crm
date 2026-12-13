import { and, eq, isNull, lte, gte, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { actor as staffActor, db } from "@/db";
import { activities, auditLog, companies, contacts, files, followups, invoices, payments, projects, receivedItems, reportApprovals, reportEmails, timeEntries, workspaceNotes } from "@/db/schema";
import { CrmError } from "@/lib/crm";
import { dateToISO, jalaliMonth, monthLabel, toJalaliISO } from "@/lib/dates";
import { afterPaymentDeleted } from "@/lib/accounting";

// Soft delete (deletedAt) with the safety rules shared by the MCP delete tools and the web app.
// Parents can only be deleted when they have no live children (no automatic cascade).

export const SOFT_KINDS = ["timeEntry", "company", "project", "contact", "activity", "followup", "file", "invoice", "payment", "receivedItem", "workspaceNote"] as const;
export type SoftKind = typeof SOFT_KINDS[number];
/** "owner-mcp" = MCP tools (strictest); "owner-web" = the signed-in owner in the web app. */
export type Actor = "owner-mcp" | "owner-web";

const LABEL: Record<SoftKind, string> = { timeEntry: "ثبت ساعت", company: "شرکت", project: "پروژه", contact: "مخاطب", activity: "فعالیت", followup: "پیگیری", file: "فایل", invoice: "فاکتور", payment: "پرداخت", receivedItem: "کالا/خدمت دریافتی", workspaceNote: "یادداشت فضای کاری" };
const jalali = (d: string | Date | null | undefined) => (d ? toJalaliISO(typeof d === "string" ? d : dateToISO(d)) : "");

export type Plan = { kind: SoftKind; id: number; summary: Record<string, unknown>; snapshot: Record<string, unknown>; afterPaymentInvoiceId?: number | null };

const count = async (table: PgTable, where: SQL | undefined) =>
  (await db.select({ n: sql<number>`count(*)::int` }).from(table).where(where))[0].n;

function blockers(what: string, parts: [string, number][]) {
  const found = parts.filter(([, n]) => n > 0).map(([label, n]) => `${n.toLocaleString("fa-IR")} ${label}`);
  if (found.length) throw new CrmError(`${what} قابل حذف نیست چون هنوز ${found.join("، ")} دارد. اول آن‌ها را حذف کنید (حذف زنجیره‌ای خودکار وجود ندارد).`);
}

async function projectInfo(projectId: number | null) {
  if (!projectId) return { project: "", company: "" };
  const [row] = await db.select({ project: projects.name, company: companies.name }).from(projects).leftJoin(companies, eq(projects.companyId, companies.id)).where(eq(projects.id, projectId));
  return { project: row?.project ?? "", company: row?.company ?? "" };
}
async function companyName(companyId: number | null) {
  if (!companyId) return "";
  const [row] = await db.select({ name: companies.name }).from(companies).where(eq(companies.id, companyId));
  return row?.name ?? "";
}

/** Reads the record and checks every rule; throws CrmError with a clear reason when it must not be deleted. */
export async function planDelete(kind: SoftKind, id: number, actor: Actor): Promise<Plan> {
  const notFound = new CrmError(`${LABEL[kind]} با این شناسه پیدا نشد (یا قبلاً حذف شده).`);
  switch (kind) {
    case "timeEntry": {
      const [e] = await db.select().from(timeEntries).where(and(eq(timeEntries.id, id), isNull(timeEntries.deletedAt)));
      if (!e) throw notFound;
      const info = await projectInfo(e.projectId);
      const [proj] = await db.select({ companyId: projects.companyId }).from(projects).where(eq(projects.id, e.projectId));
      const companyId = proj?.companyId;
      if (companyId) {
        const month = jalaliMonth(e.workDate);
        const [approved] = await db.select({ id: reportApprovals.id }).from(reportApprovals).where(and(eq(reportApprovals.companyId, companyId), eq(reportApprovals.month, month))).limit(1);
        if (approved) throw new CrmError(`این ثبت ساعت مربوط به ${monthLabel(month)} است که کارفرما آن را تایید کرده؛ حذفش ممکن نیست.`);
        const [sent] = await db.select({ id: reportEmails.id }).from(reportEmails).where(and(eq(reportEmails.companyId, companyId), lte(reportEmails.weekStart, e.workDate), gte(reportEmails.weekEnd, e.workDate))).limit(1);
        if (sent) throw new CrmError("گزارشِ بازهٔ شامل این تاریخ برای کارفرما ایمیل شده؛ حذف این ثبت ساعت ممکن نیست.");
      }
      if (staffActor() && (await db.execute(sql`select crm_scope.time_locked(${id},${jalaliMonth(e.workDate)}) as locked`)).rows[0].locked) {
        throw new CrmError("حذف رکورد کارکرد مربوط به گزارش ارسال‌شده یا تاییدشده امکان‌پذیر نیست.");
      }
      return { kind, id, snapshot: e, summary: { id, type: LABEL[kind], title: e.description || "(بدون شرح)", person: e.person, hours: e.minutes / 60, tags: e.tags, workDate: e.workDate, workDateJalali: jalali(e.workDate), ...info } };
    }
    case "activity": {
      const [a] = await db.select().from(activities).where(and(eq(activities.id, id), isNull(activities.deletedAt)));
      if (!a) throw notFound;
      return { kind, id, snapshot: a, summary: { id, type: LABEL[kind], kind: a.kind, title: a.title, contentPreview: a.content.slice(0, 200), createdAtJalali: jalali(a.createdAt), ...(await projectInfo(a.projectId)) } };
    }
    case "workspaceNote": {
      const [n] = await db.select().from(workspaceNotes).where(and(eq(workspaceNotes.id, id), isNull(workspaceNotes.deletedAt)));
      if (!n) throw notFound;
      const info = await projectInfo(n.projectId);
      return { kind, id, snapshot: n, summary: { id, type: LABEL[kind], title: n.title, category: n.category, workspaceType: n.workspaceType, bodyPreview: n.body.slice(0, 200), pinned: n.pinned, updatedAtJalali: jalali(n.updatedAt), ...info, company: n.companyId ? await companyName(n.companyId) : info.company } };
    }
    case "followup": {
      const [f] = await db.select().from(followups).where(and(eq(followups.id, id), isNull(followups.deletedAt)));
      if (!f) throw notFound;
      blockers(`تسک «${f.title}»`, [["زیرتسک", await count(followups, and(eq(followups.parentId, id), isNull(followups.deletedAt)))]]);
      return { kind, id, snapshot: f, summary: { id, type: LABEL[kind], title: f.title, workspaceType: f.workspaceType, isDone: f.isDone, dueDate: f.dueDate, dueDateJalali: jalali(f.dueDate), sharedWithClient: f.sharedWithClient, ...(await projectInfo(f.projectId)) } };
    }
    case "contact": {
      const [c] = await db.select().from(contacts).where(and(eq(contacts.id, id), isNull(contacts.deletedAt)));
      if (!c) throw notFound;
      const info = await projectInfo(c.projectId);
      return { kind, id, snapshot: c, summary: { id, type: LABEL[kind], title: c.name, role: c.role, phone: c.phone, email: c.email, createdAtJalali: jalali(c.createdAt), project: info.project, company: c.company || info.company } };
    }
    case "file": {
      const [f] = await db.select({ id: files.id, projectId: files.projectId, name: files.name, mime: files.mime, category: files.category, createdAt: files.createdAt }).from(files).where(and(eq(files.id, id), isNull(files.deletedAt)));
      if (!f) throw notFound;
      return { kind, id, snapshot: f, summary: { id, type: LABEL[kind], title: f.name, category: f.category, createdAtJalali: jalali(f.createdAt), ...(await projectInfo(f.projectId)) } };
    }
    case "receivedItem": {
      const [r] = await db.select().from(receivedItems).where(and(eq(receivedItems.id, id), isNull(receivedItems.deletedAt)));
      if (!r) throw notFound;
      return { kind, id, snapshot: r, summary: { id, type: LABEL[kind], title: r.title, quantity: r.quantity, unitPriceRials: r.unitPrice, receivedOn: r.receivedOn, receivedOnJalali: jalali(r.receivedOn), company: await companyName(r.companyId), project: (await projectInfo(r.projectId)).project } };
    }
    case "payment": {
      const [p] = await db.select().from(payments).where(and(eq(payments.id, id), isNull(payments.deletedAt)));
      if (!p) throw notFound;
      if (actor === "owner-mcp") throw new CrmError("پرداخت‌های ثبت‌شده از طریق MCP حذف نمی‌شوند. برای اصلاح مبلغ یا تاریخ از update_payment استفاده کنید، یا حذف را از خود وب‌اپ انجام دهید.");
      return { kind, id, snapshot: p, afterPaymentInvoiceId: p.invoiceId, summary: { id, type: LABEL[kind], amountRials: p.amount, paidOn: p.paidOn, paidOnJalali: jalali(p.paidOn), method: p.method, company: await companyName(p.companyId), project: (await projectInfo(p.projectId)).project } };
    }
    case "invoice": {
      const [i] = await db.select().from(invoices).where(and(eq(invoices.id, id), isNull(invoices.deletedAt)));
      if (!i) throw notFound;
      if (i.status !== "پیش‌نویس") throw new CrmError(`فاکتور ${i.number} در وضعیت «${i.status}» است؛ فقط پیش‌نویس حذف می‌شود. فاکتور صادرشده را با update_invoice باطل کنید.`);
      blockers(`فاکتور ${i.number}`, [["پرداخت ثبت‌شده", await count(payments, and(eq(payments.invoiceId, id), isNull(payments.deletedAt)))]]);
      return { kind, id, snapshot: i, summary: { id, type: LABEL[kind], number: i.number, title: i.title, status: i.status, issueDate: i.issueDate, issueDateJalali: jalali(i.issueDate), company: await companyName(i.companyId), project: (await projectInfo(i.projectId)).project } };
    }
    case "project": {
      const [p] = await db.select().from(projects).where(and(eq(projects.id, id), isNull(projects.deletedAt)));
      if (!p) throw notFound;
      blockers(`پروژه «${p.name}»`, [
        ["فعالیت", await count(activities, and(eq(activities.projectId, id), isNull(activities.deletedAt)))],
        ["پیگیری", await count(followups, and(eq(followups.projectId, id), isNull(followups.deletedAt)))],
        ["ثبت ساعت", await count(timeEntries, and(eq(timeEntries.projectId, id), isNull(timeEntries.deletedAt)))],
        ["فاکتور", await count(invoices, and(eq(invoices.projectId, id), isNull(invoices.deletedAt)))],
        ["فایل", await count(files, and(eq(files.projectId, id), isNull(files.deletedAt)))],
        ["مخاطب", await count(contacts, and(eq(contacts.projectId, id), isNull(contacts.deletedAt)))],
        ["پرداخت", await count(payments, and(eq(payments.projectId, id), isNull(payments.deletedAt)))],
        ["کالای دریافتی", await count(receivedItems, and(eq(receivedItems.projectId, id), isNull(receivedItems.deletedAt)))],
        ["یادداشت فضای کاری", await count(workspaceNotes, and(eq(workspaceNotes.projectId, id), isNull(workspaceNotes.deletedAt)))],
      ]);
      return { kind, id, snapshot: p, summary: { id, type: LABEL[kind], title: p.name, status: p.status, createdAtJalali: jalali(p.createdAt), project: p.name, company: await companyName(p.companyId) } };
    }
    case "company": {
      const [c] = await db.select().from(companies).where(and(eq(companies.id, id), isNull(companies.deletedAt)));
      if (!c) throw notFound;
      blockers(`شرکت «${c.name}»`, [
        ["پروژه", await count(projects, and(eq(projects.companyId, id), isNull(projects.deletedAt)))],
        ["مخاطب", await count(contacts, and(eq(contacts.companyId, id), isNull(contacts.deletedAt)))],
        ["فاکتور", await count(invoices, and(eq(invoices.companyId, id), isNull(invoices.deletedAt)))],
        ["پرداخت", await count(payments, and(eq(payments.companyId, id), isNull(payments.deletedAt)))],
        ["کالای دریافتی", await count(receivedItems, and(eq(receivedItems.companyId, id), isNull(receivedItems.deletedAt)))],
        ["پیگیری مستقیم", await count(followups, and(eq(followups.companyId, id), isNull(followups.projectId), isNull(followups.deletedAt)))],
        ["یادداشت فضای کاری", await count(workspaceNotes, and(eq(workspaceNotes.companyId, id), isNull(workspaceNotes.deletedAt)))],
      ]);
      return { kind, id, snapshot: c, summary: { id, type: LABEL[kind], title: c.name, createdAtJalali: jalali(c.createdAt), company: c.name } };
    }
  }
}

const TABLES = { timeEntry: timeEntries, company: companies, project: projects, contact: contacts, activity: activities, followup: followups, file: files, invoice: invoices, payment: payments, receivedItem: receivedItems, workspaceNote: workspaceNotes } as const;

/** Soft-deletes the planned record and writes the audit row in one transaction. Returns the deletion time. */
export async function executeDelete(plan: Plan, actor: Actor) {
  const table = TABLES[plan.kind];
  const deletedAt = new Date();
  await db.transaction(async tx => {
    const done = await tx.update(table).set({ deletedAt }).where(and(eq(table.id, plan.id), isNull(table.deletedAt))).returning({ id: table.id });
    if (!done.length) throw new CrmError("این رکورد همین حالا حذف شده است.");
    await tx.insert(auditLog).values({ actor, action: "delete", entity: plan.kind, entityId: plan.id, snapshot: { ...plan.snapshot, summary: plan.summary } });
  });
  if (plan.kind === "payment") await afterPaymentDeleted(plan.afterPaymentInvoiceId ?? null);
  return deletedAt;
}

export async function deleteNow(kind: SoftKind, id: number, actor: Actor) {
  const plan = await planDelete(kind, id, actor);
  return { plan, deletedAt: await executeDelete(plan, actor) };
}
