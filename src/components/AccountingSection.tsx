"use client";

import { useState } from "react";
import { ArrowLeft, BadgeCheck, ExternalLink, FilePlus2, FileText, Gift, Landmark, Pencil, Plus, Receipt, RotateCcw, Trash2, Wallet } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { Select } from "@/components/Select";
import { ContractModal, InvoiceModal, PaymentModal, PdfModal, ReceiptStatusModal, ReceivedModal, SellerModal } from "@/components/AccountingModals";
import { receiptLabels, crmAction, STATUS_CHIP, type AccountingData, type Invoice, type Payment, type ReceivedItem, type Ref } from "@/components/accounting-types";
import { INVOICE_STATUSES } from "@/lib/constants";
import { digits, formatDate } from "@/lib/dates";
import { formatRial, formatToman } from "@/lib/money";
import { safeExternalUrl } from "@/lib/url";

type Open =
  | { kind: "receiptStatus"; item: ReceivedItem }
  | { kind: "invoice"; invoice: Invoice | null; defaults?: { companyId?: number; projectId?: number } }
  | { kind: "payment"; payment: Payment | null; defaults?: { companyId?: number; projectId?: number | null; invoiceId?: number; amount?: number } }
  | { kind: "received"; item: ReceivedItem | null; defaults?: { companyId?: number; projectId?: number } }
  | { kind: "seller" }
  | { kind: "contract"; project: Ref }
  | { kind: "pdf"; invoice: Invoice; fromInvoice?: boolean }
  | null;

/**
 * The accounting modals, shared by the «حساب‌ها» page, the project page (contract card) and the company page.
 * `onSaved` reloads the CRM data and shows the toast.
 */
export function useAccounting(data: AccountingData, companies: Ref[], projects: Ref[], onSaved: (message: string) => void, onError: (message: string) => void) {
  const [open, setOpen] = useState<Open>(null);
  const { ask, dialog: confirmDialog } = useConfirm();
  const saved = (msg: string) => { setOpen(null); onSaved(msg); };
  const fresh = (id: number) => data.invoices.find(i => i.id === id) ?? null;
  const activeModal = !open ? null
    : open.kind === "seller" ? <SellerModal seller={data.seller} onClose={() => setOpen(null)} onSaved={saved} />
    : open.kind === "receiptStatus" ? <ReceiptStatusModal item={open.item} onClose={() => setOpen(null)} onSaved={saved} />
    : open.kind === "received" ? <ReceivedModal key={open.item?.id ?? "new"} item={open.item} defaults={open.defaults} companies={companies} projects={projects} onClose={() => setOpen(null)} onSaved={saved} />
    : open.kind === "pdf" ? <PdfModal invoice={open.invoice} onClose={() => setOpen(null)} onBack={open.fromInvoice ? () => setOpen({ kind: "invoice", invoice: open.invoice }) : undefined} />
    : open.kind === "contract" ? <ContractModal project={open.project} milestones={data.milestones.filter(m => m.projectId === open.project.id)} onClose={() => setOpen(null)} onSaved={saved} />
    : open.kind === "invoice" ? <InvoiceModal key={open.invoice?.id ?? "new"} invoice={open.invoice ? fresh(open.invoice.id) ?? open.invoice : null} defaults={open.defaults} companies={companies} projects={projects} onClose={() => setOpen(null)} onSaved={saved} onPdf={inv => setOpen({ kind: "pdf", invoice: inv, fromInvoice: true })}
        onPayment={inv => setOpen({ kind: "payment", payment: null, defaults: { companyId: inv.companyId, projectId: inv.projectId, invoiceId: inv.id, amount: inv.totals.remaining || inv.totals.payable } })} />
    : <PaymentModal payment={open.payment} defaults={open.defaults} companies={companies} projects={projects} invoices={data.invoices} onClose={() => setOpen(null)} onSaved={saved} />;

  const element = <>{activeModal}{confirmDialog}</>;

  async function fromMilestone(milestoneId: number) {
    try {
      const { invoice } = await crmAction<{ invoice: Invoice }>("invoice.fromMilestone", { milestoneId });
      onSaved(`پیش‌فاکتور ${invoice.number} به‌صورت پیش‌نویس ساخته شد`);
      setOpen({ kind: "invoice", invoice });
    } catch (e) { onError(e instanceof Error ? e.message : "ساخت پیش‌فاکتور ممکن نشد."); }
  }
  async function removePayment(p: Payment) {
    const ok = await ask({
      title: `حذف دریافتی ${formatRial(p.amount)} ریال؟`,
      description: `این دریافتی از حساب ${p.companyName} حذف و ماندهٔ مشتری به‌روزرسانی می‌شود.`,
      confirmLabel: "حذف دریافتی",
      tone: "danger",
    });
    if (!ok) return;
    try { await crmAction("payment.delete", { id: p.id }); onSaved("دریافتی حذف شد"); } catch (e) { onError(e instanceof Error ? e.message : "حذف ممکن نشد."); }
  }
  async function removeReceived(r: ReceivedItem) {
    const ok = await ask({
      title: `حذف «${r.title}»؟`,
      description: "این مورد تهاتری از فهرست کالا و خدمات دریافتی حذف می‌شود.",
      confirmLabel: "حذف مورد",
      tone: "danger",
    });
    if (!ok) return;
    try { await crmAction("receivedItem.delete", { id: r.id }); onSaved("مورد حذف شد"); } catch (e) { onError(e instanceof Error ? e.message : "حذف ممکن نشد."); }
  }
  async function removeInvoice(i: Invoice) {
    const ok = await ask({
      title: `حذف ${i.kind} ${i.number}؟`,
      description: "پیشنهاد می‌شود برای حفظ سابقهٔ شماره‌گذاری، به‌جای حذف، آن را باطل کنید.",
      confirmLabel: "حذف پیش‌نویس",
      tone: "danger",
    });
    if (!ok) return;
    try { await crmAction("invoice.delete", { id: i.id }); onSaved("حذف شد"); } catch (e) { onError(e instanceof Error ? e.message : "حذف ممکن نشد."); }
  }
  return {
    element, fromMilestone, removePayment, removeInvoice, removeReceived,
    receiptStatus: (item: ReceivedItem) => setOpen({ kind: "receiptStatus", item }),
    received: (item: ReceivedItem | null, defaults?: { companyId?: number; projectId?: number }) => setOpen({ kind: "received", item, defaults }),
    invoice: (invoice: Invoice | null, defaults?: { companyId?: number; projectId?: number }) => setOpen({ kind: "invoice", invoice, defaults }),
    payment: (payment: Payment | null, defaults?: { companyId?: number; projectId?: number | null; invoiceId?: number; amount?: number }) => setOpen({ kind: "payment", payment, defaults }),
    seller: () => setOpen({ kind: "seller" }),
    pdf: (invoice: Invoice) => setOpen({ kind: "pdf", invoice }),
    contract: (project: Ref) => setOpen({ kind: "contract", project }),
  };
}
export type AccountingApi = ReturnType<typeof useAccounting>;

const Chip = ({ status }: { status: string }) => <span className={`pp-chip ${STATUS_CHIP[status] ?? ""}`}>{status === "پرداخت‌شده" && <BadgeCheck size={13} aria-hidden="true" />}{status}</span>;
const Rial = ({ v }: { v: number | null }) => <>{v === null ? "—" : formatRial(v)}</>;

export function InvoiceTable({ invoices, api, showCompany = true }: { invoices: Invoice[]; api: AccountingApi; showCompany?: boolean }) {
  if (!invoices.length) return <div className="empty-state"><div className="empty-icon"><Receipt size={22} /></div><strong>فاکتوری ثبت نشده</strong><p>پیش‌فاکتور را از قسط‌های قرارداد پروژه یا با دکمهٔ «پیش‌فاکتور جدید» بسازید.</p></div>;
  return <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>شماره</th><th>نوع</th>{showCompany && <th>شرکت</th>}<th>تاریخ</th><th>خالص قابل پرداخت</th><th>مانده</th><th>وضعیت</th><th className="th-actions"><span className="sr-only">عملیات</span></th></tr></thead><tbody>
    {invoices.map(i => <tr key={i.id} className={i.status === "باطل" ? "money-void" : ""}>
      <td><button type="button" className="inline-link money-number" dir="ltr" onClick={() => api.invoice(i)}>{i.number}</button></td><td>{i.kind}</td>
      {showCompany && <td>{i.companyName}{i.projectName ? <small className="hours-company"> · {i.projectName}</small> : null}</td>}
      <td>{formatDate(i.issueDate)}</td><td className="cp-num">{formatRial(i.totals.payable)}</td><td className="cp-num">{i.status === "باطل" || i.status === "پیش‌نویس" ? "—" : formatRial(i.totals.remaining)}</td><td><Chip status={i.status} /></td>
      <td className="hours-actions">
        <div className="row-actions">
          <button type="button" className="icon-button tiny" aria-label={`مشاهدهٔ PDF ${i.number}`} data-tip="مشاهدهٔ PDF" onClick={() => api.pdf(i)}><FileText size={15} /></button>
          {i.status === "پیش‌نویس" && <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف پیش‌نویس ${i.number}`} data-tip="حذف پیش‌نویس" onClick={() => void api.removeInvoice(i)}><Trash2 size={15} /></button>}
        </div>
      </td>
    </tr>)}
  </tbody></table></div>;
}

export function PaymentTable({ payments, api, showCompany = true }: { payments: Payment[]; api: AccountingApi; showCompany?: boolean }) {
  if (!payments.length) return <div className="empty-state"><div className="empty-icon"><Wallet size={22} /></div><strong>دریافتی ثبت نشده</strong><p>هر واریز مشتری را با «ثبت دریافتی» وارد کنید.</p></div>;
  return <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>تاریخ</th>{showCompany && <th>شرکت</th>}<th>بابت</th><th>مبلغ (ریال)</th><th>روش</th><th>پیگیری</th><th className="th-actions"><span className="sr-only">عملیات</span></th></tr></thead><tbody>
    {payments.map(p => <tr key={p.id}><td>{formatDate(p.paidOn)}</td>{showCompany && <td>{p.companyName}</td>}<td dir={p.invoiceNumber ? "ltr" : undefined} className={p.invoiceNumber ? "ltr-cell" : undefined}>{p.invoiceNumber || "—"}</td><td className="cp-num">{formatRial(p.amount)}</td><td>{p.method}</td><td className="cp-desc ltr-cell" dir="ltr">{p.reference || "—"}</td>
      <td className="hours-actions">
        <div className="row-actions">
          <button type="button" className="icon-button tiny" aria-label="ویرایش دریافتی" data-tip="ویرایش" onClick={() => api.payment(p)}><Pencil size={15} /></button>
          <button type="button" className="icon-button tiny danger-on-hover" aria-label="حذف دریافتی" data-tip="حذف" onClick={() => void api.removePayment(p)}><Trash2 size={15} /></button>
        </div>
      </td></tr>)}
  </tbody></table></div>;
}

export function ReceivedTable({ items, api, showCompany = true }: { items: ReceivedItem[]; api: AccountingApi; showCompany?: boolean }) {
  if (!items.length) return <div className="empty-state"><div className="empty-icon"><Gift size={22} /></div><strong>دریافتی ثبت نشده</strong><p>کالا یا خدمتی که از طرف تهاتر گرفته‌اید را با «دریافت کالا/خدمت» وارد کنید.</p></div>;
  return <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>تاریخ</th>{showCompany && <th>از شرکت</th>}<th>عنوان</th><th>نوع</th><th>تعداد</th><th>قیمت واحد (ریال)</th><th>وضعیت</th><th>مبلغ مؤثر (ریال)</th><th className="th-actions"><span className="sr-only">عملیات</span></th></tr></thead><tbody>
    {items.map(r => <tr key={r.id}><td>{formatDate(r.receivedOn)}</td>{showCompany && <td>{r.companyName}{r.projectName ? <small className="hours-company"> · {r.projectName}</small> : null}</td>}<td>{r.title}{r.note ? <small className="hours-company"> · {r.note}</small> : null}</td><td>{r.kind}</td><td className="cp-num">{digits(r.quantity)}</td><td className="cp-num">{formatRial(r.unitPrice)}</td>
      <td><button type="button" className="button-secondary" aria-label={`تغییر وضعیت ${r.title}، ${receiptLabels[r.status]}`} onClick={() => api.receiptStatus(r)}>
        {receiptLabels[r.status]} · {r.status === "received" ? "عودت یا ابطال" : "بازگردانی"}
      </button></td>
      <td className="cp-num">{r.status !== "received" && <><del>{formatRial(r.originalTotal)}</del><br /></>}{formatRial(r.total)}</td>
      <td className="hours-actions">
        <div className="row-actions">
          {safeExternalUrl(r.url) && <a className="icon-button tiny" aria-label="باز کردن لینک محصول" data-tip="لینک محصول" href={safeExternalUrl(r.url)!} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /></a>}
          {r.status === "received" && <button type="button" className="icon-button tiny" aria-label={`ویرایش ${r.title}`} data-tip="ویرایش" onClick={() => api.received(r)}><Pencil size={15} /></button>}
          <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ${r.title}`} data-tip="حذف" onClick={() => void api.removeReceived(r)}><Trash2 size={15} /></button>
        </div>
      </td></tr>)}
  </tbody></table></div>;
}

/** The «حساب‌ها» page: invoices, payments and balances. */
export function AccountingSection({ data, companies, api }: { data: AccountingData; companies: Ref[]; api: AccountingApi }) {
  const [tab, setTab] = useState<"invoices" | "payments" | "received" | "balances">("invoices");
  const [company, setCompany] = useState("");
  const [status, setStatus] = useState("");
  const invoices = data.invoices.filter(i => (!company || String(i.companyId) === company) && (!status || i.status === status));
  const payments = data.payments.filter(p => !company || String(p.companyId) === company);
  const items = data.receivedItems.filter(r => !company || String(r.companyId) === company);
  const balances = data.balances.filter(b => !company || String(b.companyId) === company);
  const sum = (xs: number[]) => xs.reduce((s, x) => s + x, 0);
  const due = sum(balances.map(b => b.dueNow)), received = sum(balances.map(b => b.received)), held = sum(balances.map(b => b.held));
  const sellerMissing = !data.seller.name;
  const hasFilter = Boolean(company || (tab === "invoices" && status));

  function pickCompany(v: string) {
    setCompany(v);
    const id = Number(v);
    if (id && !data.invoices.some(i => i.companyId === id) && !data.payments.some(p => p.companyId === id) && data.receivedItems.some(r => r.companyId === id)) setTab("received");
  }

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />حسابداری</div>
        <h1>حساب‌ها</h1>
        <p>قرارداد و اقساط، پیش‌فاکتور و فاکتور، دریافتی‌ها و ماندهٔ هر مشتری.</p>
      </div>
      <div className="pp-actions heading-actions">
        <button type="button" className="button-secondary" onClick={api.seller}><Landmark size={16} /> مشخصات صادرکننده</button>
        <button type="button" className="button-secondary" onClick={() => api.payment(null, { companyId: Number(company) || undefined })}><Wallet size={16} /> ثبت دریافتی</button>
        <button type="button" className="button-secondary" onClick={() => api.received(null, { companyId: Number(company) || undefined })}><Gift size={16} /> دریافت کالا/خدمت</button>
        <button type="button" className="button-primary" onClick={() => api.invoice(null, { companyId: Number(company) || undefined })}><FilePlus2 size={17} /> پیش‌فاکتور جدید</button>
      </div>
    </div>
    {sellerMissing && <p className="weekly-warn money-banner">مشخصات صادرکننده هنوز کامل نشده؛ پیش از صدور اولین پیش‌فاکتور آن را از «مشخصات صادرکننده» تکمیل کنید.</p>}
    <div className="stats-grid hours-stats">
      <div className="stat-card"><div className="stat-label">قابل وصول از فاکتورهای صادرشده</div><div className="stat-value money-stat">{formatRial(due)}<span className="unit">ریال</span></div><div className="stat-foot">{formatToman(due)} تومان</div></div>
      <div className="stat-card"><div className="stat-label">دریافت‌شده</div><div className="stat-value money-stat">{formatRial(received)}<span className="unit">ریال</span></div><div className="stat-foot">{digits(payments.length)} دریافتی</div></div>
      <button type="button" className={`stat-card stat-card-link ${tab === "received" ? "stat-card-active" : ""}`} onClick={() => setTab("received")}>
        <div className="stat-label-row"><span className="stat-label">دریافت کالا و خدمات (تهاتر)</span><ArrowLeft size={14} className="stat-card-arrow" aria-hidden="true" /></div>
        <div className="stat-value money-stat">{formatRial(sum(items.map(r => r.total)))}<span className="unit">ریال</span></div>
        <div className="stat-foot">{formatToman(sum(items.map(r => r.total)))} تومان · {digits(items.length)} مورد</div>
      </button>
      <div className="stat-card"><div className="stat-label">نزد مشتری (کسورات)</div><div className="stat-value money-stat">{formatRial(held)}<span className="unit">ریال</span></div><div className="stat-foot">پس از مفاصاحساب پرداخت می‌شود</div></div>
    </div>
    <div className="list-toolbar hours-filters">
      <div className="filter-tabs" role="tablist" aria-label="بخش‌های حسابداری">
        {([
          ["invoices", "فاکتورها", invoices.length],
          ["payments", "دریافتی‌ها", payments.length],
          ["received", "کالا و خدمات دریافتی", items.length],
          ["balances", "مانده‌ها", balances.length],
        ] as const).map(([k, l, count]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "filter-active" : ""} onClick={() => setTab(k)}>
            <span>{l}</span>
            {count > 0 && <small className="tab-badge">{digits(count)}</small>}
          </button>
        ))}
      </div>
      <div className="hours-filter-selects">
        <label className="field"><span>شرکت</span><Select value={company} onChange={pickCompany} options={[{ value: "", label: "همه" }, ...companies.map(c => ({ value: String(c.id), label: c.name }))]} /></label>
        {tab === "invoices" && <label className="field"><span>وضعیت</span><Select value={status} onChange={setStatus} options={[{ value: "", label: "همه" }, ...INVOICE_STATUSES.map(s => ({ value: s, label: s }))]} /></label>}
        {hasFilter && <button type="button" className="button-ghost filter-reset-btn" onClick={() => { setCompany(""); setStatus(""); }}><RotateCcw size={14} /> پاک کردن</button>}
      </div>
    </div>
    <section className="panel detail-panel">
      {tab === "invoices" ? <InvoiceTable invoices={invoices} api={api} />
        : tab === "payments" ? <PaymentTable payments={payments} api={api} />
        : tab === "received" ? <ReceivedTable items={items} api={api} />
        : balances.length ? <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>شرکت / پروژه</th><th>مبلغ قرارداد</th><th>صادرشده</th><th>دریافتی</th><th>کالا/خدمات دریافتی</th><th>نزد مشتری</th><th>قابل وصول</th><th>ماندهٔ قرارداد</th></tr></thead><tbody>
          {balances.flatMap(b => [
            <tr key={`c${b.companyId}`} className="money-company"><td>{b.companyName}{b.drafts ? <small className="hours-company"> · {digits(b.drafts)} پیش‌نویس</small> : null}</td><td className="cp-num"><Rial v={b.contractAmount} /></td><td className="cp-num"><Rial v={b.invoiced} /></td><td className="cp-num"><Rial v={b.received} /></td><td className="cp-num"><Rial v={b.receivedInKind} /></td><td className="cp-num"><Rial v={b.held} /></td><td className="cp-num"><Rial v={b.dueNow} /></td><td className="cp-num"><Rial v={b.leftOnContract} /></td></tr>,
            ...(b.projects.length > 1 ? b.projects.map(p => <tr key={`p${p.projectId}`} className="money-sub"><td>{p.name}</td><td className="cp-num"><Rial v={p.contractAmount} /></td><td className="cp-num"><Rial v={p.invoiced} /></td><td className="cp-num"><Rial v={p.received} /></td><td className="cp-num">—</td><td className="cp-num"><Rial v={p.held} /></td><td className="cp-num"><Rial v={p.dueNow} /></td><td className="cp-num"><Rial v={p.leftOnContract} /></td></tr>) : []),
          ])}
        </tbody></table></div> : <div className="empty-state"><div className="empty-icon"><Landmark size={22} /></div><strong>هنوز حسابی ثبت نشده</strong><p>مبلغ قرارداد و اقساط را در صفحهٔ پروژه تعریف کنید.</p></div>}
    </section>
  </>;
}

/** Project page card: contract amount, installments (each can become a pre-invoice) and what was received. */
export function ContractPanel({ project, data, api }: { project: Ref; data: AccountingData; api: AccountingApi }) {
  const milestones = data.milestones.filter(m => m.projectId === project.id);
  const invoices = data.invoices.filter(i => i.projectId === project.id);
  const received = data.payments.filter(p => p.projectId === project.id).reduce((s, p) => s + p.amount, 0);
  const forMilestone = (id: number) => invoices.filter(i => i.milestoneId === id && i.status !== "باطل");
  return <section className="panel detail-panel"><div className="panel-head"><div><h2>قرارداد و اقساط</h2><p>{project.contractTitle || "مبلغ قرارداد، اقساط و پیش‌فاکتورها"}</p></div>
    <div className="pp-actions"><button type="button" className="button-soft" onClick={() => api.contract(project)}><Pencil size={16} /> {project.contractAmount ? "ویرایش" : "تعریف قرارداد"}</button><button type="button" className="button-soft" onClick={() => api.payment(null, { companyId: project.companyId ?? undefined, projectId: project.id })}><Wallet size={16} /> ثبت دریافتی</button></div></div>
    {project.contractAmount ? <div className="pp-grid">
      <div className="pp-line"><span>مبلغ قرارداد</span><b className="cp-num">{formatRial(project.contractAmount)} ریال</b></div>
      <div className="pp-line"><span>دریافت‌شده</span><b className="cp-num">{formatRial(received)} ریال</b></div>
      <div className="progress-track"><div style={{ width: `${Math.min(100, Math.round(received / project.contractAmount * 100))}%`, backgroundColor: "var(--primary-solid)" }} /></div>
      {milestones.map(m => { const inv = forMilestone(m.id); const last = inv[0]; return <div className="money-milestone" key={m.id}>
        <div><strong>{m.title} · {m.percent.toLocaleString("fa-IR")}٪</strong><span>{formatRial(m.amount)} ریال{m.dueNote ? ` · ${m.dueNote}` : ""}</span></div>
        {last ? <button type="button" className="money-inv" onClick={() => api.invoice(last)}><Chip status={last.status} /><span dir="ltr">{last.number}</span></button>
          : <button type="button" className="button-soft button-sm" onClick={() => void api.fromMilestone(m.id)}><Plus size={15} /> پیش‌فاکتور</button>}
      </div>; })}
    </div> : <div className="empty-state"><div className="empty-icon"><Receipt size={22} /></div><strong>قراردادی تعریف نشده</strong><p>مبلغ و اقساط را وارد کنید تا پیش‌فاکتور هر قسط با یک کلیک ساخته شود.</p></div>}
    {invoices.some(i => !i.milestoneId) && <div className="money-extra">{invoices.filter(i => !i.milestoneId).map(i => <button type="button" key={i.id} className="money-inv" onClick={() => api.invoice(i)}><Chip status={i.status} /><span dir="ltr">{i.number}</span><span>{formatRial(i.totals.payable)}</span></button>)}</div>}
  </section>;
}

/** Company page card: balance, the company's invoices and the goods/services received from it (barter). */
export function CompanyAccountPanel({ companyId, data, api }: { companyId: number; data: AccountingData; api: AccountingApi }) {
  const b = data.balances.find(x => x.companyId === companyId);
  const invoices = data.invoices.filter(i => i.companyId === companyId);
  const items = data.receivedItems.filter(r => r.companyId === companyId);
  const money = invoices.length > 0 || data.payments.some(p => p.companyId === companyId) || !items.length;
  return <section className="panel detail-panel"><div className="panel-head"><div><h2>حساب</h2><p>فاکتورها، دریافتی‌ها و مانده</p></div>
    <div className="pp-actions"><button type="button" className="button-soft" onClick={() => api.payment(null, { companyId })}><Wallet size={16} /> ثبت دریافتی</button><button type="button" className="button-soft" onClick={() => api.received(null, { companyId })}><Gift size={16} /> دریافت کالا/خدمت</button><button type="button" className="button-soft" onClick={() => api.invoice(null, { companyId })}><FilePlus2 size={16} /> پیش‌فاکتور</button></div></div>
    {b && <div className="pp-grid money-balance">
      {b.contractAmount !== null && <div className="pp-line"><span>مبلغ قراردادها</span><b className="cp-num">{formatRial(b.contractAmount)} ریال</b></div>}
      {money && <div className="pp-line"><span>دریافت‌شده</span><b className="cp-num">{formatRial(b.received)} ریال</b></div>}
      {money && <div className="pp-line"><span>قابل وصول از فاکتورهای صادرشده</span><b className="cp-num">{formatRial(b.dueNow)} ریال</b></div>}
      {b.held > 0 && <div className="pp-line"><span>نزد مشتری (کسورات)</span><b className="cp-num">{formatRial(b.held)} ریال</b></div>}
      {b.receivedInKind > 0 && <div className="pp-line"><span>کالا و خدمات دریافتی (تهاتر)</span><b className="cp-num">{formatRial(b.receivedInKind)} <small>ریال · {formatToman(b.receivedInKind)} تومان</small></b></div>}
    </div>}
    {money && <InvoiceTable invoices={invoices} api={api} showCompany={false} />}
    {items.length > 0 && <><h3 className="money-subhead">کالا و خدمات دریافتی</h3><ReceivedTable items={items} api={api} showCompany={false} /></>}
  </section>;
}

/** Project page card: goods/services received from the client in exchange for this project (barter). */
export function ReceivedPanel({ project, data, api }: { project: Ref; data: AccountingData; api: AccountingApi }) {
  const items = data.receivedItems.filter(r => r.projectId === project.id);
  const total = items.reduce((s, r) => s + r.total, 0);
  return <section className="panel detail-panel"><div className="panel-head"><div><h2>تهاتر: کالا و خدمات دریافتی</h2><p>{items.length ? `${formatRial(total)} ریال · ${formatToman(total)} تومان` : "چیزی که در ازای این پروژه از کارفرما گرفته‌اید"}</p></div>
    <div className="pp-actions"><button type="button" className="button-soft" onClick={() => api.received(null, { companyId: project.companyId ?? undefined, projectId: project.id })}><Gift size={16} /> دریافت کالا/خدمت</button></div></div>
    <ReceivedTable items={items} api={api} showCompany={false} />
  </section>;
}
