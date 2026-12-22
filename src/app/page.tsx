"use client";

import { TaskConversation } from "@/components/TaskConversation";
import { Loader } from "@/components/Loader";
import { useConfirm } from "@/components/ConfirmDialog";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, ArrowRight, Briefcase, Building2, CalendarDays, Check, CheckCircle2, ClipboardList, Clock3, Download, FileText, FolderKanban, Globe, Layers, LogOut, Mail, MapPin, Menu, MessageCircle, KeyRound, PanelRightClose, PanelRightOpen, Paperclip, Pencil, Phone, PlugZap, Plus, Receipt, RotateCcw, Search, StickyNote, Trash2, TriangleAlert, UploadCloud, User, UsersRound, X } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { GlobalSearch } from "@/components/GlobalSearch";
import { WorkspaceMigrationModal } from "@/components/WorkspaceMigration";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import {TeamPanel} from "@/components/TeamPanel";
import {TeamInbox} from "@/components/TeamInbox";
import {permissionsFor,type TeamInfo} from "@/lib/permissions";
import { McpSection } from "@/components/McpSection";
import { HoursSection } from "@/components/HoursSection";
import { CompanyPortalPanel } from "@/components/CompanyPortalPanel";
import { ComboInput, Select } from "@/components/Select";
import { CompanyReportsPage } from "@/components/CompanyReportsPage";
import { ReportModal } from "@/components/ReportModal";
import { TagInput } from "@/components/TagInput";
import { BenefitsSection } from "@/components/BenefitsSection";
import { FinanceSection, ScopedFinance } from "@/components/FinanceSection";
import { AccountingSection, CompanyAccountPanel, ContractPanel, ReceivedPanel, useAccounting } from "@/components/AccountingSection";
import type { AccountingData } from "@/components/accounting-types";
import type { ClientUser, ReportApproval, ReportComment, ReportEmail, TimeEntry } from "@/components/portal-types";
import TaskSheet, { isSnoozed, type SheetTask } from "@/components/TaskSheet";
import { NotesSection, type WorkspaceNoteRow } from "@/components/NotesSection";
import { BRAND } from "@/lib/brand";
import { NOTE_CATEGORIES, PERSONAL_CATEGORIES, PRIORITIES, PROJECT_COLORS, RECURRENCE_FREQS, TASK_STATUSES, WORKSPACE_ALL, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL, type WorkspaceFilter, type WorkspaceType } from "@/lib/constants";
import { digits, formatDate, formatToday, relativeLabel, todayISO } from "@/lib/dates";
import { normalizeSearch } from "@/lib/tags";
import { useLazyList } from "@/lib/use-lazy-list";
import { safeEmailLink, safeExternalUrl, safePhoneLink } from "@/lib/url";

type Company = { id: number; name: string; industry: string; phone: string; email: string; website: string; address: string; notes: string; monthlyCapHours: number | null; approvalNotRequired: boolean; legalName: string; nationalId: string; economicCode: string; registrationNo: string; postalCode: string; invoicePrefix: string; createdAt: string };
type Project = { id: number; companyId: number | null; name: string; client: string; description: string; status: string; progress: number; dueDate: string; color: string; contractAmount: number | null; contractTitle: string; createdAt: string };
type Contact = { id: number; projectId: number | null; companyId: number | null; name: string; role: string; company: string; phone: string; email: string; createdAt: string };
type ActivityItem = { id: number; projectId: number; kind: string; title: string; content: string; createdAt: string };
type Followup = SheetTask;
type StoredFile = { id: number; projectId: number; name: string; mime: string; category: string; createdAt: string };
/** Lookups across ALL time entries; the dashboard itself only preloads the most recent months of entries. */
type TimeMeta = { months: string[]; people: string[]; tags: string[] };
type FollowupComment = { authorId?:number|null; id: number; followupId: number; body: string; createdAt: string };
type NoteCategoryRow = { id: number; name: string };
type Data = { team?: TeamInfo; followupComments: FollowupComment[]; followupRecurrences: FollowupRecurrence[]; personalCategories: PersonalCategoryRow[]; noteCategories: NoteCategoryRow[]; workspaceNotes: WorkspaceNoteRow[]; companies: Company[]; projects: Project[]; contacts: Contact[]; followups: Followup[]; files: StoredFile[]; timeEntries: TimeEntry[]; timeMeta: TimeMeta; clientUsers: ClientUser[]; reportComments: ReportComment[]; reportApprovals: ReportApproval[]; reportEmails: ReportEmail[]; mailConfigured: boolean } & AccountingData;
type Section = "projects" | "companies" | "followups" | "notes" | "hours" | "finance" | "accounting" | "contacts" | "mcp" | "team" | "benefits";
type Modal = "time" | "clientUser" | "company" | "project" | "contact" | "activity" | "followup" | "file" | null;
type FollowupRecurrence = { id: number; templateFollowupId: number; freq: string; interval: number; byWeekday: number[]; byJalaliDay: number; until: string; lastExpandedOn: string };
type PersonalCategoryRow = { id: number; name: string };
const empty: Data = { followupComments: [], followupRecurrences: [], personalCategories: [], noteCategories: [], workspaceNotes: [], companies: [], projects: [], contacts: [], followups: [], files: [], timeEntries: [], timeMeta: { months: [], people: [], tags: [] }, clientUsers: [], reportComments: [], reportApprovals: [], reportEmails: [], mailConfigured: false, seller: { name: "", personKind: "حقیقی", nationalId: "", economicCode: "", registrationNo: "", address: "", postalCode: "", phone: "", email: "", bankName: "", accountNo: "", iban: "", vatRegistered: false, footerNote: "" }, milestones: [], invoices: [], payments: [], receivedItems: [], balances: [] };
const colors = PROJECT_COLORS;
const byDue = (a: Followup, b: Followup) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
const taskWorkspace = (t: Followup) => (t.workspaceType ?? WORKSPACE_BUSINESS) as WorkspaceType;
const isBiz = (t: Followup) => taskWorkspace(t) === WORKSPACE_BUSINESS;

// The current page lives in the URL hash (#/projects/3) so refresh, back/forward and shared links keep the place.
const SECTIONS: Section[] = ["projects", "companies", "followups", "notes", "hours", "finance", "accounting", "contacts", "mcp", "team", "benefits"];
function parseHash(hash: string): { section: Section; id: number | null; sub: string } {
  const [, name, rawId, sub = ""] = hash.replace(/^#/, "").split("/");
  const section = SECTIONS.find(x => x === name) ?? "followups";
  const id = Number(rawId);
  return { section, id: (section === "projects" || section === "companies") && id > 0 ? id : null, sub };
}
const subscribeHash = (cb: () => void) => { window.addEventListener("hashchange", cb); return () => window.removeEventListener("hashchange", cb); };
const readHash = () => window.location.hash;
const go = (section: Section, id?: number | null) => { window.location.hash = id ? `/${section}/${id}` : section === "followups" ? "" : `/${section}`; };

// Lightweight client-preference store backed by localStorage (avoids hydration mismatches and effect cascades).
const prefListeners = new Set<() => void>();
const subscribePref = (cb: () => void) => {
  prefListeners.add(cb);
  return () => { prefListeners.delete(cb); };
};
function readPref(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}
function writePref(key: string, val: string) {
  try { localStorage.setItem(key, val); } catch {}
  prefListeners.forEach(cb => cb());
}
const NEXT_WORKSPACE: Record<WorkspaceFilter, WorkspaceFilter> = {
  [WORKSPACE_ALL]: WORKSPACE_BUSINESS,
  [WORKSPACE_BUSINESS]: WORKSPACE_PERSONAL,
  [WORKSPACE_PERSONAL]: WORKSPACE_ALL,
};

const strOptions = (list: string[]) => list.map(v => ({ value: v, label: v }));
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(s => s[0]).join("");

export default function HomePage() {
  const [data, setData] = useState<Data>(empty);
  const [loading, setLoading] = useState(true);
  const [loadedOnce, setLoadedOnce] = useState(false);
  const hash = useSyncExternalStore(subscribeHash, readHash, () => "");
  const { section, id: routeId, sub: routeSub } = parseHash(hash);
  const selectedId = section === "projects" ? routeId : null;
  const companyId = section === "companies" ? routeId : null;
  const showTaskDialog = useCallback((node: HTMLElement | null) => {
    if (node instanceof HTMLDialogElement && !node.open) node.showModal();
  }, []);
  const [modal, setModal] = useState<Modal>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string | number>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("همه");
  const [busy, setBusy] = useState(false);
  const [draggingFile, setDraggingFile] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now()); // so snoozed tasks reappear in the sidebar count
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const { ask, dialog: confirmDialog } = useConfirm();

  const workspace = useSyncExternalStore(
    subscribePref,
    (): WorkspaceFilter => {
      const saved = readPref("rava.workspace."+(data.team?.me.id??"guest"));
      return saved === WORKSPACE_PERSONAL || saved === WORKSPACE_BUSINESS || saved === WORKSPACE_ALL ? saved : WORKSPACE_ALL;
    },
    () => WORKSPACE_ALL as WorkspaceFilter,
  );
  const sidebarOpen = useSyncExternalStore(
    subscribePref,
    () => readPref("rava.sidebar."+(data.team?.me.id??"guest")) !== "collapsed",
    () => true,
  );
  const migrationDismissed = useSyncExternalStore(
    subscribePref,
    () => readPref("rava.personalMigrationDismissed."+(data.team?.me.id??"guest")) === "1",
    () => true,
  );

  const mobileCloseButton = useRef<HTMLButtonElement>(null);
  const mobileMenuButton = useRef<HTMLButtonElement>(null);
  const closeMobileMenu = useCallback(() => {
    setMobileMenu(false);
    mobileMenuButton.current?.focus();
  }, []);
  useEffect(() => {
    if (!mobileMenu) return;
    mobileCloseButton.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeMobileMenu();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [mobileMenu, closeMobileMenu]);

  const [weeklyFor, setWeeklyFor] = useState<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [migrationManual, setMigrationManual] = useState<boolean | null>(null);
  const [categoriesOpen, setCategoriesOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const personalCategoryNames = useMemo(() => data.personalCategories?.map(c => c.name) ?? [...PERSONAL_CATEGORIES], [data.personalCategories]);
  const noteCategoryNames = useMemo(() => data.noteCategories?.map(c => c.name) ?? [...NOTE_CATEGORIES], [data.noteCategories]);

  // Close standard modal dialogs on Escape when idle.
  useEffect(() => {
    if ((!modal && !categoriesOpen) || busy) return;
    const isNativeDialog = modal === "followup" && editId !== null;
    if (isNativeDialog && !categoriesOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (categoriesOpen) setCategoriesOpen(false);
        else setModal(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modal, editId, categoriesOpen, busy]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/crm", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت اطلاعات");
      setData(json);
      setLoadedOnce(true);
      setError("");
      return json as Data;
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در دریافت اطلاعات"); }
    finally { setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch; state is set after the await
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(""), 3400); return () => clearTimeout(timer); } }, [toast]);

  const pickWorkspace = (w: WorkspaceFilter) => {
    writePref("rava.workspace."+(data.team?.me.id??"guest"), w);
    if (w === WORKSPACE_PERSONAL && section !== "notes") navigate("followups");
  };
  const toggleSidebar = () => writePref("rava.sidebar."+(data.team?.me.id??"guest"), sidebarOpen ? "collapsed" : "open");
  const workspaceCrumb = workspace === WORKSPACE_PERSONAL ? "شخصی" : workspace === WORKSPACE_BUSINESS ? "کار" : "همه";
  const WorkspaceRailIcon = workspace === WORKSPACE_PERSONAL ? User : workspace === WORKSPACE_BUSINESS ? Briefcase : Layers;
  const followupsNavLabel = workspace === WORKSPACE_PERSONAL ? "کارهای شخصی" : workspace === WORKSPACE_ALL ? "همه تسک‌ها" : "تسک‌ها";
  // A tick re-renders this (very large) page, so only schedule one for the next moment a snoozed task wakes up (was: every 30s unconditionally).
  useEffect(() => {
    const now = Date.now();
    let next = Infinity;
    for (const t of data.followups) { const at = t.snoozedUntil ? +new Date(t.snoozedUntil) : 0; if (at > now && !t.isDone && at < next) next = at; }
    if (next === Infinity) return;
    const timer = setTimeout(() => setNowMs(Date.now()), Math.min(next - now + 250, 2_147_000_000));
    return () => clearTimeout(timer);
  }, [data.followups, nowMs]);
  const migrationCandidates = useMemo(() => data.followups.filter(t => isBiz(t) && !t.projectId && !t.companyId), [data.followups]);
  const migrationOpen = migrationManual !== null ? migrationManual : (!loading && migrationCandidates.length > 0 && !migrationDismissed);
  const businessFollowups = useMemo(() => data.followups.filter(t => isBiz(t)), [data.followups]);
  const personalFollowups = useMemo(() => data.followups.filter(t => taskWorkspace(t) === WORKSPACE_PERSONAL), [data.followups]);

  const selected = data.projects.find(p => p.id === selectedId) || null;
  const selectedCompany = section === "companies" && !selected ? data.companies.find(c => c.id === companyId) || null : null;
  const companyFor = (id: number | null) => (id ? data.companies.find(c => c.id === id) : undefined);
  const companyProjects = (id: number) => data.projects.filter(p => p.companyId === id);
  const companyOpenTasks = (id: number) => { const ids = new Set(companyProjects(id).map(p => p.id)); return data.followups.filter(t => isBiz(t) && !t.isDone && (t.projectId ? ids.has(t.projectId) : t.companyId === id)).sort(byDue); };
  const normQuery = normalizeSearch(search.trim());
  const visibleCompanies = useMemo(() => data.companies.filter(c => !normQuery || normalizeSearch(`${c.name} ${c.industry} ${c.phone} ${c.email}`).includes(normQuery)), [data.companies, normQuery]);
  const openTasks = data.followups.filter(t => isBiz(t) && !t.isDone && !isSnoozed(t, nowMs)).sort(byDue);
  const openPersonalTasks = data.followups.filter(t => taskWorkspace(t) === WORKSPACE_PERSONAL && !t.isDone && !isSnoozed(t, nowMs)).sort(byDue);
  const openFollowupsCount = workspace === WORKSPACE_PERSONAL ? openPersonalTasks.length : workspace === WORKSPACE_ALL ? openTasks.length + openPersonalTasks.length : openTasks.length;
  const allFollowups = useMemo(() => [...data.followups].sort(byDue), [data.followups]);
  const today = todayISO();
  const projectFor = (id: number | null) => data.projects.find(p => p.id === id);
  const projectTasks = (id: number) => data.followups.filter(t => isBiz(t) && t.projectId === id).sort((a, b) => Number(a.isDone) - Number(b.isDone) || byDue(a, b));
  const projectStatusCounts = useMemo(() => {
    const counts: Record<string, number> = { همه: data.projects.length };
    for (const p of data.projects) counts[p.status] = (counts[p.status] ?? 0) + 1;
    return counts;
  }, [data.projects]);
  const visibleProjects = useMemo(() => data.projects.filter(p => (statusFilter === "همه" || p.status === statusFilter) && (!normQuery || normalizeSearch(`${p.name} ${p.client} ${p.description}`).includes(normQuery))), [data.projects, statusFilter, normQuery]);
  const visibleContacts = useMemo(() => data.contacts.filter(c => !normQuery || normalizeSearch(`${c.name} ${c.company} ${c.role} ${c.phone} ${c.email}`).includes(normQuery)), [data.contacts, normQuery]);

  async function action(name: string, payload: Record<string, unknown>, success = "تغییرات ذخیره شد") {
    setBusy(true);
    try {
      const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: name, payload }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در ذخیره‌سازی");
      await load();
      setModal(null); setEditId(null); setToast(success); setError("");
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در ذخیره‌سازی"); return false; }
    finally { setBusy(false); }
  }
  async function addFollowupComment(body: string) {
    if (!editId || !body || busy) return false;
    setBusy(true);
    try {
      const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "followupComment.create", payload: { followupId: editId, body } }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "ثبت یادداشت ممکن نشد");
      await load(); setError(""); return true;
    } catch (e) { setError(e instanceof Error ? e.message : "ثبت یادداشت ممکن نشد"); return false; }
    finally { setBusy(false); }
  }
  async function removeFollowupComment(id: number) {
    const ok = await ask({ title: "حذف این پیام؟", description: "پیام از گفت‌وگوی داخلی تسک پاک می‌شود.", confirmLabel: "حذف پیام", tone: "danger" });
    if (!ok) return;
    setBusy(true);
    try {
      const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "followupComment.delete", payload: { id } }) });
      if (!res.ok) throw new Error((await res.json()).error || "حذف ممکن نشد");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "حذف ممکن نشد"); }
    finally { setBusy(false); }
  }
  const replyToClient = (body: string, month: string) => action("comment.reply", { companyId, month, body }, "پاسخ ثبت شد");
  const acc = useAccounting(data, data.companies, data.projects, msg => { void load(); setToast(msg); setError(""); }, setError);
  const team = data.team;
  const members = team?.people ?? [];
  const allowed = (key:string,p?:number,c?:number|null) => !!team && permissionsFor(team,p,c??projectFor(p??null)?.companyId).includes(key);
  const hasGrant = (permission:string) => !!team && (team.me.id===1 || team.grants.some(g=>team.roles.find(r=>r.id===g.roleId)?.permissions.includes(permission)));
  const taskPermission = (task:SheetTask,key:string) => taskWorkspace(task)===WORKSPACE_PERSONAL || allowed(key,task.projectId??undefined,task.companyId);
  const hasModule = (key:string) => !!team && (team.me.id===1 || team.grants.some(g=>team.roles.find(r=>r.id===g.roleId)?.permissions.some(p=>p.startsWith(key+"."))));
  const knownTags = data.timeMeta.tags;
  const projectActivities = useLazyList<ActivityItem>(section === "projects" && selected ? `/api/crm?scope=activities&projectId=${selected.id}` : null, "activities", data);
  const threadComments = useLazyList<FollowupComment>(modal === "followup" && editId !== null ? `/api/crm?scope=comments&followupId=${editId}` : null, "comments", data);

  function navigate(next: Section) { go(next); setSearch(""); setMobileMenu(false); window.scrollTo({ top: 0 }); }
  function viewCompany(id: number) { go("companies", id); setSearch(""); window.scrollTo({ top: 0, behavior: "smooth" }); }
  function viewProject(id: number) { go("projects", id); setSearch(""); window.scrollTo({ top: 0, behavior: "smooth" }); }
  function openModal(type: Modal, defaults: Record<string, string | number> = {}, id: number | null = null) {
    setError(""); setEditId(id); setForm(defaults); setDraggingFile(false); setModal(type);
  }
  const editCompany = (c: Company) => openModal("company", { name: c.name, industry: c.industry, phone: c.phone, email: c.email, website: c.website, address: c.address, notes: c.notes, monthlyCapHours: c.monthlyCapHours ?? "", approvalNotRequired: c.approvalNotRequired ? 1 : 0, legalName: c.legalName, nationalId: c.nationalId, economicCode: c.economicCode, registrationNo: c.registrationNo, postalCode: c.postalCode, invoicePrefix: c.invoicePrefix }, c.id);
  const editProject = (p: Project) => openModal("project", { name: p.name, companyId: p.companyId ?? "", description: p.description, status: p.status, progress: p.progress, dueDate: p.dueDate, color: p.color }, p.id);
  const editContact = (c: Contact) => openModal("contact", { name: c.name, role: c.role, companyId: c.companyId ?? "", phone: c.phone, email: c.email, projectId: c.projectId ?? "" }, c.id);
  const editFollowup = (t: Followup) => {
    const rec = data.followupRecurrences?.find(r => r.templateFollowupId === t.id);
    openModal("followup", { title: t.title, workspaceType: taskWorkspace(t), projectId: t.projectId ?? "", companyId: t.companyId ?? "", parentId: t.parentId ?? "", status: t.status, dueDate: t.dueDate, priority: t.priority, ownerSide: t.ownerSide, assignee: t.assignee, ...(t.assigneeId?{assigneeId:t.assigneeId}:{}), sharedWithClient: t.sharedWithClient ? 1 : 0, personalCategory: t.personalCategory ?? "", myDayOn: t.myDayOn ?? "", personalAmountRial: t.personalAmountRial ?? "", personalFinanceNote: t.personalFinanceNote ?? "", recurrenceFreq: rec?.freq ?? "", recurrenceInterval: rec?.interval ?? 1, recurrenceUntil: rec?.until ?? "" }, t.id);
  };
  const editTime = (e: TimeEntry) => openModal("time", { projectId: e.projectId, person: e.person, userId:e.userId??"",internalNote:e.internalNote??"", workDate: e.workDate, hours: String(Math.round((e.minutes / 60) * 100) / 100), description: e.description, tags: e.tags.join(",") }, e.id);
  const newTime = (projectId?: number) => openModal("time", { projectId: projectId ?? "", person:team?.me.name??"",userId:team?.me.id??"", workDate: todayISO(), hours: "", description: "", tags: "" });
  function value(key: string) { return String(form[key] ?? ""); }
  function change(key: string, val: string | number) { setForm(prev => ({ ...prev, [key]: val })); }

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if(taskReadOnly) {
      if(taskStatusOnly) await action("followup.update",{id:editId,status:value("status")},"وضعیت به‌روز شد");
      return;
    }
    const verb = editId ? "update" : "create";
    const { companyId: pickedCompany, companyName, ...rest } = form;
    const payload = modal === "project" || modal === "contact"
      ? { ...rest, id: editId, ...(pickedCompany === "__new" ? { companyName } : { companyId: pickedCompany ?? "" }) }
      : { ...form, id: editId, ...(modal === "followup" ? { sharedWithClient: form.sharedWithClient === 1 || form.sharedWithClient === "1" } : {}), ...(modal === "company" ? { approvalNotRequired: form.approvalNotRequired === 1 || form.approvalNotRequired === "1" } : {}) };
    if (modal === "time") { await action(`time.${verb}`, payload, editId ? "ساعت ویرایش شد" : "ساعت ثبت شد"); }
    if (modal === "clientUser") await action("clientUser.create", { companyId, email: form.email, name: form.name }, "کاربر کارفرما اضافه شد");
    if (modal === "company") await action(`company.${verb}`, payload, editId ? "شرکت ویرایش شد" : "شرکت جدید اضافه شد");
    if (modal === "project") await action(`project.${verb}`, payload, editId ? "پروژه ویرایش شد" : "پروژه جدید اضافه شد");
    if (modal === "contact") await action(`contact.${verb}`, payload, editId ? "مخاطب ویرایش شد" : "مخاطب جدید اضافه شد");
    if (modal === "activity") await action("activity.create", form, "به تاریخچهٔ پروژه اضافه شد");
    if (modal === "followup") {
      const ws = value("workspaceType") || (workspace === WORKSPACE_PERSONAL ? WORKSPACE_PERSONAL : WORKSPACE_BUSINESS);
      const { recurrenceFreq, recurrenceInterval, recurrenceUntil, ...followPayload } = payload as Record<string, unknown>;
      setBusy(true);
      try {
        const res = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: `followup.${verb}`, payload: { ...followPayload, workspaceType: ws, id: editId } }) });
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || "خطا در ذخیره‌سازی");
        if (editId && !detailTask?.recurrenceRuleId) {
          const freq = String(recurrenceFreq ?? "");
          const had = data.followupRecurrences?.some(r => r.templateFollowupId === editId);
          if (freq) {
            const r = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "followup.recurrence.set", payload: { templateFollowupId: editId, freq, interval: recurrenceInterval, until: recurrenceUntil ?? "" } }) });
            if (!r.ok) throw new Error((await r.json()).error || "ذخیرهٔ تکرار ممکن نشد");
          } else if (had) {
            const r = await fetch("/api/crm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "followup.recurrence.remove", payload: { templateFollowupId: editId } }) });
            if (!r.ok) throw new Error((await r.json()).error || "حذف تکرار ممکن نشد");
          }
        }
        await load();
        setModal(null); setEditId(null); setToast(editId ? "تسک ویرایش شد" : "تسک جدید اضافه شد"); setError("");
      } catch (e) { setError(e instanceof Error ? e.message : "خطا در ذخیره‌سازی"); }
      finally { setBusy(false); }
    }
  }
  async function upload(file: globalThis.File) {
    if (file.size > 5 * 1024 * 1024) { setError("حجم فایل باید کمتر از ۵ مگابایت باشد."); return; }
    const reader = new FileReader();
    reader.onload = async () => { await action("file.create", { projectId: selectedId, name: file.name, mime: file.type, dataUrl: reader.result, category: value("category") || "فایل" }, "فایل بارگذاری شد"); };
    reader.readAsDataURL(file);
  }
  async function remove(kind: string, id: number, label: string) {
    const desc = kind === "company"
      ? "پروژه‌ها و مخاطبین این شرکت باقی می‌مانند."
      : kind === "project"
        ? "این پروژه از فهرست پروژه‌های فعال حذف می‌شود."
        : kind === "clientUser"
          ? "دسترسی این فرد به پورتال گزارش کارفرما لغو می‌شود."
          : undefined;
    const ok = await ask({
      title: `حذف «${label}»؟`,
      description: desc,
      confirmLabel: kind === "clientUser" ? "لغو دسترسی" : "حذف",
      tone: "danger",
    });
    if (!ok) return;
    const done = await action(`${kind}.delete`, { id }, kind === "clientUser" ? "دسترسی لغو شد" : "آیتم حذف شد");
    if (done && kind === "project") go("projects");
    if (done && kind === "company") go("companies");
  }

  const nav = [
    { key: "followups" as Section, label: followupsNavLabel, icon: ClipboardList, count: openFollowupsCount },
    { key: "notes" as Section, label: "یادداشت‌ها", icon: StickyNote, count: data.workspaceNotes.filter(n => workspace === WORKSPACE_PERSONAL ? n.workspaceType === WORKSPACE_PERSONAL : workspace === WORKSPACE_BUSINESS ? (n.workspaceType ?? WORKSPACE_BUSINESS) === WORKSPACE_BUSINESS : true).length },
    { key: "projects" as Section, label: "پروژه‌ها", icon: FolderKanban, count: data.projects.length },
    { key: "companies" as Section, label: "شرکت‌ها", icon: Building2, count: data.companies.length },
    { key: "hours" as Section, label: "ساعت‌ها", icon: Clock3 },
    { key: "finance" as Section, label: "مدیریت مالی", icon: Receipt },
    { key: "benefits" as Section, label: "اعتبارات و مزایا", icon: Receipt },
    { key: "accounting" as Section, label: "حساب‌ها", icon: Receipt },
    { key: "contacts" as Section, label: "مخاطبین", icon: UsersRound },
    { key: "team" as Section, label:"کاربران و نقش‌ها", icon: UsersRound },
    { key: "mcp" as Section, label: "MCP", icon: PlugZap },
  ].filter(item=>item.key==="finance"?!!team&&process.env.NEXT_PUBLIC_RAVA_FINANCE==="1":item.key==="team"?team?.manage:item.key==="accounting"?hasModule("finance")||hasModule("contracts"):item.key==="hours"?hasModule("time"):["contacts","companies","projects"].includes(item.key)?hasModule(item.key):true);

  function ProjectCard({ project }: { project: Project }) {
    const pending = projectTasks(project.id).filter(t => !t.isDone).length;
    const isOverdue = Boolean(project.dueDate && project.status !== "تکمیل شده" && project.dueDate < today);
    return <button type="button" className="project-card" onClick={() => viewProject(project.id)}>
      <div className="project-card-top">
        <div className="project-icon" style={{ backgroundColor: `${project.color}1c`, color: project.color }} aria-hidden="true"><FolderKanban size={21} strokeWidth={1.8} /></div>
        <span className={`status status-${project.status === "تکمیل شده" ? "done" : project.status === "در انتظار" ? "waiting" : "active"}`}><span className="status-dot" />{project.status}</span>
      </div>
      <div className="project-card-title">{project.name}</div>
      <div className="project-card-client">{project.client}</div>
      <div className="progress-heading"><span>پیشرفت پروژه</span><strong>{digits(project.progress)}٪</strong></div>
      <div className="progress-track"><div style={{ width: `${project.progress}%`, backgroundColor: project.color }} /></div>
      <div className="project-card-footer">
        <span className={isOverdue ? "footer-overdue" : ""}><CalendarDays size={14} aria-hidden="true" /> {formatDate(project.dueDate)}{isOverdue ? " · معوق" : ""}</span>
        <span className="card-cta">{pending ? `${digits(pending)} پیگیری باز` : "بدون پیگیری باز"} <ArrowLeft size={14} className="card-arrow" aria-hidden="true" /></span>
      </div>
    </button>;
  }

  function companyPicker(label = "شرکت / کارفرما") {
    return <div className="field"><span>{label}</span>
      <Select searchable value={value("companyId")} onChange={v => change("companyId", v)} options={[{ value: "", label: "بدون شرکت" }, ...data.companies.map(c => ({ value: String(c.id), label: c.name })), { value: "__new", label: "+ شرکت جدید…" }]} />
      {value("companyId") === "__new" && <input required autoFocus placeholder="نام شرکت جدید" value={value("companyName")} onChange={e => change("companyName", e.target.value)} />}
    </div>;
  }

  function CompanyCard({ company }: { company: Company }) {
    const projectsCount = companyProjects(company.id).length, open = companyOpenTasks(company.id).length, peopleCount = data.contacts.filter(c => c.companyId === company.id).length;
    return <button type="button" className="company-card" onClick={() => viewCompany(company.id)}>
      <div className="company-card-top"><div className="company-avatar">{initials(company.name)}</div><ArrowLeft size={16} className="company-arrow card-arrow" aria-hidden="true" /></div>
      <h3>{company.name}</h3>
      <p>{company.industry || "حوزهٔ فعالیت ثبت نشده"}</p>
      <div className="company-stats">
        <span><FolderKanban size={14} aria-hidden="true" />{digits(projectsCount)} پروژه</span>
        <span><UsersRound size={14} aria-hidden="true" />{digits(peopleCount)} مخاطب</span>
        <span className={open ? "has-open" : ""}><ClipboardList size={14} aria-hidden="true" />{digits(open)} پیگیری باز</span>
      </div>
    </button>;
  }

  // Map instead of .find() per rendered task (was O(tasks × comments) on every render).
  const lastCommentBy = useMemo(() => { const m = new Map<number, string>(); for (const c of data.followupComments) if (!m.has(c.followupId)) m.set(c.followupId, c.body); return m; }, [data.followupComments]);
  const lastComment = (taskId: number) => lastCommentBy.get(taskId);
  function TaskRow({ task, compact = false, hideProject = false }: { task: Followup; compact?: boolean; hideProject?: boolean }) {
    return <div className={`task-row ${compact ? "compact" : ""}`}>
      <button type="button" disabled={!taskPermission(task,"tasks.edit")&&!(task.assigneeId===team?.me.id&&taskPermission(task,"tasks.self"))} className={`task-check ${task.isDone ? "checked" : ""}`} aria-label={task.isDone ? "باز کردن پیگیری" : "تکمیل پیگیری"} data-tip={task.isDone ? "باز کردن پیگیری" : "تکمیل پیگیری"} onClick={() => action("followup.toggle", { id: task.id, isDone: !task.isDone }, task.isDone ? "پیگیری باز شد" : "پیگیری انجام شد")}>{task.isDone && <Check size={12} strokeWidth={3} />}</button>
      <div className="task-info">
        <button type="button" className={`task-name ${task.isDone ? "struck" : ""}`} onClick={() => editFollowup(task)}>
          {(task.priority === "مهم" || task.priority === "فوری") && !task.isDone && <span className={`priority-badge ${task.priority === "فوری" ? "priority-urgent" : ""}`}>{task.priority}</span>}
          {task.ownerSide === "client" && <span className="badge-client">برعهدهٔ کارفرما{task.assignee ? `: ${task.assignee}` : ""}</span>}
          {task.ownerSide !== "client" && task.assignee && <span className="badge-client">{task.assignee}</span>}
          {task.sharedWithClient && <span className="badge-shared">نمایان برای کارفرما</span>}
          <span>{task.title}</span>
        </button>
        {lastComment(task.id) && <div className="task-note">{lastComment(task.id)}</div>}
        {!hideProject && task.projectId && <button type="button" className="task-project" onClick={() => task.projectId && viewProject(task.projectId)}>{projectFor(task.projectId)?.name || "پروژه"}</button>}
      </div>
      <div className="task-end">
        <span className={`task-date ${task.isDone || task.status === "معلق" ? "" : !task.dueDate ? "" : task.dueDate < today ? "overdue" : task.dueDate === today ? "due-today" : ""}`} data-tip={task.dueDate ? formatDate(task.dueDate, true) : undefined}>
          {task.isDone ? formatDate(task.dueDate) : relativeLabel(task.dueDate)}
        </span>
        {!compact && <div className="row-actions">
          <button type="button" className="icon-button tiny" aria-label={`ویرایش ${task.title}`} data-tip="ویرایش" onClick={() => editFollowup(task)}><Pencil size={14} /></button>
          <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ${task.title}`} data-tip="حذف" onClick={() => void remove("followup", task.id, task.title)}><Trash2 size={14} /></button>
        </div>}
      </div>
    </div>;
  }

  const taskDetail = modal === "followup" && editId !== null;
  const detailTask = taskDetail ? data.followups.find(task => task.id === editId) : undefined;
  const followupFormWorkspace = (): WorkspaceType => {
    const fromForm = value("workspaceType");
    if (fromForm === WORKSPACE_PERSONAL || fromForm === WORKSPACE_BUSINESS) return fromForm;
    if (detailTask) return taskWorkspace(detailTask);
    if (workspace === WORKSPACE_PERSONAL) return WORKSPACE_PERSONAL;
    return WORKSPACE_BUSINESS;
  };
  const followupModalPersonal = followupFormWorkspace() === WORKSPACE_PERSONAL;
  const taskReadOnly = !!detailTask && !taskPermission(detailTask,"tasks.edit");
  const taskStatusOnly = taskReadOnly && detailTask?.assigneeId===team?.me.id && taskPermission(detailTask,"tasks.self");
  const Frame = taskDetail ? "dialog" : "div";

  return <div className={`app-shell ${sidebarOpen ? "" : "sidebar-collapsed"}`}>
    <a href="#main-content" className="skip-link">پرش به محتوای اصلی</a>
    {mobileMenu && <div className="mobile-overlay" onClick={closeMobileMenu} />}
    <div className="sidebar-slot"><aside id="workspace-sidebar" className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand">
        <div className="brand-mark"><Logo /></div>
        <div className="brand-copy"><div className="brand-name" dir="ltr">{BRAND.name}</div><div className="brand-sub">{BRAND.tagline}</div></div>
      </div>
      <button ref={mobileCloseButton} type="button" className="icon-button mobile-sidebar-close" aria-label="بستن منو" onClick={closeMobileMenu}><X size={19} /></button>
      <div className="sidebar-section-label">
        <span>منوی اصلی</span>
        <button type="button" className="icon-button sidebar-close" aria-label={sidebarOpen ? "جمع کردن منو" : "باز کردن منو"} data-tip={sidebarOpen ? "جمع کردن منو" : "باز کردن منو"} aria-controls="workspace-sidebar" aria-expanded={sidebarOpen} onClick={toggleSidebar}>{sidebarOpen ? <PanelRightClose size={17} /> : <PanelRightOpen size={17} />}</button>
      </div>
      <div className="workspace-switcher filter-tabs" role="group" aria-label="انتخاب فضای کاری">
        <button type="button" aria-pressed={workspace === WORKSPACE_ALL} className={workspace === WORKSPACE_ALL ? "filter-active" : ""} onClick={() => pickWorkspace(WORKSPACE_ALL)}>همه</button>
        <button type="button" aria-pressed={workspace === WORKSPACE_BUSINESS} className={workspace === WORKSPACE_BUSINESS ? "filter-active" : ""} onClick={() => pickWorkspace(WORKSPACE_BUSINESS)}>کار</button>
        <button type="button" aria-pressed={workspace === WORKSPACE_PERSONAL} className={workspace === WORKSPACE_PERSONAL ? "filter-active" : ""} onClick={() => pickWorkspace(WORKSPACE_PERSONAL)}>شخصی</button>
      </div>
      <button type="button" className="workspace-rail-btn" aria-label={`فضای کاری: ${workspaceCrumb} (کلیک برای تغییر)`} data-rail-label={`فضا: ${workspaceCrumb}`} onClick={() => pickWorkspace(NEXT_WORKSPACE[workspace])}>
        <WorkspaceRailIcon size={17} strokeWidth={1.9} />
      </button>
      <nav className="nav-list" aria-label="ناوبری اصلی">
        {nav.map(item => (
          <button key={item.key} type="button" aria-label={item.label} aria-current={section === item.key ? "page" : undefined} data-rail-label={item.label} className={`nav-item ${section === item.key ? "nav-active" : ""}`} onClick={() => navigate(item.key)}>
            <item.icon size={18} strokeWidth={1.85} aria-hidden="true" />
            <span>{item.label}</span>
            {typeof item.count === "number" && <small>{digits(item.count)}</small>}
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        {team?.me.id === 1 && <a className="nav-item" href="/vault" data-rail-label="مخزن رمز" aria-label="مخزن رمز"><KeyRound size={18} aria-hidden="true" /><span>مخزن رمز</span></a>}
        <form className="profile" method="post" action="/api/auth/logout">
          <div className="profile-avatar" aria-hidden="true">{data.team?.me.name.slice(0,1)}</div>
          <div className="profile-info"><strong>{data.team?.me.name}</strong><span>{digits(data.projects.length)} پروژه · {digits(data.contacts.length)} مخاطب</span></div>
          <button type="submit" className="icon-button tiny" aria-label="خروج از سامانه" data-tip="خروج"><LogOut size={16} /></button>
        </form>
      </div>
    </aside></div>

    <main id="main-content" className="main-content">
      <header className="topbar">
        <nav className="topbar-right" aria-label="مسیر صفحه">
          <button ref={mobileMenuButton} type="button" className="icon-button mobile-trigger" aria-label="باز کردن منو" aria-controls="workspace-sidebar" aria-expanded={mobileMenu} onClick={() => setMobileMenu(true)}><Menu size={21} /></button>
          <span className="crumb-muted">{workspaceCrumb}</span>
          <span className="crumb-separator" aria-hidden="true">/</span>
          {selected ? <>
            <button type="button" className="crumb-link" onClick={() => go("projects")}>پروژه‌ها</button>
            <span className="crumb-separator" aria-hidden="true">/</span>
            <strong>{selected.name}</strong>
          </> : selectedCompany ? <>
            <button type="button" className="crumb-link" onClick={() => go("companies")}>شرکت‌ها</button>
            <span className="crumb-separator" aria-hidden="true">/</span>
            {routeSub === "reports" ? <>
              <button type="button" className="crumb-link" onClick={() => go("companies", selectedCompany.id)}>{selectedCompany.name}</button>
              <span className="crumb-separator" aria-hidden="true">/</span>
              <strong>گزارش‌ها</strong>
            </> : <strong>{selectedCompany.name}</strong>}
          </> : <strong>{nav.find(n => n.key === section)?.label}</strong>}
        </nav>
        <GlobalSearch workspace={workspace} data={data} onPick={t => {
          if (t.section === "followups") {
            const task = data.followups.find(item => item.id === t.id);
            navigate("followups");
            if (task) editFollowup(task);
          } else if (t.section === "notes") navigate("notes");
          else if (t.section === "contacts") navigate("contacts");
          else go(t.section, t.id);
          setMobileMenu(false);
        }} />
        <div className="topbar-left">
          <span className="today"><CalendarDays size={15} aria-hidden="true" /><span>{formatToday()}</span></span>
          {team&&<TeamInbox key={team.me.id} onTask={async id=>{
            const latest=await load();
            const t=latest?.followups.find(t=>t.id===id);
            if(!t)return false;
            editFollowup(t); return true;
          }}/>}
          <ThemeToggle />
        </div>
      </header>

      <div className="content-wrap">
        {error && !modal && (
          <div className="error-banner" role="alert">
            <span className="error-banner-text"><TriangleAlert size={16} aria-hidden="true" />{error}</span>
            <div className="row-actions">
              {!loadedOnce && <button type="button" className="button-soft button-sm" onClick={() => { setLoading(true); void load(); }}><RotateCcw size={13} /> تلاش مجدد</button>}
              <button type="button" className="icon-button tiny" aria-label="بستن پیام خطا" onClick={() => setError("")}><X size={16} /></button>
            </div>
          </div>
        )}

        {loading ? (
          <div className="loading-shell" role="status" aria-live="polite">
            <div className="loading-state loading-compact"><Loader size={30} /><span>در حال آماده‌سازی فضای کاری…</span></div>
            <div className="skeleton-panel panel" aria-hidden="true">
              <div className="skeleton-bar skeleton-bar-sm" />
              <div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" /><div className="skeleton-row" />
            </div>
          </div>
        ) : selected ? <>
          <div className="back-line"><button type="button" onClick={() => go("projects")}><ArrowRight size={16} /> بازگشت به پروژه‌ها</button></div>
          <div className="detail-header">
            <div className="detail-heading">
              <div className="detail-icon" style={{ backgroundColor: `${selected.color}1c`, color: selected.color }} aria-hidden="true"><FolderKanban size={26} strokeWidth={1.7} /></div>
              <div>
                <div className="eyebrow">جزئیات پروژه</div>
                <h1>{selected.name}</h1>
                <p>{selected.companyId ? <button type="button" className="inline-link" onClick={() => viewCompany(selected.companyId!)}><Building2 size={14} />{selected.client}</button> : selected.client} <span className="small-dot">•</span> {selected.description || "بدون توضیحات"}</p>
              </div>
            </div>
            <div className="detail-actions">
              {(allowed("time.self",selected.id) || allowed("time.edit",selected.id)) && <button type="button" className="button-soft" onClick={() => newTime(selected.id)}><Clock3 size={16} /> ثبت ساعت</button>}
              {allowed("projects.edit",selected.id) && <button type="button" className="button-secondary" onClick={() => editProject(selected)}><Pencil size={15} /> ویرایش پروژه</button>}
              {allowed("projects.delete",selected.id) && <button type="button" className="icon-button bordered danger-on-hover" aria-label="حذف پروژه" data-tip="حذف پروژه" onClick={() => void remove("project", selected.id, selected.name)}><Trash2 size={16} /></button>}
            </div>
          </div>
          <div className="detail-summary">
            <div><span>وضعیت پروژه</span><strong className={`status status-${selected.status === "تکمیل شده" ? "done" : selected.status === "در انتظار" ? "waiting" : "active"}`}><span className="status-dot" />{selected.status}</strong></div>
            <div><span>میزان پیشرفت</span><strong>{digits(selected.progress)}٪</strong><div className="mini-progress"><i style={{ width: `${selected.progress}%`, background: selected.color }} /></div></div>
            <div><span>موعد تحویل</span><strong>{formatDate(selected.dueDate, true)}</strong>{selected.dueDate && selected.status !== "تکمیل شده" && <small className={`due-hint ${selected.dueDate < today ? "overdue" : selected.dueDate === today ? "due-today" : ""}`}>{relativeLabel(selected.dueDate)}</small>}</div>
            <div><span>پیگیری‌های باز</span><strong>{digits(projectTasks(selected.id).filter(t => !t.isDone).length)} مورد</strong>{projectTasks(selected.id).some(t => !t.isDone && t.dueDate && t.dueDate < today) && <small className="due-hint overdue">{digits(projectTasks(selected.id).filter(t => !t.isDone && t.dueDate && t.dueDate < today).length)} مورد عقب‌افتاده</small>}</div>
          </div>
          <div className="detail-grid">
            <div className="detail-main-col">
              <section className="panel detail-panel">
                <div className="panel-head"><div><h2>تاریخچه و گفتگوها</h2><p>جلسات، تصمیم‌ها و یادداشت‌های پروژه</p></div>{allowed("projects.edit",selected.id) && <button type="button" className="button-soft" onClick={() => openModal("activity", { projectId: selected.id, kind: "یادداشت" })}><Plus size={16} /> ثبت مورد جدید</button>}</div>
                <div className="timeline">{projectActivities === null ? <div className="loading-state loading-compact"><Loader size={24} /></div> : projectActivities.length ? projectActivities.map(a => <div className="timeline-item" key={a.id}><div className={`timeline-icon timeline-${a.kind === "جلسه" ? "meeting" : a.kind === "گفتگو" ? "chat" : "note"}`} aria-hidden="true">{a.kind === "جلسه" ? <UsersRound size={16} /> : a.kind === "گفتگو" ? <MessageCircle size={16} /> : <FileText size={16} />}</div><div className="timeline-body"><div className="timeline-top"><strong>{a.title}</strong><span>{formatDate(a.createdAt)}</span></div><span className="activity-kind">{a.kind}</span>{a.content && <p>{a.content}</p>}</div>{allowed("projects.delete",selected.id) && <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ${a.title}`} data-tip="حذف" onClick={() => void remove("activity", a.id, a.title)}><Trash2 size={15} /></button>}</div>) : <EmptyState icon={MessageCircle} title="هنوز چیزی ثبت نشده" text="نتایج جلسات، گفتگوها و نکات مهم را اینجا ثبت کنید." />}</div>
              </section>
              {allowed("contracts.read",selected.id) && <ContractPanel project={selected} data={data} api={acc} />}
              {data.receivedItems.some(r => r.projectId === selected.id || r.companyId === selected.companyId) && <ReceivedPanel project={selected} data={data} api={acc} />}
              <section className="panel detail-panel">
                <div className="panel-head"><div><h2>فایل‌ها و قراردادها</h2><p>همهٔ اسناد مرتبط با این پروژه</p></div>{allowed("files.create",selected.id) && <button type="button" className="button-soft" onClick={() => openModal("file", { category: "فایل" })}><Plus size={16} /> افزودن فایل</button>}</div>
                <div className="file-list">{data.files.filter(f => f.projectId === selected.id).length ? data.files.filter(f => f.projectId === selected.id).map(f => <div className="file-row" key={f.id}><div className="file-icon" aria-hidden="true"><FileText size={19} /></div><div className="file-meta"><strong>{f.name}</strong><span>{f.category} · {formatDate(f.createdAt)}</span></div><div className="row-actions">{allowed('files.download', selected.id) && <a className="icon-button tiny" href={`/api/files/${f.id}`} download={f.name} aria-label={`دانلود ${f.name}`} data-tip="دانلود"><Download size={16} /></a>}{allowed("files.delete",selected.id) && <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ${f.name}`} data-tip="حذف" onClick={() => void remove("file", f.id, f.name)}><Trash2 size={15} /></button>}</div></div>) : <EmptyState icon={Paperclip} title="فایلی وجود ندارد" text="قراردادها و فایل‌های پروژه را اینجا نگه دارید." />}</div>
              </section>
            </div>
            <div className="detail-side-col">
              <section className="panel detail-panel">
                <div className="panel-head"><div><h2>پیگیری‌ها</h2><p>کارهایی که باید انجام شوند</p></div>{allowed("tasks.create",selected.id) && <button type="button" className="icon-button bordered" aria-label="افزودن پیگیری" data-tip="افزودن پیگیری" onClick={() => openModal("followup", { projectId: selected.id })}><Plus size={18} /></button>}</div>
                <div className="side-task-list">{projectTasks(selected.id).length ? projectTasks(selected.id).map(t => <TaskRow key={t.id} task={t} compact hideProject />) : <EmptyState icon={CheckCircle2} title="پیگیری‌ای ثبت نشده" text="اولین پیگیری را اضافه کنید." />}</div>
              </section>
              <section className="panel detail-panel">
                <div className="panel-head"><div><h2>مخاطبین پروژه</h2><p>افراد مرتبط با این پروژه</p></div>{allowed("contacts.create",selected.id) && <button type="button" className="icon-button bordered" aria-label="افزودن مخاطب" data-tip="افزودن مخاطب" onClick={() => openModal("contact", { projectId: selected.id, companyId: selected.companyId ?? "" })}><Plus size={18} /></button>}</div>
                <div className="side-contacts">{data.contacts.filter(c => c.projectId === selected.id).length ? data.contacts.filter(c => c.projectId === selected.id).map(c => <div className="side-contact" key={c.id}><div className="contact-avatar">{initials(c.name)}</div><button type="button" data-tip="ویرایش مخاطب" onClick={() => editContact(c)}><strong>{c.name}</strong><span>{c.role || c.company}</span></button>{(c.phone || c.email) && <a className="icon-button tiny" href={safePhoneLink(c.phone) ?? safeEmailLink(c.email) ?? undefined} aria-label={c.phone ? `تماس با ${c.name}` : `ارسال ایمیل به ${c.name}`} data-tip={c.phone ? "تماس تلفنی" : "ارسال ایمیل"}>{c.phone ? <Phone size={15} /> : <Mail size={15} />}</a>}</div>) : <EmptyState icon={UsersRound} title="مخاطبی ثبت نشده" text="مخاطبین پروژه را اضافه کنید." />}</div>
              </section>
            </div>
          </div>
        </> : selectedCompany ? <>
          <div className="back-line">
            <button type="button" onClick={() => routeSub === "reports" ? go("companies", selectedCompany.id) : go("companies")}>
              <ArrowRight size={16} /> {routeSub === "reports" ? `بازگشت به ${selectedCompany.name}` : "بازگشت به شرکت‌ها"}
            </button>
          </div>
          <div className="detail-header">
            <div className="detail-heading">
              <div className="detail-icon company-detail-icon" aria-hidden="true"><Building2 size={26} strokeWidth={1.7} /></div>
              <div>
                <div className="eyebrow">{routeSub === "reports" ? "گزارش‌های شرکت" : "شرکت"}</div>
                <h1>{selectedCompany.name}</h1>
                <p>{selectedCompany.industry || "حوزهٔ فعالیت ثبت نشده"}</p>
              </div>
            </div>
            <div className="detail-actions">
              <button type="button" className="button-secondary" onClick={() => editCompany(selectedCompany)}><Pencil size={15} /> ویرایش شرکت</button>
              <button type="button" className="icon-button bordered danger-on-hover" aria-label="حذف شرکت" data-tip="حذف شرکت (پروژه‌ها و مخاطبین می‌مانند)" onClick={() => void remove("company", selectedCompany.id, selectedCompany.name)}><Trash2 size={16} /></button>
            </div>
          </div>
          <div className="detail-summary">
            <div><span>پروژه‌ها</span><strong>{digits(companyProjects(selectedCompany.id).length)} پروژه</strong></div>
            <div><span>پروژه‌های فعال</span><strong>{digits(companyProjects(selectedCompany.id).filter(p => p.status === "در حال انجام").length)} پروژه</strong></div>
            <div><span>پیگیری‌های باز</span><strong>{digits(companyOpenTasks(selectedCompany.id).length)} مورد</strong></div>
            <div><span>مخاطبین</span><strong>{digits(data.contacts.filter(c => c.companyId === selectedCompany.id).length)} نفر</strong></div>
          </div>
          {routeSub === "reports" ? <CompanyReportsPage companyId={selectedCompany.id} onSend={() => setWeeklyFor(selectedCompany.id)} /> : <div className="detail-grid">
            <div className="detail-main-col">
              <section className="panel detail-panel">
                <div className="panel-head"><div><h2>پروژه‌های این شرکت</h2><p>همهٔ همکاری‌ها با {selectedCompany.name}</p></div>{allowed('projects.create',undefined,selectedCompany.id) && <button type="button" className="button-soft" onClick={() => openModal("project", { status: "در حال انجام", color: colors[0], progress: 0, companyId: selectedCompany.id })}><Plus size={16} /> پروژهٔ جدید</button>}</div>
                {companyProjects(selectedCompany.id).length ? <div className="projects-grid">{companyProjects(selectedCompany.id).map(p => <ProjectCard key={p.id} project={p} />)}</div> : <EmptyState icon={FolderKanban} title="پروژه‌ای ثبت نشده" text="اولین پروژهٔ این شرکت را بسازید." />}
              </section>
              <CompanyAccountPanel companyId={selectedCompany.id} data={data} api={acc} />
              <CompanyPortalPanel company={selectedCompany} onOpen={() => { window.location.hash = `/companies/${selectedCompany.id}/reports`; }} entries={data.timeEntries} users={data.clientUsers.filter(u => u.companyId === selectedCompany.id)} comments={data.reportComments} approvals={data.reportApprovals} emails={data.reportEmails} mailConfigured={data.mailConfigured} taskTitle={id => data.followups.find(t => t.id === id)?.title ?? "—"}
                onAddTime={() => newTime(companyProjects(selectedCompany.id)[0]?.id)} onWeekly={() => setWeeklyFor(selectedCompany.id)} onInvite={() => openModal("clientUser")} onRemoveUser={u => void remove("clientUser", u.id, u.name || u.email)} onSetPrimary={u => void action("clientUser.primary", { id: u.id, companyId: u.companyId }, "گیرندهٔ اصلی تغییر کرد")} onReply={replyToClient} onCopied={setToast} />
              {selectedCompany.notes && <section className="panel detail-panel"><div className="panel-head"><div><h2>یادداشت</h2></div></div><p className="company-notes">{selectedCompany.notes}</p></section>}
            </div>
            <div className="detail-side-col">
              <section className="panel detail-panel"><div className="panel-head"><div><h2>اطلاعات تماس</h2></div></div><div className="contact-lines company-info">{selectedCompany.phone && <a href={safePhoneLink(selectedCompany.phone) ?? undefined}><Phone size={15} aria-hidden="true" /><span dir="ltr" className="ltr-inline">{selectedCompany.phone}</span></a>}{selectedCompany.email && <a href={safeEmailLink(selectedCompany.email) ?? undefined}><Mail size={15} aria-hidden="true" /><span dir="ltr" className="ltr-inline">{selectedCompany.email}</span></a>}{safeExternalUrl(selectedCompany.website, true) && <a href={safeExternalUrl(selectedCompany.website, true)!} target="_blank" rel="noopener noreferrer"><Globe size={15} aria-hidden="true" /><span dir="ltr" className="ltr-inline">{selectedCompany.website}</span></a>}{selectedCompany.address && <span><MapPin size={15} aria-hidden="true" />{selectedCompany.address}</span>}{!selectedCompany.phone && !selectedCompany.email && !selectedCompany.website && !selectedCompany.address && <button type="button" onClick={() => editCompany(selectedCompany)}><Plus size={15} />افزودن اطلاعات تماس</button>}</div></section>
              <section className="panel detail-panel"><div className="panel-head"><div><h2>پیگیری‌های باز</h2><p>از همهٔ پروژه‌های این شرکت</p></div></div><div className="side-task-list">{companyOpenTasks(selectedCompany.id).length ? companyOpenTasks(selectedCompany.id).map(t => <TaskRow key={t.id} task={t} compact />) : <EmptyState icon={CheckCircle2} title="پیگیری بازی نیست" text="همه‌چیز مرتب است." />}</div></section>
              <section className="panel detail-panel"><div className="panel-head"><div><h2>مخاطبین</h2><p>افراد این شرکت</p></div><button type="button" className="icon-button bordered" aria-label="افزودن مخاطب" data-tip="افزودن مخاطب" onClick={() => openModal("contact", { companyId: selectedCompany.id })}><Plus size={18} /></button></div><div className="side-contacts">{data.contacts.filter(c => c.companyId === selectedCompany.id).length ? data.contacts.filter(c => c.companyId === selectedCompany.id).map(c => <div className="side-contact" key={c.id}><div className="contact-avatar">{initials(c.name)}</div><button type="button" data-tip="ویرایش مخاطب" onClick={() => editContact(c)}><strong>{c.name}</strong><span>{c.role || c.phone}</span></button>{(c.phone || c.email) && <a className="icon-button tiny" href={safePhoneLink(c.phone) ?? safeEmailLink(c.email) ?? undefined} aria-label={c.phone ? `تماس با ${c.name}` : `ارسال ایمیل به ${c.name}`} data-tip={c.phone ? "تماس تلفنی" : "ارسال ایمیل"}>{c.phone ? <Phone size={15} /> : <Mail size={15} />}</a>}</div>) : <EmptyState icon={UsersRound} title="مخاطبی ثبت نشده" text="افراد این شرکت را اضافه کنید." />}</div></section>
            </div>
          </div>}
        </> : section === "companies" ? <>
          <div className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />مشتری‌ها</div><h1>شرکت‌ها</h1><p>هر شرکت با همهٔ پروژه‌ها، مخاطبین، گزارش‌ها و حساب‌هایش.</p></div>
            <div className="heading-actions">{allowed('companies.create') && <button type="button" className="button-primary" onClick={() => openModal("company")}><Plus size={18} /> شرکت جدید</button>}</div>
          </div>
          <div className="list-toolbar contacts-toolbar">
            <div className="list-count">{normQuery ? `نمایش ${digits(visibleCompanies.length)} از ${digits(data.companies.length)} شرکت` : `${digits(data.companies.length)} شرکت`}</div>
            <div className="search-box"><Search size={16} aria-hidden="true" /><input aria-label="جستجوی شرکت" placeholder="جستجوی شرکت یا حوزهٔ فعالیت…" value={search} onChange={e => setSearch(e.target.value)} />{search && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setSearch("")}><X size={14} /></button>}</div>
          </div>
          {visibleCompanies.length ? <div className="contacts-grid">{visibleCompanies.map(c => <CompanyCard key={c.id} company={c} />)}</div> : <div className="panel"><EmptyState icon={Building2} title="شرکتی پیدا نشد" text={normQuery ? "عبارت جستجو را تغییر دهید یا پاک کنید." : "اولین شرکت را به فضای کاری اضافه کنید."} action={normQuery ? <button type="button" className="button-soft empty-action" onClick={() => setSearch("")}><RotateCcw size={14} /> پاک کردن جستجو</button> : undefined} /></div>}
        </> : section === "projects" ? <>
          <div className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />مدیریت پروژه‌ها</div><h1>پروژه‌ها</h1><p>همهٔ پروژه‌ها و روند پیشرفت‌شان در یک نما.</p></div>
            <div className="heading-actions">{hasGrant('projects.create') && <button type="button" className="button-primary" onClick={() => openModal("project", { status: "در حال انجام", color: colors[0], progress: 0 })}><Plus size={18} /> پروژه جدید</button>}</div>
          </div>
          <div className="list-toolbar">
            <div className="filter-tabs" role="tablist" aria-label="فیلتر وضعیت پروژه‌ها">
              {["همه", "در حال انجام", "در انتظار", "تکمیل شده"].map(s => (
                <button key={s} type="button" role="tab" aria-selected={statusFilter === s} className={statusFilter === s ? "filter-active" : ""} onClick={() => setStatusFilter(s)}>
                  <span>{s}</span>
                  {(projectStatusCounts[s] ?? 0) > 0 && <small className="tab-badge">{digits(projectStatusCounts[s])}</small>}
                </button>
              ))}
            </div>
            <div className="search-box"><Search size={16} aria-hidden="true" /><input aria-label="جستجوی پروژه" placeholder="جستجوی پروژه یا کارفرما…" value={search} onChange={e => setSearch(e.target.value)} />{search && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setSearch("")}><X size={14} /></button>}</div>
          </div>
          {visibleProjects.length ? <div className="projects-grid all-projects">{visibleProjects.map(p => <ProjectCard key={p.id} project={p} />)}</div> : <div className="panel"><EmptyState icon={FolderKanban} title="پروژه‌ای پیدا نشد" text="جستجو یا فیلتر را تغییر دهید، یا پروژه جدیدی بسازید." action={(normQuery || statusFilter !== "همه") ? <button type="button" className="button-soft empty-action" onClick={() => { setSearch(""); setStatusFilter("همه"); }}><RotateCcw size={14} /> پاک کردن فیلترها</button> : undefined} /></div>}
        </> : section === "notes" ? <NotesSection team={team} reload={load} notes={data.workspaceNotes} noteCategoryNames={noteCategoryNames} workspace={workspace} projects={data.projects} companies={data.companies} act={action} />
        : section === "followups" ? <>
          <div className="page-heading task-page-heading">
            <div>
              <h1>{followupsNavLabel}</h1>
              {workspace === WORKSPACE_PERSONAL && migrationCandidates.length > 0 && (
                <button type="button" className="inline-link heading-sublink" onClick={() => setMigrationManual(true)}>
                  انتقال تسک‌های بدون مشتری ({digits(migrationCandidates.length)})
                </button>
              )}
            </div>
            <div className="heading-actions">
              {(workspace === WORKSPACE_PERSONAL || workspace === WORKSPACE_ALL) && (
                <button type="button" className="button-secondary" onClick={() => setCategoriesOpen(true)}>دسته‌بندی‌ها</button>
              )}
              {workspace === WORKSPACE_ALL && migrationCandidates.length > 0 && (
                <button type="button" className="button-secondary" onClick={() => setMigrationManual(true)}>انتقال بدون‌مشتری‌ها ({digits(migrationCandidates.length)})</button>
              )}
              {workspace === WORKSPACE_ALL && (
                <button type="button" className="button-secondary" onClick={() => openModal("followup", { workspaceType: WORKSPACE_PERSONAL })}><Plus size={16} /> کار شخصی</button>
              )}
              {(workspace===WORKSPACE_PERSONAL || hasGrant('tasks.create')) && <button type="button" className="button-primary" onClick={() => openModal("followup", { workspaceType: workspace === WORKSPACE_PERSONAL ? WORKSPACE_PERSONAL : WORKSPACE_BUSINESS })}>
                <Plus size={18} /> {workspace === WORKSPACE_PERSONAL ? "کار شخصی جدید" : "تسک جدید"}
              </button>}
            </div>
          </div>
          <TaskSheet can={taskPermission} quickAdd={allowed("tasks.create")} members={members} userId={team?.me.id} mode={workspace === WORKSPACE_PERSONAL ? "personal" : workspace === WORKSPACE_ALL ? "all" : "business"} tasks={workspace === WORKSPACE_PERSONAL ? personalFollowups : workspace === WORKSPACE_ALL ? allFollowups : businessFollowups} projects={data.projects} companies={data.companies} comments={data.followupComments} personalCategoryNames={personalCategoryNames} act={action} onEdit={editFollowup} onRemove={t => void remove("followup", t.id, t.title)} onOpenProject={viewProject} />
        </> : section === "benefits" && team ? <BenefitsSection team={team} /> : section === "finance" ? team?.me.id===1 ? <FinanceSection key={workspace} workspace={workspace} projects={data.projects} onSaved={()=>void load()} /> : <ScopedFinance /> : section === "accounting" ? <AccountingSection data={data} companies={data.companies} api={acc} />
        : section === "hours" ? <HoursSection entries={data.timeEntries} months={data.timeMeta.months} people={data.timeMeta.people} tags={data.timeMeta.tags} refreshKey={data} companies={data.companies} onAdd={() => newTime()} onEdit={editTime} onDelete={e => void remove("timeEntry", e.id, `${e.person} · ${formatDate(e.workDate)}`)} />
        : section === "team" && team ? <TeamPanel team={team} projects={data.projects} companies={data.companies} reload={load}/>
        : section === "mcp" ? <McpSection onCopied={setToast} />
        : <>
          <div className="page-heading">
            <div><div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />ارتباطات شما</div><h1>مخاطبین</h1><p>افراد مهم هر شرکت و پروژه را همیشه در دسترس داشته باشید.</p></div>
            <div className="heading-actions">{hasGrant('contacts.create') && <button type="button" className="button-primary" onClick={() => openModal("contact")}><Plus size={18} /> مخاطب جدید</button>}</div>
          </div>
          <div className="list-toolbar contacts-toolbar">
            <div className="list-count">{normQuery ? `نمایش ${digits(visibleContacts.length)} از ${digits(data.contacts.length)} مخاطب` : `${digits(data.contacts.length)} مخاطب در فضای کاری`}</div>
            <div className="search-box"><Search size={16} aria-hidden="true" /><input aria-label="جستجوی مخاطب" placeholder="جستجوی نام، سمت، شرکت یا شماره…" value={search} onChange={e => setSearch(e.target.value)} />{search && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setSearch("")}><X size={14} /></button>}</div>
          </div>
          {visibleContacts.length ? <div className="contacts-grid">
            {visibleContacts.map(c => (
              <div className="contact-card" key={c.id}>
                <div className="contact-card-top">
                  <div className="contact-avatar large">{initials(c.name)}</div>
                  <div className="card-actions">
                    <button type="button" className="icon-button tiny" aria-label={`ویرایش ${c.name}`} data-tip="ویرایش مخاطب" onClick={() => editContact(c)}><Pencil size={15} /></button>
                    <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف ${c.name}`} data-tip="حذف مخاطب" onClick={() => void remove("contact", c.id, c.name)}><Trash2 size={15} /></button>
                  </div>
                </div>
                <h3>{c.name}</h3>
                <p>{c.role || "مخاطب"} {c.company ? <>· {c.companyId ? <button type="button" className="inline-link" onClick={() => viewCompany(c.companyId!)}>{c.company}</button> : c.company}</> : ""}</p>
                <div className="contact-divider" />
                <div className="contact-lines">
                  {c.phone && <a href={`tel:${c.phone}`}><Phone size={15} aria-hidden="true" /><span dir="ltr" className="ltr-inline">{c.phone}</span></a>}
                  {c.email && <a href={`mailto:${c.email}`}><Mail size={15} aria-hidden="true" /><span dir="ltr" className="ltr-inline">{c.email}</span></a>}
                  {c.projectId && <button type="button" onClick={() => viewProject(c.projectId!)}><FolderKanban size={15} aria-hidden="true" /><span>{projectFor(c.projectId)?.name || "پروژه"}</span></button>}
                </div>
              </div>
            ))}
          </div> : <div className="panel"><EmptyState icon={UsersRound} title="مخاطبی پیدا نشد" text={normQuery ? "عبارت جستجو را تغییر دهید یا پاک کنید." : "مخاطب جدید اضافه کنید."} action={normQuery ? <button type="button" className="button-soft empty-action" onClick={() => setSearch("")}><RotateCcw size={14} /> پاک کردن جستجو</button> : undefined} /></div>}
        </>}
      </div>
    </main>

    {migrationOpen && migrationCandidates.length > 0 && (
      <WorkspaceMigrationModal
        candidates={migrationCandidates}
        act={action}
        onClose={() => { writePref("rava.personalMigrationDismissed."+(data.team?.me.id??"guest"), "1"); setMigrationManual(false); }}
        onDone={() => { setToast("تسک‌ها به فضای شخصی منتقل شدند"); void load(); }}
      />
    )}

    {categoriesOpen && (
      <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setCategoriesOpen(false); }}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="categories-title">
          <div className="modal-top">
            <div><div className="eyebrow">فضای شخصی</div><h2 id="categories-title">دسته‌بندی کارها</h2></div>
            <button type="button" className="icon-button" aria-label="بستن" onClick={() => setCategoriesOpen(false)}><X size={20} /></button>
          </div>
          <div className="modal-form">
            <ul className="category-list">
              {personalCategoryNames.map(name => <li key={name}>{name}</li>)}
            </ul>
            <div className="category-add-row">
              <label className="field">
                <span>دسته جدید</span>
                <input
                  placeholder="مثلاً ورزش"
                  value={newCategoryName}
                  onChange={e => setNewCategoryName(e.target.value)}
                  onKeyDown={e => {
                    if (e.key === "Enter" && newCategoryName.trim()) {
                      e.preventDefault();
                      void action("personalCategory.create", { name: newCategoryName.trim() }, "دسته اضافه شد").then(ok => { if (ok) setNewCategoryName(""); });
                    }
                  }}
                />
              </label>
              <button
                type="button"
                className="button-primary"
                disabled={busy || !newCategoryName.trim()}
                onClick={() => void action("personalCategory.create", { name: newCategoryName.trim() }, "دسته اضافه شد").then(ok => { if (ok) setNewCategoryName(""); })}
              >
                <Plus size={16} /> افزودن
              </button>
            </div>
          </div>
        </div>
      </div>
    )}

    {weeklyFor && <ReportModal companyId={weeklyFor} companyName={companyFor(weeklyFor)?.name ?? ""} users={data.clientUsers.filter(u => u.companyId === weeklyFor)} mailConfigured={data.mailConfigured} onClose={() => setWeeklyFor(null)} onSent={m => { setWeeklyFor(null); setToast(m); void load(); }} />}
    {acc.element}
    {confirmDialog}

    {toast && (
      <div className="toast" role="status" aria-live="polite">
        <CheckCircle2 size={17} aria-hidden="true" />
        <span>{toast}</span>
        <button type="button" className="toast-close" aria-label="بستن اعلان" onClick={() => setToast("")}><X size={14} /></button>
      </div>
    )}

    {modal && (
      <Frame
        ref={showTaskDialog}
        className={taskDetail ? "task-detail-dialog" : "modal-backdrop"}
        aria-labelledby={taskDetail ? "crm-modal-title" : undefined}
        onCancel={event => { event.preventDefault(); if (!busy) setModal(null); }}
        onMouseDown={e => { if (!busy && e.target === e.currentTarget) setModal(null); }}
      >
        <div className={taskDetail ? "modal-card task-detail-card" : "modal-card"} role={taskDetail ? undefined : "dialog"} aria-modal={taskDetail ? undefined : true} aria-labelledby="crm-modal-title">
          <div className="modal-top">
            <div>
              <div className="eyebrow">{taskDetail ? "جزئیات تسک" : BRAND.tagline}</div>
              <h2 id="crm-modal-title">{modal === "project" ? editId ? "ویرایش پروژه" : "پروژه جدید" : modal === "time" ? editId ? "ویرایش ساعت" : "ثبت ساعت" : modal === "clientUser" ? "کاربر جدید کارفرما" : modal === "company" ? editId ? "ویرایش شرکت" : "شرکت جدید" : modal === "contact" ? editId ? "ویرایش مخاطب" : "مخاطب جدید" : modal === "activity" ? "ثبت در تاریخچه" : modal === "followup" ? editId ? detailTask?.title || "جزئیات تسک" : (followupModalPersonal ? "کار شخصی جدید" : "تسک جدید") : "افزودن فایل"}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="بستن پنجره" disabled={busy} onClick={() => setModal(null)}><X size={20} /></button>
          </div>
          {error && <div className="error-banner modal-error" role="alert"><span className="error-banner-text"><TriangleAlert size={16} aria-hidden="true" />{error}</span><button type="button" className="icon-button tiny" aria-label="بستن پیام خطا" onClick={() => setError("")}><X size={15} /></button></div>}
          <div className={taskDetail ? "task-detail-columns" : undefined}>
            {modal === "file" ? (
              <div className="modal-form">
                <label className="field"><span>دسته‌بندی</span><Select value={value("category") || "فایل"} onChange={v => change("category", v)} options={strOptions(["فایل", "قرارداد", "پیوست جلسه"])} /></label>
                <input ref={fileInput} type="file" hidden onChange={e => { const file = e.target.files?.[0]; if (file) void upload(file); }} />
                <button
                  type="button"
                  disabled={busy}
                  className={`upload-area ${draggingFile ? "upload-area-drag" : ""}`}
                  onClick={() => fileInput.current?.click()}
                  onDragOver={e => { e.preventDefault(); setDraggingFile(true); }}
                  onDragLeave={() => setDraggingFile(false)}
                  onDrop={e => {
                    e.preventDefault();
                    setDraggingFile(false);
                    const file = e.dataTransfer.files?.[0];
                    if (file && !busy) void upload(file);
                  }}
                >
                  {busy ? <Loader size={28} /> : <UploadCloud size={30} />}
                  <strong>{busy ? "در حال بارگذاری فایل…" : draggingFile ? "فایل را اینجا رها کنید" : "برای انتخاب فایل کلیک کنید یا اینجا بکشید"}</strong>
                  <span>تا سقف ۵ مگابایت · PDF، تصویر، سند یا هر فایل دیگر</span>
                </button>
                <div className="modal-actions"><button type="button" className="button-secondary" disabled={busy} onClick={() => setModal(null)}>انصراف</button></div>
              </div>
            ) : (
              <form className="modal-form" onSubmit={submit}>
                {modal === "project" && <>
                  <label className="field"><span>نام پروژه <b>*</b></span><input required placeholder="مثلاً طراحی وب‌سایت جدید" value={value("name")} onChange={e => change("name", e.target.value)} /></label>
                  {companyPicker()}
                  <label className="field"><span>توضیحات کوتاه</span><textarea rows={2} placeholder="این پروژه دربارهٔ چیست؟" value={value("description")} onChange={e => change("description", e.target.value)} /></label>
                  <div className="form-row">
                    <label className="field"><span>وضعیت</span><Select value={value("status") || "در حال انجام"} onChange={v => change("status", v)} options={strOptions(["در حال انجام", "در انتظار", "تکمیل شده"])} /></label>
                    <div className="field"><span>موعد تحویل</span><JalaliDateInput value={value("dueDate")} onChange={v => change("dueDate", v)} /></div>
                  </div>
                  <label className="field"><span>درصد پیشرفت: {digits(Number(form.progress || 0))}٪</span><input type="range" min="0" max="100" value={Number(form.progress || 0)} onChange={e => change("progress", Number(e.target.value))} /></label>
                  <div className="field"><span>رنگ پروژه</span><div className="color-options" role="radiogroup" aria-label="انتخاب رنگ پروژه">{colors.map((c, idx) => <button type="button" key={c} role="radio" aria-checked={value("color") === c} aria-label={`رنگ ${digits(idx + 1)}`} className={value("color") === c ? "selected-color" : ""} style={{ backgroundColor: c }} onClick={() => change("color", c)}>{value("color") === c && <Check size={14} strokeWidth={2.5} />}</button>)}</div></div>
                </>}
                {modal === "contact" && <>
                  <label className="field"><span>نام و نام خانوادگی <b>*</b></span><input required placeholder="نام مخاطب" value={value("name")} onChange={e => change("name", e.target.value)} /></label>
                  <div className="form-row"><label className="field"><span>سمت</span><input placeholder="مثلاً مدیر پروژه" value={value("role")} onChange={e => change("role", e.target.value)} /></label>{companyPicker("شرکت")}</div>
                  <div className="form-row"><label className="field"><span>شماره تماس</span><input dir="ltr" placeholder="0912..." value={value("phone")} onChange={e => change("phone", e.target.value)} /></label><label className="field"><span>ایمیل</span><input type="email" dir="ltr" placeholder="name@example.com" value={value("email")} onChange={e => change("email", e.target.value)} /></label></div>
                  <label className="field"><span>پروژه مرتبط</span><Select searchable value={value("projectId")} onChange={v => change("projectId", v)} options={[{ value: "", label: "بدون پروژه" }, ...data.projects.map(p => ({ value: String(p.id), label: p.name }))]} /></label>
                </>}
                {modal === "activity" && <>
                  <label className="field"><span>نوع مورد</span><Select value={value("kind") || "یادداشت"} onChange={v => change("kind", v)} options={strOptions(["یادداشت", "جلسه", "گفتگو"])} /></label>
                  <label className="field"><span>عنوان <b>*</b></span><input required placeholder="مثلاً جلسهٔ بررسی پیشنهاد" value={value("title")} onChange={e => change("title", e.target.value)} /></label>
                  <label className="field"><span>شرح و نکات مهم</span><textarea rows={5} placeholder="چه مواردی مطرح شد؟ چه تصمیمی گرفته شد؟" value={value("content")} onChange={e => change("content", e.target.value)} /></label>
                </>}
                {modal === "time" && <>
                  <label className="field"><span>پروژه <b>*</b></span><Select required searchable value={value("projectId")} onChange={v => change("projectId", v)} placeholder="انتخاب پروژه" options={data.projects.map(p => ({ value: String(p.id), label: `${p.name}${p.client && p.client !== "بدون کارفرما" ? ` — ${p.client}` : ""}` }))} /></label>
                  <div className="form-row"><label className="field"><span>نفر <b>*</b></span><Select required value={value("userId")} onChange={v=>{change("userId",v);change("person",members.find(p=>p.id===Number(v))?.name??value("person"));}} options={[...(!value("userId")&&editId?[{value:"",label:value("person")+" (سابقه قبلی)"}]:[]),...members.filter(p=>p.id===team?.me.id||allowed("time.edit",Number(value("projectId")))).map(p=>({value:String(p.id),label:p.name}))]} /></label><label className="field"><span>مدت (ساعت، مضرب ۰.۵) <b>*</b></span><input required inputMode="decimal" dir="ltr" placeholder="1 یا 1.5" value={value("hours")} onChange={e => change("hours", e.target.value)} /></label></div>
                  <div className="field"><span>تاریخ</span><JalaliDateInput value={value("workDate")} onChange={v => change("workDate", v)} withShortcuts /></div>
                  <label className="field"><span>یادداشت داخلی کارکرد</span><textarea rows={2} placeholder="فقط برای اعضای مجاز" value={value("internalNote")} onChange={e=>change("internalNote",e.target.value)}/></label>
                  <label className="field"><span>شرح کار (کارفرما می‌بیند)</span><textarea rows={3} placeholder="چه کاری انجام شد؟" value={value("description")} onChange={e => change("description", e.target.value)} /></label>
                  <div className="field"><span>برچسب (کارفرما می‌بیند)</span><TagInput value={value("tags").split(",").filter(Boolean)} onChange={tags => change("tags", tags.join(","))} suggestions={knownTags} /></div>
                </>}
                {modal === "clientUser" && <>
                  <label className="field"><span>ایمیل کارفرما <b>*</b></span><input required type="email" dir="ltr" placeholder="name@company.com" value={value("email")} onChange={e => change("email", e.target.value)} /></label>
                  <label className="field"><span>نام</span><input placeholder="مثلاً سارا مرادی" value={value("name")} onChange={e => change("name", e.target.value)} /></label>
                  <p className="login-hint">این فرد با همین ایمیل از صفحهٔ ورود کارفرما لینک یک‌بارمصرف می‌گیرد و فقط گزارش همین شرکت را می‌بیند.</p>
                </>}
                {modal === "company" && <>
                  <label className="field"><span>نام شرکت <b>*</b></span><input required placeholder="مثلاً شرکت فناوری پارس‌نوین" value={value("name")} onChange={e => change("name", e.target.value)} /></label>
                  <label className="field"><span>حوزهٔ فعالیت</span><input placeholder="مثلاً منابع انسانی، نرم‌افزار" value={value("industry")} onChange={e => change("industry", e.target.value)} /></label>
                  <div className="form-row"><label className="field"><span>تلفن</span><input dir="ltr" placeholder="021..." value={value("phone")} onChange={e => change("phone", e.target.value)} /></label><label className="field"><span>ایمیل</span><input type="email" dir="ltr" placeholder="info@example.com" value={value("email")} onChange={e => change("email", e.target.value)} /></label></div>
                  <label className="field"><span>وب‌سایت</span><input dir="ltr" placeholder="example.com" value={value("website")} onChange={e => change("website", e.target.value)} /></label>
                  <label className="field"><span>آدرس</span><input placeholder="آدرس دفتر" value={value("address")} onChange={e => change("address", e.target.value)} /></label>
                  <label className="field"><span>سقف ساعت ماهانه (اختیاری)</span><input type="number" min="1" max="744" dir="ltr" placeholder="40" value={value("monthlyCapHours")} onChange={e => change("monthlyCapHours", e.target.value)} /></label>
                  <details className="money-legal">
                    <summary>مشخصات حقوقی برای فاکتور</summary>
                    <label className="field"><span>نام ثبتی (روی فاکتور)</span><input placeholder="مثلاً شرکت ... (سهامی خاص)" value={value("legalName")} onChange={e => change("legalName", e.target.value)} /></label>
                    <div className="form-row"><label className="field"><span>شناسهٔ ملی</span><input dir="ltr" value={value("nationalId")} onChange={e => change("nationalId", e.target.value)} /></label><label className="field"><span>کد اقتصادی</span><input dir="ltr" value={value("economicCode")} onChange={e => change("economicCode", e.target.value)} /></label></div>
                    <div className="form-row"><label className="field"><span>شمارهٔ ثبت</span><input dir="ltr" value={value("registrationNo")} onChange={e => change("registrationNo", e.target.value)} /></label><label className="field"><span>کد پستی</span><input dir="ltr" value={value("postalCode")} onChange={e => change("postalCode", e.target.value)} /></label></div>
                    <label className="field"><span>پیشوند شمارهٔ فاکتور</span><input dir="ltr" placeholder="مثلاً PN" value={value("invoicePrefix")} onChange={e => change("invoicePrefix", e.target.value.toUpperCase())} /></label>
                  </details>
                  <label className="weekly-check"><input type="checkbox" checked={value("approvalNotRequired") === "1"} onChange={e => change("approvalNotRequired", e.target.checked ? 1 : 0)} />این مشتری نیاز به تأیید ساعت‌ها ندارد</label>
                  <label className="field"><span>یادداشت</span><textarea rows={3} placeholder="هر نکته‌ای دربارهٔ این مشتری" value={value("notes")} onChange={e => change("notes", e.target.value)} /></label>
                </>}
                {modal==="followup"&&taskReadOnly&&detailTask&&<>
                  <div className="team-summary">
                    <p>{detailTask.title}</p>
                    <p>مسئول · {detailTask.assignee||"بدون مسئول"}</p>
                    <p>موعد · {detailTask.dueDate?formatDate(detailTask.dueDate):"تعیین نشده"}</p>
                  </div>
                  {taskStatusOnly?<label className="field">وضعیت<Select value={value("status")} onChange={v=>change("status",v)} options={strOptions([...TASK_STATUSES])}/></label>:<p>{detailTask.status} · فقط خواندن</p>}
                </>}
                {modal === "followup" && !taskReadOnly && <>
                  <label className="field"><span>عنوان {followupModalPersonal ? "کار" : "تسک"} <b>*</b></span><input required placeholder={followupModalPersonal ? "مثلاً تمدید بیمه" : "مثلاً ارسال پیشنهاد نهایی"} value={value("title")} onChange={e => change("title", e.target.value)} /></label>
                  {!followupModalPersonal && (
                    <div className="form-row">
                      <label className="field"><span>پروژه (اختیاری)</span><Select searchable value={value("projectId")} onChange={v => change("projectId", v)} placeholder="بدون پروژه" options={[{ value: "", label: "— بدون پروژه —" }, ...data.projects.map(p => ({ value: String(p.id), label: p.name }))]} /></label>
                      <label className="field"><span>شرکت (اختیاری)</span><Select searchable value={value("companyId")} onChange={v => change("companyId", v)} placeholder="بدون شرکت" options={[{ value: "", label: "— بدون شرکت —" }, ...data.companies.map(c => ({ value: String(c.id), label: c.name }))]} /></label>
                    </div>
                  )}
                  <div className="form-row">
                    <div className="field"><span>موعد</span><JalaliDateInput value={value("dueDate")} onChange={v => change("dueDate", v)} withShortcuts /></div>
                    <label className="field"><span>اولویت</span><Select value={value("priority") || "معمولی"} onChange={v => change("priority", v)} options={strOptions([...PRIORITIES])} /></label>
                  </div>
                  {followupModalPersonal && <>
                    <label className="field"><span>دسته</span><ComboInput value={value("personalCategory")} onChange={v => change("personalCategory", v)} suggestions={personalCategoryNames} placeholder="مثلاً خانواده" /></label>
                    <label className="weekly-check"><input type="checkbox" checked={value("myDayOn") === today} onChange={e => change("myDayOn", e.target.checked ? today : "")} />نمایش در «روز من» امروز</label>
                    <div className="form-row"><label className="field"><span>مبلغ (ریال، اختیاری)</span><input inputMode="numeric" dir="ltr" placeholder="5000000" value={value("personalAmountRial")} onChange={e => change("personalAmountRial", e.target.value.replace(/[^\d]/g, ""))} /></label><label className="field"><span>یادداشت مالی</span><input placeholder="مثلاً بیمه تکمیلی" value={value("personalFinanceNote")} onChange={e => change("personalFinanceNote", e.target.value)} /></label></div>
                  </>}
                  {editId && !detailTask?.recurrenceRuleId && (
                    <details className="money-legal" open={!!value("recurrenceFreq")}>
                      <summary>تکرار خودکار</summary>
                      <label className="field"><span>نوع تکرار</span><Select value={value("recurrenceFreq")} onChange={v => change("recurrenceFreq", v)} placeholder="بدون تکرار" options={[{ value: "", label: "— بدون تکرار —" }, ...RECURRENCE_FREQS.map(f => ({ value: f, label: f === "daily" ? "روزانه" : f === "weekly" ? "هفتگی" : f === "monthly" ? "ماهانه (شمسی)" : "سالانه (شمسی)" }))]} /></label>
                      {value("recurrenceFreq") && <div className="form-row"><label className="field"><span>هر چند بار</span><input type="number" min={1} dir="ltr" value={value("recurrenceInterval") || "1"} onChange={e => change("recurrenceInterval", e.target.value)} /></label><div className="field"><span>پایان (اختیاری)</span><JalaliDateInput value={value("recurrenceUntil")} onChange={v => change("recurrenceUntil", v)} /></div></div>}
                      {value("recurrenceFreq") && <p className="login-hint">نمونه‌های جدید هنگام بارگذاری تسک‌ها یا list_followups ساخته می‌شوند؛ موعد تسک الگو مبنای محاسبه است.</p>}
                    </details>
                  )}
                  <div className="form-row">
                    <label className="field"><span>وضعیت</span><Select value={value("status") || "باز"} onChange={v => change("status", v)} options={strOptions([...TASK_STATUSES])} /></label>
                    <label className="field"><span>تسک والد (اختیاری)</span><Select searchable value={value("parentId")} onChange={v => change("parentId", v)} options={[{ value: "", label: "بدون تسک والد" }, ...data.followups.filter(task => {
                      if (taskWorkspace(task) !== followupFormWorkspace()) return false;
                      const visited = new Set<number>();
                      let ancestor: Followup | undefined = task;
                      while (ancestor) {
                        if (ancestor.id === editId || visited.has(ancestor.id)) return false;
                        visited.add(ancestor.id);
                        const parentId: number | null = ancestor.parentId;
                        ancestor = data.followups.find(candidate => candidate.id === parentId);
                      }
                      return true;
                    }).map(task => ({ value: String(task.id), label: task.title }))]} /></label>
                  </div>
                  {!followupModalPersonal && <>
                    <div className="form-row">
                      <label className="field"><span>برعهدهٔ</span><Select value={value("ownerSide") || "team"} onChange={v => {change("ownerSide", v);change("assignee","");change("assigneeId","");}} options={[{ value: "team", label: "تیم ما" }, { value: "client", label: "کارفرما" }]} /></label>
                      <label className="field"><span>نام مسئول</span>{value("ownerSide")==="client"?<input value={value("assignee")} onChange={e=>change("assignee",e.target.value)}/>:<Select searchable value={value("assigneeId")} onChange={v=>change("assigneeId",v)} options={[{value:"",label:!value("assigneeId")&&value("assignee")?value("assignee"):"بدون مسئول"},...members.map(m=>({value:String(m.id),label:m.name}))]}/>}</label>
                    </div>
                    <label className="weekly-check"><input type="checkbox" disabled={!allowed("tasks.share",Number(value("projectId"))||undefined,Number(value("companyId"))||undefined)} checked={value("sharedWithClient") === "1"} onChange={e => change("sharedWithClient", e.target.checked ? 1 : 0)} />نمایش به کارفرما (در پورتال و ایمیل هفتگی دیده می‌شود)</label>
                  </>}
                </>}
                <div className="modal-actions">
                  <button type="button" className="button-secondary" disabled={busy} onClick={() => setModal(null)}>انصراف</button>
                  {(!taskReadOnly||taskStatusOnly)&&<button type="submit" disabled={busy} className="button-primary">{busy ? "در حال ذخیره…" : editId ? "ذخیرهٔ تغییرات" : "ثبت اطلاعات"} <ArrowLeft size={16} /></button>}
                </div>
              </form>
            )}
            {taskDetail && detailTask && <TaskConversation members={members} userId={team?.me.id} personal={taskWorkspace(detailTask)===WORKSPACE_PERSONAL} edit={!taskReadOnly} comment={taskPermission(detailTask,"tasks.comment")} key={editId} comments={threadComments ?? data.followupComments.filter(comment => comment.followupId === editId)} busy={busy} onSend={addFollowupComment} onRemove={removeFollowupComment} />}
          </div>
        </div>
      </Frame>
    )}
  </div>;
}

function EmptyState({ icon: Icon, title, text, action }: { icon: typeof FolderKanban; title: string; text: string; action?: React.ReactNode }) {
  return <div className="empty-state">
    <div className="empty-icon" aria-hidden="true"><Icon size={22} strokeWidth={1.6} /></div>
    <strong>{title}</strong>
    <p>{text}</p>
    {action}
  </div>;
}

