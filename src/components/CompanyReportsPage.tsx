"use client";

import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, CalendarDays, ChevronLeft, ChevronRight, Clock, FileText, ListChecks, Mail, TriangleAlert, Users } from "lucide-react";
import { ChartCard, DonutChart, HBarList, TimelineChart, type Bin } from "@/components/ReportCharts";
import { Loader } from "@/components/Loader";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { Select } from "@/components/Select";
import { TagChips } from "@/components/TagInput";
import { digits, formatDate, formatHours, shiftPeriod, todayISO, type Period, type PeriodKind } from "@/lib/dates";

type Group = { name: string; minutes: number };
type Report = {
  period: Period; totalMinutes: number; byPerson: Group[]; byTag: Group[]; projects: Group[];
  entries: { id: number; workDate: string; person: string; projectName: string; minutes: number; description: string; tags: string[] }[];
  approvals: { month: string; label: string; minutes: number; approval: { by: string; changedSince: boolean } | null }[];
  month: { label: string; minutes: number; capMinutes: number | null; overCap: boolean };
  company: { approvalNotRequired: boolean };
  charts: object | null;
  timeline: { unit: "day" | "week" | "month"; title: string; bins: Bin[] };
};

const KINDS: { value: PeriodKind; label: string }[] = [
  { value: "week", label: "هفتگی" }, { value: "month", label: "ماهانه" }, { value: "quarter", label: "فصلی" },
  { value: "all", label: "جامع (کل دوران)" }, { value: "custom", label: "بازهٔ دلخواه" },
];

/** Owner-side report page for one company: charts, breakdowns and entries for any period. */
export function CompanyReportsPage({ companyId, onSend }: { companyId: number; onSend: () => void }) {
  const [kind, setKind] = useState<PeriodKind>("month");
  const [anchor, setAnchor] = useState<string | undefined>();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState(todayISO());
  const [state, setState] = useState<{ key: string; report: Report | null; error: string }>({ key: "", report: null, error: "" });

  const query = useMemo(() => {
    const q = new URLSearchParams({ companyId: String(companyId), kind });
    if (anchor) q.set("anchor", anchor);
    if (kind === "custom") { if (from) q.set("from", from); if (until) q.set("until", until); }
    return q.toString();
  }, [companyId, kind, anchor, from, until]);

  useEffect(() => {
    let live = true;
    fetch(`/api/report?${query}&internal=1`, { cache: "no-store" }).then(async res => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت گزارش");
      if (live) setState({ key: query, report: json, error: "" });
    }).catch(e => {
      if (live) setState(prev => ({ ...prev, key: query, error: e instanceof Error ? e.message : "خطا در دریافت گزارش" }));
    });
    return () => { live = false; };
  }, [query]);

  const { report, error } = state;
  const refreshing = Boolean(report && state.key !== query);
  const stepped = kind === "week" || kind === "month" || kind === "quarter";
  const rows = report ? [...report.entries].sort((a, b) => b.workDate.localeCompare(a.workDate) || b.id - a.id) : [];
  const noApproval = report?.company.approvalNotRequired;
  const capPct = report?.month.capMinutes ? Math.min(100, Math.round((report.month.minutes / report.month.capMinutes) * 100)) : 0;

  return <div className={`rp-page ${refreshing ? "is-refreshing" : ""}`}>
    <section className="panel detail-panel">
      <div className="panel-head">
        <div>
          <h2>گزارش‌ها</h2>
          <p className="rp-subtitle">{report ? report.period.label : "در حال بارگذاری…"}{refreshing && <Loader size={16} />}</p>
        </div>
        <div className="pp-actions">
          {report && <a className="button-soft" href={`/api/report?${query}&pdf=1`} target="_blank" rel="noreferrer"><FileText size={16} /> پیش‌نمایش PDF</a>}
          <button type="button" className="button-primary" onClick={onSend}><Mail size={16} /> ارسال گزارش</button>
        </div>
      </div>
      <div className="rp-controls">
        <div className="field"><span>نوع گزارش</span><Select value={kind} onChange={v => { setKind(v as PeriodKind); setAnchor(undefined); }} options={KINDS} /></div>
        {stepped && (
          <div className="weekly-week">
            <button type="button" className="icon-button bordered" aria-label="بازهٔ بعدی" data-tip="بعدی" onClick={() => report && setAnchor(shiftPeriod(report.period, 1).start)}><ChevronRight size={18} /></button>
            <strong>{report ? report.period.label : "…"}</strong>
            <button type="button" className="icon-button bordered" aria-label="بازهٔ قبلی" data-tip="قبلی" onClick={() => report && setAnchor(shiftPeriod(report.period, -1).start)}><ChevronLeft size={18} /></button>
          </div>
        )}
        {kind === "custom" && <div className="form-row"><div className="field"><span>از تاریخ</span><JalaliDateInput value={from} onChange={setFrom} /></div><div className="field"><span>تا تاریخ</span><JalaliDateInput value={until} onChange={setUntil} /></div></div>}
      </div>
      {error && <div className="login-error rp-error" role="alert"><TriangleAlert size={16} aria-hidden="true" /><span>{error}</span></div>}
    </section>

    {!report ? (error ? null : <div className="loading-state"><Loader />در حال آماده‌سازی گزارش…</div>) : <>
      <div className="stats-grid cp-stats rp-stats">
        <div className="stat-card rp-stat"><span className="rp-stat-icon" aria-hidden="true"><Clock size={18} /></span><div className="stat-label">مجموع ساعت بازه</div><div className="stat-value">{formatHours(report.totalMinutes)}<span className="unit">ساعت</span></div></div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon" aria-hidden="true"><CalendarDays size={18} /></span><div className="stat-label">ساعت {report.month.label}</div><div className="stat-value">{formatHours(report.month.minutes)}<span className="unit">ساعت</span></div>
          {report.month.capMinutes ? (
            <div className="rp-cap">
              <div className="progress-track"><div className={report.month.overCap ? "over" : "ok-fill"} style={{ width: `${capPct}%` }} /></div>
              <div className="stat-note">{digits(capPct)}٪ از سقف {formatHours(report.month.capMinutes)} ساعت{report.month.overCap ? " — از سقف گذشته" : ""}</div>
            </div>
          ) : null}
        </div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon" aria-hidden="true"><ListChecks size={18} /></span><div className="stat-label">تعداد ورودی</div><div className="stat-value">{digits(report.entries.length)}</div></div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon" aria-hidden="true"><Users size={18} /></span><div className="stat-label">نفرات فعال</div><div className="stat-value">{digits(report.byPerson.length)}</div></div>
      </div>

      {report.totalMinutes > 0 ? <div className="rp-charts">
        <ChartCard wide title={report.timeline.title} hint={report.period.label}><TimelineChart bins={report.timeline.bins} /></ChartCard>
        {report.byPerson.length > 0 && <ChartCard title="سهم هر نفر"><DonutChart items={report.byPerson} /></ChartCard>}
        {report.projects.length > 0 && <ChartCard title="سهم هر پروژه"><HBarList items={report.projects} /></ChartCard>}
        {report.byTag.length > 0 && <ChartCard title="به تفکیک برچسب"><HBarList items={report.byTag} /></ChartCard>}
      </div> : (
        <section className="panel detail-panel">
          <div className="empty-state">
            <div className="empty-icon"><CalendarDays size={22} /></div>
            <strong>در این بازه ساعتی ثبت نشده است</strong>
            <p>برای بررسی دوره‌های دیگر از کنترل‌های بازه در بالا استفاده کنید.</p>
          </div>
        </section>
      )}

      {!noApproval && report.approvals.length > 1 && <section className="panel detail-panel"><div className="panel-head"><div><h2>وضعیت تأیید ماه‌ها</h2></div></div>
        <div className="pp-grid">{report.approvals.map(m => <div className="pp-line" key={m.month}><span>{m.label} · {formatHours(m.minutes)} ساعت</span>
          {m.approval ? <span className={`pp-chip ${m.approval.changedSince ? "warn" : "ok"}`}><BadgeCheck size={14} />{m.approval.changedSince ? "پس از تأیید تغییر کرده" : `تأیید ${m.approval.by}`}</span> : <span className="pp-chip warn">منتظر تأیید</span>}</div>)}</div></section>}

      <section className="panel detail-panel"><div className="panel-head"><div><h2>ورودی‌ها</h2><p>هر ردیف یک بازهٔ کار ثبت‌شده است.</p></div></div>
        {rows.length ? <div className="cp-table-wrap"><table className="cp-table">
          <thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th></tr></thead>
          <tbody>{rows.map(e => <tr key={e.id}><td>{formatDate(e.workDate)}</td><td>{e.person}</td><td>{e.projectName}</td><td className="cp-num">{formatHours(e.minutes)}</td><td className="cp-desc">{e.description || "—"} <TagChips tags={e.tags} /></td></tr>)}</tbody>
          <tfoot><tr><td colSpan={3}>جمع کل</td><td className="cp-num">{formatHours(report.totalMinutes)}</td><td /></tr></tfoot>
        </table></div> : (
          <div className="empty-state">
            <div className="empty-icon"><ListChecks size={22} /></div>
            <strong>ورودی‌ای در این بازه ثبت نشده</strong>
          </div>
        )}</section>
    </>}
  </div>;
}
