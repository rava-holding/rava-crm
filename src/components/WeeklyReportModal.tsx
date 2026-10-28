"use client";

import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Mail, X } from "lucide-react";
import { Select } from "@/components/Select";
import type { ClientUser } from "@/components/portal-types";
import { digits, formatDate, formatHours } from "@/lib/dates";

type Preview = { week: { start: string; end: string }; totalMinutes: number; summary: string; alreadySentAt: string | null; clientTasksOpen: { id: number }[]; month: { overCap: boolean; label: string } };

const shift = (iso: string, days: number) => { const d = new Date(`${iso}T12:00:00`); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** Preview + send the weekly report email (with PDF) to a company's client users. */
export function WeeklyReportModal({ companyId, companyName, users, mailConfigured, onClose, onSent }: { companyId: number; companyName: string; users: ClientUser[]; mailConfigured: boolean; onClose: () => void; onSent: (message: string) => void }) {
  const [weekStart, setWeekStart] = useState<string | undefined>();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [to, setTo] = useState<string>((users.find(u => u.isPrimary) ?? users[0])?.email ?? "");
  const [cc, setCc] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [copy, setCopy] = useState(true);
  const [force, setForce] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (start?: string) => {
    try {
      const res = await fetch(`/api/report?companyId=${companyId}${start ? `&weekStart=${start}` : ""}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت پیش‌نمایش");
      setPreview(json); setError(""); setForce(false);
    } catch (e) { setError(e instanceof Error ? e.message : "خطا"); }
  }, [companyId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load the preview for the chosen week
  useEffect(() => { load(weekStart); }, [load, weekStart]);

  async function send(reviewOnly = false) {
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "report.send", payload: { companyId, weekStart: preview?.week.start, note, to, cc: cc.filter(e => e !== to), copyToOwner: copy, force, onlyToOwner: reviewOnly } }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "ارسال ممکن نشد");
      onSent(json.reviewOnly ? `نسخه‌ی بررسی برای خودتان ارسال شد${json.pdf ? "" : " (بدون PDF)"}` : `گزارش برای ${json.recipients.length.toLocaleString("fa-IR")} نفر ارسال شد${json.pdf ? "" : " (بدون PDF)"}`);
    } catch (e) { setError(e instanceof Error ? e.message : "ارسال ممکن نشد"); }
    finally { setBusy(false); }
  }

  const needsForce = !!preview?.alreadySentAt && !force;
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><div className="modal-card" role="dialog" aria-modal="true">
    <div className="modal-top"><div><div className="eyebrow">{companyName}</div><h2>ارسال گزارش هفتگی</h2></div><button className="icon-button" onClick={onClose}><X size={20} /></button></div>
    <div className="modal-form">
      {!mailConfigured && <div className="weekly-warn">ارسال ایمیل روی این سرور پیکربندی نشده است.</div>}
      {!users.length && <div className="weekly-warn">برای این شرکت هنوز کاربر کلاینتی اضافه نشده است.</div>}
      <div className="weekly-week"><button className="icon-button bordered" title="هفته‌ی بعد" onClick={() => preview && setWeekStart(shift(preview.week.start, 7))}><ChevronRight size={18} /></button>
        <strong>{preview ? `${formatDate(preview.week.start)} تا ${formatDate(preview.week.end, true)}` : "..."}</strong>
        <button className="icon-button bordered" title="هفته‌ی قبل" onClick={() => preview && setWeekStart(shift(preview.week.start, -7))}><ChevronLeft size={18} /></button></div>
      {preview ? <>
        <div className="pp-line"><span>مجموع ساعت هفته</span><b>{formatHours(preview.totalMinutes)}</b></div>
        <div><div className="field"><span>خلاصه‌ی خودکار (در ایمیل می‌رود)</span></div><div className="weekly-pre">{preview.summary}</div></div>
        <label className="field"><span>یادداشت شما (اختیاری، بالای ایمیل می‌آید)</span><textarea rows={2} placeholder="مثلاً: این هفته تمرکز روی ... بود." value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="field"><span>گیرنده‌ی اصلی (To)</span><Select value={to} onChange={v => { setTo(v); setCc(c => c.filter(e => e !== v)); }} placeholder="انتخاب گیرنده" options={users.map(u => ({ value: u.email, label: `${u.name || u.email} — ${u.email}${u.isPrimary ? " (اصلی)" : ""}` }))} /></div>
        {users.length > 1 && <div className="field"><span>رونوشت (CC) — اختیاری</span>{users.filter(u => u.email !== to).map(u => <label className="weekly-check" key={u.id}><input type="checkbox" checked={cc.includes(u.email)} onChange={e => setCc(p => e.target.checked ? [...p, u.email] : p.filter(x => x !== u.email))} />{u.name || u.email} <small dir="ltr">{u.email}</small></label>)}</div>}
        <label className="weekly-check"><input type="checkbox" checked={copy} onChange={e => setCopy(e.target.checked)} />یک نسخه (مخفی) برای خودم هم بفرست</label>
        {preview.clientTasksOpen.length > 0 && <div className="pp-line"><span>کارهای منتظر کارفرما در ایمیل می‌آید</span><b>{digits(preview.clientTasksOpen.length)}</b></div>}
        {preview.month.overCap && <div className="weekly-warn">ساعت {preview.month.label} از سقف گذشته؛ در ایمیل «نیازمند تایید» نوشته می‌شود.</div>}
        {preview.alreadySentAt && <label className="weekly-warn weekly-check"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />برای این هفته قبلاً در {formatDate(preview.alreadySentAt, true)} ارسال شده؛ دوباره بفرستم.</label>}
      </> : <div className="loading-state"><div className="spinner" /></div>}
      {error && <div className="login-error">{error}</div>}
      <div className="modal-actions">
        {preview && <a className="button-secondary" href={`/api/report?companyId=${companyId}&weekStart=${preview.week.start}&pdf=1`} target="_blank" rel="noreferrer"><FileText size={16} /> پیش‌نمایش PDF</a>}
        <button className="button-secondary" disabled={busy || !preview || !mailConfigured} onClick={() => send(true)}><Mail size={16} /> فقط برای خودم</button>
        <button className="button-primary" disabled={busy || !preview || !to || !mailConfigured || needsForce} onClick={() => send(false)}><Mail size={17} /> {busy ? "در حال ارسال..." : "ارسال به کارفرما"}</button>
      </div>
    </div>
  </div></div>;
}
