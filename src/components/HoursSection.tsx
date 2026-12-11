"use client";

import { useMemo, useState } from "react";
import type { CSSProperties } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Grid3x3, ListChecks, Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Select } from "@/components/Select";
import { TagChips } from "@/components/TagInput";
import type { TimeEntry } from "@/components/portal-types";
import { currentMonth, digits, formatDate, formatHours, jalaliMonth, jalaliMonthRange, monthLabel, shiftMonth, toDate, toJalaliISO, todayISO } from "@/lib/dates";
import { DASHBOARD_TIME_MONTHS } from "@/lib/constants";
import { useLazyList } from "@/lib/use-lazy-list";
import { Loader } from "@/components/Loader";
import "./HoursSection.css";

type Props = {
  /** Entries of the most recent months (what the dashboard preloads). Older months are fetched when picked. */
  entries: TimeEntry[]; months: string[]; people: string[]; tags: string[]; refreshKey: unknown; companies: { id: number; name: string }[];
  onAdd: () => void; onEdit: (e: TimeEntry) => void; onDelete: (e: TimeEntry) => void;
};

type View = "entries" | "matrix";
const UNTAGGED = "بدون برچسب";
const OTHER_PROJECTS = "سایر پروژه‌ها";
/** Iranian week: Saturday → Friday. */
const WEEKDAYS = ["شنبه", "یکشنبه", "دوشنبه", "سه‌شنبه", "چهارشنبه", "پنجشنبه", "جمعه"];
const MATRIX_COLUMNS = 5;

const pad = (n: number) => String(n).padStart(2, "0");
const addDay = (iso: string) => { const d = toDate(iso); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
/** Every Gregorian "YYYY-MM-DD" day inside a Jalali month key. */
function monthDays(month: string) {
  const range = jalaliMonthRange(month);
  if (!range) return [];
  const out: string[] = [];
  for (let d = range.from; jalaliMonth(d) === month && out.length < 32; d = addDay(d)) out.push(d);
  return out;
}
const jalaliDay = (iso: string) => Number(toJalaliISO(iso).slice(8));
const weekdayIndex = (iso: string) => (toDate(iso).getDay() + 1) % 7; // Sat = 0 … Fri = 6
const initials = (name: string) => [...name.trim().split(/\s+/).map(p => [...p][0] ?? "").join("")].slice(0, 2).join("");
/** 0 (empty) … 4 (busiest) heat level relative to the busiest day. */
const level = (m: number, max: number) => (!m || !max ? 0 : Math.min(4, Math.ceil((m / max) * 4)));

/** The «ساعت‌ها» page: all logged time, filtered by month, company, tag and person. */
export function HoursSection({ entries: recent, people: knownPeople, tags: knownTags, refreshKey, companies, onAdd, onEdit, onDelete }: Props) {
  const [month, setMonth] = useState(currentMonth());
  const [company, setCompany] = useState("");
  const [person, setPerson] = useState("");
  const [tag, setTag] = useState("");
  const [day, setDay] = useState("");
  const [view, setView] = useState<View>("entries");

  const tags = useMemo(() => [...knownTags].sort(), [knownTags]);
  // Recent months are already in memory; picking an older one fetches just that month.
  const preloaded = month >= shiftMonth(currentMonth(), -(DASHBOARD_TIME_MONTHS - 1));
  const older = useLazyList<TimeEntry>(preloaded ? null : `/api/crm?scope=time&month=${month}`, "timeEntries", refreshKey);
  const entries = preloaded ? recent : older ?? [];
  const loadingMonth = !preloaded && older === null;
  // The calendar always shows the whole month; the day pick only narrows the table below it.
  const monthRows = entries.filter(e => jalaliMonth(e.workDate) === month && (!company || String(e.companyId) === company) && (!person || e.person === person) && (!tag || (tag === UNTAGGED ? e.tags.length === 0 : e.tags.includes(tag))));
  const rows = day ? monthRows.filter(e => e.workDate.slice(0, 10) === day) : monthRows;
  const total = rows.reduce((a, e) => a + e.minutes, 0);
  const monthTotal = monthRows.reduce((a, e) => a + e.minutes, 0);
  const hasFilter = Boolean(company || person || tag);
  const isCurrent = month === currentMonth();
  const resetFilters = () => { setCompany(""); setPerson(""); setTag(""); setDay(""); };
  const changeMonth = (m: string) => { setMonth(m); setDay(""); };

  // Calendar
  const days = useMemo(() => monthDays(month), [month]);
  const perDay = (() => { const m = new Map<string, number>(); for (const e of monthRows) m.set(e.workDate.slice(0, 10), (m.get(e.workDate.slice(0, 10)) ?? 0) + e.minutes); return m; })();
  const maxDay = Math.max(0, ...perDay.values());
  const lead = days.length ? weekdayIndex(days[0]) : 0;
  const activeDays = perDay.size;
  const today = todayISO();
  const topPerson = (() => { const m = new Map<string, number>(); for (const e of monthRows) m.set(e.person, (m.get(e.person) ?? 0) + e.minutes); return [...m].sort((a, b) => b[1] - a[1])[0]; })();

  // Person × project matrix (always the month view, so it is not narrowed by the day pick)
  const matrix = (() => {
    const byProject = new Map<string, number>();
    for (const e of monthRows) byProject.set(e.projectName, (byProject.get(e.projectName) ?? 0) + e.minutes);
    const ranked = [...byProject].sort((a, b) => b[1] - a[1]).map(([n]) => n);
    const cols = ranked.slice(0, MATRIX_COLUMNS);
    const hasOther = ranked.length > MATRIX_COLUMNS;
    const colOf = (p: string) => (cols.includes(p) ? p : OTHER_PROJECTS);
    const heads = hasOther ? [...cols, OTHER_PROJECTS] : cols;
    const people = new Map<string, Map<string, number>>();
    for (const e of monthRows) {
      const row = people.get(e.person) ?? new Map<string, number>();
      row.set(colOf(e.projectName), (row.get(colOf(e.projectName)) ?? 0) + e.minutes);
      people.set(e.person, row);
    }
    const lines = [...people].map(([name, cells]) => ({ name, cells, sum: [...cells.values()].reduce((a, b) => a + b, 0) })).sort((a, b) => b.sum - a.sum);
    const colSum = (h: string) => lines.reduce((a, l) => a + (l.cells.get(h) ?? 0), 0);
    const max = Math.max(0, ...lines.flatMap(l => [...l.cells.values()]));
    return { heads, lines, colSum, max };
  })();

  const empty = <div className="empty-state">
    <div className="empty-icon"><Clock3 size={22} /></div>
    <strong>{hasFilter ? "ورودی‌ای با این فیلترها پیدا نشد" : `در ${monthLabel(month)} ساعتی ثبت نشده`}</strong>
    <p>{hasFilter ? "فیلترهای انتخاب‌شده را پاک کنید یا ماه دیگری را ببینید." : "با «ثبت ساعت» اولین ورودی را اضافه کنید."}</p>
    {hasFilter
      ? <button type="button" className="button-soft empty-action" onClick={resetFilters}><RotateCcw size={14} /> پاک کردن فیلترها</button>
      : <button type="button" className="button-primary empty-action" onClick={onAdd}><Plus size={16} /> ثبت ساعت</button>}
  </div>;

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />ساعت کار</div>
        <h1>ساعت‌ها</h1>
        <p>ساعت‌هایی که شما و تیم روی پروژه‌ها ثبت کرده‌اید.</p>
      </div>
      <div className="heading-actions">
        <button type="button" className="button-primary" onClick={onAdd}><Plus size={18} /> ثبت ساعت</button>
      </div>
    </div>

    <div className="hv3-strip">
      <div className="hv3-month" role="group" aria-label="انتخاب ماه">
        <button type="button" className="icon-button" aria-label="ماه قبل" data-tip="ماه قبل" onClick={() => changeMonth(shiftMonth(month, -1))}><ChevronRight size={18} /></button>
        <div className="hv3-month-label"><strong>{monthLabel(month)}</strong><span>{isCurrent ? "ماه جاری" : "\u00A0"}</span></div>
        <button type="button" className="icon-button" aria-label="ماه بعد" data-tip="ماه بعد" disabled={isCurrent} onClick={() => changeMonth(shiftMonth(month, 1))}><ChevronLeft size={18} /></button>
      </div>
      <label className="field"><span>شرکت</span><Select value={company} onChange={setCompany} options={[{ value: "", label: "همه" }, ...companies.map(c => ({ value: String(c.id), label: c.name }))]} /></label>
      {tags.length > 0 && <label className="field"><span>برچسب</span><Select value={tag} onChange={setTag} options={[{ value: "", label: "همه" }, { value: UNTAGGED, label: UNTAGGED }, ...tags.map(t => ({ value: t, label: t }))]} /></label>}
      <label className="field"><span>نفر</span><Select value={person} onChange={setPerson} options={[{ value: "", label: "همه" }, ...knownPeople.map(p => ({ value: p, label: p }))]} /></label>
      {hasFilter && <button type="button" className="button-ghost hv3-reset" onClick={resetFilters}><RotateCcw size={14} /> پاک کردن فیلترها</button>}
    </div>

    <div className="hv3-top">
      <section className="panel hv3-cal" aria-label="تقویم ساعت‌های ثبت‌شده">
        <div className="hv3-cal-head"><h2><CalendarDays size={16} aria-hidden="true" /> تقویم {monthLabel(month)}</h2><span>برای دیدن ورودی‌های یک روز، روی آن بزنید</span></div>
        {loadingMonth ? <div className="loading-state loading-compact"><Loader size={26} /></div> : <>
          <div className="hv3-grid">
            {WEEKDAYS.map((w, i) => <div key={w} className={`hv3-wd${i === 6 ? " off" : ""}`}><span>{w}</span></div>)}
            {Array.from({ length: lead }, (_, i) => <div key={`b${i}`} className="hv3-blank" aria-hidden="true" />)}
            {days.map(d => {
              const m = perDay.get(d) ?? 0, off = weekdayIndex(d) === 6;
              return <button key={d} type="button" className={`hv3-cell l${level(m, maxDay)}${off ? " off" : ""}${d === today ? " today" : ""}${day === d ? " sel" : ""}`} aria-pressed={day === d}
                disabled={!m} data-tip={`${formatDate(d)} · ${m ? `${formatHours(m)} ساعت` : "بدون ثبت"}`} onClick={() => setDay(day === d ? "" : d)}>
                <small>{digits(jalaliDay(d))}</small>
                <b>{m ? formatHours(m) : ""}</b>
              </button>;
            })}
          </div>
          <div className="hv3-legend" aria-hidden="true"><span>کمتر</span>{[0, 1, 2, 3, 4].map(l => <i key={l} className={`l${l}`} />)}<span>بیشتر</span></div>
        </>}
      </section>

      <section className="panel hv3-kpis" aria-label="خلاصه ماه">
        <div className="hv3-kpi main"><span><Clock3 size={15} aria-hidden="true" /> مجموع {monthLabel(month)}</span><div className="hv3-big">{formatHours(monthTotal)}<span className="unit">ساعت</span></div></div>
        <div className="hv3-kpi"><span>ورودی‌ها</span><b>{digits(monthRows.length)}</b></div>
        <div className="hv3-kpi"><span>روزهای فعال</span><b>{digits(activeDays)}</b></div>
        <div className="hv3-kpi"><span>میانگین هر روز فعال</span><b>{activeDays ? formatHours(monthTotal / activeDays) : "—"}</b></div>
        <div className="hv3-kpi"><span>بیشترین ساعت</span><b className="txt">{topPerson ? <>{topPerson[0]} <small>({formatHours(topPerson[1])})</small></> : "—"}</b></div>
      </section>
    </div>

    <section className="panel detail-panel hv3-detail">
      <div className="hv3-detail-head">
        <div className="hv3-tabs" role="tablist" aria-label="نوع نمایش">
          <button type="button" role="tab" aria-selected={view === "entries"} className={view === "entries" ? "on" : ""} onClick={() => setView("entries")}><ListChecks size={15} aria-hidden="true" /> ورودی‌ها</button>
          <button type="button" role="tab" aria-selected={view === "matrix"} className={view === "matrix" ? "on" : ""} onClick={() => setView("matrix")}><Grid3x3 size={15} aria-hidden="true" /> ماتریس نفر × پروژه</button>
        </div>
        {view === "entries" && day && <button type="button" className="tag-chip hv3-day-chip" onClick={() => setDay("")}>{formatDate(day, true)} <X size={12} aria-hidden="true" /></button>}
        <span className="hv3-detail-sum">{view === "entries" ? `${digits(rows.length)} ورودی · ${formatHours(total)} ساعت` : `${digits(matrix.lines.length)} نفر · ${formatHours(monthTotal)} ساعت`}</span>
      </div>

      {loadingMonth ? <div className="loading-state loading-compact"><Loader size={26} /></div> : view === "matrix" ? (
        matrix.lines.length ? <div className="cp-table-wrap"><table className="cp-table hv3-matrix">
          <thead><tr><th>نفر</th>{matrix.heads.map(h => <th key={h} className="hv3-mh">{h}</th>)}<th className="hv3-mh">جمع</th></tr></thead>
          <tbody>
            {matrix.lines.map(l => <tr key={l.name}>
              <td><span className="hv3-person"><span className="hv3-avatar" aria-hidden="true">{initials(l.name)}</span>{l.name}</span></td>
              {matrix.heads.map(h => { const m = l.cells.get(h) ?? 0; return <td key={h} className="hv3-mc">{m ? <span className="hv3-heat" style={{ "--p": `${8 + (m / matrix.max) * 40}%` } as CSSProperties}>{formatHours(m)}</span> : <span className="hv3-zero">·</span>}</td>; })}
              <td className="hv3-mc sum">{formatHours(l.sum)}</td>
            </tr>)}
          </tbody>
          <tfoot><tr><td>جمع کل</td>{matrix.heads.map(h => <td key={h} className="hv3-mc">{formatHours(matrix.colSum(h))}</td>)}<td className="hv3-mc">{formatHours(monthTotal)}</td></tr></tfoot>
        </table></div> : empty
      ) : rows.length ? <div className="cp-table-wrap"><table className="cp-table hv3-table">
        <thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>شرح کار</th><th className="hv3-th-h">ساعت</th><th className="th-actions"><span className="sr-only">عملیات</span></th></tr></thead>
        <tbody>
          {rows.map(e => <tr key={e.id}>
            <td className="hv3-date">{formatDate(e.workDate)}</td>
            <td><span className="hv3-person"><span className="hv3-avatar" aria-hidden="true">{initials(e.person)}</span>{e.person}</span></td>
            <td><div className="hv3-project"><strong>{e.projectName}</strong>{e.companyName ? <small>{e.companyName}</small> : null}</div></td>
            <td className="cp-desc">{e.description || "—"} <TagChips tags={e.tags} /></td>
            <td className="hv3-h">{formatHours(e.minutes)}</td>
            <td className="hours-actions">
              <div className="row-actions hv3-actions">
                <button type="button" className="icon-button tiny" aria-label="ویرایش ورودی ساعت" data-tip="ویرایش" onClick={() => onEdit(e)}><Pencil size={15} /></button>
                <button type="button" className="icon-button tiny danger-on-hover" aria-label="حذف ورودی ساعت" data-tip="حذف" onClick={() => onDelete(e)}><Trash2 size={15} /></button>
              </div>
            </td>
          </tr>)}
        </tbody>
        <tfoot><tr><td colSpan={4}>جمع کل ({digits(rows.length)} ورودی)</td><td className="hv3-h">{formatHours(total)}</td><td /></tr></tfoot>
      </table></div> : empty}
    </section>
  </>;

}
