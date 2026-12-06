"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpLeft, BellOff, Check, ChevronDown, ChevronLeft, MessageSquareText, Pencil, Plus, Search, Star, Trash2 } from "lucide-react";
import { ComboInput, Select } from "@/components/Select";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { normalizeSearch } from "@/lib/tags";
import { PERSONAL_CATEGORIES, PRIORITIES, TASK_CANCELLED, TASK_ON_HOLD, TASK_STATUSES, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL } from "@/lib/constants";
import { addDaysISO, dateToISO, daysFromToday, digits, formatDate, relativeLabel, todayISO } from "@/lib/dates";

// The task sheet: the CRM home page. One row per task (follow-up), Excel-like inline editing, sub-tasks, snooze.

export type SheetTask = { id: number; projectId: number | null; companyId: number | null; parentId: number | null; title: string; dueDate: string; status: string; isDone: boolean; priority: string; assignee: string; ownerSide: string; sharedWithClient: boolean; workspaceType?: string; personalCategory?: string; myDayOn?: string; personalAmountRial?: number | null; personalFinanceNote?: string; recurrenceRuleId?: number | null; snoozedUntil: string | null; createdAt: string };
type SheetProject = { id: number; name: string; companyId: number | null };
type SheetCompany = { id: number; name: string };
type SheetComment = { followupId: number; body: string };
type Act = (name: string, payload: Record<string, unknown>, success?: string) => Promise<boolean>;

const PRIORITY_RANK: Record<string, number> = { فوری: 0, مهم: 1, معمولی: 2, کم: 3 };
const STATUS_ORDER = ["در جریان", "باز", TASK_ON_HOLD, "انجام‌شده", TASK_CANCELLED];
const FILTERS = [["active", "فعال"], ["today", "امروز و عقب‌افتاده"], ["snoozed", "اسنوزشده"], ["done", "انجام‌شده"], ["cancelled", "لغوشده"], ["all", "همه"]] as const;
const PERSONAL_FILTERS = [["active", "فعال"], ["my_day", "روز من"], ["today", "امروز و عقب‌افتاده"], ["snoozed", "اسنوزشده"], ["done", "انجام‌شده"], ["cancelled", "لغوشده"], ["all", "همه"]] as const;
type FilterKey = typeof FILTERS[number][0] | typeof PERSONAL_FILTERS[number][0];
const chipKind = (s: string) => s === "در جریان" ? "doing" : s === "باز" ? "open" : s === TASK_ON_HOLD ? "hold" : s === TASK_CANCELLED ? "cancelled" : "done";

const TEHRAN = "+03:30";
const at = (iso: string, hhmm: string) => new Date(`${iso}T${hhmm}:00${TEHRAN}`);
const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00${TEHRAN}`).getUTCDay(); // 0 = Sunday … 6 = Saturday
const timeFmt = new Intl.DateTimeFormat("fa-IR", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Tehran" });

/** "امروز ۱۷:۰۰" / "فردا ۰۹:۰۰" / "۱۴ آبان ۰۹:۰۰" for a wake-up time. */
export function wakeLabel(iso: string) {
  const d = new Date(iso);
  const day = dateToISO(d);
  return `${day === todayISO() ? "امروز" : relativeLabel(day) === "فردا" ? "فردا" : formatDate(day)} ${timeFmt.format(d)}`;
}

export const isSnoozed = (t: SheetTask, now: number) => !!t.snoozedUntil && !t.isDone && +new Date(t.snoozedUntil) > now;

function snoozeChoices(): { label: string; hint: string; until: Date }[] {
  const now = new Date(), today = todayISO(), tomorrow = addDaysISO(1);
  const out: { label: string; hint: string; until: Date }[] = [
    { label: "۱ ساعت دیگر", hint: timeFmt.format(new Date(+now + 3_600_000)), until: new Date(+now + 3_600_000) },
    { label: "۳ ساعت دیگر", hint: timeFmt.format(new Date(+now + 3 * 3_600_000)), until: new Date(+now + 3 * 3_600_000) },
  ];
  if (at(today, "17:00") > new Date(+now + 30 * 60_000)) out.push({ label: "امروز عصر", hint: "۱۷:۰۰", until: at(today, "17:00") });
  out.push({ label: "فردا صبح", hint: "۰۹:۰۰", until: at(tomorrow, "09:00") });
  const toSaturday = (6 - weekdayOf(today) + 7) % 7 || 7; // next Saturday, the first day of the Iranian week
  out.push({ label: "شنبه‌ی آینده", hint: "۰۹:۰۰", until: at(addDaysISO(toSaturday), "09:00") });
  out.push({ label: "یک هفته دیگر", hint: timeFmt.format(now), until: new Date(+now + 7 * 86_400_000) });
  out.push({ label: "یک ماه دیگر", hint: "۰۹:۰۰", until: at(addDaysISO(30), "09:00") });
  return out;
}

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h).padStart(2, "0"), label: `${digits(h).padStart(2, "۰")}:۰۰` }));

/** Popover for one task's snooze: quick choices + a custom date/time. Positioned like the project's own dropdowns. */
function SnoozeMenu({ task, anchor, now, onClose, onSnooze }: { task: SheetTask; anchor: DOMRect; now: number; onClose: () => void; onSnooze: (until: Date | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState(addDaysISO(1));
  const [hour, setHour] = useState("09");
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const scroll = (e: Event) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key); window.addEventListener("scroll", scroll, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); window.removeEventListener("scroll", scroll, true); };
  }, [onClose]);
  const width = 250, height = custom ? 330 : 340;
  const left = Math.min(Math.max(8, anchor.right - width), window.innerWidth - width - 8);
  const top = anchor.bottom + 4 + height > window.innerHeight ? Math.max(8, anchor.top - height - 4) : anchor.bottom + 4;
  const customDate = at(day || todayISO(), `${hour}:00`);
  return <div ref={ref} className="ts-snooze-pop" style={{ left, top, width }} role="dialog" aria-label="اسنوز">
    <div className="ts-snooze-title"><BellOff size={14} /> تا چه زمانی نمایش داده نشود؟</div>
    {!custom && <>
      {snoozeChoices().map(c => <button key={c.label} type="button" className="ts-snooze-opt" onClick={() => onSnooze(c.until)}><span>{c.label}</span><small>{c.hint}</small></button>)}
      <button type="button" className="ts-snooze-opt" onClick={() => setCustom(true)}><span>تاریخ و ساعت دلخواه…</span></button>
      {task.snoozedUntil && <button type="button" className="ts-snooze-opt ts-snooze-clear" onClick={() => onSnooze(null)}><span>لغو اسنوز (همین حالا برگردد)</span></button>}
    </>}
    {custom && <div className="ts-snooze-custom">
      <JalaliDateInput value={day} onChange={setDay} withShortcuts />
      <Select value={hour} onChange={setHour} options={HOURS} />
      <div className="ts-snooze-actions">
        <button type="button" className="button-secondary" onClick={() => setCustom(false)}>بازگشت</button>
        <button type="button" className="button-primary" disabled={!day || +customDate <= now} onClick={() => onSnooze(customDate)}>اسنوز</button>
      </div>
    </div>}
  </div>;
}

export default function TaskSheet({ mode = "business", tasks, projects, companies, comments, personalCategoryNames, act, onEdit, onRemove, onOpenProject }: {
  mode?: "business" | "personal" | "all"; tasks: SheetTask[]; projects: SheetProject[]; companies: SheetCompany[]; comments: SheetComment[];
  personalCategoryNames?: string[]; act: Act; onEdit: (t: SheetTask) => void; onRemove: (t: SheetTask) => void; onOpenProject: (id: number) => void;
}) {
  const mixed = mode === "all";
  const personal = mode === "personal";
  const rowPersonal = (t: SheetTask) => personal || (mixed && (t.workspaceType ?? WORKSPACE_BUSINESS) === WORKSPACE_PERSONAL);
  const [filter, setFilterState] = useState<FilterKey>("active");
  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const [menu, setMenu] = useState<{ task: SheetTask; rect: DOMRect } | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [subFor, setSubFor] = useState<number | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);

  // Restore the last filter, and re-check snoozes every 30 s so a task reappears by itself.
  // eslint-disable-next-line react-hooks/set-state-in-effect -- reading localStorage after mount
  const filterDefs = personal ? PERSONAL_FILTERS : FILTERS;
  const filterStorageKey = personal ? "tasksFilterPersonal" : mixed ? "tasksFilterAll" : "tasksFilter";
  useEffect(() => { const saved = localStorage.getItem(filterStorageKey) as FilterKey | null; if (saved && filterDefs.some(f => f[0] === saved)) setFilterState(saved as FilterKey); }, [filterDefs, filterStorageKey]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);
  const setFilter = (f: FilterKey) => { setFilterState(f); localStorage.setItem(filterStorageKey, f); };

  const today = todayISO();
  const search = normalizeSearch(query.trim());
  const comp = (id: number | null) => (id ? companies.find(c => c.id === id) : undefined);
  const proj = (id: number | null) => (id ? projects.find(p => p.id === id) : undefined);
  const lastNote = useMemo(() => { const m = new Map<number, string>(); for (const c of comments) if (!m.has(c.followupId)) m.set(c.followupId, c.body); return m; }, [comments]);
  const visibleHierarchy = useMemo(() => {
    const rows = tasks.filter(t => (filter !== "active" && filter !== "today") || !isSnoozed(t, now));
    const ids = new Set(rows.map(t => t.id));
    const roots: SheetTask[] = [];
    const children = new Map<number, SheetTask[]>();
    for (const task of rows) {
      if (task.parentId && ids.has(task.parentId)) {
        const siblings = children.get(task.parentId);
        if (siblings) siblings.push(task);
        else children.set(task.parentId, [task]);
      } else roots.push(task);
    }
    return { roots, children };
  }, [tasks, filter, now]);
  const { roots, children } = visibleHierarchy;
  const assignees = useMemo(() => personal ? [] : [...new Set(tasks.filter(t => !rowPersonal(t)).map(t => t.assignee).filter(Boolean))], [tasks, personal, mixed]);
  const categories = useMemo(() => [...new Set<string>([...(personalCategoryNames ?? PERSONAL_CATEGORIES), ...tasks.map(t => t.personalCategory).filter((c): c is string => !!c)])], [tasks, personalCategoryNames]);

  const cmp = (a: SheetTask, b: SheetTask) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.id - b.id;
  const sheetName = (t: SheetTask) => {
    if (rowPersonal(t)) return `${t.title} ${t.personalCategory ?? ""}`;
    return `${t.title} ${comp(t.companyId)?.name ?? ""} ${proj(t.projectId)?.name ?? ""} ${t.assignee}`;
  };
  const passesMyDay = (t: SheetTask) => !t.isDone && !isSnoozed(t, now) && (t.myDayOn === today || t.dueDate === today);

  /** Does the task itself pass the current filter? */
  function passes(t: SheetTask) {
    if (assignee && t.assignee !== assignee) return false;
    if (search && !normalizeSearch(sheetName(t)).includes(search)) return false;
    if (filter === "my_day") return passesMyDay(t);
    if (filter === "snoozed") return isSnoozed(t, now);
    if (filter === "done") return t.status === "انجام‌شده";
    if (filter === "cancelled") return t.status === TASK_CANCELLED;
    if (filter === "all") return true;
    if (filter === "today") return !t.isDone && t.status !== TASK_ON_HOLD && !!t.dueDate && t.dueDate <= today;
    return !t.isDone && t.status !== TASK_CANCELLED;
  }
  /** A task is shown when it passes, or when a descendant passes (so the path stays visible). */
  const shows = (t: SheetTask): boolean => passes(t) || (children.get(t.id) ?? []).some(shows);

  const groups = STATUS_ORDER.map(status => ({ status, items: roots.filter(t => t.status === status && shows(t)).sort(cmp) })).filter(g => g.items.length);
  const total = groups.reduce((n, g) => n + g.items.length, 0);

  const set = (t: SheetTask, patch: Record<string, unknown>, ok = "ذخیره شد") => act("followup.update", { id: t.id, ...patch }, ok);
  const projectOptions = useMemo(() => [{ value: "", label: "— بدون پروژه —" }, ...projects.map(p => ({ value: `p${p.id}`, label: `${comp(p.companyId)?.name ? `${comp(p.companyId)!.name} · ` : ""}${p.name}` })), ...companies.map(c => ({ value: `c${c.id}`, label: `شرکت: ${c.name}` }))], [projects, companies]); // eslint-disable-line react-hooks/exhaustive-deps
  const linkValue = (t: SheetTask) => (t.projectId ? `p${t.projectId}` : t.companyId ? `c${t.companyId}` : "");
  const setLink = (t: SheetTask, v: string) => set(t, v.startsWith("p") ? { projectId: Number(v.slice(1)), companyId: null } : v.startsWith("c") ? { projectId: null, companyId: Number(v.slice(1)) } : { projectId: null, companyId: null });

  async function addTask(title: string, parent?: SheetTask) {
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      const parentPersonal = parent && rowPersonal(parent);
      const createPersonal = personal || parentPersonal;
      const saved = await act("followup.create", { title, workspaceType: createPersonal ? WORKSPACE_PERSONAL : undefined, ...(parent ? { parentId: parent.id } : {}), status: "باز" }, parent ? "زیرتسک اضافه شد" : "تسک اضافه شد");
      if (saved) {
        if (parent) setSubTitle("");
        else setNewTitle("");
      }
    } finally { setAdding(false); }
  }

  // A plain function (not a component) so inputs keep focus across re-renders.
  function renderRow(t: SheetTask, depth: number): React.ReactNode {
    const kids = (children.get(t.id) ?? []).filter(c => shows(c)).sort(cmp);
    const allKids = children.get(t.id) ?? [];
    const open = Boolean(search || assignee) || !collapsed.has(t.id);
    const snoozed = isSnoozed(t, now);
    const overdue = !t.isDone && t.status !== TASK_ON_HOLD && !!t.dueDate && t.dueDate < today;
    const link = proj(t.projectId) ?? undefined;
    const note = lastNote.get(t.id);
    return <Fragment key={t.id}>
      <tr onClick={event => {
        const target = event.target;
        if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
        if (target.closest('button, input, textarea, a, label, [role="option"], [role="listbox"], .date-input')) return;
        event.currentTarget.querySelector<HTMLButtonElement>(".ts-title")?.focus();
        onEdit(t);
      }} className={`ts-row ${t.isDone ? "ts-done" : ""} ${snoozed ? "ts-snoozed" : ""} ${passes(t) ? "" : "ts-ghost"}`}>
        <td className="ts-check"><button type="button" className={`task-check ${t.isDone ? "checked" : ""}`} aria-label={t.isDone ? "باز کردن تسک" : "علامت‌زدن تسک به‌عنوان انجام‌شده"} data-tip={t.isDone ? "باز کردن" : "انجام شد"} onClick={() => act("followup.toggle", { id: t.id, isDone: !t.isDone }, t.isDone ? "تسک باز شد" : "تسک انجام شد")}>{t.isDone && <Check size={13} strokeWidth={3} />}</button></td>
        <td className="ts-name"><div className="ts-name-in" style={{ paddingInlineStart: `min(${depth * 14}px, 16%)` }}>
          {allKids.length ? <button type="button" className="ts-fold" aria-expanded={open} aria-label="زیرتسک‌ها" data-tip={open ? "بستن زیرتسک‌ها" : "نمایش زیرتسک‌ها"} onClick={() => setCollapsed(s => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}>{open ? <ChevronDown size={15} /> : <ChevronLeft size={15} />}</button> : null}
          {editing?.id === t.id
            ? <input className="ts-title-input" autoFocus value={editing.value} onChange={e => setEditing({ id: t.id, value: e.target.value })} onBlur={() => { if (editing.value.trim() && editing.value.trim() !== t.title) set(t, { title: editing.value }); setEditing(null); }} onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} />
            : <button type="button" className={`ts-title ${t.isDone ? "struck" : ""}`} aria-haspopup="dialog" onClick={() => onEdit(t)}>{t.title}</button>}
          <div className="ts-row-tools">
          {allKids.length > 0 && <span className="ts-count">{digits(allKids.filter(c => c.isDone).length)}/{digits(allKids.length)}</span>}
          {mixed && rowPersonal(t) && <span className="badge-client">شخصی</span>}
          {t.sharedWithClient && <span className="badge-shared">کارفرما</span>}
          {note && <button type="button" className="icon-button tiny ts-note-trigger" data-tip={note} aria-label="باز کردن یادداشت‌های تسک" onClick={() => onEdit(t)}><MessageSquareText size={13} /></button>}
          <span className="ts-hover">
            <button type="button" className="icon-button tiny icon-hover-scale" aria-label="افزودن زیرتسک" data-tip="افزودن زیرتسک" onClick={() => { setSubFor(t.id); setSubTitle(""); setCollapsed(s => { const n = new Set(s); n.delete(t.id); return n; }); }}><Plus size={15} /></button>
            <button type="button" className="icon-button tiny icon-hover-edit" aria-label="ویرایش سریع عنوان" data-tip="ویرایش سریع عنوان" onClick={() => setEditing({ id: t.id, value: t.title })}><Pencil size={14} /></button>
            <button type="button" className="icon-button tiny danger-on-hover icon-hover-trash" aria-label="حذف تسک" data-tip="حذف" onClick={() => onRemove(t)}><Trash2 size={14} /></button>
          </span>
          </div>
          {(rowPersonal(t) ? t.personalCategory : proj(t.projectId) || comp(t.companyId)) && <div className="ts-subline">
            {rowPersonal(t) ? (t.personalCategory && <span className="ts-subline-project">{t.personalCategory}</span>)
              : <>{comp(t.companyId) && <span className="ts-subline-company">{comp(t.companyId)!.name}</span>}{proj(t.projectId) && <span className="ts-subline-project">{proj(t.projectId)!.name}</span>}</>}
          </div>}
        </div></td>
        {personal && <td className="ts-cell ts-myday" data-label="روز من"><button type="button" className={`icon-button tiny ${t.myDayOn === today ? "filter-active" : ""}`} aria-label="پین روز من" data-tip={t.myDayOn === today ? "برداشتن از روز من" : "افزودن به روز من"} onClick={() => set(t, { myDayOn: t.myDayOn === today ? "" : today }, t.myDayOn === today ? "از روز من برداشته شد" : "به روز من اضافه شد")}><Star size={15} fill={t.myDayOn === today ? "currentColor" : "none"} /></button></td>}
        <td className="ts-cell ts-status" data-label="وضعیت"><Select className="ts-sel" value={t.status} onChange={v => set(t, { status: v })} options={TASK_STATUSES.map(s => ({ value: s, label: s }))} /></td>
        <td className="ts-cell ts-priority" data-label="اولویت"><Select className="ts-sel" value={t.priority} onChange={v => set(t, { priority: v })} options={PRIORITIES.map(p => ({ value: p, label: p }))} /></td>
        {rowPersonal(t) ? <td className="ts-cell ts-category" data-label="دسته"><ComboInput value={t.personalCategory ?? ""} onChange={v => set(t, { personalCategory: v })} suggestions={[...categories]} placeholder="دسته" /></td>
          : <td className="ts-cell ts-link" data-label="پروژه / شرکت"><Select className="ts-sel" searchable value={linkValue(t)} onChange={v => setLink(t, v)} placeholder="—" options={projectOptions} />{link && <button className="ts-project-open" type="button" aria-label={`باز کردن پروژهٔ ${link.name}`} data-tip="باز کردن پروژه" onClick={() => onOpenProject(link.id)}><ArrowUpLeft size={13} /></button>}</td>}
        <td className={`ts-cell ts-due ${overdue ? "overdue" : t.dueDate === today ? "due-today" : ""}`} data-label="موعد"><DueCell task={t} onChange={v => set(t, { dueDate: v })} /></td>
        <td className="ts-cell ts-snooze-cell" data-label="اسنوز">{t.isDone ? <span className="ts-dash">—</span> : <button type="button" className={`ts-snooze-btn ${snoozed ? "on" : ""}`} onClick={e => setMenu({ task: t, rect: e.currentTarget.getBoundingClientRect() })}>{snoozed ? <><BellOff size={14} /> {wakeLabel(t.snoozedUntil!)}</> : <><BellOff size={14} /><span>اسنوز</span></>}</button>}</td>
        {!personal && <td className="ts-cell ts-assignee" data-label="مسئول">{rowPersonal(t) ? <span className="ts-dash">—</span> : <AssigneeCell value={t.assignee} suggestions={assignees} onChange={v => set(t, { assignee: v })} />}</td>}
      </tr>
      {subFor === t.id && <tr className="ts-add-row"><td /><td colSpan={personal ? 7 : 8}><div style={{ paddingInlineStart: (depth + 1) * 22 + 22 }}><input className="ts-add-input" autoFocus placeholder="عنوان زیرتسک و Enter…" readOnly={adding} value={subTitle} onChange={e => setSubTitle(e.target.value)} onBlur={() => { if (!adding && !subTitle.trim()) setSubFor(null); }} onKeyDown={e => { if (e.key === "Enter") { void addTask(subTitle, t); } if (e.key === "Escape") setSubFor(null); }} /></div></td></tr>}
      {open && kids.map(c => renderRow(c, depth + 1))}
    </Fragment>;
  }

  return <div className="ts">
    <div className="ts-toolbar">
      <div className="filter-tabs">{filterDefs.map(([k, label]) => <button key={k} className={filter === k ? "filter-active" : ""} aria-pressed={filter === k} onClick={() => setFilter(k as FilterKey)}>{label}{k === "snoozed" && tasks.some(t => isSnoozed(t, now)) ? ` (${digits(tasks.filter(t => isSnoozed(t, now)).length)})` : ""}</button>)}</div>
      <div className="ts-tools">
        {assignees.length > 0 && <div className="ts-assignee-filter"><Select value={assignee} onChange={setAssignee} placeholder="همه‌ی مسئولین" options={[{ value: "", label: "همه‌ی مسئولین" }, ...assignees.map(a => ({ value: a, label: a }))]} /></div>}
        <div className="search-box"><Search size={18} /><input placeholder="جستجوی تسک..." value={query} onChange={e => setQuery(e.target.value)} /></div>
      </div>
    </div>
    <div className="panel ts-panel">
      <table className="ts-table">
        <thead><tr><th className="ts-check" /><th>عنوان</th>{personal && <th>روز من</th>}<th>وضعیت</th><th>اولویت</th><th>{personal ? "دسته" : mixed ? "پروژه / دسته" : "پروژه / شرکت"}</th><th>موعد</th><th>اسنوز</th>{!personal && <th>مسئول</th>}</tr></thead>
        <tbody>
          {groups.map(g => <Fragment key={g.status}>
            <tr className="ts-group"><td colSpan={personal ? 8 : 9}><div className="ts-group-head"><span className={`ts-chip ts-chip-${chipKind(g.status)}`}>{g.status}</span><b>{digits(g.items.length)}</b></div></td></tr>
            {g.items.map(t => renderRow(t, 0))}
          </Fragment>)}
          <tr className="ts-add-row"><td /><td colSpan={personal ? 6 : 7}><div className="ts-add"><Plus size={15} /><input className="ts-add-input" placeholder={personal ? "کار شخصی جدید… Enter" : mixed ? "تسک کاری جدید… Enter" : "تسک جدید… (عنوان را بنویسید و Enter بزنید)"} readOnly={adding} value={newTitle} onChange={e => setNewTitle(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { void addTask(newTitle); } }} /></div></td></tr>
        </tbody>
      </table>
      {total === 0 && <div className="ts-empty">{filter === "snoozed" ? "تسک اسنوزشده‌ای نیست." : filter === "active" && !search && !assignee ? "تسک فعالی نیست." : "تسکی پیدا نشد."}</div>}
    </div>
    {menu && <SnoozeMenu task={menu.task} anchor={menu.rect} now={now} onClose={() => setMenu(null)} onSnooze={until => { act("followup.snooze", { id: menu.task.id, snoozedUntil: until ? until.toISOString() : "" }, until ? `اسنوز تا ${wakeLabel(until.toISOString())}` : "اسنوز لغو شد"); setMenu(null); }} />}
  </div>;
}

function DueCell({ task, onChange }: { task: SheetTask; onChange: (v: string) => void }) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!anchor) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest(".rmdp-container, .crm-calendar")) setAnchor(null); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setAnchor(null); };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); };
  }, [anchor]);
  const days = task.dueDate ? daysFromToday(task.dueDate) : null;
  const width = 240, height = 190;
  const left = anchor ? Math.min(Math.max(8, anchor.right - width), window.innerWidth - width - 8) : 0;
  const top = anchor ? (anchor.bottom + 6 + height > window.innerHeight ? Math.max(8, anchor.top - height - 6) : anchor.bottom + 6) : 0;
  return <div ref={ref} className="ts-due-in">
    <button type="button" className="ts-due-btn" data-tip={task.dueDate ? formatDate(task.dueDate, true) : undefined} onClick={e => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}>{task.dueDate ? (days !== null && days > 6 ? formatDate(task.dueDate) : relativeLabel(task.dueDate)) : <span className="ts-dash">—</span>}</button>
    {anchor && <div className="ts-due-pop" style={{ left, top, width }} role="dialog" aria-label="تنظیم موعد">
      <JalaliDateInput value={task.dueDate} onChange={v => { onChange(v); setAnchor(null); }} withShortcuts />
    </div>}
  </div>;
}

function AssigneeCell({ value, suggestions, onChange }: { value: string; suggestions: string[]; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) return <button type="button" className="ts-due-btn" onClick={() => setDraft(value)}>{value || <span className="ts-dash">—</span>}</button>;
  const done = () => { if (draft.trim() !== value) onChange(draft.trim()); setDraft(null); };
  return <input className="ts-title-input" autoFocus placeholder={suggestions[0] ?? "نام"} value={draft} onChange={e => setDraft(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === "Enter") done(); if (e.key === "Escape") setDraft(null); }} />;
}
