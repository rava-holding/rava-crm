"use client";

import { useEffect, useId, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { ArrowLeft, ArrowRight, Ban, CheckCircle2, Download, ExternalLink, FileText, Plus, Send, Trash2, TriangleAlert, Wallet, X } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { MoneyInput } from "@/components/MoneyInput";
import { receiptLabels, crmAction, STATUS_CHIP, type Invoice, type InvoiceDeduction, type InvoiceLine, type Milestone, type Payment, type ReceivedItem, type Ref, type Seller } from "@/components/accounting-types";
import { INVOICE_KINDS, PAYMENT_METHODS, RECEIVED_KINDS, SELLER_KINDS } from "@/lib/constants";
import { digits, formatDate, todayISO } from "@/lib/dates";
import { formatRial, formatToman, invoiceTotals } from "@/lib/money";

const opts = (list: readonly string[]) => list.map(v => ({ value: v, label: v }));
type Saved = (message: string) => void;

function Shell({ eyebrow, title, wide, className = "", onClose, children }: { eyebrow: string; title: string; wide?: boolean; className?: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className={`modal-card${wide ? " modal-wide" : ""} ${className}`} role="dialog" aria-modal="true" aria-labelledby={titleId}>
    <div className="modal-top"><div><div className="eyebrow">{eyebrow}</div><h2 id={titleId}>{title}</h2></div><button type="button" className="icon-button" aria-label="بستن پنجره" onClick={onClose}><X size={20} /></button></div>
    {children}
  </div></div>;
}

function useSubmit(onSaved: Saved) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(fn: () => Promise<string | void>) {
    setBusy(true); setError("");
    try { const msg = await fn(); if (msg) onSaved(msg); return true; }
    catch (e) { setError(e instanceof Error ? e.message : "خطا در ذخیره‌سازی"); return false; }
    finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}

function FormError({ error }: { error: string }) {
  if (!error) return null;
  return <div className="login-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{error}</span></div>;
}

/* ---------- seller profile ---------- */

export function SellerModal({ seller, onClose, onSaved }: { seller: Seller; onClose: () => void; onSaved: Saved }) {
  const [f, setF] = useState<Seller>(seller);
  const { busy, error, run } = useSubmit(onSaved);
  const set = (k: keyof Seller, v: string | boolean) => setF(p => ({ ...p, [k]: v }));
  const input = (k: keyof Seller, label: string, latin = false, placeholder = "") => <label className="field"><span>{label}</span><input dir={latin ? "ltr" : undefined} placeholder={placeholder} value={String(f[k] ?? "")} onChange={e => set(k, e.target.value)} /></label>;
  const legal = f.personKind === "حقوقی";
  return <Shell eyebrow="حساب‌ها" title="مشخصات صادرکننده" onClose={onClose}>
    <form className="modal-form" onSubmit={e => { e.preventDefault(); void run(async () => { await crmAction("seller.update", f); return "مشخصات صادرکننده ذخیره شد"; }); }}>
      <p className="money-note">روی همهٔ پیش‌فاکتورها و فاکتورها چاپ می‌شود. فاکتورهای صادرشده همان مشخصات زمان صدور را نگه می‌دارند.</p>
      <div className="form-row"><label className="field"><span>نوع شخص</span><Select value={f.personKind} onChange={v => set("personKind", v)} options={opts(SELLER_KINDS)} /></label>{input("name", legal ? "نام شرکت *" : "نام و نام خانوادگی *")}</div>
      <div className="form-row">{input("nationalId", legal ? "شناسهٔ ملی" : "کد ملی", true)}{input("economicCode", "کد اقتصادی", true)}</div>
      {legal && input("registrationNo", "شمارهٔ ثبت", true)}
      {input("address", "نشانی")}
      <div className="form-row">{input("postalCode", "کد پستی", true)}{input("phone", "تلفن", true)}</div>
      {input("email", "ایمیل", true)}
      <div className="form-row">{input("bankName", "بانک", false, "مثلاً سامان")}{input("accountNo", "شمارهٔ حساب", true)}</div>
      {input("iban", "شمارهٔ شبا", true, "IR...")}
      <label className="weekly-check"><input type="checkbox" checked={f.vatRegistered} onChange={e => set("vatRegistered", e.target.checked)} />مشمول مالیات بر ارزش افزوده هستم</label>
      <label className="field"><span>توضیح ثابت پایین فاکتور (اختیاری)</span><textarea rows={2} value={f.footerNote} onChange={e => set("footerNote", e.target.value)} /></label>
      <FormError error={error} />
      <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>انصراف</button><button type="submit" disabled={busy || !f.name.trim()} className="button-primary">{busy ? "در حال ذخیره…" : "ذخیره"} <ArrowLeft size={17} /></button></div>
    </form>
  </Shell>;
}

/* ---------- contract and installments ---------- */

type MilestoneDraft = { id?: number; title: string; percent: string; dueNote: string };

export function ContractModal({ project, milestones, onClose, onSaved }: { project: Ref; milestones: Milestone[]; onClose: () => void; onSaved: Saved }) {
  const [amount, setAmount] = useState<number | "">(project.contractAmount ?? "");
  const [title, setTitle] = useState(project.contractTitle ?? "");
  const [services, setServices] = useState<number | "">(milestones.length ? Math.round(milestones.reduce((s, m) => s + m.amount * m.servicePercent / 100, 0)) || "" : "");
  const [rows, setRows] = useState<MilestoneDraft[]>(milestones.length ? milestones.map(m => ({ id: m.id, title: m.title, percent: String(m.percent), dueNote: m.dueNote })) : [{ title: "پیش‌پرداخت", percent: "", dueNote: "" }]);
  const { busy, error, run, setError } = useSubmit(onSaved);
  const percentSum = rows.reduce((s, r) => s + (Number(r.percent) || 0), 0);
  const setRow = (i: number, k: keyof MilestoneDraft, v: string) => setRows(p => p.map((r, j) => j === i ? { ...r, [k]: v } : r));

  function submit(e: FormEvent) {
    e.preventDefault();
    if (amount !== "" && services !== "" && services > amount) { setError("سهم خدمات نمی‌تواند از مبلغ قرارداد بیشتر باشد."); return; }
    const share = amount && services !== "" ? services / amount : 0;
    void run(async () => {
      await crmAction("contract.set", {
        projectId: project.id, contractAmount: amount === "" ? "" : amount, contractTitle: title,
        milestones: rows.filter(r => r.title.trim()).map(r => {
          const pct = Number(r.percent) || 0, part = amount ? Math.round(amount * pct / 100) : 0;
          return { id: r.id, title: r.title, percent: pct, dueNote: r.dueNote, serviceAmount: share ? Math.round(part * share) : 0 };
        }),
      });
      return "قرارداد و اقساط ذخیره شد";
    });
  }
  return <Shell eyebrow={project.name} title="قرارداد و اقساط" wide onClose={onClose}>
    <form className="modal-form" onSubmit={submit}>
      <div className="form-row"><label className="field"><span>مبلغ کل قرارداد (ریال)</span><MoneyInput value={amount} onChange={setAmount} /></label><label className="field"><span>عنوان قرارداد</span><input placeholder="مثلاً قرارداد پیاده‌سازی سامانه‌ها" value={title} onChange={e => setTitle(e.target.value)} /></label></div>
      <label className="field"><span>سهم خدمات از کل قرارداد (ریال، اختیاری)</span><MoneyInput value={services} onChange={setServices} placeholder="بقیهٔ مبلغ، بهای لایسنس است" /><small className="money-hint">مبنای کسر ۵٪ بیمهٔ مادهٔ ۳۸؛ بهای لایسنس مشمول آن نیست.</small></label>
      <div className="money-subhead"><strong>اقساط</strong><span className={Math.abs(percentSum - 100) < 0.01 ? "money-ok" : "money-bad"}>جمع درصدها: {percentSum.toLocaleString("fa-IR")}٪</span></div>
      {rows.map((r, i) => <div className="money-row" key={r.id ?? `n${i}`}>
        <label className="field"><span>عنوان</span><input value={r.title} placeholder="مثلاً پیش‌پرداخت" onChange={e => setRow(i, "title", e.target.value)} /></label>
        <label className="field money-pct"><span>درصد</span><input inputMode="decimal" dir="ltr" value={r.percent} onChange={e => setRow(i, "percent", e.target.value)} /></label>
        <label className="field"><span>موعد (طبق قرارداد)</span><input value={r.dueNote} placeholder="مثلاً هم‌زمان با امضا" onChange={e => setRow(i, "dueNote", e.target.value)} /></label>
        <div className="money-row-amt">{amount ? `${formatRial(Math.round(amount * (Number(r.percent) || 0) / 100))} ریال` : ""}</div>
        <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف قسط ${digits(i + 1)}`} data-tip="حذف قسط" onClick={() => setRows(p => p.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
      </div>)}
      <button type="button" className="button-secondary" onClick={() => setRows(p => [...p, { title: "", percent: "", dueNote: "" }])}><Plus size={16} /> قسط جدید</button>
      <FormError error={error} />
      <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>انصراف</button><button type="submit" disabled={busy} className="button-primary">{busy ? "در حال ذخیره…" : "ذخیره"} <ArrowLeft size={17} /></button></div>
    </form>
  </Shell>;
}

/* ---------- invoice ---------- */

type LineDraft = { description: string; quantity: string; unitPrice: number | ""; discount: number | ""; vat: number | "" };
type DeductionDraft = { title: string; amount: number | ""; refundable: boolean };
const toLineDraft = (l: InvoiceLine): LineDraft => ({ description: l.description, quantity: String(l.quantity), unitPrice: l.unitPrice, discount: l.discount || "", vat: l.vat || "" });
const toDeductionDraft = (d: InvoiceDeduction): DeductionDraft => ({ title: d.title, amount: d.amount, refundable: d.refundable });

export function InvoiceModal({ invoice, defaults, companies, projects, onClose, onSaved, onPayment, onPdf }: {
  invoice: Invoice | null; defaults?: { companyId?: number; projectId?: number }; companies: Ref[]; projects: Ref[];
  onClose: () => void; onSaved: Saved; onPayment: (invoice: Invoice) => void; onPdf: (invoice: Invoice) => void;
}) {
  const editable = !invoice || invoice.status === "پیش‌نویس";
  const [kind, setKind] = useState(invoice?.kind ?? "پیش‌فاکتور");
  const [companyId, setCompanyId] = useState(String(invoice?.companyId ?? defaults?.companyId ?? ""));
  const [projectId, setProjectId] = useState(String(invoice?.projectId ?? defaults?.projectId ?? ""));
  const [issueDate, setIssueDate] = useState(invoice?.issueDate ?? todayISO());
  const [validDays, setValidDays] = useState(String(invoice?.validDays ?? 15));
  const [title, setTitle] = useState(invoice?.title ?? "");
  const [notes, setNotes] = useState(invoice?.notes ?? "");
  const [lines, setLines] = useState<LineDraft[]>(invoice?.lines.map(toLineDraft) ?? [{ description: "", quantity: "1", unitPrice: "", discount: "", vat: "" }]);
  const [deductions, setDeductions] = useState<DeductionDraft[]>(invoice?.deductions.map(toDeductionDraft) ?? []);
  const { busy, error, run } = useSubmit(onSaved);
  const { ask, dialog: confirmDialog } = useConfirm();

  const n = (v: number | "") => (v === "" ? 0 : v);
  const totals = editable ? invoiceTotals(lines.map(l => ({ quantity: Number(l.quantity) || 0, unitPrice: n(l.unitPrice), discount: n(l.discount), vat: n(l.vat) })), deductions.map(d => ({ amount: n(d.amount), refundable: d.refundable })), invoice?.totals.paid ?? 0) : invoice!.totals;
  const companyProjects = projects.filter(p => !companyId || String(p.companyId) === companyId);
  const setLine = (i: number, k: keyof LineDraft, v: string | number) => setLines(p => p.map((l, j) => j === i ? { ...l, [k]: v } : l));
  const setDed = (i: number, k: keyof DeductionDraft, v: string | number | boolean) => setDeductions(p => p.map((d, j) => j === i ? { ...d, [k]: v } : d));

  const payload = () => ({
    kind, companyId: Number(companyId) || 0, projectId: Number(projectId) || null, issueDate, validDays: Number(validDays) || 0, title, notes,
    lines: lines.map(l => ({ description: l.description, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount, vat: l.vat })),
    deductions: deductions.map(d => ({ title: d.title, amount: d.amount, refundable: d.refundable })),
  });
  async function save(issue = false) {
    let id = invoice?.id;
    if (editable) {
      if (id) await crmAction("invoice.update", { id, ...payload() });
      else id = (await crmAction<{ invoice: Invoice }>("invoice.create", payload())).invoice.id;
    }
    if (issue && id) await crmAction("invoice.status", { id, status: "صادرشده" });
    return issue ? `${kind} صادر شد` : invoice ? "تغییرات ذخیره شد" : `${kind} به‌صورت پیش‌نویس ساخته شد`;
  }
  const status = (s: string, msg: string) => run(async () => { await crmAction("invoice.status", { id: invoice!.id, status: s }); return msg; });

  async function confirmVoid() {
    if (!invoice) return;
    const ok = await ask({
      title: `ابطال ${invoice.kind} ${invoice.number}؟`,
      description: "شمارهٔ این سند برای حفظ ترتیب حسابداری دوباره استفاده نخواهد شد.",
      confirmLabel: "ابطال سند",
      tone: "danger",
    });
    if (ok) void status("باطل", "سند باطل شد");
  }

  async function confirmIssue() {
    const ok = await ask({
      title: `صدور ${kind}؟`,
      description: "پس از صدور، محتوا و مبالغ ردیف‌ها قفل می‌شوند و فقط تغییر وضعیت ممکن خواهد بود.",
      confirmLabel: `صدور ${kind}`,
      tone: "warning",
    });
    if (ok) void run(() => save(true));
  }

  return <>
    <Shell eyebrow={invoice ? `${invoice.number} · ${invoice.companyName}` : "حساب‌ها"} title={invoice ? `${invoice.kind} ${invoice.number}` : "پیش‌فاکتور یا فاکتور جدید"} wide onClose={onClose}>
      <form className="modal-form" onSubmit={e => { e.preventDefault(); void run(() => save(false)); }}>
        {invoice && <div className="pp-actions"><span className={`pp-chip ${STATUS_CHIP[invoice.status] ?? ""}`}>{invoice.status === "پرداخت‌شده" && <CheckCircle2 size={13} aria-hidden="true" />}{invoice.status}</span>{invoice.projectName && <span className="money-muted">{invoice.projectName}</span>}</div>}
        {editable ? <>
          <div className="form-row"><label className="field"><span>نوع</span><Select value={kind} onChange={setKind} options={opts(INVOICE_KINDS)} /></label><label className="field"><span>خریدار (شرکت) <b>*</b></span><Select required searchable value={companyId} onChange={v => { setCompanyId(v); setProjectId(""); }} options={companies.map(c => ({ value: String(c.id), label: c.name }))} placeholder="انتخاب شرکت" /></label></div>
          <div className="form-row"><label className="field"><span>پروژه</span><Select value={projectId} onChange={setProjectId} options={[{ value: "", label: "بدون پروژه" }, ...companyProjects.map(p => ({ value: String(p.id), label: p.name }))]} /></label><label className="field"><span>عنوان (زیر سرتیتر)</span><input value={title} placeholder="مثلاً پیش‌پرداخت قرارداد سامانه‌ها" onChange={e => setTitle(e.target.value)} /></label></div>
          <div className="form-row"><div className="field"><span>تاریخ صدور</span><JalaliDateInput value={issueDate} onChange={setIssueDate} /></div><label className="field"><span>اعتبار (روز)</span><input inputMode="numeric" dir="ltr" value={validDays} onChange={e => setValidDays(e.target.value)} /></label></div>
          <div className="money-subhead"><strong>ردیف‌ها</strong></div>
          {lines.map((l, i) => <div className="money-line" key={i}>
            <div className="money-line-top"><label className="field"><span>شرح {digits(i + 1)}</span><input required value={l.description} onChange={e => setLine(i, "description", e.target.value)} /></label>{lines.length > 1 && <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ردیف ${digits(i + 1)}`} data-tip="حذف ردیف" onClick={() => setLines(p => p.filter((_, j) => j !== i))}><Trash2 size={15} /></button>}</div>
            <div className="money-line-grid"><label className="field"><span>تعداد</span><input inputMode="decimal" dir="ltr" value={l.quantity} onChange={e => setLine(i, "quantity", e.target.value)} /></label><label className="field"><span>مبلغ واحد (ریال)</span><MoneyInput required value={l.unitPrice} onChange={v => setLine(i, "unitPrice", v)} /></label><label className="field"><span>تخفیف</span><MoneyInput value={l.discount} onChange={v => setLine(i, "discount", v)} placeholder="۰" hint={false} /></label><label className="field"><span>مالیات و عوارض</span><MoneyInput value={l.vat} onChange={v => setLine(i, "vat", v)} placeholder="۰" hint={false} /></label></div>
          </div>)}
          <button type="button" className="button-secondary" onClick={() => setLines(p => [...p, { description: "", quantity: "1", unitPrice: "", discount: "", vat: "" }])}><Plus size={16} /> ردیف جدید</button>
          <div className="money-subhead"><strong>کسورات</strong><small>مبالغی که خریدار نگه می‌دارد، مثل ۵٪ بیمهٔ مادهٔ ۳۸ از سهم خدمات</small></div>
          {deductions.map((d, i) => <div className="money-row money-ded" key={i}>
            <label className="field"><span>عنوان</span><input required value={d.title} onChange={e => setDed(i, "title", e.target.value)} /></label>
            <label className="field"><span>مبلغ (ریال)</span><MoneyInput required value={d.amount} onChange={v => setDed(i, "amount", v)} hint={false} /></label>
            <label className="weekly-check"><input type="checkbox" checked={d.refundable} onChange={e => setDed(i, "refundable", e.target.checked)} />بعداً پرداخت می‌شود</label>
            <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف کسر ${digits(i + 1)}`} data-tip="حذف کسر" onClick={() => setDeductions(p => p.filter((_, j) => j !== i))}><Trash2 size={15} /></button>
          </div>)}
          <button type="button" className="button-secondary" onClick={() => setDeductions(p => [...p, { title: "کسر ۵٪ بیمهٔ مادهٔ ۳۸ از سهم خدمات", amount: "", refundable: true }])}><Plus size={16} /> کسر جدید</button>
          <label className="field"><span>توضیحات (هر خط یک بند)</span><textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></label>
        </> : <>
          <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>شرح</th><th>تعداد</th><th>مبلغ (ریال)</th></tr></thead><tbody>
            {invoice!.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td className="cp-num">{l.quantity.toLocaleString("fa-IR")}</td><td className="cp-num">{formatRial(Math.round(l.quantity * l.unitPrice) - l.discount + l.vat)}</td></tr>)}
            {invoice!.deductions.map((d, i) => <tr key={`d${i}`} className="money-minus"><td colSpan={2}>{d.title}</td><td className="cp-num">({formatRial(d.amount)})</td></tr>)}
          </tbody></table></div>
          <p className="money-muted">تاریخ صدور: {formatDate(invoice!.issueDate, true)}{invoice!.title ? ` · ${invoice!.title}` : ""}</p>
        </>}
        <div className="money-totals">
          <div className="cp-row"><span>جمع کل</span><b>{formatRial(totals.total)}</b></div>
          {totals.deducted > 0 && <div className="cp-row"><span>کسورات</span><b>({formatRial(totals.deducted)})</b></div>}
          <div className="cp-row money-payable"><span>خالص قابل پرداخت</span><b>{formatRial(totals.payable)} ریال</b></div>
          <div className="cp-row"><span /><small>{formatToman(totals.payable)} تومان</small></div>
          {invoice && totals.paid > 0 && <><div className="cp-row"><span>دریافت‌شده</span><b>{formatRial(totals.paid)}</b></div><div className="cp-row"><span>مانده</span><b>{formatRial(totals.remaining)}</b></div></>}
        </div>
        <FormError error={error} />
        <div className="modal-actions money-actions">
          {invoice && <button type="button" className="button-secondary" onClick={() => onPdf(invoice)}><FileText size={16} /> مشاهدهٔ PDF</button>}
          {invoice && (invoice.status === "صادرشده" || invoice.status === "پرداخت‌شده") && <button type="button" className="button-secondary" onClick={() => onPayment(invoice)}><Wallet size={16} /> ثبت دریافتی</button>}
          {invoice && invoice.status === "صادرشده" && <button type="button" className="button-secondary" disabled={busy} onClick={() => void status("پرداخت‌شده", "فاکتور پرداخت‌شده علامت خورد")}><CheckCircle2 size={16} /> پرداخت‌شده</button>}
          {invoice && invoice.status !== "باطل" && <button type="button" className="button-secondary danger-on-hover" disabled={busy} onClick={() => void confirmVoid()}><Ban size={16} /> باطل</button>}
          {editable && <button type="submit" disabled={busy} className="button-secondary">{busy ? "در حال ذخیره…" : "ذخیرهٔ پیش‌نویس"}</button>}
          {editable && <button type="button" disabled={busy} className="button-primary" onClick={() => void confirmIssue()}><Send size={16} /> صدور</button>}
        </div>
      </form>
    </Shell>
    {confirmDialog}
  </>;
}

/* ---------- payment ---------- */

export function PaymentModal({ payment, defaults, companies, projects, invoices, onClose, onSaved }: {
  payment: Payment | null; defaults?: { companyId?: number; projectId?: number | null; invoiceId?: number; amount?: number };
  companies: Ref[]; projects: Ref[]; invoices: Invoice[]; onClose: () => void; onSaved: Saved;
}) {
  const [companyId, setCompanyId] = useState(String(payment?.companyId ?? defaults?.companyId ?? ""));
  const [projectId, setProjectId] = useState(String(payment?.projectId ?? defaults?.projectId ?? ""));
  const [invoiceId, setInvoiceId] = useState(String(payment?.invoiceId ?? defaults?.invoiceId ?? ""));
  const [amount, setAmount] = useState<number | "">(payment?.amount ?? defaults?.amount ?? "");
  const [paidOn, setPaidOn] = useState(payment?.paidOn ?? todayISO());
  const [method, setMethod] = useState(payment?.method ?? "واریز");
  const [reference, setReference] = useState(payment?.reference ?? "");
  const [note, setNote] = useState(payment?.note ?? "");
  const { busy, error, run } = useSubmit(onSaved);
  const openInvoices = invoices.filter(i => String(i.companyId) === companyId && (i.status === "صادرشده" || i.status === "پرداخت‌شده" || String(i.id) === invoiceId));
  return <Shell eyebrow="حساب‌ها" title={payment ? "ویرایش دریافتی" : "ثبت دریافتی"} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { e.preventDefault(); void run(async () => {
      const body = { companyId: Number(companyId) || 0, projectId: Number(projectId) || null, invoiceId: Number(invoiceId) || null, amount, paidOn, method, reference, note };
      if (payment) await crmAction("payment.update", { id: payment.id, ...body }); else await crmAction("payment.create", body);
      return payment ? "دریافتی ویرایش شد" : "دریافتی ثبت شد";
    }); }}>
      <label className="field"><span>شرکت پرداخت‌کننده <b>*</b></span><Select required searchable value={companyId} onChange={v => { setCompanyId(v); setProjectId(""); setInvoiceId(""); }} options={companies.map(c => ({ value: String(c.id), label: c.name }))} placeholder="انتخاب شرکت" /></label>
      <div className="form-row"><label className="field"><span>بابت فاکتور</span><Select value={invoiceId} onChange={v => { setInvoiceId(v); const inv = invoices.find(i => String(i.id) === v); if (inv) { setProjectId(String(inv.projectId ?? "")); if (amount === "") setAmount(inv.totals.remaining || inv.totals.payable); } }} options={[{ value: "", label: "بدون فاکتور" }, ...openInvoices.map(i => ({ value: String(i.id), label: `${i.number} · ${formatRial(i.totals.remaining || i.totals.payable)}` }))]} /></label>
        <label className="field"><span>پروژه</span><Select value={projectId} onChange={setProjectId} options={[{ value: "", label: "بدون پروژه" }, ...projects.filter(p => String(p.companyId) === companyId).map(p => ({ value: String(p.id), label: p.name }))]} /></label></div>
      <label className="field"><span>مبلغ دریافتی (ریال) <b>*</b></span><MoneyInput required value={amount} onChange={setAmount} /></label>
      <div className="form-row"><div className="field"><span>تاریخ</span><JalaliDateInput value={paidOn} onChange={setPaidOn} withShortcuts /></div><label className="field"><span>روش</span><Select value={method} onChange={setMethod} options={opts(PAYMENT_METHODS)} /></label></div>
      <label className="field"><span>شمارهٔ پیگیری یا چک</span><input dir="ltr" value={reference} onChange={e => setReference(e.target.value)} /></label>
      <label className="field"><span>یادداشت</span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></label>
      <FormError error={error} />
      <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>انصراف</button><button type="submit" disabled={busy || !companyId || amount === ""} className="button-primary">{busy ? "در حال ذخیره…" : "ثبت"} <ArrowLeft size={17} /></button></div>
    </form>
  </Shell>;
}

/* ---------- received goods & services (barter) ---------- */

export function ReceivedModal({ item, defaults, companies, projects, onClose, onSaved }: { item: ReceivedItem | null; defaults?: { companyId?: number; projectId?: number }; companies: Ref[]; projects: Ref[]; onClose: () => void; onSaved: Saved }) {
  const onlyProject = (cid: string) => { const ps = projects.filter(p => String(p.companyId) === cid); return ps.length === 1 ? String(ps[0].id) : ""; };
  const [companyId, setCompanyId] = useState(String(item?.companyId ?? defaults?.companyId ?? ""));
  const [projectId, setProjectId] = useState(item ? String(item.projectId ?? "") : String(defaults?.projectId ?? onlyProject(String(defaults?.companyId ?? ""))));
  const [title, setTitle] = useState(item?.title ?? "");
  const [kind, setKind] = useState(item?.kind ?? "کالا");
  const [quantity, setQuantity] = useState(String(item?.quantity ?? 1));
  const [unitPrice, setUnitPrice] = useState<number | "">(item?.unitPrice ?? "");
  const [receivedOn, setReceivedOn] = useState(item?.receivedOn ?? todayISO());
  const [url, setUrl] = useState(item?.url ?? "");
  const [note, setNote] = useState(item?.note ?? "");
  const { busy, error, run } = useSubmit(onSaved);
  const qty = Math.max(1, Math.floor(Number(quantity)) || 1);
  return <Shell eyebrow="حساب‌ها" title={item ? "ویرایش دریافتی کالا/خدمت" : "ثبت دریافت کالا یا خدمت"} onClose={onClose}>
    <form className="modal-form" onSubmit={e => { e.preventDefault(); void run(async () => {
      const body = { companyId: Number(companyId) || 0, projectId: Number(projectId) || null, title, kind, quantity: qty, unitPrice, receivedOn, url, note };
      if (item) await crmAction("receivedItem.update", { id: item.id, ...body }); else await crmAction("receivedItem.create", body);
      return item ? "ویرایش شد" : "دریافتی ثبت شد";
    }); }}>
      <p className="money-note">کالا یا خدمتی که از شرکت طرف تهاتر گرفته‌اید (نه پول). مبلغ هر واحد را به ریال وارد کنید.</p>
      <label className="field"><span>از شرکت <b>*</b></span><Select required searchable value={companyId} onChange={v => { setCompanyId(v); setProjectId(onlyProject(v)); }} options={companies.map(c => ({ value: String(c.id), label: c.name }))} placeholder="انتخاب شرکت" /></label>
      <label className="field"><span>پروژه</span><Select value={projectId} onChange={setProjectId} options={[{ value: "", label: "بدون پروژه" }, ...projects.filter(p => String(p.companyId) === companyId).map(p => ({ value: String(p.id), label: p.name }))]} /></label>
      <div className="form-row"><label className="field"><span>عنوان <b>*</b></span><input required placeholder="مثلاً بستهٔ طراحی یا تجهیزات" value={title} onChange={e => setTitle(e.target.value)} /></label><label className="field"><span>نوع</span><Select value={kind} onChange={setKind} options={opts(RECEIVED_KINDS)} /></label></div>
      <div className="form-row"><label className="field"><span>تعداد</span><input inputMode="numeric" dir="ltr" value={quantity} onChange={e => setQuantity(e.target.value.replace(/\D/g, ""))} /></label><label className="field"><span>قیمت هر واحد (ریال) <b>*</b></span><MoneyInput required value={unitPrice} onChange={setUnitPrice} /></label></div>
      {unitPrice !== "" && unitPrice > 0 && qty > 1 && <p className="money-note">جمع: {formatRial(unitPrice * qty)} ریال ({formatToman(unitPrice * qty)} تومان)</p>}
      <div className="field"><span>تاریخ دریافت</span><JalaliDateInput value={receivedOn} onChange={setReceivedOn} withShortcuts /></div>
      <label className="field"><span>لینک محصول (اختیاری)</span><input dir="ltr" placeholder="https://..." value={url} onChange={e => setUrl(e.target.value)} /></label>
      <label className="field"><span>یادداشت</span><textarea rows={2} value={note} onChange={e => setNote(e.target.value)} /></label>
      <FormError error={error} />
      <div className="modal-actions"><button type="button" className="button-secondary" onClick={onClose}>انصراف</button><button type="submit" disabled={busy || !companyId || !title.trim() || unitPrice === ""} className="button-primary">{busy ? "در حال ذخیره…" : "ثبت"} <ArrowLeft size={17} /></button></div>
    </form>
  </Shell>;
}

/* ---------- PDF preview ---------- */

/** Shows the invoice PDF inside the app (the browser's own PDF viewer in an iframe), with download and new-tab links. */
export function PdfModal({ invoice, onClose, onBack }: { invoice: Invoice; onClose: () => void; onBack?: () => void }) {
  const src = `/api/invoice/${invoice.id}?pdf=1`;
  return <Shell eyebrow={invoice.companyName} title={`${invoice.kind} ${invoice.number}`} className="modal-pdf" onClose={onClose}>
    <div className="pdf-frame"><iframe src={`${src}#view=FitH`} title={`${invoice.kind} ${invoice.number}`} /></div>
    <div className="modal-actions pdf-actions">
      {onBack && <button type="button" className="button-secondary" onClick={onBack}><ArrowRight size={16} /> بازگشت به {invoice.kind}</button>}
      <a className="button-secondary" href={src} target="_blank" rel="noreferrer"><ExternalLink size={16} /> باز کردن در تب جدید</a>
      <a className="button-primary" href={`${src}&download=1`}><Download size={16} /> دانلود</a>
    </div>
  </Shell>;
}

export function ReceiptStatusModal({ item, onClose, onSaved }: { item: ReceivedItem; onClose: () => void; onSaved: Saved }) {
  const restoring = item.status !== "received";
  const [status, setStatus] = useState(restoring ? "received" : "returned");
  const [changedOn, setChangedOn] = useState(todayISO());
  const [reason, setReason] = useState("");
  const { busy, error, run } = useSubmit(onSaved);
  return <Shell eyebrow={item.companyName} title={item.title} onClose={onClose}>
    <form className="modal-form" onSubmit={e => {
      e.preventDefault();
      void run(async () => {
        await crmAction("receivedItem.status", { id: item.id, status, changedOn, reason });
        return "وضعیت دریافتی ثبت شد";
      });
    }}>
      <p className="money-note">{receiptLabels[item.status]} · مبلغ اصلی {formatRial(item.originalTotal)} ریال</p>
      {item.statusHistory.length > 0 && <details>
        <summary>تاریخچه تغییرات</summary>
        {item.statusHistory.map((h, i) => <p key={i}>{formatDate(h.changedOn)} · {receiptLabels[h.status]} · {formatRial(h.originalTotal)} ریال — {h.reason}</p>)}
      </details>}
      {restoring ? <p>با بازگردانی، مبلغ اصلی دوباره در حساب منظور می‌شود.</p> : <>
        <label className="field"><span>عملیات</span><Select value={status} onChange={setStatus} options={[
          { value: "returned", label: "عودت کامل" }, { value: "void", label: "ابطال ثبت" },
        ]} /></label>
        <p className="money-note">مبلغ مؤثر کل ردیف صفر می‌شود و سابقه آن باقی می‌ماند.</p>
      </>}
      <div className="field"><span>تاریخ تغییر</span><JalaliDateInput value={changedOn} onChange={setChangedOn} withShortcuts /></div>
      <label className="field"><span>دلیل تغییر</span><textarea required maxLength={500} rows={2} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <FormError error={error} />
      <div className="modal-actions">
        <button type="button" className="button-secondary" onClick={onClose}>انصراف</button>
        <button className="button-primary" disabled={busy || !changedOn || !reason.trim()} type="submit">
          {restoring ? "بازگردانی" : status === "returned" ? "ثبت عودت" : "ثبت ابطال"}
        </button>
      </div>
    </form>
  </Shell>;
}
