"use client";

import { useState } from "react";
import { BadgeCheck, BarChart3, Clock3, Copy, Mail, MessageSquare, Plus, Star, Trash2, UserPlus } from "lucide-react";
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

  return <>
    <section className="panel detail-panel"><div className="panel-head"><div><h2>گزارش‌ها</h2><p>ساعت کار، تایید ماه‌ها و ارسال گزارش به کارفرما</p></div>
      <div className="pp-actions"><button className="button-soft" onClick={onOpen}><BarChart3 size={16} /> ورود به گزارش‌ها</button><button className="button-soft" onClick={onAddTime}><Clock3 size={16} /> ثبت ساعت</button><button className="button-primary" onClick={onWeekly}><Mail size={16} /> ارسال گزارش</button></div></div>
      <div className="pp-grid">
        <div className="pp-line"><span>{monthLabel(now)}</span><b>{formatHours(monthMinutes)}{cap ? ` از ${formatHours(cap)}` : ""}</b></div>
        {cap > 0 && <div className="progress-track"><div style={{ width: `${Math.min(100, Math.round((monthMinutes / cap) * 100))}%`, backgroundColor: monthMinutes > cap ? "var(--danger)" : "var(--primary-solid)" }} /></div>}
        {[...people].map(([n, m]) => <div className="pp-line" key={n}><span>{n}</span><b>{formatHours(m)}</b></div>)}
        <div className="pp-grid">{months.map(m => { const a = approvalOf(m), minutes = byMonth.get(m) ?? 0; return <div className="pp-line" key={m}><span>{monthLabel(m)} · {formatHours(minutes)}</span>
          {a ? <span className={`pp-chip ${a.approvedMinutes === minutes ? "ok" : "warn"}`}><BadgeCheck size={14} />{a.approvedMinutes === minutes ? `تایید ${a.approverName || a.approverEmail}` : "پس از تایید تغییر کرده"}</span> : minutes && !company.approvalNotRequired ? <span className="pp-chip warn">منتظر تایید</span> : null}</div>; })}</div>
        <div className="pp-line"><small>{lastEmail ? `آخرین گزارش هفتگی: ${formatDate(lastEmail.sentAt, true)}` : "هنوز گزارش هفتگی ارسال نشده"}</small></div>
      </div></section>

    <section className="panel detail-panel"><div className="panel-head"><div><h2>دسترسی کارفرما</h2><p>با ایمیل و لینک یک‌بارمصرف وارد می‌شوند</p></div><button className="icon-button bordered" data-tip="افزودن کاربر" onClick={onInvite}><UserPlus size={18} /></button></div>
      {users.length ? users.map(u => <div className="pp-user" key={u.id}><div><strong>{u.name || u.email}{u.isPrimary && <span className="pp-chip ok pp-primary"><Star size={12} /> گیرنده‌ی اصلی</span>}</strong><span dir="ltr">{u.email}</span><span>{u.lastLoginAt ? `آخرین ورود: ${formatDate(u.lastLoginAt, true)}` : "هنوز وارد نشده"}</span></div><div className="pp-actions">{!u.isPrimary && users.length > 1 && <button className="icon-button tiny" data-tip="گیرنده‌ی اصلی گزارش هفتگی شود (بقیه CC)" onClick={() => onSetPrimary(u)}><Star size={15} /></button>}<button className="icon-button tiny danger-on-hover" data-tip="لغو دسترسی" onClick={() => onRemoveUser(u)}><Trash2 size={15} /></button></div></div>)
        : <div className="empty-state"><div className="empty-icon"><UserPlus size={23} /></div><strong>کاربری اضافه نشده</strong><p>ایمیل کارفرما را اضافه کنید تا بتواند گزارش را ببیند.</p></div>}
      <div className="pp-actions" style={{ marginTop: 12 }}><button className="button-secondary" onClick={onInvite}><Plus size={16} /> کاربر جدید</button><button className="button-secondary" onClick={async () => { try { await navigator.clipboard.writeText(loginUrl); onCopied("لینک ورود کپی شد"); } catch {} }}><Copy size={16} /> کپی لینک ورود کارفرما</button></div>
      {!mailConfigured && <p className="weekly-warn" style={{ marginTop: 10 }}>ارسال ایمیل روی این سرور تنظیم نشده؛ لینک ورود نمی‌رسد.</p>}
    </section>

    <section className="panel detail-panel"><div className="panel-head"><div><h2>کامنت‌های کارفرما</h2><p>گفتگو روی گزارش‌ها و کارها</p></div></div>
      <div className="pp-grid">{thread.length ? thread.map(c => <div key={c.id} className={`pp-comment ${c.authorKind}`}><b>{c.authorName}</b><small>{formatDate(c.createdAt)}{c.month ? ` · ${monthLabel(c.month)}` : ""}{c.taskId ? ` · کار «${taskTitle(c.taskId)}»` : ""}{c.entryId ? " · روی یک ورودی" : ""}</small><p>{c.body}</p></div>) : <div className="empty-state"><div className="empty-icon"><MessageSquare size={23} /></div><strong>هنوز کامنتی نیست</strong></div>}</div>
      <form className="pp-reply" onSubmit={async e => { e.preventDefault(); if (reply.trim() && await onReply(reply, now)) setReply(""); }}>
        <textarea rows={2} placeholder="پاسخ یا یادداشت برای کارفرما..." value={reply} onChange={e => setReply(e.target.value)} />
        <div className="pp-actions"><button className="button-primary" type="submit" disabled={!reply.trim()}>ارسال پاسخ (برای کارفرما نمایان است)</button></div></form>
    </section>
  </>;
}
