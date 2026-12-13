"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpLeft, BellOff, CalendarDays, Check, ChevronDown, ChevronLeft, ClockAlert, Inbox, MessageSquareText, Pencil, Plus, RotateCcw, Search, Star, Trash2, X } from "lucide-react";
import { ComboInput, Select, type Option } from "@/components/Select";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { Loader } from "@/components/Loader";
import { normalizeSearch } from "@/lib/tags";
import { PERSONAL_CATEGORIES, PRIORITIES, TASK_CANCELLED, TASK_ON_HOLD, TASK_STATUSES, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL } from "@/lib/constants";
import { addDaysISO, dateToISO, daysFromToday, digits, formatDate, relativeLabel, todayISO } from "@/lib/dates";

// The task sheet: the CRM home page. One row per task (follow-up), inline editing, sub-tasks, snooze.

export type SheetTask = { assigneeId?:number|null; id: number; projectId: number | null; companyId: number | null; parentId: number | null; title: string; dueDate: string; status: string; isDone: boolean; priority: string; assignee: string; ownerSide: string; sharedWithClient: boolean; workspaceType?: string; personalCategory?: string; myDayOn?: string; personalAmountRial?: number | null; personalFinanceNote?: string; recurrenceRuleId?: number | null; snoozedUntil: string | null; createdAt: string };
type SheetProject = { id: number; name: string; companyId: number | null };
type SheetCompany = { id: number; name: string };
type SheetComment = { followupId: number; body: string };
type Act = (name: string, payload: Record<string, unknown>, success?: string) => Promise<boolean>;

const PRIORITY_RANK: Record<string, number> = { فوری: 0, مهم: 1, معمولی: 2, کم: 3 };
const PRIORITY_TONE: Record<string, Option["tone"]> = { فوری: "danger", مهم: "warning", معمولی: "muted", کم: "faint" };
const STATUS_TONE: Record<string, Option["tone"]> = { "در جریان": "primary", باز: "muted", [TASK_ON_HOLD]: "warning", انجام‌شده: "success", [TASK_CANCELLED]: "faint" };
const STATUS_OPTIONS: Option[] = TASK_STATUSES.map(s => ({ value: s, label: s, tone: STATUS_TONE[s] }));
const PRIORITY_OPTIONS: Option[] = PRIORITIES.map(p => ({ value: p, label: p, tone: PRIORITY_TONE[p] }));
const STATUS_ORDER = ["در جریان", "باز", TASK_ON_HOLD, "انجام‌شده", TASK_CANCELLED];
const FILTERS = [["active", "فعال"], ["my_day", "روز من"], ["today", "امروز و عقب‌افتاده"], ["snoozed", "اسنوزشده"], ["done", "انجام‌شده"], ["cancelled", "لغوشده"], ["all", "همه"]] as const;
const PERSONAL_FILTERS = [["active", "فعال"], ["my_day", "روز من"], ["today", "امروز و عقب‌افتاده"], ["snoozed", "اسنوزشده"], ["done", "انجام‌شده"], ["cancelled", "لغوشده"], ["all", "همه"]] as const;
type FilterKey = typeof FILTERS[number][0] | typeof PERSONAL_FILTERS[number][0];
const chipKind = (s: string) => s === "در جریان" ? "doing" : s === "باز" ? "open" : s === TASK_ON_HOLD ? "hold" : s === TASK_CANCELLED ? "cancelled" : "done";

const filterListeners = new Set<() => void>();
const subscribeFilter = (cb: () => void) => {
  filterListeners.add(cb);
  return () => { filterListeners.delete(cb); };
};
function writeStoredFilter(key: string, value: FilterKey) {
  try { localStorage.setItem(key, value); } catch {}
  filterListeners.forEach(cb => cb());
}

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
  out.push({ label: "شنبهٔ آینده", hint: "۰۹:۰۰", until: at(addDaysISO(toSaturday), "09:00") });
  out.push({ label: "یک هفته دیگر", hint: timeFmt.format(now), until: new Date(+now + 7 * 86_400_000) });
  out.push({ label: "یک ماه دیگر", hint: "۰۹:۰۰", until: at(addDaysISO(30), "09:00") });
  return out;
}

const HOURS = Array.from({ length: 24 }, (_, h) => ({ value: String(h).padStart(2, "0"), label: `${digits(h).padStart(2, "۰")}:۰۰` }));

/** Popover for one task's snooze: quick choices + a custom date/time. */
function SnoozeMenu({ task, anchor, now, onClose, onSnooze }: { task: SheetTask; anchor: DOMRect; now: number; onClose: () => void; onSnooze: (until: Date | null) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [custom, setCustom] = useState(false);
  const [day, setDay] = useState(addDaysISO(1));
  const [hour, setHour] = useState("09");
  useEffect(() => {
    const down = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!ref.current?.contains(target) && !target.closest(".rmdp-container, .crm-calendar, .sel-pop")) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    const scroll = (e: Event) => {
      const target = e.target as HTMLElement | null;
      if (!ref.current?.contains(target) && !target?.closest(".sel-pop")) onClose();
    };
    document.addEventListener("mousedown", down); document.addEventListener("keydown", key); window.addEventListener("scroll", scroll, true);
    return () => { document.removeEventListener("mousedown", down); document.removeEventListener("keydown", key); window.removeEventListener("scroll", scroll, true); };
  }, [onClose]);
  const width = 258, height = custom ? 330 : 352;
  const left = Math.min(Math.max(8, anchor.left), window.innerWidth - width - 8);
  const top = anchor.bottom + 6 + height > window.innerHeight ? Math.max(8, anchor.top - height - 6) : anchor.bottom + 6;
  const customDate = at(day || todayISO(), `${hour}:00`);
  return <div ref={ref} className="ts-snooze-pop" style={{ left, top, width }} role="dialog" aria-label="تنظیم اسنوز">
    <div className="ts-snooze-title"><BellOff size={14} aria-hidden="true" /> تا چه زمانی نمایش داده نشود؟</div>
    {!custom && <>
      {snoozeChoices().map(c => <button key={c.label} type="button" className="ts-snooze-opt" onClick={() => onSnooze(c.until)}><span>{c.label}</span><small>{c.hint}</small></button>)}
      <button type="button" className="ts-snooze-opt ts-snooze-more" onClick={() => setCustom(true)}><span>تاریخ و ساعت دلخواه…</span></button>
      {task.snoozedUntil && <button type="button" className="ts-snooze-opt ts-snooze-clear" onClick={() => onSnooze(null)}><span>لغو اسنوز (همین حالا برگردد)</span></button>}
    </>}
    {custom && <div className="ts-snooze-custom">
      <JalaliDateInput value={day} onChange={setDay} withShortcuts />
      <Select value={hour} onChange={setHour} options={HOURS} ariaLabel="ساعت بازگشت" />
      <div className="ts-snooze-actions">
        <button type="button" className="button-secondary" onClick={() => setCustom(false)}>بازگشت</button>
        <button type="button" className="button-primary" disabled={!day || +customDate <= now} onClick={() => onSnooze(customDate)}>ثبت اسنوز</button>
      </div>
    </div>}
  </div>;
}

export default function TaskSheet({ can,quickAdd,members,userId,mode = "business", tasks, projects, companies, comments, personalCategoryNames, act, onEdit, onRemove, onOpenProject }: {
  can:(task:SheetTask,key:string)=>boolean;quickAdd:boolean;members:{name:string;id:number}[];userId?:number;
  mode?: "business" | "personal" | "all"; tasks: SheetTask[]; projects: SheetProject[]; companies: SheetCompany[]; comments: SheetComment[];
  personalCategoryNames?: string[]; act: Act; onEdit: (t: SheetTask) => void; onRemove: (t: SheetTask) => void; onOpenProject: (id: number) => void;
}) {
  const mixed = mode === "all";
  const personal = mode === "personal";
  const rowPersonal = useCallback(
    (t: SheetTask) => personal || (mixed && (t.workspaceType ?? WORKSPACE_BUSINESS) === WORKSPACE_PERSONAL),
    [personal, mixed],
  );
  const filterDefs = personal ? PERSONAL_FILTERS : FILTERS;
  const filterStorageKey = (personal ? "tasksFilterPersonal" : mixed ? "tasksFilterAll" : "tasksFilter")+"."+userId;
  const filter = useSyncExternalStore(
    subscribeFilter,
    () => {
      try {
        const saved = localStorage.getItem(filterStorageKey) as FilterKey | null;
        if (saved && filterDefs.some(f => f[0] === saved)) return saved;
      } catch {}
      return "active" as FilterKey;
    },
    () => "active" as FilterKey,
  );
  const setFilter = (f: FilterKey) => writeStoredFilter(filterStorageKey, f);

  const [query, setQuery] = useState("");
  const [assignee, setAssignee] = useState("");
  const [collapsed, setCollapsed] = useState<Set<number>>(new Set());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const [now, setNow] = useState(() => Date.now());
  const [menu, setMenu] = useState<{ task: SheetTask; rect: DOMRect } | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [adding, setAdding] = useState(false);
  const [subFor, setSubFor] = useState<number | null>(null);
  const [subTitle, setSubTitle] = useState("");
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);

  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(timer); }, []);

  const today = todayISO();
  const search = normalizeSearch(query.trim());
  const comp = useCallback((id: number | null) => (id ? companies.find(c => c.id === id) : undefined), [companies]);
  const proj = useCallback((id: number | null) => (id ? projects.find(p => p.id === id) : undefined), [projects]);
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
  const assignees = useMemo(() => personal ? [] : [...new Set(tasks.filter(t => !rowPersonal(t)).map(t => t.assignee).filter(Boolean))].sort((a, b) => a.localeCompare(b, "fa")), [tasks, personal, rowPersonal]);
  const categories = useMemo(() => [...new Set<string>([...(personalCategoryNames ?? PERSONAL_CATEGORIES), ...tasks.map(t => t.personalCategory).filter((c): c is string => !!c)])], [tasks, personalCategoryNames]);

  const filterCounts = useMemo(() => {
    let todayCount = 0, overdueCount = 0, snoozedCount = 0, myDayCount = 0;
    for (const t of tasks) {
      const snz = isSnoozed(t, now);
      if (snz) snoozedCount++;
      if (!t.isDone && !snz && t.status !== TASK_ON_HOLD && !!t.dueDate && t.dueDate <= today) {
        todayCount++;
        if (t.dueDate < today) overdueCount++;
      }
      if (!t.isDone && !snz && (t.myDayOn === today || t.dueDate === today)) myDayCount++;
    }
    return { todayCount, overdueCount, snoozedCount, myDayCount };
  }, [tasks, now, today]);

  const cmp = (a: SheetTask, b: SheetTask) => (PRIORITY_RANK[a.priority] ?? 2) - (PRIORITY_RANK[b.priority] ?? 2) || (a.dueDate || "9999").localeCompare(b.dueDate || "9999") || a.id - b.id;
  const sheetName = (t: SheetTask) => {
    if (rowPersonal(t)) return `${t.title} ${t.personalCategory ?? ""}`;
    return `${t.title} ${comp(t.companyId)?.name ?? ""} ${proj(t.projectId)?.name ?? ""} ${t.assignee}`;
  };
  const passesMyDay = (t: SheetTask) => !t.isDone && !isSnoozed(t, now) && (t.myDayOn === today || t.dueDate === today);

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
  const shows = (t: SheetTask): boolean => passes(t) || (children.get(t.id) ?? []).some(shows);

  const groups = STATUS_ORDER.map(status => ({ status, items: roots.filter(t => t.status === status && shows(t)).sort(cmp) })).filter(g => g.items.length);
  const total = groups.reduce((n, g) => n + g.items.length, 0);
  const hasNarrowFilter = Boolean(query.trim() || assignee);
  // Both personal and business/all layouts contain exactly 8 columns.
  const colCount = 8;

  const set = (t: SheetTask, patch: Record<string, unknown>, ok = "ذخیره شد") => act("followup.update", { id: t.id, ...patch }, ok);
  const projectOptions = useMemo(
    () => [
      { value: "", label: "— بدون پروژه —" },
      ...projects.map(p => ({ value: `p${p.id}`, label: `${comp(p.companyId)?.name ? `${comp(p.companyId)!.name} · ` : ""}${p.name}` })),
      ...companies.map(c => ({ value: `c${c.id}`, label: `شرکت: ${c.name}` })),
    ],
    [projects, companies, comp],
  );
  const linkValue = (t: SheetTask) => (t.projectId ? `p${t.projectId}` : t.companyId ? `c${t.companyId}` : "");
  const setLink = (t: SheetTask, v: string) => set(t, v.startsWith("p") ? { projectId: Number(v.slice(1)), companyId: null } : v.startsWith("c") ? { projectId: null, companyId: Number(v.slice(1)) } : { projectId: null, companyId: null });

  async function addTask(title: string, parent?: SheetTask) {
    if (!title.trim() || adding) return;
    setAdding(true);
    try {
      const parentPersonal = parent && rowPersonal(parent);
      const createPersonal = personal || parentPersonal;
      const saved = await act("followup.create", { title: title.trim(), workspaceType: createPersonal ? WORKSPACE_PERSONAL : undefined, ...(parent ? { parentId: parent.id } : {}), status: "باز" }, parent ? "زیرتسک اضافه شد" : "تسک اضافه شد");
      if (saved) {
        if (parent) { setSubTitle(""); setSubFor(null); }
        else setNewTitle("");
      }
    } finally { setAdding(false); }
  }

  function toggleGroup(status: string) {
    setCollapsedGroups(prev => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status);
      else next.add(status);
      return next;
    });
  }

  function clearFilters() {
    setQuery("");
    setAssignee("");
    if (filter !== "active") setFilter("active");
  }

  function renderRow(t: SheetTask, depth: number): React.ReactNode {
    const kids = (children.get(t.id) ?? []).filter(c => shows(c)).sort(cmp);
    const allKids = children.get(t.id) ?? [];
    const doneKids = allKids.filter(c => c.isDone).length;
    const open = Boolean(search || assignee) || !collapsed.has(t.id);
    const snoozed = isSnoozed(t, now);
    const overdue = !t.isDone && t.status !== TASK_ON_HOLD && !!t.dueDate && t.dueDate < today;
    const dueToday = !t.isDone && t.status !== TASK_ON_HOLD && t.dueDate === today;
    const link = proj(t.projectId);
    const company = comp(t.companyId ?? link?.companyId ?? null);
    const isPersonalRow = rowPersonal(t);
    const editable = can(t,"tasks.edit");
    const statusAllowed = editable || (t.assigneeId===userId&&can(t,"tasks.self"));
    const note = lastNote.get(t.id);
    const notePreview = note && note.length > 140 ? `${note.slice(0, 137)}…` : note;
    const subParts = isPersonalRow
      ? [t.personalCategory].filter((x): x is string => Boolean(x))
      : [company?.name, link?.name].filter((x): x is string => Boolean(x));

    return <Fragment key={t.id}>
      <tr onClick={event => {
        const target = event.target;
        if (!(target instanceof Element) || !event.currentTarget.contains(target)) return;
        if (target.closest('button, input, textarea, a, label, [role="option"], [role="listbox"], .date-input')) return;
        event.currentTarget.querySelector<HTMLButtonElement>(".ts-title")?.focus();
        onEdit(t);
      }} className={`ts-row ${depth > 0 ? "ts-row-child" : ""} ${t.isDone ? "ts-done" : ""} ${snoozed ? "ts-snoozed" : ""} ${passes(t) ? "" : "ts-ghost"}`}>
        <td className="ts-check">
          <button
            type="button"
            className={`task-check ${t.isDone ? "checked" : ""}`}
            aria-label={t.isDone ? "باز کردن تسک" : "علامت‌زدن تسک به‌عنوان انجام‌شده"}
            disabled={!statusAllowed} aria-pressed={t.isDone}
            data-tip={t.isDone ? "باز کردن" : "انجام شد"}
            onClick={() => act("followup.toggle", { id: t.id, isDone: !t.isDone }, t.isDone ? "تسک باز شد" : "تسک انجام شد")}
          >
            {t.isDone && <Check size={12} strokeWidth={3} />}
          </button>
        </td>
        <td className="ts-name">
          <div className="ts-name-wrap" style={depth > 0 ? { paddingInlineStart: `min(${depth * 20}px, 22%)` } : undefined}>
            <div className={`ts-name-in ${depth > 0 ? "ts-tree-branch" : ""}`}>
              {allKids.length > 0 && (
                <button
                  type="button"
                  className="ts-fold"
                  aria-expanded={open}
                  aria-label={open ? "بستن زیرتسک‌ها" : "نمایش زیرتسک‌ها"}
                  data-tip={open ? "بستن زیرتسک‌ها" : "نمایش زیرتسک‌ها"}
                  onClick={() => setCollapsed(s => { const n = new Set(s); if (n.has(t.id)) n.delete(t.id); else n.add(t.id); return n; })}
                >
                  {open ? <ChevronDown size={15} /> : <ChevronLeft size={15} />}
                </button>
              )}
              <div className="ts-title-col">
                {editing?.id === t.id ? (
                  <input
                    className="ts-title-input"
                    autoFocus
                    aria-label="ویرایش عنوان تسک"
                    value={editing.value}
                    onChange={e => setEditing({ id: t.id, value: e.target.value })}
                    onBlur={() => { if (editing.value.trim() && editing.value.trim() !== t.title) set(t, { title: editing.value.trim() }); setEditing(null); }}
                    onKeyDown={e => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }}
                  />
                ) : (
                  <button type="button" className={`ts-title ${t.isDone ? "struck" : ""}`} aria-haspopup="dialog" onClick={() => onEdit(t)}>{t.title}</button>
                )}
                {(allKids.length > 0 || (mixed && isPersonalRow) || t.sharedWithClient || notePreview || t.ownerSide === "client") && (
                  <div className="ts-badges">
                    {allKids.length > 0 && <span className={`ts-count ${doneKids === allKids.length ? "ts-count-done" : ""}`}>{digits(doneKids)}/{digits(allKids.length)}</span>}
                    {mixed && isPersonalRow && <span className="badge-personal">شخصی</span>}
                    {t.ownerSide === "client" && !isPersonalRow && <span className="badge-client">منتظر کارفرما</span>}
                    {t.sharedWithClient && <span className="badge-shared">کارفرما</span>}
                    {notePreview && (
                      <button type="button" className="ts-note-trigger" data-tip={notePreview} data-tip-wrap="true" aria-label="مشاهدهٔ یادداشت‌های تسک" onClick={() => onEdit(t)}>
                        <MessageSquareText size={13} />
                      </button>
                    )}
                  </div>
                )}
                {subParts.length > 0 && (
                  <div className="ts-subline">
                    {subParts.map((part, idx) => (
                      <Fragment key={`${part}-${idx}`}>
                        {idx > 0 && <span className="ts-subline-sep" aria-hidden="true">·</span>}
                        <span className={idx === 0 && !isPersonalRow ? "ts-subline-company" : ""}>{part}</span>
                      </Fragment>
                    ))}
                  </div>
                )}
              </div>
              <span className="ts-hover">
                <button type="button" disabled={!can(t,"tasks.create")} className="icon-button tiny icon-hover-scale" aria-label="افزودن زیرتسک" data-tip="افزودن زیرتسک" onClick={() => { setSubFor(t.id); setSubTitle(""); setCollapsed(s => { const n = new Set(s); n.delete(t.id); return n; }); }}><Plus size={14} /></button>
                <button type="button" disabled={!editable} className="icon-button tiny icon-hover-edit" aria-label="ویرایش سریع عنوان" data-tip="ویرایش عنوان" onClick={() => setEditing({ id: t.id, value: t.title })}><Pencil size={13} /></button>
                <button type="button" disabled={!can(t,"tasks.delete")} className="icon-button tiny danger-on-hover icon-hover-trash" aria-label="حذف تسک" data-tip="حذف" onClick={() => onRemove(t)}><Trash2 size={13} /></button>
              </span>
            </div>
          </div>
        </td>
        {(
          <td className="ts-cell ts-myday" data-label="روز من">
            <button
              type="button"
              className={`icon-button tiny star-btn ${t.myDayOn === today ? "star-active" : ""}`}
              aria-label={t.myDayOn === today ? "برداشتن از روز من" : "افزودن به روز من"}
              aria-pressed={t.myDayOn === today}
              data-tip={t.myDayOn === today ? "برداشتن از روز من" : "افزودن به روز من"}
              onClick={() => set(t, { myDayOn: t.myDayOn === today ? "" : today }, t.myDayOn === today ? "از روز من برداشته شد" : "به روز من اضافه شد")}
            >
              <Star size={15} fill={t.myDayOn === today ? "currentColor" : "none"} />
            </button>
          </td>
        )}
        <td className="ts-cell ts-status" data-label="وضعیت">
          <Select className="ts-sel" disabled={!statusAllowed} ariaLabel="وضعیت تسک" minPopWidth={150} value={t.status} onChange={v => set(t, { status: v })} options={STATUS_OPTIONS} />
        </td>
        <td className="ts-cell ts-priority" data-label="اولویت">
          <Select className="ts-sel" disabled={!editable} ariaLabel="اولویت تسک" minPopWidth={132} value={t.priority} onChange={v => set(t, { priority: v })} options={PRIORITY_OPTIONS} />
        </td>
        {isPersonalRow ? (
          <td className="ts-cell ts-category" data-label="دسته">
            <ComboInput className="ts-sel ts-combo" ariaLabel="دستهٔ کار شخصی" value={t.personalCategory ?? ""} onChange={v => set(t, { personalCategory: v })} suggestions={[...categories]} placeholder="انتخاب دسته…" />
          </td>
        ) : (
          <td className="ts-cell ts-link" data-label="پروژه / شرکت">
            <div className="ts-link-inner">
              <Select className="ts-sel" disabled={!editable} ariaLabel="پروژه یا شرکت مرتبط" minPopWidth={240} searchable value={linkValue(t)} onChange={v => setLink(t, v)} placeholder="—" options={projectOptions} />
              {link && (
                <button className="ts-project-open" type="button" aria-label={`باز کردن پروژهٔ ${link.name}`} data-tip="باز کردن پروژه" onClick={() => onOpenProject(link.id)}>
                  <ArrowUpLeft size={13} />
                </button>
              )}
            </div>
          </td>
        )}
        <td className={`ts-cell ts-due ${overdue ? "overdue" : dueToday ? "due-today" : ""}`} data-label="موعد">
          {editable?<DueCell task={t} overdue={overdue} dueToday={dueToday} onChange={v => set(t, { dueDate: v })} />:t.dueDate?formatDate(t.dueDate):"—"}
        </td>
        <td className="ts-cell ts-snooze-cell" data-label="اسنوز">
          {t.isDone
            ? <span className="ts-dash">—</span>
            : <button type="button" className={`ts-snooze-btn ${snoozed ? "on" : ""}`} aria-label={snoozed ? `اسنوزشده تا ${wakeLabel(t.snoozedUntil!)}` : "اسنوز کردن تسک"} onClick={e => setMenu({ task: t, rect: e.currentTarget.getBoundingClientRect() })}>
              <BellOff size={13} aria-hidden="true" />
              <span>{snoozed ? wakeLabel(t.snoozedUntil!) : "اسنوز"}</span>
            </button>}
        </td>
        {!personal && (
          <td className="ts-cell ts-assignee" data-label="مسئول">
            {isPersonalRow ? <span className="ts-dash">—</span> : !editable ? t.assignee||"—":t.ownerSide==="client"?<AssigneeCell value={t.assignee} suggestions={assignees} onChange={v => set(t, { assignee: v })} />:<Select ariaLabel="مسئول تسک" value={String(t.assigneeId??"")} options={[{value:"",label:!t.assigneeId&&t.assignee?t.assignee:"بدون مسئول"},...members.map(m=>({value:String(m.id),label:m.name}))]} onChange={v=>set(t,{assigneeId:v?Number(v):null})}/>}
          </td>
        )}
      </tr>
      {subFor === t.id && (
        <tr className="ts-add-row ts-sub-add-row">
          <td />
          <td colSpan={colCount - 1}>
            <div className="ts-sub-add-box" style={{ paddingInlineStart: `min(${(depth + 1) * 20}px, 22%)` }}>
              <Plus size={14} aria-hidden="true" />
              <input
                className="ts-add-input"
                autoFocus
                aria-label="عنوان زیرتسک جدید"
                placeholder="عنوان زیرتسک را بنویسید و Enter بزنید…"
                readOnly={adding}
                value={subTitle}
                onChange={e => setSubTitle(e.target.value)}
                onBlur={() => { if (!adding && !subTitle.trim()) setSubFor(null); }}
                onKeyDown={e => { if (e.key === "Enter") void addTask(subTitle, t); if (e.key === "Escape") setSubFor(null); }}
              />
              {subTitle.trim() && <kbd className="search-kbd" aria-hidden="true">Enter</kbd>}
              <button type="button" className="icon-button tiny" aria-label="انصراف" onMouseDown={e => e.preventDefault()} onClick={() => { setSubTitle(""); setSubFor(null); }}><X size={13} /></button>
            </div>
          </td>
        </tr>
      )}
      {open && kids.map(c => renderRow(c, depth + 1))}
    </Fragment>;
  }

  return <div className="ts">
    <div className="ts-toolbar">
      <div className="filter-tabs" role="tablist" aria-label="فیلتر وضعیت تسک‌ها">
        {filterDefs.map(([k, label]) => {
          const badge = k === "snoozed" ? filterCounts.snoozedCount : k === "today" ? filterCounts.todayCount : k === "my_day" ? filterCounts.myDayCount : 0;
          const badgeUrgent = k === "today" && filterCounts.overdueCount > 0;
          return (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "filter-active" : ""} onClick={() => setFilter(k as FilterKey)}>
              <span>{label}</span>
              {badge > 0 && <small className={`tab-badge ${badgeUrgent ? "tab-badge-danger" : ""}`}>{digits(badge)}</small>}
            </button>
          );
        })}
      </div>
      <div className="ts-tools">
        {assignees.length > 0 && (
          <div className="ts-assignee-filter">
            <Select ariaLabel="فیلتر بر اساس مسئول" value={assignee} onChange={setAssignee} placeholder="همهٔ مسئولین" options={[{ value: "", label: "همهٔ مسئولین" }, ...assignees.map(a => ({ value: a, label: a }))]} />
          </div>
        )}
        <div className="search-box ts-search">
          <Search size={16} aria-hidden="true" />
          <input aria-label="جستجوی تسک" placeholder="جستجوی تسک…" value={query} onChange={e => setQuery(e.target.value)} />
          {query && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setQuery("")}><X size={14} /></button>}
        </div>
        {hasNarrowFilter && (
          <button type="button" className="button-ghost" onClick={clearFilters}>
            <RotateCcw size={14} /> پاک کردن
          </button>
        )}
      </div>
    </div>

    <div className={`panel ts-panel ${personal ? "ts-mode-personal" : "ts-mode-biz"}`}>
      <table className="ts-table">
        <thead>
          <tr>
            <th className="ts-col-check"><span className="sr-only">انجام</span></th>
            <th className="ts-col-title">عنوان</th>
            <th className="ts-col-myday">روز من</th>
            <th className="ts-col-status">وضعیت</th>
            <th className="ts-col-priority">اولویت</th>
            <th className={personal ? "ts-col-category" : "ts-col-link"}>{personal ? "دسته" : mixed ? "پروژه / دسته" : "پروژه / شرکت"}</th>
            <th className="ts-col-due">موعد</th>
            <th className="ts-col-snooze">اسنوز</th>
            {!personal && <th className="ts-col-assignee">مسئول</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map(g => {
            const isCollapsed = collapsedGroups.has(g.status);
            return (
              <Fragment key={g.status}>
                <tr className="ts-group">
                  <td colSpan={colCount}>
                    <button type="button" className="ts-group-head" aria-expanded={!isCollapsed} onClick={() => toggleGroup(g.status)}>
                      {isCollapsed ? <ChevronLeft size={14} className="ts-group-chevron" aria-hidden="true" /> : <ChevronDown size={14} className="ts-group-chevron" aria-hidden="true" />}
                      <span className={`ts-chip ts-chip-${chipKind(g.status)}`}>{g.status}</span>
                      <b>{digits(g.items.length)}</b>
                    </button>
                  </td>
                </tr>
                {!isCollapsed && g.items.map(t => renderRow(t, 0))}
              </Fragment>
            );
          })}
          {(personal||quickAdd)&&<tr className="ts-add-row">
            <td colSpan={colCount}>
              <div className="ts-add">
                {adding ? <Loader size={16} /> : <Plus size={15} aria-hidden="true" />}
                <input
                  className="ts-add-input"
                  aria-label={personal ? "افزودن سریع کار شخصی" : "افزودن سریع تسک"}
                  placeholder={personal ? "افزودن کار شخصی جدید…" : mixed ? "افزودن تسک کاری جدید…" : "افزودن تسک جدید…"}
                  readOnly={adding}
                  value={newTitle}
                  onChange={e => setNewTitle(e.target.value)}
                  onKeyDown={e => { if (e.key === "Enter") void addTask(newTitle); }}
                />
                {newTitle.trim() && <kbd className="search-kbd" aria-hidden="true">Enter</kbd>}
              </div>
            </td>
          </tr>}
        </tbody>
      </table>
      {total === 0 && (
        <div className="empty-state ts-empty">
          <div className="empty-icon"><Inbox size={22} strokeWidth={1.6} /></div>
          <strong>
            {filter === "snoozed" ? "تسک اسنوزشده‌ای نیست" : filter === "my_day" ? "فهرست «روز من» خالی است" : filter === "today" ? "برای امروز تسکی باقی نمانده" : hasNarrowFilter ? "نتیجه‌ای پیدا نشد" : "تسکی در این بخش نیست"}
          </strong>
          <p>
            {hasNarrowFilter ? "عبارت جستجو یا فیلتر مسئول را تغییر دهید." : "می‌توانید از ردیف بالای همین کادر با یک Enter تسک جدید ثبت کنید."}
          </p>
          {(hasNarrowFilter || filter !== "active") && (
            <button type="button" className="button-soft empty-action" onClick={clearFilters}>
              <RotateCcw size={14} /> نمایش تسک‌های فعال
            </button>
          )}
        </div>
      )}
    </div>
    {menu && <SnoozeMenu task={menu.task} anchor={menu.rect} now={now} onClose={() => setMenu(null)} onSnooze={until => { act("followup.snooze", { id: menu.task.id, snoozedUntil: until ? until.toISOString() : "" }, until ? `اسنوز تا ${wakeLabel(until.toISOString())}` : "اسنوز لغو شد"); setMenu(null); }} />}
  </div>;
}

function DueCell({ task, overdue, dueToday, onChange }: { task: SheetTask; overdue: boolean; dueToday: boolean; onChange: (v: string) => void }) {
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
  const width = 248, height = 196;
  const left = anchor ? Math.min(Math.max(8, anchor.left), window.innerWidth - width - 8) : 0;
  const top = anchor ? (anchor.bottom + 6 + height > window.innerHeight ? Math.max(8, anchor.top - height - 6) : anchor.bottom + 6) : 0;
  return <div ref={ref} className="ts-due-in">
    <button
      type="button"
      className="ts-due-btn"
      aria-label={task.dueDate ? `موعد: ${formatDate(task.dueDate, true)}` : "تنظیم موعد"}
      data-tip={task.dueDate ? formatDate(task.dueDate, true) : "تنظیم موعد"}
      onClick={e => setAnchor(anchor ? null : e.currentTarget.getBoundingClientRect())}
    >
      {overdue && <ClockAlert size={13} aria-hidden="true" />}
      {dueToday && <CalendarDays size={13} aria-hidden="true" />}
      <span>{task.dueDate ? (days !== null && days > 6 ? formatDate(task.dueDate) : relativeLabel(task.dueDate)) : <span className="ts-dash">—</span>}</span>
    </button>
    {anchor && <div className="ts-due-pop" style={{ left, top, width }} role="dialog" aria-label="تنظیم موعد">
      <JalaliDateInput value={task.dueDate} onChange={v => { onChange(v); setAnchor(null); }} withShortcuts />
    </div>}
  </div>;
}

function AssigneeCell({ value, suggestions, onChange }: { value: string; suggestions: string[]; onChange: (v: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  if (draft === null) {
    return <button type="button" className="ts-due-btn ts-assignee-btn" aria-label={value ? `مسئول: ${value}` : "تعیین مسئول"} onClick={() => setDraft(value)}>{value || <span className="ts-dash">—</span>}</button>;
  }
  const done = () => { if (draft.trim() !== value) onChange(draft.trim()); setDraft(null); };
  return <input className="ts-title-input" autoFocus aria-label="نام مسئول" placeholder={suggestions[0] ?? "نام"} value={draft} onChange={e => setDraft(e.target.value)} onBlur={done} onKeyDown={e => { if (e.key === "Enter") done(); if (e.key === "Escape") setDraft(null); }} />;
}
