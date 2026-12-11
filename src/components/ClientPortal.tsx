"use client";

import { TagChips } from "@/components/TagInput";
import { Loader } from "@/components/Loader";
import { Fragment, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { BadgeCheck, CalendarDays, Check, CheckCircle2, ClipboardList, Clock3, LogOut, MessageSquare, Printer, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useConfirm } from "@/components/ConfirmDialog";
import { Logo } from "@/components/Logo";
import { Select } from "@/components/Select";
import { ThemeToggle } from "@/components/ThemeToggle";
import { BRAND } from "@/lib/brand";
import { digits, formatDate, formatHours, relativeLabel } from "@/lib/dates";

type Group = { name: string; minutes: number };
type Comment = { id: number; month: string; entryId: number | null; taskId: number | null; authorKind: "client" | "owner"; authorName: string; body: string; createdAt: string };
type Task = { id: number; title: string; dueDate: string; isDone: boolean; status: string; priority: string; ownerSide: "team" | "client"; assignee: string; projectName: string; doneByClient: boolean };
type Report = {
  viewer: { name: string; email: string }; company: { id: number; name: string; monthlyCapHours: number | null; approvalNotRequired: boolean };
  month: string; monthLabel: string; totalMinutes: number; monthMinutes: number; capMinutes: number | null; overCap: boolean;
  byProject: Group[]; byTag: Group[]; tagGroups: { group: string; rows: Group[]; missingMinutes: number }[]; months: { month: string; label: string; minutes: number }[];
  entries: { id: number; workDate: string; projectName: string; minutes: number; description: string; tags: string[] }[];
  tasks: Task[]; comments: Comment[];
  approval: { by: string; email: string; at: string; approvedMinutes: number; changedSince: boolean } | null;
};

export function ClientPortal({ companyId }: { companyId: number }) {
  const router = useRouter();
  const [month, setMonth] = useState<string | undefined>();
  const [data, setData] = useState<Report | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [tab, setTab] = useState<"hours" | "tasks">("hours");
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState("");
  const [open, setOpen] = useState<string | null>(null); // "month" | "e<id>" | "t<id>"
  const [draft, setDraft] = useState("");
  const { ask, dialog: confirmDialog } = useConfirm();

  const load = useCallback(async (m?: string) => {
    setRefreshing(true);
    try {
      const res = await fetch(`/api/client/report?companyId=${companyId}${m ? `&month=${m}` : ""}`, { cache: "no-store" });
      if (res.status === 401) { router.replace("/client/login"); return; }
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت گزارش");
      setData(json); setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در دریافت گزارش"); }
    finally { setRefreshing(false); }
  }, [companyId, router]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch; state is set after the await
  useEffect(() => { load(month); }, [load, month]);
  useEffect(() => { if (toast) { const t = setTimeout(() => setToast(""), 3200); return () => clearTimeout(t); } }, [toast]);

  async function act(body: Record<string, unknown>, success: string) {
    setBusy(true);
    try {
      const res = await fetch("/api/client/action", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ companyId, month: data?.month, ...body }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در ثبت درخواست");
      setToast(success); setDraft(""); setOpen(null); await load(month);
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در ثبت درخواست"); }
    finally { setBusy(false); }
  }

  async function confirmApprove() {
    if (!data) return;
    const ok = await ask({
      title: `تأیید گزارش ${data.monthLabel}؟`,
      description: `مجموع ${formatHours(data.monthMinutes)} ساعت برای این ماه ثبت و تأیید می‌شود.`,
      confirmLabel: "تأیید گزارش",
      tone: "primary",
    });
    if (ok) void act({ action: "approve" }, "گزارش تأیید شد");
  }

  if (error && !data) return <main className="login-shell"><div className="login-card"><div className="login-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{error}</span></div><div className="modal-actions"><button type="button" className="button-primary" onClick={() => void load(month)}><RotateCcw size={15} /> تلاش مجدد</button><form method="post" action="/api/client/logout"><button className="button-secondary" type="submit">خروج</button></form></div></div></main>;
  if (!data) return <main className="login-shell"><div className="loading-state"><Loader />در حال آماده‌سازی گزارش…</div></main>;

  const monthOptions = data.months.some(m => m.month === data.month) ? data.months : [{ month: data.month, label: data.monthLabel, minutes: 0 }, ...data.months];
  const pct = data.capMinutes ? Math.min(100, Math.round((data.monthMinutes / data.capMinutes) * 100)) : 0;
  const commentsFor = (k: string) => data.comments.filter(c => (k === "month" ? !c.entryId && !c.taskId : k[0] === "e" ? c.entryId === Number(k.slice(1)) : c.taskId === Number(k.slice(1))));
  const myTasks = data.tasks.filter(t => t.ownerSide === "client"), teamTasks = data.tasks.filter(t => t.ownerSide === "team");

  const thread = (key: string) => <div className="cp-thread">
    {commentsFor(key).map(c => <div key={c.id} className={`cp-comment ${c.authorKind}`}><strong>{c.authorName}</strong><span>{formatDate(c.createdAt)}</span><p>{c.body}</p></div>)}
    {open === key && <form className="cp-comment-form" onSubmit={e => { e.preventDefault(); void act({ action: "comment", entryId: key[0] === "e" ? Number(key.slice(1)) : undefined, taskId: key[0] === "t" ? Number(key.slice(1)) : undefined, body: draft }, "کامنت ثبت شد"); }}>
      <textarea
        autoFocus
        rows={2}
        required
        maxLength={2000}
        placeholder="کامنت یا سوال خود را بنویسید…"
        value={draft}
        onChange={e => setDraft(e.target.value)}
        onKeyDown={e => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && draft.trim() && !busy) {
            e.preventDefault();
            void act({ action: "comment", entryId: key[0] === "e" ? Number(key.slice(1)) : undefined, taskId: key[0] === "t" ? Number(key.slice(1)) : undefined, body: draft }, "کامنت ثبت شد");
          }
        }}
      />
      <div><button type="button" className="button-secondary" onClick={() => { setOpen(null); setDraft(""); }}>انصراف</button><button type="submit" className="button-primary" disabled={busy || !draft.trim()}>{busy ? "در حال ثبت…" : "ثبت"}</button></div>
    </form>}
  </div>;
  const commentBtn = (key: string) => <button type="button" className="icon-button tiny cp-comment-btn" aria-label="کامنت‌ها" data-tip="کامنت" onClick={() => { setOpen(open === key ? null : key); setDraft(""); }}><MessageSquare size={15} />{commentsFor(key).length > 0 && <small className="cp-count">{digits(commentsFor(key).length)}</small>}</button>;

  return <div className="cp-shell">
    <a href="#portal-main" className="skip-link">پرش به محتوای اصلی</a>
    <header className="cp-top">
      <div className="brand"><div className="brand-mark"><Logo /></div><div><div className="brand-name">{data.company.name}</div><div className="brand-sub">گزارش کار · {BRAND.name}</div></div></div>
      <div className="cp-top-actions">
        <span className="cp-viewer">{data.viewer.name || data.viewer.email}</span>
        <button type="button" className="icon-button bordered" aria-label="چاپ یا ذخیره PDF" data-tip="چاپ / ذخیره PDF" onClick={() => window.print()}><Printer size={17} /></button>
        <ThemeToggle />
        <form method="post" action="/api/client/logout"><button className="icon-button bordered" type="submit" aria-label="خروج" data-tip="خروج"><LogOut size={17} /></button></form>
      </div>
    </header>
    <main id="portal-main" className={`cp-main ${refreshing ? "is-refreshing" : ""}`}>
      {error && <div className="error-banner" role="alert"><span className="error-banner-text"><TriangleAlert size={16} aria-hidden="true" />{error}</span><button type="button" aria-label="بستن پیام خطا" onClick={() => setError("")}><X size={16} /></button></div>}
      <div className="cp-bar">
        <div className="cp-tabs" role="tablist" aria-label="بخش‌های پورتال">
          <button type="button" role="tab" aria-selected={tab === "hours"} className={tab === "hours" ? "filter-active" : ""} onClick={() => setTab("hours")}><Clock3 size={16} /> ساعت‌ها</button>
          <button type="button" role="tab" aria-selected={tab === "tasks"} className={tab === "tasks" ? "filter-active" : ""} onClick={() => setTab("tasks")}><ClipboardList size={16} /> کارها{myTasks.some(t => !t.isDone) && <small className="cp-dot" aria-label="دارای کار باز" />}</button>
        </div>
        {refreshing && <Loader size={20} />}
      </div>

      {tab === "hours" ? <>
        <div className="cp-month-row"><label className="field"><span>ماه</span><Select value={data.month} onChange={setMonth} options={monthOptions.map(m => ({ value: m.month, label: m.label }))} /></label></div>
        <div className="stats-grid cp-stats">
          <div className="stat-card"><div className="stat-label">ساعت {data.monthLabel}</div><div className="stat-value">{formatHours(data.monthMinutes)}<span className="unit">ساعت</span></div>{data.capMinutes ? <><div className="progress-track cp-cap"><div style={{ width: `${pct}%`, backgroundColor: data.overCap ? "var(--danger)" : "var(--primary-solid)" }} /></div><div className="stat-foot">{data.overCap ? `از سقف ${digits(data.company.monthlyCapHours!)} ساعت گذشته` : `${digits(pct)}٪ از سقف ${digits(data.company.monthlyCapHours!)} ساعت`}</div></> : <div className="stat-foot">ساعت کار ثبت‌شده</div>}</div>
          <div className="stat-card"><div className="stat-label">مجموع کل</div><div className="stat-value">{formatHours(data.totalMinutes)}<span className="unit">ساعت</span></div><div className="stat-foot">از ابتدای همکاری</div></div>
          <div className="stat-card cp-list-card"><div className="stat-label">به تفکیک پروژه</div>{data.byProject.length ? data.byProject.map(p => <div className="cp-row" key={p.name}><span>{p.name}</span><b>{formatHours(p.minutes)}<span className="unit">ساعت</span></b></div>) : <div className="stat-foot">—</div>}</div>
          {data.tagGroups.map(g => <div className="stat-card cp-list-card" key={g.group}><div className="stat-label">به تفکیک {g.group}</div>{g.rows.map(p => <div className="cp-row" key={p.name}><span>{p.name}</span><b>{formatHours(p.minutes)}<span className="unit">ساعت</span></b></div>)}{g.missingMinutes > 0 && <div className="cp-row"><span>بدون {g.group}</span><b>{formatHours(g.missingMinutes)}<span className="unit">ساعت</span></b></div>}</div>)}
          {data.byTag.length > 0 && <div className="stat-card cp-list-card"><div className="stat-label">به تفکیک برچسب</div>{data.byTag.map(p => <div className="cp-row" key={p.name}><span>{p.name}</span><b>{formatHours(p.minutes)}<span className="unit">ساعت</span></b></div>)}</div>}
        </div>

        {!data.company.approvalNotRequired && <section className={`panel cp-approval ${data.approval && !data.approval.changedSince ? "ok" : data.overCap ? "warn" : ""}`}>
          {data.approval && !data.approval.changedSince ? <><BadgeCheck size={22} aria-hidden="true" /><div><strong>این ماه تأیید شده است</strong><p>{data.approval.by} · {formatDate(data.approval.at, true)} · {formatHours(data.approval.approvedMinutes)} ساعت</p></div></>
            : <><div className="cp-approval-text">{data.overCap ? <TriangleAlert size={22} aria-hidden="true" /> : <CheckCircle2 size={22} aria-hidden="true" />}<div><strong>{data.approval?.changedSince ? "بعد از تأیید قبلی، ساعت‌های این ماه تغییر کرده است" : data.overCap ? "ساعت این ماه از سقف قرارداد گذشته و نیازمند تأیید شماست" : "گزارش این ماه منتظر تأیید شماست"}</strong>{data.approval?.changedSince && <p>تأیید قبلی: {data.approval.by} · {formatHours(data.approval.approvedMinutes)} ساعت</p>}</div></div>
              {data.monthMinutes > 0 && <button type="button" className="button-primary" disabled={busy} onClick={() => void confirmApprove()}><Check size={17} /> تأیید گزارش {data.monthLabel}</button>}</>}
        </section>}

        <section className="panel detail-panel"><div className="panel-head"><div><h2>ورودی‌های {data.monthLabel}</h2><p>هر ردیف یک بازهٔ کار ثبت‌شده است.</p></div></div>
          {data.entries.length ? <div className="cp-table-wrap"><table className="cp-table cp-entries-table"><thead><tr><th>تاریخ</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th><th className="th-actions"><span className="sr-only">کامنت</span></th></tr></thead><tbody>
            {data.entries.map(e => <Fragment key={e.id}><tr><td>{formatDate(e.workDate)}</td><td>{e.projectName}</td><td className="cp-num">{formatHours(e.minutes)}</td><td className="cp-desc">{e.description || "—"} <TagChips tags={e.tags} /></td><td>{commentBtn(`e${e.id}`)}</td></tr>
              {(open === `e${e.id}` || commentsFor(`e${e.id}`).length > 0) && <tr className="cp-thread-row"><td colSpan={5}>{thread(`e${e.id}`)}</td></tr>}</Fragment>)}
          </tbody></table></div> : <div className="empty-state"><div className="empty-icon"><CalendarDays size={22} /></div><strong>ساعتی در این ماه ثبت نشده</strong></div>}
        </section>
        <section className="panel detail-panel"><div className="panel-head"><div><h2>کامنت دربارهٔ این ماه</h2><p>سوال یا توضیح شما برای تیم</p></div><button type="button" className="button-soft" onClick={() => { setOpen("month"); setDraft(""); }}><MessageSquare size={16} /> کامنت جدید</button></div>{thread("month")}</section>
      </> : <>
        <section className="panel detail-panel"><div className="panel-head"><div><h2>کارهای شما</h2><p>مواردی که از شما منتظریم. بعد از انجام، تیک بزنید.</p></div></div>
          {myTasks.length ? myTasks.map(t => <div className="cp-task" key={t.id}>{t.status === "لغوشده" ? <span className="cp-cancelled">لغوشده</span> : <button type="button" className={`task-check ${t.isDone ? "checked" : ""}`} aria-label={t.isDone ? "باز کردن کار" : "تکمیل کار"} disabled={busy} data-tip={t.isDone ? "باز کردن" : "انجام شد"} onClick={() => void act({ action: "task.toggle", taskId: t.id, isDone: !t.isDone }, t.isDone ? "کار باز شد" : "ثبت شد: انجام شد")}>{t.isDone && <Check size={12} strokeWidth={3} />}</button>}<div><div className={`task-name ${t.isDone ? "struck" : ""}`}>{t.title}</div><div className="cp-task-meta">{t.projectName}{t.assignee ? ` · ${t.assignee}` : ""}{t.dueDate && !t.isDone ? ` · ${relativeLabel(t.dueDate)}` : ""}{t.isDone && t.status !== "لغوشده" && t.doneByClient ? " · توسط شما انجام شد" : ""}</div></div>{commentBtn(`t${t.id}`)}<div className="cp-task-thread">{(open === `t${t.id}` || commentsFor(`t${t.id}`).length > 0) && thread(`t${t.id}`)}</div></div>) : <div className="empty-state"><div className="empty-icon"><CheckCircle2 size={22} /></div><strong>کاری از شما در انتظار نیست</strong></div>}
        </section>
        <section className="panel detail-panel"><div className="panel-head"><div><h2>کارهای ما</h2><p>آنچه تیم روی آن کار می‌کند</p></div></div>
          {teamTasks.length ? teamTasks.map(t => <div className="cp-task" key={t.id}>{t.status === "لغوشده" ? <span className="cp-cancelled">لغوشده</span> : <span className={`cp-state ${t.isDone ? "done" : ""}`}>{t.isDone ? <Check size={12} strokeWidth={3} /> : null}</span>}<div><div className={`task-name ${t.isDone ? "struck" : ""}`}>{t.title}</div><div className="cp-task-meta">{t.projectName}{t.dueDate && !t.isDone ? ` · ${relativeLabel(t.dueDate)}` : ""}</div></div>{commentBtn(`t${t.id}`)}<div className="cp-task-thread">{(open === `t${t.id}` || commentsFor(`t${t.id}`).length > 0) && thread(`t${t.id}`)}</div></div>) : <div className="empty-state"><div className="empty-icon"><ClipboardList size={22} /></div><strong>موردی برای نمایش نیست</strong></div>}
        </section>
      </>}
    </main>
    {confirmDialog}
    {toast && <div className="toast" role="status" aria-live="polite"><CheckCircle2 size={18} aria-hidden="true" /><span>{toast}</span></div>}
  </div>;
}
