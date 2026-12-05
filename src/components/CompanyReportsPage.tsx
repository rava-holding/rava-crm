"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, BadgeCheck, CalendarDays, ChevronLeft, ChevronRight, Clock, FileText, ListChecks, Mail, Users } from "lucide-react";
import { ChartCard, DonutChart, HBarList, TimelineChart, type Bin } from "@/components/ReportCharts";
import { Loader } from "@/components/Loader";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { Select } from "@/components/Select";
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
  { value: "all", label: "جامع (کل دوران)" }, { value: "custom", label: "بازه‌ی دلخواه" },
];

/** Owner-side report page for one company: charts, breakdowns and entries for any period. */
export function CompanyReportsPage({ companyId, onSend }: { companyId: number; onSend: () => void }) {
  const [kind, setKind] = useState<PeriodKind>("month");
  const [anchor, setAnchor] = useState<string | undefined>();
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState(todayISO());
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");

  const query = useMemo(() => {
    const q = new URLSearchParams({ companyId: String(companyId), kind });
    if (anchor) q.set("anchor", anchor);
    if (kind === "custom") { if (from) q.set("from", from); if (until) q.set("until", until); }
    return q;
  }, [companyId, kind, anchor, from, until]);

  useEffect(() => {
    let live = true;
    fetch(`/api/report?${query}&internal=1`, { cache: "no-store" }).then(async res => {
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت گزارش");
      if (live) { setReport(json); setError(""); }
    }).catch(e => { if (live) setError(e instanceof Error ? e.message : "خطا"); });
    return () => { live = false; };
  }, [query]);

  const stepped = kind === "week" || kind === "month" || kind === "quarter";
  const rows = report ? [...report.entries].sort((a, b) => b.workDate.localeCompare(a.workDate) || b.id - a.id) : [];
  const noApproval = report?.company.approvalNotRequired;

  return <div className="rp-page">
    <div className="back-line"><button onClick={() => { window.location.hash = `/companies/${companyId}`; }}><ArrowRight size={17} /> بازگشت به شرکت</button></div>
    <section className="panel detail-panel"><div className="panel-head"><div><h2>گزارش‌ها</h2><p>{report ? report.period.label : "..."}</p></div>
      <div className="pp-actions">
        {report && <a className="button-soft" href={`/api/report?${query}&pdf=1`} target="_blank" rel="noreferrer"><FileText size={16} /> PDF</a>}
        <button className="button-primary" onClick={onSend}><Mail size={16} /> ارسال گزارش</button></div></div>
      <div className="rp-controls">
        <div className="field"><span>نوع گزارش</span><Select value={kind} onChange={v => { setKind(v as PeriodKind); setAnchor(undefined); }} options={KINDS} /></div>
        {stepped && <div className="weekly-week"><button className="icon-button bordered" data-tip="بعدی" onClick={() => report && setAnchor(shiftPeriod(report.period, 1).start)}><ChevronRight size={18} /></button>
          <strong>{report ? report.period.label : "..."}</strong>
          <button className="icon-button bordered" data-tip="قبلی" onClick={() => report && setAnchor(shiftPeriod(report.period, -1).start)}><ChevronLeft size={18} /></button></div>}
        {kind === "custom" && <div className="form-row"><div className="field"><span>از تاریخ</span><JalaliDateInput value={from} onChange={setFrom} /></div><div className="field"><span>تا تاریخ</span><JalaliDateInput value={until} onChange={setUntil} /></div></div>}
      </div>
      {error && <div className="login-error">{error}</div>}
    </section>

    {!report ? (error ? null : <div className="loading-state"><Loader /></div>) : <>
      <div className="stats-grid cp-stats rp-stats">
        <div className="stat-card rp-stat"><span className="rp-stat-icon"><Clock size={18} /></span><div className="stat-label">مجموع ساعت بازه</div><div className="stat-value">{formatHours(report.totalMinutes)}<span className="unit">ساعت</span></div></div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon"><CalendarDays size={18} /></span><div className="stat-label">ساعت {report.month.label}</div><div className="stat-value">{formatHours(report.month.minutes)}<span className="unit">ساعت</span></div>
          {report.month.capMinutes ? <div className="rp-cap"><div className="progress-track"><div className={report.month.overCap ? "over" : ""} style={{ width: `${Math.min(100, (report.month.minutes / report.month.capMinutes) * 100)}%` }} /></div><div className="stat-note">از سقف {formatHours(report.month.capMinutes)}{report.month.overCap ? " — از سقف گذشته" : ""}</div></div> : null}</div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon"><ListChecks size={18} /></span><div className="stat-label">تعداد ورودی</div><div className="stat-value">{digits(report.entries.length)}</div></div>
        <div className="stat-card rp-stat"><span className="rp-stat-icon"><Users size={18} /></span><div className="stat-label">نفرات فعال</div><div className="stat-value">{digits(report.byPerson.length)}</div></div>
      </div>

      {report.totalMinutes > 0 ? <div className="rp-charts">
        <ChartCard wide title={report.timeline.title} hint={report.period.label}><TimelineChart bins={report.timeline.bins} /></ChartCard>
        {report.byPerson.length > 0 && <ChartCard title="سهم هر نفر"><DonutChart items={report.byPerson} /></ChartCard>}
        {report.projects.length > 0 && <ChartCard title="سهم هر پروژه"><HBarList items={report.projects} /></ChartCard>}
        {report.byTag.length > 0 && <ChartCard title="به تفکیک برچسب"><HBarList items={report.byTag} /></ChartCard>}
      </div> : <section className="panel detail-panel"><p className="company-notes">در این بازه ساعتی ثبت نشده است.</p></section>}

      {!noApproval && report.approvals.length > 1 && <section className="panel detail-panel"><div className="panel-head"><div><h2>وضعیت تایید ماه‌ها</h2></div></div>
        <div className="pp-grid">{report.approvals.map(m => <div className="pp-line" key={m.month}><span>{m.label} · {formatHours(m.minutes)}</span>
          {m.approval ? <span className={`pp-chip ${m.approval.changedSince ? "warn" : "ok"}`}><BadgeCheck size={14} />{m.approval.changedSince ? "پس از تایید تغییر کرده" : `تایید ${m.approval.by}`}</span> : <span className="pp-chip warn">منتظر تایید</span>}</div>)}</div></section>}

      <section className="panel detail-panel"><div className="panel-head"><div><h2>ورودی‌ها</h2><p>هر ردیف یک بازه‌ی کار ثبت‌شده است.</p></div></div>
        {rows.length ? <div className="cp-table-wrap"><table className="cp-table"><thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th></tr></thead>
          <tbody>{rows.map(e => <tr key={e.id}><td>{formatDate(e.workDate)}</td><td>{e.person}</td><td>{e.projectName}</td><td className="cp-num">{formatHours(e.minutes)}</td><td>{e.description}{e.tags.map(t => <span className="badge-shared" key={t}>{t}</span>)}</td></tr>)}</tbody><tfoot><tr><td colSpan={3}>جمع</td><td className="cp-num">{formatHours(report.totalMinutes)}</td><td /></tr></tfoot></table></div>
          : <p className="company-notes">ورودی‌ای در این بازه نیست.</p>}</section>
    </>}
  </div>;
}
