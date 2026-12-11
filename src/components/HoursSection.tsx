"use client";

import { useMemo, useState } from "react";
import { Clock3, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { Select } from "@/components/Select";
import { TagChips } from "@/components/TagInput";
import type { TimeEntry } from "@/components/portal-types";
import { currentMonth, digits, formatDate, formatHours, jalaliMonth, monthLabel, shiftMonth } from "@/lib/dates";
import { DASHBOARD_TIME_MONTHS } from "@/lib/constants";
import { useLazyList } from "@/lib/use-lazy-list";
import { Loader } from "@/components/Loader";

type Props = {
  /** Entries of the most recent months (what the dashboard preloads). Older months are fetched when picked. */
  entries: TimeEntry[]; months: string[]; people: string[]; tags: string[]; refreshKey: unknown; companies: { id: number; name: string }[];
  onAdd: () => void; onEdit: (e: TimeEntry) => void; onDelete: (e: TimeEntry) => void;
};

/** The «ساعت‌ها» page: all logged time, filtered by month, company, tag and person. */
export function HoursSection({ entries: recent, months: knownMonths, people: knownPeople, tags: knownTags, refreshKey, companies, onAdd, onEdit, onDelete }: Props) {
  const UNTAGGED = "بدون برچسب";
  const [month, setMonth] = useState(currentMonth());
  const [company, setCompany] = useState("");
  const [person, setPerson] = useState("");
  const [tag, setTag] = useState("");

  const months = useMemo(() => [...new Set([currentMonth(), ...knownMonths])].sort().reverse(), [knownMonths]);
  const people = knownPeople;
  const tags = useMemo(() => [...knownTags].sort(), [knownTags]);
  // Recent months are already in memory; picking an older one fetches just that month.
  const preloaded = month >= shiftMonth(currentMonth(), -(DASHBOARD_TIME_MONTHS - 1));
  const older = useLazyList<TimeEntry>(preloaded ? null : `/api/crm?scope=time&month=${month}`, "timeEntries", refreshKey);
  const entries = preloaded ? recent : older ?? [];
  const loadingMonth = !preloaded && older === null;
  const rows = entries.filter(e => jalaliMonth(e.workDate) === month && (!company || String(e.companyId) === company) && (!person || e.person === person) && (!tag || (tag === UNTAGGED ? e.tags.length === 0 : e.tags.includes(tag))));
  const total = rows.reduce((a, e) => a + e.minutes, 0);
  const by = (key: (e: TimeEntry) => string) => { const m = new Map<string, number>(); for (const e of rows) m.set(key(e), (m.get(key(e)) ?? 0) + e.minutes); return [...m].sort((a, b) => b[1] - a[1]); };
  const hasFilter = Boolean(company || person || tag);

  // An entry with several tags counts under each; untagged ones are listed once any tag is in use.
  const byTag = (() => { if (!rows.some(e => e.tags.length)) return []; const m = new Map<string, number>(); for (const e of rows) for (const t of e.tags.length ? e.tags : [UNTAGGED]) m.set(t, (m.get(t) ?? 0) + e.minutes); return [...m].sort((a, b) => b[1] - a[1]); })();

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

    <div className="list-toolbar hours-filters">
      <label className="field"><span>ماه</span><Select value={month} onChange={setMonth} options={months.map(m => ({ value: m, label: monthLabel(m) }))} /></label>
      <label className="field"><span>شرکت</span><Select value={company} onChange={setCompany} options={[{ value: "", label: "همه" }, ...companies.map(c => ({ value: String(c.id), label: c.name }))]} /></label>
      {tags.length > 0 && <label className="field"><span>برچسب</span><Select value={tag} onChange={setTag} options={[{ value: "", label: "همه" }, { value: UNTAGGED, label: UNTAGGED }, ...tags.map(t => ({ value: t, label: t }))]} /></label>}
      <label className="field"><span>نفر</span><Select value={person} onChange={setPerson} options={[{ value: "", label: "همه" }, ...people.map(p => ({ value: p, label: p }))]} /></label>
      {hasFilter && <button type="button" className="button-ghost filter-reset-btn" onClick={() => { setCompany(""); setPerson(""); setTag(""); }}><RotateCcw size={14} /> پاک کردن فیلترها</button>}
    </div>

    <div className="stats-grid hours-stats-auto">
      <div className="stat-card"><div className="stat-icon stat-purple" aria-hidden="true"><Clock3 size={20} /></div><div className="stat-label">مجموع {monthLabel(month)}</div><div className="stat-value">{formatHours(total)}<span className="unit">ساعت</span></div><div className="stat-foot">{digits(rows.length)} ورودی</div></div>
      <div className="stat-card hours-list"><div className="stat-label">به تفکیک نفر</div>{by(e => e.person).map(([n, m]) => <div className="cp-row" key={n}><span>{n}</span><b>{formatHours(m)}</b></div>)}{!rows.length && <div className="stat-foot">—</div>}</div>
      {byTag.length > 0 && <div className="stat-card hours-list"><div className="stat-label">به تفکیک برچسب</div>{byTag.map(([n, m]) => <div className="cp-row" key={n}><span>{n}</span><b>{formatHours(m)}</b></div>)}</div>}
      <div className="stat-card hours-list"><div className="stat-label">به تفکیک شرکت</div>{by(e => e.companyName || "بدون شرکت").map(([n, m]) => <div className="cp-row" key={n}><span>{n}</span><b>{formatHours(m)}</b></div>)}{!rows.length && <div className="stat-foot">—</div>}</div>
      <div className="stat-card hours-list"><div className="stat-label">به تفکیک پروژه</div>{by(e => e.projectName).map(([n, m]) => <div className="cp-row" key={n}><span>{n}</span><b>{formatHours(m)}</b></div>)}{!rows.length && <div className="stat-foot">—</div>}</div>
    </div>

    <section className="panel detail-panel">
      {loadingMonth ? <div className="loading-state loading-compact"><Loader size={26} /></div> : rows.length ? <div className="cp-table-wrap"><table className="cp-table">
        <thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th><th className="th-actions"><span className="sr-only">عملیات</span></th></tr></thead>
        <tbody>
          {rows.map(e => <tr key={e.id}>
            <td>{formatDate(e.workDate)}</td>
            <td>{e.person}</td>
            <td>{e.projectName}{e.companyName ? <small className="hours-company"> · {e.companyName}</small> : null}</td>
            <td className="cp-num">{formatHours(e.minutes)}</td>
            <td className="cp-desc">{e.description || "—"} <TagChips tags={e.tags} /></td>
            <td className="hours-actions">
              <div className="row-actions">
                <button type="button" className="icon-button tiny" aria-label="ویرایش ورودی ساعت" data-tip="ویرایش" onClick={() => onEdit(e)}><Pencil size={15} /></button>
                <button type="button" className="icon-button tiny danger-on-hover" aria-label="حذف ورودی ساعت" data-tip="حذف" onClick={() => onDelete(e)}><Trash2 size={15} /></button>
              </div>
            </td>
          </tr>)}
        </tbody>
        <tfoot><tr><td colSpan={3}>جمع کل ({digits(rows.length)} ورودی)</td><td className="cp-num">{formatHours(total)}</td><td colSpan={2} /></tr></tfoot>
      </table></div> : (
        <div className="empty-state">
          <div className="empty-icon"><Clock3 size={22} /></div>
          <strong>{hasFilter ? "ورودی‌ای با این فیلترها پیدا نشد" : `در ${monthLabel(month)} ساعتی ثبت نشده`}</strong>
          <p>{hasFilter ? "فیلترهای انتخاب‌شده را پاک کنید یا ماه دیگری را ببینید." : "با «ثبت ساعت» اولین ورودی را اضافه کنید."}</p>
          {hasFilter
            ? <button type="button" className="button-soft empty-action" onClick={() => { setCompany(""); setPerson(""); setTag(""); }}><RotateCcw size={14} /> پاک کردن فیلترها</button>
            : <button type="button" className="button-primary empty-action" onClick={onAdd}><Plus size={16} /> ثبت ساعت</button>}
        </div>
      )}
    </section>
  </>;
}
