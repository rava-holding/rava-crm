"use client";

import { Loader } from "@/components/Loader";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, FileText, Mail, TriangleAlert, X } from "lucide-react";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { Select } from "@/components/Select";
import type { ClientUser } from "@/components/portal-types";
import { digits, formatDate, formatHours, shiftPeriod, todayISO, type Period, type PeriodKind } from "@/lib/dates";

type Available = { id: number; projectName: string; kind: string; title: string; date: string; length: number };
type Preview = {
  period: Period; totalMinutes: number; summary: string; alreadySentAt: string | null;
  clientTasksOpen: { id: number }[]; completedTasks: { id: number }[]; month: { overCap: boolean; label: string };
  activities: { available: Available[] }; tagGroups: { group: string }[];
};

const NO_SECTION = "none";
const storageKey = (companyId: number) => `rava.report.sectionBy.${companyId}`;
const readSection = (companyId: number) => { try { return localStorage.getItem(storageKey(companyId)) || NO_SECTION; } catch { return NO_SECTION; } };

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: "week", label: "هفتگی" }, { value: "month", label: "ماهانه" }, { value: "quarter", label: "فصلی" },
  { value: "all", label: "جامع (کل دوران)" }, { value: "custom", label: "بازهٔ دلخواه" },
];

/** Preview + send a client report (week / month / season / whole engagement / custom) with the chosen activities and a PDF. */
export function ReportModal({ companyId, companyName, users, mailConfigured, onClose, onSent }: { companyId: number; companyName: string; users: ClientUser[]; mailConfigured: boolean; onClose: () => void; onSent: (message: string) => void }) {
  const [kind, setKind] = useState<PeriodKind>("week");
  const [anchor, setAnchor] = useState<string | undefined>();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState(todayISO());
  const [preview, setPreview] = useState<Preview | null>(null);
  const [acts, setActs] = useState<number[]>([]);
  const [to, setTo] = useState<string>((users.find(u => u.isPrimary) ?? users[0])?.email ?? "");
  const [cc, setCc] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [copy, setCopy] = useState(true);
  const [sectionPick, setSectionPick] = useState(() => readSection(companyId));
  const [force, setForce] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) { e.preventDefault(); onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const sectionOptions = [{ value: NO_SECTION, label: "بدون بخش‌بندی" }, ...(preview?.tagGroups ?? []).map(g => ({ value: g.group, label: g.group })), { value: "project", label: "پروژه" }];
  const sectionBy = !preview || sectionOptions.some(o => o.value === sectionPick) ? sectionPick : NO_SECTION;
  const sectionParam = sectionBy === NO_SECTION ? undefined : sectionBy;
  const pickSection = (v: string) => { setSectionPick(v); try { localStorage.setItem(storageKey(companyId), v); } catch {} };

  const query = useMemo(() => {
    const q = new URLSearchParams({ companyId: String(companyId), kind });
    if (anchor) q.set("anchor", anchor);
    if (sectionParam) q.set("sectionBy", sectionParam);
    if (kind === "custom") { if (from) q.set("from", from); if (until) q.set("until", until); }
    return q;
  }, [companyId, kind, anchor, from, until, sectionParam]);

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/report?${query}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت پیش‌نمایش");
      setPreview(json); setError(""); setForce(false);
    } catch (e) { setError(e instanceof Error ? e.message : "خطا"); }
  }, [query]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load the preview for the chosen period
  useEffect(() => { load(); }, [load]);

  const stepped = kind === "week" || kind === "month" || kind === "quarter";
  const available = preview?.activities.available ?? [];
  const chosen = acts.filter(id => available.some(a => a.id === id));

  async function send(reviewOnly = false) {
    setBusy(true); setError("");
    try {
      const payload = { companyId, kind, anchor, from: kind === "custom" ? from : undefined, until: kind === "custom" ? until : undefined, activityIds: chosen, sectionBy: sectionParam, note, to, cc: cc.filter(e => e !== to), copyToOwner: copy, force, onlyToOwner: reviewOnly };
      const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "report.send", payload }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "ارسال ممکن نشد");
      onSent(json.reviewOnly ? `نسخهٔ بررسی برای خودتان ارسال شد${json.pdf ? "" : " (بدون PDF)"}` : `گزارش برای ${json.recipients.length.toLocaleString("fa-IR")} نفر ارسال شد${json.pdf ? "" : " (بدون PDF)"}`);
    } catch (e) { setError(e instanceof Error ? e.message : "ارسال ممکن نشد"); }
    finally { setBusy(false); }
  }

  const needsForce = !!preview?.alreadySentAt && !force;
  const pdfHref = `/api/report?${query}&pdf=1${chosen.length ? `&activityIds=${chosen.join(",")}` : ""}`;
  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}><div className="modal-card modal-medium" role="dialog" aria-modal="true" aria-labelledby="report-modal-title">
    <div className="modal-top"><div><div className="eyebrow">{companyName}</div><h2 id="report-modal-title">ارسال گزارش به کارفرما</h2></div><button type="button" className="icon-button" aria-label="بستن پنجره" disabled={busy} onClick={onClose}><X size={20} /></button></div>
    <div className="modal-form">
      {!mailConfigured && <div className="weekly-warn">ارسال ایمیل روی این سرور پیکربندی نشده است.</div>}
      {!users.length && <div className="weekly-warn">برای این شرکت هنوز کاربر کلاینتی اضافه نشده است.</div>}
      <div className="form-row">
        <div className="field"><span>نوع گزارش</span><Select value={kind} onChange={v => { setKind(v as PeriodKind); setAnchor(undefined); setActs([]); }} options={KINDS} /></div>
        <div className="field"><span>بخش‌بندی جزئیات</span><Select value={sectionBy} onChange={pickSection} options={sectionOptions} /></div>
      </div>
      {stepped && <div className="weekly-week weekly-week-bar">
        <button type="button" className="icon-button bordered" aria-label="بازهٔ بعدی" data-tip="بعدی" onClick={() => preview && setAnchor(shiftPeriod(preview.period, 1).start)}><ChevronRight size={18} /></button>
        <strong>{preview ? preview.period.label : "…"}</strong>
        <button type="button" className="icon-button bordered" aria-label="بازهٔ قبلی" data-tip="قبلی" onClick={() => preview && setAnchor(shiftPeriod(preview.period, -1).start)}><ChevronLeft size={18} /></button>
      </div>}
      {kind === "custom" && <div className="form-row"><div className="field"><span>از تاریخ</span><JalaliDateInput value={from} onChange={setFrom} /></div><div className="field"><span>تا تاریخ</span><JalaliDateInput value={until} onChange={setUntil} /></div></div>}
      {kind === "all" && preview && <div className="pp-line"><span>بازهٔ گزارش</span><b>{preview.period.label}</b></div>}
      {preview ? <>
        <div className="pp-summary-strip">
          <div className="pp-line"><span>مجموع ساعت ثبت‌شده</span><b className="cp-num">{formatHours(preview.totalMinutes)} ساعت</b></div>
          {preview.clientTasksOpen.length > 0 && <div className="pp-line"><span>کارهای منتظر کارفرما در ایمیل</span><b className="cp-num">{digits(preview.clientTasksOpen.length)} مورد</b></div>}
          {preview.completedTasks.length > 0 && <div className="pp-line"><span>کارهای انجام‌شده در ایمیل</span><b className="cp-num">{digits(preview.completedTasks.length)} مورد</b></div>}
        </div>
        {available.length > 0 && <div className="field"><span>فعالیت‌هایی که در گزارش بیایند (فقط موارد تیک‌خورده ارسال می‌شوند)</span>
          {available.map(a => <label className="weekly-check" key={a.id}><input type="checkbox" checked={acts.includes(a.id)} onChange={e => setActs(p => e.target.checked ? [...p, a.id] : p.filter(x => x !== a.id))} /><span>{a.title} <small>{formatDate(a.date, true)} · {a.projectName} · {digits(a.length)} کاراکتر</small></span></label>)}</div>}
        <div className="field"><span>خلاصهٔ خودکار (در متن ایمیل)</span><div className="weekly-pre">{preview.summary}</div></div>
        <label className="field"><span>یادداشت شما (اختیاری، بالای ایمیل می‌آید)</span><textarea rows={2} placeholder="مثلاً: این گزارش جمع‌بندی کارهای انجام‌شده تا امروز است." value={note} onChange={e => setNote(e.target.value)} /></label>
        <div className="field"><span>گیرندهٔ اصلی (To)</span><Select value={to} onChange={v => { setTo(v); setCc(c => c.filter(e => e !== v)); }} placeholder="انتخاب گیرنده" options={users.map(u => ({ value: u.email, label: `${u.name || u.email} — ${u.email}${u.isPrimary ? " (اصلی)" : ""}` }))} /></div>
        {users.length > 1 && <div className="field"><span>رونوشت (CC) — اختیاری</span>{users.filter(u => u.email !== to).map(u => <label className="weekly-check" key={u.id}><input type="checkbox" checked={cc.includes(u.email)} onChange={e => setCc(p => e.target.checked ? [...p, u.email] : p.filter(x => x !== u.email))} />{u.name || u.email} <small dir="ltr">{u.email}</small></label>)}</div>}
        <label className="weekly-check"><input type="checkbox" checked={copy} onChange={e => setCopy(e.target.checked)} />یک نسخه (مخفی) برای خودم هم ارسال شود</label>
        {preview.month.overCap && <div className="weekly-warn">ساعت {preview.month.label} از سقف گذشته؛ در ایمیل «نیازمند تأیید» نوشته می‌شود.</div>}
        {preview.alreadySentAt && <label className="weekly-warn weekly-check"><input type="checkbox" checked={force} onChange={e => setForce(e.target.checked)} />برای این بازه قبلاً در {formatDate(preview.alreadySentAt, true)} ارسال شده؛ دوباره ارسال شود.</label>}
      </> : <div className="loading-state loading-compact"><Loader />در حال آماده‌سازی پیش‌نمایش…</div>}
      {error && <div className="login-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{error}</span></div>}
      <div className="modal-actions money-actions">
        {preview && <a className="button-secondary" href={pdfHref} target="_blank" rel="noreferrer"><FileText size={16} /> پیش‌نمایش PDF</a>}
        <button type="button" className="button-secondary" disabled={busy || !preview || !mailConfigured} onClick={() => send(true)}><Mail size={16} /> فقط برای خودم</button>
        <button type="button" className="button-primary" disabled={busy || !preview || !to || !mailConfigured || needsForce} onClick={() => send(false)}><Mail size={16} /> {busy ? "در حال ارسال…" : "ارسال به کارفرما"}</button>
      </div>
    </div>
  </div></div>;
}
