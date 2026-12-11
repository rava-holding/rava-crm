"use client";

import { useState } from "react";
import { BadgeCheck, BarChart3, Check, Clock3, Copy, Mail, MessageSquare, Plus, Star, Trash2, UserPlus } from "lucide-react";
import type { ClientUser, ReportApproval, ReportComment, ReportEmail, TimeEntry } from "@/components/portal-types";
import { currentMonth, formatDate, formatHours, jalaliMonth, monthLabel } from "@/lib/dates";

type Props = {
  company: { id: number; name: string; monthlyCapHours: number | null; approvalNotRequired: boolean };
  entries: TimeEntry[]; users: ClientUser[]; comments: ReportComment[]; approvals: ReportApproval[]; emails: ReportEmail[];
  mailConfigured: boolean; taskTitle: (id: number) => string;
  onOpen: () => void; onAddTime: () => void; onWeekly: () => void; onInvite: () => void; onRemoveUser: (u: ClientUser) => void; onSetPrimary: (u: ClientUser) => void;
  onReply: (body: string, month: string) => Promise<boolean>; onCopied: (msg: string) => void;
};

/** Hours, client access, approvals and comments for one company (company page). */
export function CompanyPortalPanel({ company, entries, users, comments, approvals, emails, mailConfigured, taskTitle, onOpen, onAddTime, onWeekly, onInvite, onRemoveUser, onSetPrimary, onReply, onCopied }: Props) {
  const [reply, setReply] = useState("");
  const [copiedLink, setCopiedLink] = useState(false);
  const mine = entries.filter(e => e.companyId === company.id);
  const now = currentMonth();
  const byMonth = new Map<string, number>();
  for (const e of mine) byMonth.set(jalaliMonth(e.workDate), (byMonth.get(jalaliMonth(e.workDate)) ?? 0) + e.minutes);
  const months = [...new Set([now, ...byMonth.keys()])].sort().reverse().slice(0, 6);
  const monthMinutes = byMonth.get(now) ?? 0;
  const cap = company.monthlyCapHours ? company.monthlyCapHours * 60 : 0;
  const people = new Map<string, number>();
  for (const e of mine) if (jalaliMonth(e.workDate) === now) people.set(e.person, (people.get(e.person) ?? 0) + e.minutes);
  const approvalOf = (m: string) => approvals.filter(a => a.companyId === company.id && a.month === m)[0];
  const lastEmail = emails.find(x => x.companyId === company.id);
  const thread = comments.filter(c => c.companyId === company.id).slice(-12);
  const loginUrl = typeof window === "undefined" ? "" : `${window.location.origin}/client/login`;

  async function copyLoginUrl() {
    try {
      await navigator.clipboard.writeText(loginUrl);
      setCopiedLink(true);
      onCopied("لینک ورود کارفرما کپی شد");
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {}
  }

  async function submitReply() {
    if (reply.trim() && await onReply(reply, now)) setReply("");
  }

  return <>
    <section className="panel detail-panel">
      <div className="panel-head">
        <div><h2>گزارش‌ها</h2><p>ساعت کار، تأیید ماه‌ها و ارسال گزارش به کارفرما</p></div>
        <div className="pp-actions">
          <button type="button" className="button-soft" onClick={onOpen}><BarChart3 size={16} /> ورود به گزارش‌ها</button>
          <button type="button" className="button-soft" onClick={onAddTime}><Clock3 size={16} /> ثبت ساعت</button>
          <button type="button" className="button-primary" onClick={onWeekly}><Mail size={16} /> ارسال گزارش</button>
        </div>
      </div>
      <div className="pp-grid">
        <div className="pp-line"><span>{monthLabel(now)}</span><b className="cp-num">{formatHours(monthMinutes)}{cap ? ` از ${formatHours(cap)}` : ""} ساعت</b></div>
        {cap > 0 && <div className="progress-track"><div style={{ width: `${Math.min(100, Math.round((monthMinutes / cap) * 100))}%`, backgroundColor: monthMinutes > cap ? "var(--danger)" : "var(--primary-solid)" }} /></div>}
        {[...people].map(([n, m]) => <div className="pp-line" key={n}><span>{n}</span><b className="cp-num">{formatHours(m)}</b></div>)}
        <div className="pp-grid">{months.map(m => { const a = approvalOf(m), minutes = byMonth.get(m) ?? 0; return <div className="pp-line" key={m}><span>{monthLabel(m)} · {formatHours(minutes)} ساعت</span>
          {a ? <span className={`pp-chip ${a.approvedMinutes === minutes ? "ok" : "warn"}`}><BadgeCheck size={14} />{a.approvedMinutes === minutes ? `تأیید ${a.approverName || a.approverEmail}` : "پس از تأیید تغییر کرده"}</span> : minutes && !company.approvalNotRequired ? <span className="pp-chip warn">منتظر تأیید</span> : null}</div>; })}</div>
        <div className="pp-line"><small>{lastEmail ? `آخرین گزارش هفتگی: ${formatDate(lastEmail.sentAt, true)}` : "هنوز گزارش هفتگی ارسال نشده است"}</small></div>
      </div>
    </section>

    <section className="panel detail-panel">
      <div className="panel-head">
        <div><h2>دسترسی کارفرما</h2><p>با ایمیل و لینک یک‌بارمصرف وارد می‌شوند</p></div>
        <button type="button" className="icon-button bordered" aria-label="افزودن کاربر کارفرما" data-tip="افزودن کاربر" onClick={onInvite}><UserPlus size={18} /></button>
      </div>
      {users.length ? users.map(u => (
        <div className="pp-user" key={u.id}>
          <div>
            <strong>{u.name || u.email}{u.isPrimary && <span className="pp-chip ok pp-primary"><Star size={12} /> گیرندهٔ اصلی</span>}</strong>
            <span dir="ltr" className="ltr-inline">{u.email}</span>
            <span>{u.lastLoginAt ? `آخرین ورود: ${formatDate(u.lastLoginAt, true)}` : "هنوز وارد نشده"}</span>
          </div>
          <div className="row-actions">
            {!u.isPrimary && users.length > 1 && <button type="button" className="icon-button tiny" aria-label="تنظیم به‌عنوان گیرندهٔ اصلی" data-tip="گیرندهٔ اصلی گزارش شود (بقیه CC)" onClick={() => onSetPrimary(u)}><Star size={15} /></button>}
            <button type="button" className="icon-button tiny danger-on-hover" aria-label={`لغو دسترسی ${u.name || u.email}`} data-tip="لغو دسترسی" onClick={() => onRemoveUser(u)}><Trash2 size={15} /></button>
          </div>
        </div>
      )) : (
        <div className="empty-state">
          <div className="empty-icon"><UserPlus size={22} /></div>
          <strong>کاربری اضافه نشده</strong>
          <p>ایمیل کارفرما را اضافه کنید تا بتواند گزارش را ببیند.</p>
        </div>
      )}
      <div className="pp-actions pp-actions-spaced">
        <button type="button" className="button-secondary" onClick={onInvite}><Plus size={16} /> کاربر جدید</button>
        <button type="button" className="button-secondary" onClick={() => void copyLoginUrl()}>
          {copiedLink ? <Check size={16} /> : <Copy size={16} />}
          {copiedLink ? "کپی شد" : "کپی لینک ورود کارفرما"}
        </button>
      </div>
      {!mailConfigured && <p className="weekly-warn pp-actions-spaced">ارسال ایمیل روی این سرور تنظیم نشده؛ لینک ورود ارسال نمی‌شود.</p>}
    </section>

    <section className="panel detail-panel">
      <div className="panel-head"><div><h2>کامنت‌های کارفرما</h2><p>گفتگو روی گزارش‌ها و کارها</p></div></div>
      <div className="pp-grid">{thread.length ? thread.map(c => <div key={c.id} className={`pp-comment ${c.authorKind}`}><b>{c.authorName}</b><small>{formatDate(c.createdAt)}{c.month ? ` · ${monthLabel(c.month)}` : ""}{c.taskId ? ` · کار «${taskTitle(c.taskId)}»` : ""}{c.entryId ? " · روی یک ورودی" : ""}</small><p>{c.body}</p></div>) : <div className="empty-state"><div className="empty-icon"><MessageSquare size={22} /></div><strong>هنوز کامنتی نیست</strong></div>}</div>
      <form className="pp-reply" onSubmit={e => { e.preventDefault(); void submitReply(); }}>
        <textarea
          rows={2}
          placeholder="پاسخ یا یادداشت برای کارفرما…"
          value={reply}
          onChange={e => setReply(e.target.value)}
          onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void submitReply(); } }}
        />
        <div className="composer-foot">
          <span className="composer-hint">برای کارفرما نمایان است</span>
          <button className="button-primary" type="submit" disabled={!reply.trim()}>ارسال پاسخ</button>
        </div>
      </form>
    </section>
  </>;
}
