import { safeExternalUrl } from "@/lib/url";
import { actor, db, demand, projectInput } from "@/db";
import { companies, invoiceDeductions, invoiceLines, invoices, paymentMilestones, payments, projects, receivedItems, sellerProfile, type InvoiceParty } from "@/db/schema";
import { and, asc, desc, eq, inArray, isNull, like } from "drizzle-orm";
import { CrmError, date, has, number, one, oneOf, text, type Input } from "@/lib/crm";
import { INVOICE_KINDS, INVOICE_STATUSES, PAYMENT_METHODS, RECEIVED_KINDS, SELLER_KINDS } from "@/lib/constants";
import { todayISO, toJalaliISO } from "@/lib/dates";
import { invoiceTotals, parseAmount } from "@/lib/money";

// Accounting: contract installments, pre-invoices/invoices, payments and balances. Used by /api/crm, /api/invoice and MCP.
// Every amount is in rials.

export { INVOICE_KINDS, INVOICE_STATUSES, PAYMENT_METHODS, RECEIVED_KINDS, SELLER_KINDS };

const DRAFT = "پیش‌نویس", ISSUED = "صادرشده", PAID = "پرداخت‌شده", VOID = "باطل";

function amount(value: unknown, label: string, { allowZero = false } = {}) {
  const n = parseAmount(value);
  if (n === null || n < 0 || (!allowZero && n === 0)) throw new CrmError(`${label} باید عددی ${allowZero ? "نامنفی" : "مثبت"} به ریال باشد.`);
  return n;
}

/* ---------- seller profile ---------- */

const SELLER_TEXT = ["name", "nationalId", "economicCode", "registrationNo", "address", "postalCode", "phone", "email", "bankName", "accountNo", "iban", "footerNote"] as const;
const emptySeller = { id: 1, name: "", personKind: "حقیقی", nationalId: "", economicCode: "", registrationNo: "", address: "", postalCode: "", phone: "", email: "", bankName: "", accountNo: "", iban: "", vatRegistered: false, footerNote: "", updatedAt: null as Date | null };

export async function getSeller() {
  const [row] = await db.select().from(sellerProfile).where(eq(sellerProfile.id, 1));
  return row ?? emptySeller;
}

export async function updateSeller(input: Input) {
  const v: Partial<typeof sellerProfile.$inferInsert> = {};
  for (const key of SELLER_TEXT) if (has(input, key)) v[key] = text(input[key]);
  if (has(input, "iban")) v.iban = text(input.iban).replace(/\s/g, "").toUpperCase();
  if (has(input, "personKind")) v.personKind = oneOf(SELLER_KINDS, input.personKind, "حقیقی");
  if (has(input, "vatRegistered")) v.vatRegistered = Boolean(input.vatRegistered);
  if (v.iban && !/^IR\d{24}$/.test(v.iban)) throw new CrmError("شمارهٔ شبا باید IR و ۲۴ رقم باشد.");
  return one(db.insert(sellerProfile).values({ id: 1, ...v }).onConflictDoUpdate({ target: sellerProfile.id, set: { ...v, updatedAt: new Date() } }).returning(), "ذخیرهٔ مشخصات صادرکننده ممکن نشد.");
}

const sellerParty = (s: Awaited<ReturnType<typeof getSeller>>): InvoiceParty => ({
  name: s.name, personKind: s.personKind, nationalId: s.nationalId, economicCode: s.economicCode, registrationNo: s.registrationNo,
  address: s.address, postalCode: s.postalCode, phone: s.phone, email: s.email, bankName: s.bankName, accountNo: s.accountNo, iban: s.iban,
  vatRegistered: s.vatRegistered ? "1" : "", footerNote: s.footerNote,
});
const buyerParty = (c: typeof companies.$inferSelect): InvoiceParty => ({
  name: c.legalName || c.name, nationalId: c.nationalId, economicCode: c.economicCode, registrationNo: c.registrationNo,
  address: c.address, postalCode: c.postalCode, phone: c.phone,
});

/* ---------- contract and installments ---------- */

/**
 * Sets a project's contract amount and its installments in one go. Installments with an `id` are updated, new ones
 * are added, and missing ones are removed (refused while an invoice still points to them). Percents must add up to 100;
 * amounts default to percent × contract, and the last installment absorbs rounding so they add up exactly.
 */
export async function setProjectContract(projectId: number, input: Input) {
  const project = await one(db.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  const contractAmount = has(input, "contractAmount") ? (text(input.contractAmount) === "" ? null : amount(input.contractAmount, "مبلغ قرارداد")) : project.contractAmount;
  const contractTitle = has(input, "contractTitle") ? text(input.contractTitle) : project.contractTitle;

  return db.transaction(async tx => {
    await demand("contracts.edit",projectId);
    const writable = actor()?projectInput:projects;
    await tx.update(writable).set({contractAmount,contractTitle}).where(eq(writable.id,projectId));
    if (!Array.isArray(input.milestones)) return getContract(projectId, tx);

    const list = (input.milestones as Input[]).map((m, i) => {
      const title = text(m.title);
      if (!title) throw new CrmError(`عنوان قسط ${i + 1} الزامی است.`);
      const percent = number(m.percent);
      if (percent < 0 || percent > 100) throw new CrmError(`درصد قسط «${title}» باید بین ۰ و ۱۰۰ باشد.`);
      return { id: number(m.id) || 0, title, percent, explicit: has(m, "amount") && text(m.amount) !== "" ? amount(m.amount, `مبلغ قسط «${title}»`) : null, m, sort: i };
    });
    const percentSum = list.reduce((s, m) => s + m.percent, 0);
    if (list.length && contractAmount && list.every(m => m.explicit === null) && Math.abs(percentSum - 100) > 0.01) throw new CrmError(`جمع درصد اقساط باید ۱۰۰ باشد (الان ${percentSum.toLocaleString("fa-IR")}).`);
    const amounts = list.map(m => m.explicit ?? (contractAmount ? Math.round(contractAmount * m.percent / 100) : 0));
    if (list.length && contractAmount && list.every(m => m.explicit === null)) amounts[amounts.length - 1] += contractAmount - amounts.reduce((s, a) => s + a, 0);
    if (amounts.some(a => a <= 0)) throw new CrmError("مبلغ هر قسط باید مثبت باشد؛ مبلغ قرارداد یا مبلغ قسط را وارد کنید.");

    const existing = await tx.select({ id: paymentMilestones.id }).from(paymentMilestones).where(eq(paymentMilestones.projectId, projectId));
    const keep = new Set(list.map(m => m.id).filter(Boolean));
    for (const m of list) if (m.id && !existing.some(e => e.id === m.id)) throw new CrmError("قسط پیدا نشد.");
    const removed = existing.map(e => e.id).filter(id => !keep.has(id));
    if (removed.length) {
      const used = await tx.select({ id: invoices.id }).from(invoices).where(and(inArray(invoices.milestoneId, removed), isNull(invoices.deletedAt)));
      if (used.length) throw new CrmError("برای قسطی که حذف می‌شود فاکتور صادر شده است؛ اول آن فاکتور را باطل یا حذف کنید.");
      await tx.delete(paymentMilestones).where(inArray(paymentMilestones.id, removed));
    }
    for (const [i, m] of list.entries()) {
      const amt = amounts[i];
      // Services share: either servicePercent, or serviceAmount (kept at full precision so the split stays exact).
      const serviceAmount = has(m.m, "serviceAmount") && text(m.m.serviceAmount) !== "" ? amount(m.m.serviceAmount, "سهم خدمات", { allowZero: true }) : null;
      const servicePercent = serviceAmount !== null ? serviceAmount / amt * 100 : number(m.m.servicePercent);
      if (servicePercent < 0 || servicePercent > 100) throw new CrmError(`سهم خدمات قسط «${m.title}» باید بین ۰ و ۱۰۰ درصد باشد.`);
      const values = { projectId, title: m.title, percent: m.percent, amount: amt, servicePercent, dueNote: text(m.m.dueNote), dueDate: date(m.m.dueDate), sort: m.sort };
      if (m.id) await tx.update(paymentMilestones).set(values).where(eq(paymentMilestones.id, m.id));
      else await tx.insert(paymentMilestones).values(values);
    }
    return getContract(projectId, tx);
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
export async function getContract(projectId: number, tx: Tx | typeof db = db) {
  const project = await one(tx.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  const milestones = await tx.select().from(paymentMilestones).where(eq(paymentMilestones.projectId, projectId)).orderBy(asc(paymentMilestones.sort), asc(paymentMilestones.id));
  const linked = milestones.length ? await tx.select({ id: invoices.id, number: invoices.number, status: invoices.status, milestoneId: invoices.milestoneId }).from(invoices).where(and(inArray(invoices.milestoneId, milestones.map(m => m.id)), isNull(invoices.deletedAt))) : [];
  return {
    projectId, projectName: project.name, contractAmount: project.contractAmount, contractTitle: project.contractTitle,
    milestones: milestones.map(m => {
      const inv = linked.filter(i => i.milestoneId === m.id && i.status !== VOID);
      return { ...m, invoices: inv, state: inv.some(i => i.status === PAID) ? "پرداخت‌شده" : inv.some(i => i.status === ISSUED) ? "صادرشده" : inv.length ? "پیش‌نویس" : "صادرنشده" };
    }),
  };
}

/* ---------- invoices ---------- */

async function nextNumber(tx: Tx, prefix: string, issueDate: string) {
  const year = toJalaliISO(issueDate).slice(0, 4);
  const base = `${prefix || "INV"}-${year}-`;
  const rows = await tx.select({ number: invoices.number }).from(invoices).where(like(invoices.number, `${base}%`));
  const max = rows.reduce((m, r) => Math.max(m, Number(r.number.slice(base.length)) || 0), 0);
  return `${base}${String(max + 1).padStart(3, "0")}`;
}

type LineInput = { description: string; quantity: number; unitPrice: number; discount: number; vat: number; sort: number };
function lineValues(raw: unknown): LineInput[] {
  if (!Array.isArray(raw) || !raw.length) throw new CrmError("فاکتور دست‌کم یک ردیف لازم دارد.");
  return (raw as Input[]).map((l, i) => {
    const description = text(l.description);
    if (!description) throw new CrmError(`شرح ردیف ${i + 1} الزامی است.`);
    const quantity = has(l, "quantity") && text(l.quantity) !== "" ? number(l.quantity) : 1;
    if (quantity <= 0) throw new CrmError(`تعداد ردیف ${i + 1} باید مثبت باشد.`);
    return { description, quantity, unitPrice: amount(l.unitPrice, `مبلغ واحد ردیف ${i + 1}`), discount: has(l, "discount") && text(l.discount) !== "" ? amount(l.discount, "تخفیف", { allowZero: true }) : 0, vat: has(l, "vat") && text(l.vat) !== "" ? amount(l.vat, "مالیات", { allowZero: true }) : 0, sort: i };
  });
}
function deductionValues(raw: unknown) {
  if (!Array.isArray(raw)) return [];
  return (raw as Input[]).filter(d => text(d.title) || text(d.amount)).map((d, i) => {
    const title = text(d.title);
    if (!title) throw new CrmError(`عنوان کسر ${i + 1} الزامی است.`);
    return { title, amount: amount(d.amount, `مبلغ «${title}»`), refundable: d.refundable !== false, sort: i };
  });
}

async function invoiceRefs(tx: Tx, input: Input) {
  const projectId = number(input.projectId) || null;
  const project = projectId ? await one(tx.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.") : null;
  const companyId = number(input.companyId) || project?.companyId || 0;
  if (!companyId) throw new CrmError("شرکت (خریدار) فاکتور را مشخص کنید.");
  const company = await one(tx.select().from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
  if (project && project.companyId !== company.id) throw new CrmError("پروژه متعلق به این شرکت نیست.");
  const milestoneId = number(input.milestoneId) || null;
  if (milestoneId) {
    const m = await one(tx.select().from(paymentMilestones).where(eq(paymentMilestones.id, milestoneId)), "قسط پیدا نشد.");
    if (projectId && m.projectId !== projectId) throw new CrmError("قسط متعلق به این پروژه نیست.");
  }
  return { company, projectId, milestoneId };
}

export async function createInvoice(input: Input) {
  const lines = lineValues(input.lines), deductions = deductionValues(input.deductions);
  const issueDate = date(input.issueDate) || todayISO();
  const id = await db.transaction(async tx => {
    const { company, projectId, milestoneId } = await invoiceRefs(tx, input);
    const [row] = await tx.insert(invoices).values({
      number: await nextNumber(tx, company.invoicePrefix, issueDate), kind: oneOf(INVOICE_KINDS, input.kind, "پیش‌فاکتور"), status: DRAFT,
      companyId: company.id, projectId, milestoneId, issueDate, validDays: has(input, "validDays") && text(input.validDays) !== "" ? Math.max(0, Math.round(number(input.validDays))) : 15,
      title: text(input.title), notes: text(input.notes),
    }).returning({ id: invoices.id });
    await tx.insert(invoiceLines).values(lines.map(l => ({ ...l, invoiceId: row.id })));
    if (deductions.length) await tx.insert(invoiceDeductions).values(deductions.map(d => ({ ...d, invoiceId: row.id })));
    return row.id;
  });
  if (oneOf(INVOICE_STATUSES, input.status, DRAFT) === ISSUED) await setInvoiceStatus(id, ISSUED);
  return getInvoice(id);
}

/** Draft pre-invoice for a contract installment: license and services lines, plus the social-security deduction on services. */
export async function createInvoiceFromMilestone(milestoneId: number, input: Input = {}) {
  const m = await one(db.select().from(paymentMilestones).where(eq(paymentMilestones.id, milestoneId)), "قسط پیدا نشد.");
  const project = await one(db.select().from(projects).where(and(eq(projects.id, m.projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.");
  if (!project.companyId) throw new CrmError("پروژه به هیچ شرکتی وصل نیست؛ اول شرکت پروژه را تعیین کنید.");
  const service = Math.round(m.amount * m.servicePercent / 100), license = m.amount - service;
  const share = `سهم ${m.title}${m.percent ? ` (${m.percent.toLocaleString("fa-IR")}٪ مبلغ قرارداد)` : ""}`;
  const lines = [
    license > 0 && { description: `بهای لایسنس دائمی سامانه‌ها، ${share}`, unitPrice: license },
    service > 0 && { description: `بهای خدمات شخصی‌سازی، استقرار، اتصال و آموزش، ${share}`, unitPrice: service },
  ].filter(Boolean) as Input[];
  if (lines.length === 1 && m.servicePercent === 0) lines[0].description = `${m.title}${m.percent ? ` (${m.percent.toLocaleString("fa-IR")}٪ مبلغ قرارداد)` : ""}${project.contractTitle ? `، ${project.contractTitle}` : ""}`;
  // Iranian contracts: the employer keeps 5% of the services share (Social Security Act, article 38) until the clearance.
  const insurance = has(input, "insurancePercent") ? number(input.insurancePercent) : 5;
  const deductions = service > 0 && insurance > 0 ? [{ title: `کسر ${insurance.toLocaleString("fa-IR")}٪ بیمهٔ مادهٔ ۳۸ از سهم خدمات (نزد کارفرما نگه داشته می‌شود)`, amount: Math.round(service * insurance / 100), refundable: true }] : [];
  const notes = text(input.notes) || [m.dueNote && `موعد پرداخت: ${m.dueNote}.`, insurance > 0 && service > 0 && "بهای لایسنس مشمول کسور مادهٔ ۳۸ نیست؛ مبلغ کسرشده پس از ارائهٔ مفاصاحساب پرداخت می‌شود."].filter(Boolean).join("\n");
  return createInvoice({
    kind: input.kind ?? "پیش‌فاکتور", companyId: project.companyId, projectId: project.id, milestoneId: m.id, issueDate: input.issueDate, validDays: input.validDays,
    title: text(input.title) || `${m.title}${project.contractTitle ? `، ${project.contractTitle}` : ""}`, notes, lines, deductions,
  });
}

/**
 * Edits a draft (any field, lines and deductions are replaced when given). Once issued, only the status changes:
 * صادرشده → پرداخت‌شده / باطل. Issuing freezes the seller and buyer details into the invoice.
 */
export async function updateInvoice(id: number, input: Input) {
  const inv = await one(db.select().from(invoices).where(and(eq(invoices.id, id), isNull(invoices.deletedAt))), "فاکتور پیدا نشد.");
  const hasRefKey = (k: "companyId" | "projectId" | "milestoneId") => has(input, k) || input[k] === null;
  const contentKeys = ["kind", "companyId", "projectId", "milestoneId", "issueDate", "validDays", "title", "notes", "lines", "deductions"].filter(k => has(input, k) || ((k === "projectId" || k === "milestoneId") && input[k] === null));
  if (contentKeys.length) {
    if (inv.status !== DRAFT) throw new CrmError("فاکتور صادرشده قابل ویرایش نیست؛ فقط وضعیتش تغییر می‌کند. برای اصلاح، آن را باطل کنید و فاکتور تازه بسازید.");
    await db.transaction(async tx => {
      const v: Partial<typeof invoices.$inferInsert> = { updatedAt: new Date() };
      if (hasRefKey("companyId") || hasRefKey("projectId") || hasRefKey("milestoneId")) {
        const refs = await invoiceRefs(tx, {
          companyId: has(input, "companyId") ? input.companyId : inv.companyId,
          projectId: hasRefKey("projectId") ? input.projectId : inv.projectId,
          milestoneId: hasRefKey("milestoneId") ? input.milestoneId : inv.milestoneId,
        });
        Object.assign(v, { companyId: refs.company.id, projectId: refs.projectId, milestoneId: refs.milestoneId });
      }
      if (has(input, "kind")) v.kind = oneOf(INVOICE_KINDS, input.kind, "پیش‌فاکتور");
      if (has(input, "issueDate")) v.issueDate = date(input.issueDate) || inv.issueDate;
      if (has(input, "validDays")) v.validDays = Math.max(0, Math.round(number(input.validDays)));
      if (has(input, "title")) v.title = text(input.title);
      if (has(input, "notes")) v.notes = text(input.notes);
      await tx.update(invoices).set(v).where(eq(invoices.id, id));
      if (has(input, "lines")) {
        const lines = lineValues(input.lines);
        await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, id));
        await tx.insert(invoiceLines).values(lines.map(l => ({ ...l, invoiceId: id })));
      }
      if (has(input, "deductions")) {
        const deductions = deductionValues(input.deductions);
        await tx.delete(invoiceDeductions).where(eq(invoiceDeductions.invoiceId, id));
        if (deductions.length) await tx.insert(invoiceDeductions).values(deductions.map(d => ({ ...d, invoiceId: id })));
      }
    });
  }
  if (has(input, "status") && text(input.status) !== inv.status) await setInvoiceStatus(id, text(input.status));
  return getInvoice(id);
}

export async function setInvoiceStatus(id: number, status: string) {
  const inv = await one(db.select().from(invoices).where(and(eq(invoices.id, id), isNull(invoices.deletedAt))), "فاکتور پیدا نشد.");
  const next = oneOf(INVOICE_STATUSES, status, inv.status as typeof INVOICE_STATUSES[number]);
  if (next === inv.status) return inv;
  const allowed: Record<string, string[]> = { [DRAFT]: [ISSUED, VOID], [ISSUED]: [PAID, VOID], [PAID]: [ISSUED, VOID], [VOID]: [] };
  if (!allowed[inv.status]?.includes(next)) throw new CrmError(`تغییر وضعیت از «${inv.status}» به «${next}» ممکن نیست.`);
  const v: Partial<typeof invoices.$inferInsert> = { status: next, updatedAt: new Date() };
  if (inv.status === DRAFT && next === ISSUED) {
    const seller = await getSeller();
    if (!seller.name) throw new CrmError("پیش از صدور، مشخصات صادرکننده را در «حساب‌ها ← مشخصات صادرکننده» کامل کنید.");
    const company = await one(db.select().from(companies).where(eq(companies.id, inv.companyId)), "شرکت پیدا نشد.");
    v.sellerSnapshot = sellerParty(seller);
    v.buyerSnapshot = buyerParty(company);
  }
  return one(db.update(invoices).set(v).where(eq(invoices.id, id)).returning(), "فاکتور پیدا نشد.");
}

type InvoiceRow = typeof invoices.$inferSelect;
async function withDetails(rows: InvoiceRow[]) {
  if (!rows.length) return [];
  const ids = rows.map(r => r.id);
  const [lines, deductions, paid, companyRows, projectRows] = await Promise.all([
    db.select().from(invoiceLines).where(inArray(invoiceLines.invoiceId, ids)).orderBy(asc(invoiceLines.sort), asc(invoiceLines.id)),
    db.select().from(invoiceDeductions).where(inArray(invoiceDeductions.invoiceId, ids)).orderBy(asc(invoiceDeductions.sort), asc(invoiceDeductions.id)),
    db.select({ invoiceId: payments.invoiceId, amount: payments.amount }).from(payments).where(and(inArray(payments.invoiceId, ids), isNull(payments.deletedAt))),
    db.select({ id: companies.id, name: companies.name }).from(companies).where(inArray(companies.id, [...new Set(rows.map(r => r.companyId))])),
    db.select({ id: projects.id, name: projects.name }).from(projects).where(inArray(projects.id, [...new Set(rows.map(r => r.projectId).filter((x): x is number => !!x))].concat(0))),
  ]);
  // Group once (Maps) instead of filter()/find() per invoice, which was O(invoices × rows).
  const groupBy = <T, K>(xs: T[], key: (x: T) => K) => { const m = new Map<K, T[]>(); for (const x of xs) { const k = key(x); const a = m.get(k); if (a) a.push(x); else m.set(k, [x]); } return m; };
  const linesBy = groupBy(lines, x => x.invoiceId), dedBy = groupBy(deductions, x => x.invoiceId);
  const paidBy = new Map<number | null, number>();
  for (const p of paid) paidBy.set(p.invoiceId, (paidBy.get(p.invoiceId) ?? 0) + p.amount);
  const companyName = new Map(companyRows.map(c => [c.id, c.name])), projectName = new Map(projectRows.map(p => [p.id, p.name]));
  return rows.map(r => {
    const l = linesBy.get(r.id) ?? [], d = dedBy.get(r.id) ?? [];
    return { ...r, companyName: companyName.get(r.companyId) ?? "", projectName: (r.projectId != null ? projectName.get(r.projectId) : undefined) ?? "", lines: l, deductions: d, totals: invoiceTotals(l, d, paidBy.get(r.id) ?? 0) };
  });
}
export type InvoiceDetail = Awaited<ReturnType<typeof withDetails>>[number];

export async function listInvoices(filter: { companyId?: number; projectId?: number; status?: string; kind?: string } = {}) {
  const c = [isNull(invoices.deletedAt)];
  if (filter.companyId) c.push(eq(invoices.companyId, filter.companyId));
  if (filter.projectId) c.push(eq(invoices.projectId, filter.projectId));
  if (filter.status) c.push(eq(invoices.status, filter.status));
  if (filter.kind) c.push(eq(invoices.kind, filter.kind));
  return withDetails(await db.select().from(invoices).where(and(...c)).orderBy(desc(invoices.issueDate), desc(invoices.id)));
}

export async function getInvoice(id: number) {
  const [inv] = await withDetails([await one(db.select().from(invoices).where(and(eq(invoices.id, id), isNull(invoices.deletedAt))), "فاکتور پیدا نشد.")]);
  // Drafts show the live details; issued invoices keep what was frozen when they were issued.
  const seller = inv.sellerSnapshot ?? sellerParty(await getSeller());
  const buyer = inv.buyerSnapshot ?? buyerParty(await one(db.select().from(companies).where(eq(companies.id, inv.companyId)), "شرکت پیدا نشد."));
  const invoicePayments = await db.select().from(payments).where(and(eq(payments.invoiceId, id), isNull(payments.deletedAt))).orderBy(asc(payments.paidOn));
  return { ...inv, seller, buyer, payments: invoicePayments, pdfPath: `/api/invoice/${id}?pdf=1` };
}

/* ---------- payments ---------- */

async function paymentValues(input: Input, partial: boolean, existing?: typeof payments.$inferSelect) {
  const v: Partial<typeof payments.$inferInsert> = {};
  const invoiceMentioned = has(input, "invoiceId") || input.invoiceId === null;
  const projectMentioned = has(input, "projectId") || input.projectId === null;
  const companyMentioned = has(input, "companyId");
  if (!partial || invoiceMentioned || projectMentioned || companyMentioned) {
    const rawInvoiceId = invoiceMentioned ? input.invoiceId : existing?.invoiceId;
    const invoiceId = number(rawInvoiceId) || null;
    const inv = invoiceId ? await one(db.select().from(invoices).where(and(eq(invoices.id, invoiceId), isNull(invoices.deletedAt))), "فاکتور پیدا نشد.") : null;
    const projectId = projectMentioned ? (number(input.projectId) || null) : (invoiceMentioned ? (inv?.projectId ?? null) : (existing?.projectId ?? inv?.projectId ?? null));
    const project = projectId ? await one(db.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.") : null;
    const companyId = companyMentioned ? (number(input.companyId) || 0) : (inv?.companyId || project?.companyId || existing?.companyId || 0);
    if (!companyId) throw new CrmError("شرکت پرداخت‌کننده را مشخص کنید.");
    await one(db.select({ id: companies.id }).from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
    if (project && project.companyId !== companyId) throw new CrmError("پروژه متعلق به این شرکت نیست.");
    if (inv && inv.companyId !== companyId) throw new CrmError("فاکتور متعلق به این شرکت نیست.");
    if (inv?.status === VOID) throw new CrmError("برای فاکتور باطل‌شده نمی‌توان پرداخت ثبت کرد.");
    Object.assign(v, { companyId, projectId, invoiceId });
  }
  if (!partial || has(input, "amount")) v.amount = amount(input.amount, "مبلغ پرداخت");
  if (!partial || has(input, "paidOn")) v.paidOn = date(input.paidOn) || todayISO();
  if (!partial || has(input, "method")) v.method = oneOf(PAYMENT_METHODS, input.method, "واریز");
  for (const key of ["reference", "note"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  return v;
}

/** When the payments of an issued invoice cover its payable amount it becomes پرداخت‌شده (and back, if a payment is removed or lowered). */
async function syncPaidStatus(invoiceId: number | null | undefined) {
  if (!invoiceId) return;
  const [inv] = await withDetails(await db.select().from(invoices).where(eq(invoices.id, invoiceId)));
  if (!inv) return;
  if (inv.status === ISSUED && inv.totals.paid >= inv.totals.payable) await setInvoiceStatus(invoiceId, PAID);
  else if (inv.status === PAID && inv.totals.paid < inv.totals.payable && inv.totals.paid > 0) await setInvoiceStatus(invoiceId, ISSUED);
}

export async function recordPayment(input: Input) {
  const row = await one(db.insert(payments).values(await paymentValues(input, false) as typeof payments.$inferInsert).returning(), "ثبت پرداخت ممکن نشد.");
  await syncPaidStatus(row.invoiceId);
  return row;
}
export async function updatePayment(id: number, input: Input) {
  const before = await one(db.select().from(payments).where(and(eq(payments.id, id), isNull(payments.deletedAt))), "پرداخت پیدا نشد.");
  const values = await paymentValues(input, true, before);
  if (!Object.keys(values).length) return before;
  const row = await one(db.update(payments).set(values).where(and(eq(payments.id, id), isNull(payments.deletedAt))).returning(), "پرداخت پیدا نشد.");
  await syncPaidStatus(before.invoiceId);
  if (row.invoiceId !== before.invoiceId) await syncPaidStatus(row.invoiceId);
  return row;
}
export async function afterPaymentDeleted(invoiceId: number | null) { await syncPaidStatus(invoiceId); }

export async function listPayments(filter: { companyId?: number; projectId?: number; invoiceId?: number } = {}) {
  const c = [isNull(payments.deletedAt)];
  if (filter.companyId) c.push(eq(payments.companyId, filter.companyId));
  if (filter.projectId) c.push(eq(payments.projectId, filter.projectId));
  if (filter.invoiceId) c.push(eq(payments.invoiceId, filter.invoiceId));
  const rows = await db.select({ payment: payments, companyName: companies.name, invoiceNumber: invoices.number })
    .from(payments).innerJoin(companies, eq(payments.companyId, companies.id)).leftJoin(invoices, eq(payments.invoiceId, invoices.id))
    .where(and(...c)).orderBy(desc(payments.paidOn), desc(payments.id));
  return rows.map(r => ({ ...r.payment, companyName: r.companyName, invoiceNumber: r.invoiceNumber ?? "" }));
}

/* ---------- received goods & services (barter) ---------- */

async function receivedValues(input: Input, partial: boolean, existing?: typeof receivedItems.$inferSelect) {
  const v: Partial<typeof receivedItems.$inferInsert> = {};
  const projectMentioned = has(input, "projectId") || input.projectId === null;
  const companyMentioned = has(input, "companyId");
  if (!partial || companyMentioned || projectMentioned) {
    const projectId = projectMentioned ? (number(input.projectId) || null) : (existing?.projectId ?? null);
    const project = projectId ? await one(db.select().from(projects).where(and(eq(projects.id, projectId), isNull(projects.deletedAt))), "پروژه پیدا نشد.") : null;
    const companyId = companyMentioned ? (number(input.companyId) || 0) : (project?.companyId || existing?.companyId || 0);
    if (!companyId) throw new CrmError("شرکت طرف تهاتر را مشخص کنید.");
    await one(db.select().from(companies).where(and(eq(companies.id, companyId), isNull(companies.deletedAt))), "شرکت پیدا نشد.");
    if (project && project.companyId !== companyId) throw new CrmError("پروژه متعلق به این شرکت نیست.");
    Object.assign(v, { companyId, projectId });
  }
  if (!partial || has(input, "title")) { v.title = text(input.title); if (!v.title) throw new CrmError("عنوان کالا یا خدمت الزامی است."); }
  if (!partial || has(input, "kind")) v.kind = oneOf(RECEIVED_KINDS, input.kind, "کالا");
  if (!partial || has(input, "quantity")) { const q = number(input.quantity ?? 1); if (!Number.isInteger(q) || q < 1) throw new CrmError("تعداد باید عدد صحیح مثبت باشد."); v.quantity = q; }
  if (!partial || has(input, "unitPrice")) v.unitPrice = amount(input.unitPrice, "قیمت واحد");
  if (!partial || has(input, "receivedOn")) v.receivedOn = date(input.receivedOn) || todayISO();
  for (const key of ["url", "note"] as const) if (!partial || has(input, key)) v[key] = text(input[key]);
  if (v.url && !safeExternalUrl(v.url)) throw new CrmError("لینک محصول باید یک آدرس http یا https معتبر باشد.");
  return v;
}
export async function addReceivedItem(input: Input) {
  return one(db.insert(receivedItems).values(await receivedValues(input, false) as typeof receivedItems.$inferInsert).returning(), "ثبت ممکن نشد.");
}
type Receipt = typeof receivedItems.$inferSelect;
function receiptTotals(item: Receipt) {
  const status = item.statusHistory.at(-1)?.status ?? "received";
  const originalTotal = item.quantity * item.unitPrice;
  return { ...item, status, originalTotal, total: status === "received" ? originalTotal : 0 };
}

// Compare financial fields and history to avoid overwriting a concurrent edit or transition.
function unchangedReceipt(item: Receipt) {
  return and(eq(receivedItems.id, item.id), isNull(receivedItems.deletedAt),
    eq(receivedItems.statusHistory, item.statusHistory), eq(receivedItems.quantity, item.quantity),
    eq(receivedItems.unitPrice, item.unitPrice), eq(receivedItems.receivedOn, item.receivedOn));
}

export async function changeReceivedStatus(id: number, input: Input) {
  const { status } = input;
  if (status !== "received" && status !== "returned" && status !== "void") throw new CrmError("وضعیت نامعتبر است.");
  const reason = text(input.reason);
  if (!reason || reason.length > 500) throw new CrmError("دلیل تغییر را در حداکثر ۵۰۰ حرف بنویسید.");
  const item = await one(db.select().from(receivedItems).where(and(eq(receivedItems.id, id), isNull(receivedItems.deletedAt))), "مورد پیدا نشد.");
  const last = item.statusHistory.at(-1);
  if ((receiptTotals(item).status === "received") === (status === "received"))
    throw new CrmError("این تغییر وضعیت مجاز نیست. وضعیت فعلی را بررسی کنید.");
  const changedOn = date(input.changedOn) || todayISO();
  if (changedOn < (last?.changedOn ?? item.receivedOn) || changedOn > todayISO())
    throw new CrmError("تاریخ باید از زمان آخرین تغییر یا دریافت تا امروز باشد.");
  const event = { status, reason, changedOn, actorId: actor()?.id ?? null,
    recordedAt: new Date().toISOString(), originalTotal: receiptTotals(item).originalTotal } as const;
  const updated = await one(db.update(receivedItems).set({ statusHistory: [...item.statusHistory, event] })
    .where(unchangedReceipt(item)).returning(), "ردیف تغییر کرده است. دوباره بررسی کنید.");
  return receiptTotals(updated);
}

export async function updateReceivedItem(id: number, input: Input) {
  const before = await one(db.select().from(receivedItems).where(and(eq(receivedItems.id, id), isNull(receivedItems.deletedAt))), "مورد پیدا نشد.");
  if (receiptTotals(before).status !== "received") throw new CrmError("برای ویرایش ابتدا دریافتی را بازگردانید.");
  const values = await receivedValues(input, true, before);
  if (values.receivedOn && values.receivedOn > (before.statusHistory[0]?.changedOn ?? values.receivedOn))
    throw new CrmError("تاریخ دریافت بعد از اولین تغییر وضعیت است.");
  if (!Object.keys(values).length) return before;
  return one(db.update(receivedItems).set(values).where(unchangedReceipt(before)).returning(), "مورد پیدا نشد.");
}
export async function listReceivedItems(filter: { companyId?: number; projectId?: number } = {}) {
  const c = [isNull(receivedItems.deletedAt)];
  if (filter.companyId) c.push(eq(receivedItems.companyId, filter.companyId));
  if (filter.projectId) c.push(eq(receivedItems.projectId, filter.projectId));
  const rows = await db.select({ item: receivedItems, companyName: companies.name, projectName: projects.name }).from(receivedItems)
    .innerJoin(companies, eq(receivedItems.companyId, companies.id)).leftJoin(projects, eq(receivedItems.projectId, projects.id))
    .where(and(...c))
    .orderBy(desc(receivedItems.receivedOn), desc(receivedItems.id));
  return rows.map(r => ({ ...receiptTotals(r.item), companyName: r.companyName, projectName: r.projectName ?? "" }));
}

/* ---------- balances ---------- */

/**
 * Per company and project: contract amount, what was invoiced (issued or paid, not drafts or void), what the client
 * keeps back (refundable deductions), what was received, what is due now on issued invoices, and what is left on the contract.
 */
export async function balances(companyId?: number, preloaded: { invoices?: InvoiceDetail[]; payments?: typeof payments.$inferSelect[]; receivedItems?: Awaited<ReturnType<typeof listReceivedItems>> } = {}) {
  // `preloaded` lets getAccountingData reuse the lists it already fetched (they used to be queried twice per dashboard load).
  const [companyRows, projectRows, invoiceRows, paymentRows, receivedRows] = await Promise.all([
    db.select().from(companies).where(and(isNull(companies.deletedAt), companyId ? eq(companies.id, companyId) : undefined)).orderBy(asc(companies.name)),
    db.select().from(projects).where(and(isNull(projects.deletedAt), companyId ? eq(projects.companyId, companyId) : undefined)),
    preloaded.invoices ?? listInvoices({ companyId }),
    preloaded.payments ?? db.select().from(payments).where(and(isNull(payments.deletedAt), companyId ? eq(payments.companyId, companyId) : undefined)),
    preloaded.receivedItems ?? listReceivedItems({ companyId }),
  ]);
  const live = invoiceRows.filter(i => i.status === ISSUED || i.status === PAID);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const row = (projectId: number | null, contractAmount: number | null, invs: typeof live, pays: typeof paymentRows) => {
    const invoiced = sum(invs.map(i => i.totals.total)), payable = sum(invs.map(i => i.totals.payable)), held = sum(invs.map(i => i.totals.held));
    const received = sum(pays.map(p => p.amount));
    const receivedOnInvoices = sum(pays.filter(p => p.invoiceId && invs.some(i => i.id === p.invoiceId)).map(p => p.amount));
    return { projectId, contractAmount, invoiced, payable, held, received, dueNow: Math.max(0, payable - receivedOnInvoices), leftOnContract: contractAmount === null ? null : Math.max(0, contractAmount - received) };
  };
  return companyRows.map(c => {
    const cp = projectRows.filter(p => p.companyId === c.id);
    const ci = live.filter(i => i.companyId === c.id), cpay = paymentRows.filter(p => p.companyId === c.id);
    const projectsOut = cp.filter(p => p.contractAmount !== null || ci.some(i => i.projectId === p.id) || cpay.some(x => x.projectId === p.id))
      .map(p => ({ name: p.name, ...row(p.id, p.contractAmount, ci.filter(i => i.projectId === p.id), cpay.filter(x => x.projectId === p.id)) }));
    const total = row(null, cp.some(p => p.contractAmount !== null) ? sum(cp.map(p => p.contractAmount ?? 0)) : null, ci, cpay);
    const receivedInKind = sum(receivedRows.filter(r => r.companyId === c.id).map(r => r.total));
    return { companyId: c.id, companyName: c.name, ...total, receivedInKind, projects: projectsOut, drafts: invoiceRows.filter(i => i.companyId === c.id && i.status === DRAFT).length };
  }).filter(b => b.contractAmount !== null || b.invoiced || b.received || receivedRows.some(r => r.companyId === b.companyId) || b.drafts);
}

/* ---------- everything for the web app ---------- */

export async function getAccountingData() {
  const [seller, milestones, invoiceRows, paymentRows, receivedRows] = await Promise.all([
    getSeller(),
    db.select({ m: paymentMilestones }).from(paymentMilestones).innerJoin(projects, eq(paymentMilestones.projectId, projects.id)).where(isNull(projects.deletedAt)).then(r => r.map(x => x.m)).then(r => r.sort((a, b) => a.projectId - b.projectId || a.sort - b.sort || a.id - b.id)),
    listInvoices(),
    listPayments(),
    listReceivedItems(),
  ]);
  // Reuse the rows above: balances() would otherwise re-run listInvoices (5 queries), payments and received items.
  const balanceRows = await balances(undefined, { invoices: invoiceRows, payments: paymentRows, receivedItems: receivedRows });
  return { seller, milestones, invoices: invoiceRows, payments: paymentRows, receivedItems: receivedRows, balances: balanceRows };
}
