"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Activity, ArrowLeft, ArrowRight, CalendarDays, Check, CheckCircle2, ClipboardList, Download, FileText, FolderKanban, LayoutGrid, LogOut, Mail, Menu, MessageCircle, Paperclip, Pencil, Phone, PlugZap, Plus, Search, Sparkles, Trash2, UploadCloud, UsersRound, X } from "lucide-react";
import { Logo } from "@/components/Logo";
import { ThemeToggle } from "@/components/ThemeToggle";
import { JalaliDateInput } from "@/components/JalaliDateInput";
import { McpSection } from "@/components/McpSection";
import { BRAND } from "@/lib/brand";
import { PROJECT_COLORS } from "@/lib/constants";
import { digits, formatDate, formatToday, relativeLabel, todayISO } from "@/lib/dates";

type Project = { id: number; name: string; client: string; description: string; status: string; progress: number; dueDate: string; color: string; createdAt: string };
type Contact = { id: number; projectId: number | null; name: string; role: string; company: string; phone: string; email: string; createdAt: string };
type ActivityItem = { id: number; projectId: number; kind: string; title: string; content: string; createdAt: string };
type Followup = { id: number; projectId: number; title: string; dueDate: string; isDone: boolean; priority: string; createdAt: string };
type StoredFile = { id: number; projectId: number; name: string; mime: string; category: string; createdAt: string };
type Data = { projects: Project[]; contacts: Contact[]; activities: ActivityItem[]; followups: Followup[]; files: StoredFile[] };
type Section = "overview" | "projects" | "followups" | "contacts" | "mcp";
type Modal = "project" | "contact" | "activity" | "followup" | "file" | null;
const empty: Data = { projects: [], contacts: [], activities: [], followups: [], files: [] };
const colors = PROJECT_COLORS;
const byDue = (a: Followup, b: Followup) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999");
const initials = (name: string) => name.trim().split(" ").slice(0, 2).map(s => s[0]).join("");

export default function HomePage() {
  const [data, setData] = useState<Data>(empty);
  const [loading, setLoading] = useState(true);
  const [section, setSection] = useState<Section>("overview");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [form, setForm] = useState<Record<string, string | number>>({});
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("همه");
  const [taskFilter, setTaskFilter] = useState("باز");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [mobileMenu, setMobileMenu] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/crm", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "خطا در دریافت اطلاعات");
      setData(json);
      setError("");
    } catch (e) { setError(e instanceof Error ? e.message : "خطا در دریافت اطلاعات"); }
    finally { setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch; state is set after the await
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (toast) { const timer = setTimeout(() => setToast(""), 3500); return () => clearTimeout(timer); } }, [toast]);

  const selected = data.projects.find(p => p.id === selectedId) || null;
  const activeProjects = data.projects.filter(p => p.status === "در حال انجام");
  const openTasks = data.followups.filter(t => !t.isDone).sort(byDue);
  const today = todayISO();
  const projectFor = (id: number) => data.projects.find(p => p.id === id);
  const projectTasks = (id: number) => data.followups.filter(t => t.projectId === id).sort((a, b) => Number(a.isDone) - Number(b.isDone) || byDue(a, b));
  const visibleProjects = useMemo(() => data.projects.filter(p => (statusFilter === "همه" || p.status === statusFilter) && `${p.name} ${p.client}`.includes(search)), [data.projects, statusFilter, search]);
  const visibleTasks = [...data.followups].sort((a, b) => Number(a.isDone) - Number(b.isDone) || byDue(a, b)).filter(t => (taskFilter === "همه" || (taskFilter === "باز" ? !t.isDone : t.isDone)) && `${t.title} ${projectFor(t.projectId)?.name || ""}`.includes(search));
  const visibleContacts = data.contacts.filter(c => `${c.name} ${c.company} ${c.role}`.includes(search));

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
  function navigate(next: Section) { setSection(next); setSelectedId(null); setSearch(""); setMobileMenu(false); window.scrollTo({ top: 0 }); }
  function viewProject(id: number) { setSelectedId(id); setSection("projects"); setSearch(""); window.scrollTo({ top: 0, behavior: "smooth" }); }
  function openModal(type: Modal, defaults: Record<string, string | number> = {}, id: number | null = null) {
    setError(""); setEditId(id); setForm(defaults); setModal(type);
  }
  const editProject = (p: Project) => openModal("project", { name: p.name, client: p.client, description: p.description, status: p.status, progress: p.progress, dueDate: p.dueDate, color: p.color }, p.id);
  const editContact = (c: Contact) => openModal("contact", { name: c.name, role: c.role, company: c.company, phone: c.phone, email: c.email, projectId: c.projectId ?? "" }, c.id);
  const editFollowup = (t: Followup) => openModal("followup", { title: t.title, projectId: t.projectId, dueDate: t.dueDate, priority: t.priority }, t.id);
  function value(key: string) { return String(form[key] ?? ""); }
  function change(key: string, val: string | number) { setForm(prev => ({ ...prev, [key]: val })); }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const verb = editId ? "update" : "create";
    const payload = { ...form, id: editId };
    if (modal === "project") await action(`project.${verb}`, payload, editId ? "پروژه ویرایش شد" : "پروژه جدید اضافه شد");
    if (modal === "contact") await action(`contact.${verb}`, payload, editId ? "مخاطب ویرایش شد" : "مخاطب جدید اضافه شد");
    if (modal === "activity") await action("activity.create", form, "به تاریخچه پروژه اضافه شد");
    if (modal === "followup") await action(`followup.${verb}`, payload, editId ? "پیگیری ویرایش شد" : "پیگیری جدید اضافه شد");
  }
  async function upload(file: globalThis.File) {
    if (file.size > 5 * 1024 * 1024) { setError("حجم فایل باید کمتر از ۵ مگابایت باشد."); return; }
    const reader = new FileReader();
    reader.onload = async () => { await action("file.create", { projectId: selectedId, name: file.name, mime: file.type, dataUrl: reader.result, category: value("category") || "فایل" }, "فایل بارگذاری شد"); };
    reader.readAsDataURL(file);
  }
  async function remove(kind: string, id: number, label: string) {
    if (!window.confirm(`«${label}» حذف شود؟`)) return;
    const done = await action(`${kind}.delete`, { id }, "آیتم حذف شد");
    if (done && kind === "project") setSelectedId(null);
  }

  const nav = [
    { key: "overview" as Section, label: "نمای کلی", icon: LayoutGrid },
    { key: "projects" as Section, label: "پروژه‌ها", icon: FolderKanban, count: data.projects.length },
    { key: "followups" as Section, label: "پیگیری‌ها", icon: ClipboardList, count: openTasks.length },
    { key: "contacts" as Section, label: "مخاطبین", icon: UsersRound },
    { key: "mcp" as Section, label: "MCP", icon: PlugZap },
  ];

  function ProjectCard({ project }: { project: Project }) {
    const pending = projectTasks(project.id).filter(t => !t.isDone).length;
    return <button type="button" className="project-card" onClick={() => viewProject(project.id)}>
      <div className="project-card-top"><div className="project-icon" style={{ backgroundColor: `${project.color}1c`, color: project.color }}><FolderKanban size={22} strokeWidth={1.8} /></div><span className={`status status-${project.status === "تکمیل شده" ? "done" : project.status === "در انتظار" ? "waiting" : "active"}`}><span className="status-dot" />{project.status}</span></div>
      <div className="project-card-title">{project.name}</div><div className="project-card-client">{project.client}</div>
      <div className="progress-heading"><span>پیشرفت پروژه</span><strong>{digits(project.progress)}٪</strong></div><div className="progress-track"><div style={{ width: `${project.progress}%`, backgroundColor: project.color }} /></div>
      <div className="project-card-footer"><span><CalendarDays size={15} /> {formatDate(project.dueDate)}</span><span>{pending ? `${digits(pending)} پیگیری باز` : "بدون پیگیری باز"} <ArrowLeft size={15} /></span></div>
    </button>;
  }
  function TaskRow({ task, compact = false }: { task: Followup; compact?: boolean }) {
    return <div className={`task-row ${compact ? "compact" : ""}`}>
      <button className={`task-check ${task.isDone ? "checked" : ""}`} title={task.isDone ? "باز کردن پیگیری" : "تکمیل پیگیری"} onClick={() => action("followup.toggle", { id: task.id, isDone: !task.isDone }, task.isDone ? "پیگیری باز شد" : "پیگیری انجام شد")}>{task.isDone && <Check size={13} strokeWidth={3} />}</button>
      <div className="task-info"><button className={`task-name ${task.isDone ? "struck" : ""}`} title="ویرایش پیگیری" onClick={() => editFollowup(task)}>{task.priority === "مهم" && !task.isDone && <span className="priority-badge">مهم</span>}{task.title}</button><button className="task-project" onClick={() => viewProject(task.projectId)}>{projectFor(task.projectId)?.name || "پروژه"}</button></div>
      <div className="task-end"><span className={`task-date ${task.isDone ? "" : !task.dueDate ? "" : task.dueDate < today ? "overdue" : task.dueDate === today ? "due-today" : ""}`} title={formatDate(task.dueDate, true)}>{task.isDone ? formatDate(task.dueDate) : relativeLabel(task.dueDate)}</span>{!compact && <><button className="icon-button tiny" title="ویرایش" onClick={() => editFollowup(task)}><Pencil size={15} /></button><button className="icon-button tiny danger-on-hover" title="حذف" onClick={() => remove("followup", task.id, task.title)}><Trash2 size={15} /></button></>}</div>
    </div>;
  }

  return <div className="app-shell">
    {mobileMenu && <div className="mobile-overlay" onClick={() => setMobileMenu(false)} />}
    <aside className={`sidebar ${mobileMenu ? "sidebar-open" : ""}`}>
      <div className="brand"><div className="brand-mark"><Logo /></div><div><div className="brand-name">{BRAND.name}</div><div className="brand-sub">{BRAND.tagline}</div></div></div>
      <div className="sidebar-section-label">منوی اصلی</div>
      <nav className="nav-list">{nav.map(item => <button key={item.key} className={`nav-item ${section === item.key ? "nav-active" : ""}`} onClick={() => navigate(item.key)}><item.icon size={19} strokeWidth={1.8} /><span>{item.label}</span>{typeof item.count === "number" && <small>{digits(item.count)}</small>}</button>)}</nav>
      <div className="sidebar-bottom"><button type="button" className="sidebar-help" onClick={() => navigate("mcp")}><div className="help-icon"><Sparkles size={19} /></div><strong>دستیار هوش مصنوعی</strong><p>با اتصال MCP، از Claude یا ChatGPT بخواهید جلسه‌ها را ثبت و پیگیری‌ها را بسازد.</p></button><form className="profile" method="post" action="/api/auth/logout"><div className="profile-avatar">ا</div><div className="profile-info"><strong>فضای کاری من</strong><span>{digits(data.projects.length)} پروژه · {digits(data.contacts.length)} مخاطب</span></div><button type="submit" className="icon-button tiny" title="خروج"><LogOut size={17} /></button></form></div>
    </aside>

    <main className="main-content">
      <header className="topbar"><div className="topbar-right"><button className="icon-button mobile-trigger" onClick={() => setMobileMenu(true)}><Menu size={21} /></button><span>فضای کاری</span><span className="crumb-separator">/</span><strong>{selected ? selected.name : nav.find(n => n.key === section)?.label}</strong></div><div className="topbar-left"><span className="today"><CalendarDays size={16} /> {formatToday()}</span><ThemeToggle /></div></header>
      <div className="content-wrap">
        {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError("")}><X size={16} /></button></div>}
        {loading ? <div className="loading-state"><div className="spinner" />در حال آماده‌سازی فضای کاری...</div> : selected ? <>
          <div className="back-line"><button onClick={() => setSelectedId(null)}><ArrowRight size={17} /> بازگشت به پروژه‌ها</button></div>
          <div className="detail-header"><div className="detail-heading"><div className="detail-icon" style={{ backgroundColor: `${selected.color}1c`, color: selected.color }}><FolderKanban size={28} strokeWidth={1.7} /></div><div><div className="eyebrow">جزئیات پروژه</div><h1>{selected.name}</h1><p>{selected.client} <span className="small-dot">•</span> {selected.description || "بدون توضیحات"}</p></div></div><div className="detail-actions"><button className="button-secondary" onClick={() => editProject(selected)}><Pencil size={16} /> ویرایش پروژه</button><button className="icon-button bordered danger-on-hover" title="حذف پروژه" onClick={() => remove("project", selected.id, selected.name)}><Trash2 size={17} /></button></div></div>
          <div className="detail-summary"><div><span>وضعیت پروژه</span><strong className={`status status-${selected.status === "تکمیل شده" ? "done" : selected.status === "در انتظار" ? "waiting" : "active"}`}><span className="status-dot" />{selected.status}</strong></div><div><span>میزان پیشرفت</span><strong>{digits(selected.progress)}٪</strong></div><div><span>موعد تحویل</span><strong>{formatDate(selected.dueDate, true)}</strong></div><div><span>پیگیری‌های باز</span><strong>{digits(projectTasks(selected.id).filter(t => !t.isDone).length)} مورد</strong></div></div>
          <div className="detail-grid"><div className="detail-main-col">
            <section className="panel detail-panel"><div className="panel-head"><div><h2>تاریخچه و گفتگوها</h2><p>جلسات، تصمیم‌ها و یادداشت‌های پروژه</p></div><button className="button-soft" onClick={() => openModal("activity", { projectId: selected.id, kind: "یادداشت" })}><Plus size={17} /> ثبت مورد جدید</button></div>
              <div className="timeline">{data.activities.filter(a => a.projectId === selected.id).length ? data.activities.filter(a => a.projectId === selected.id).map(a => <div className="timeline-item" key={a.id}><div className={`timeline-icon timeline-${a.kind === "جلسه" ? "meeting" : a.kind === "گفتگو" ? "chat" : "note"}`}>{a.kind === "جلسه" ? <UsersRound size={17} /> : a.kind === "گفتگو" ? <MessageCircle size={17} /> : <FileText size={17} />}</div><div className="timeline-body"><div className="timeline-top"><strong>{a.title}</strong><span>{formatDate(a.createdAt)}</span></div><span className="activity-kind">{a.kind}</span>{a.content && <p>{a.content}</p>}</div><button className="icon-button tiny danger-on-hover" title="حذف" onClick={() => remove("activity", a.id, a.title)}><Trash2 size={15} /></button></div>) : <EmptyState icon={MessageCircle} title="هنوز چیزی ثبت نشده" text="نتایج جلسات، گفتگوها و نکات مهم را اینجا ثبت کنید." />}</div>
            </section>
            <section className="panel detail-panel"><div className="panel-head"><div><h2>فایل‌ها و قراردادها</h2><p>همه اسناد مرتبط با این پروژه</p></div><button className="button-soft" onClick={() => openModal("file", { category: "فایل" })}><Plus size={17} /> افزودن فایل</button></div><div className="file-list">{data.files.filter(f => f.projectId === selected.id).length ? data.files.filter(f => f.projectId === selected.id).map(f => <div className="file-row" key={f.id}><div className="file-icon"><FileText size={20} /></div><div className="file-meta"><strong>{f.name}</strong><span>{f.category} · {formatDate(f.createdAt)}</span></div><a className="icon-button tiny" href={`/api/files/${f.id}`} download={f.name} title="دانلود"><Download size={17} /></a><button className="icon-button tiny danger-on-hover" title="حذف" onClick={() => remove("file", f.id, f.name)}><Trash2 size={16} /></button></div>) : <EmptyState icon={Paperclip} title="فایلی وجود ندارد" text="قراردادها و فایل‌های پروژه را اینجا نگه دارید." />}</div></section>
          </div><div className="detail-side-col"><section className="panel detail-panel"><div className="panel-head"><div><h2>پیگیری‌ها</h2><p>کارهایی که باید انجام شوند</p></div><button className="icon-button bordered" title="افزودن پیگیری" onClick={() => openModal("followup", { projectId: selected.id })}><Plus size={18} /></button></div><div className="side-task-list">{projectTasks(selected.id).length ? projectTasks(selected.id).map(t => <TaskRow key={t.id} task={t} compact />) : <EmptyState icon={CheckCircle2} title="پیگیری‌ای ثبت نشده" text="اولین پیگیری را اضافه کنید." />}</div></section><section className="panel detail-panel"><div className="panel-head"><div><h2>مخاطبین پروژه</h2><p>افراد مرتبط با این پروژه</p></div><button className="icon-button bordered" title="افزودن مخاطب" onClick={() => openModal("contact", { projectId: selected.id, company: selected.client })}><Plus size={18} /></button></div><div className="side-contacts">{data.contacts.filter(c => c.projectId === selected.id).length ? data.contacts.filter(c => c.projectId === selected.id).map(c => <div className="side-contact" key={c.id}><div className="contact-avatar">{initials(c.name)}</div><button type="button" title="ویرایش مخاطب" onClick={() => editContact(c)}><strong>{c.name}</strong><span>{c.role || c.company}</span></button><a href={c.phone ? `tel:${c.phone}` : c.email ? `mailto:${c.email}` : undefined} title="تماس"><Phone size={16} /></a></div>) : <EmptyState icon={UsersRound} title="مخاطبی ثبت نشده" text="مخاطبین پروژه را اضافه کنید." />}</div></section></div></div>
        </> : section === "overview" ? <>
          <div className="page-heading"><div><div className="eyebrow">داشبورد شما <span className="eyebrow-line" /></div><h1>سلام، روز خوبی داشته باشید <span className="wave">✳</span></h1><p>اینجا می‌توانید همه پروژه‌ها و کارهای پیش‌رو را در یک نگاه ببینید.</p></div><button className="button-primary" onClick={() => openModal("project", { status: "در حال انجام", color: colors[0], progress: 0 })}><Plus size={19} /> پروژه جدید</button></div>
          <div className="stats-grid"><StatCard icon={FolderKanban} label="کل پروژه‌ها" value={data.projects.length} foot="پروژه در فضای کاری" theme="purple" /><StatCard icon={Activity} label="در حال انجام" value={activeProjects.length} foot="پروژه فعال" theme="orange" /><StatCard icon={ClipboardList} label="پیگیری‌های باز" value={openTasks.length} foot="کار در انتظار انجام" theme="blue" /><StatCard icon={UsersRound} label="مخاطبین" value={data.contacts.length} foot="ارتباط ثبت‌شده" theme="green" /></div>
          <div className="overview-grid"><div className="overview-main"><div className="section-heading"><div><h2>پروژه‌های اخیر</h2><p>جریان کارهایی که در دست دارید</p></div><button className="text-link" onClick={() => navigate("projects")}>مشاهده همه <ArrowLeft size={17} /></button></div><div className="projects-grid">{data.projects.slice(0, 4).map(p => <ProjectCard key={p.id} project={p} />)}</div></div><div className="overview-side"><div className="section-heading"><div><h2>پیگیری‌های پیش‌رو</h2><p>چیزی از قلم نیفتد</p></div><button className="round-plus" title="پیگیری جدید" onClick={() => openModal("followup", { projectId: data.projects[0]?.id || 0 })}><Plus size={18} /></button></div><div className="panel upcoming-panel">{openTasks.length ? openTasks.slice(0, 4).map(t => <TaskRow key={t.id} task={t} compact />) : <EmptyState icon={CheckCircle2} title="همه‌چیز انجام شده!" text="پیگیری بازی ندارید." />}<button className="panel-footer-link" onClick={() => navigate("followups")}>همه پیگیری‌ها <ArrowLeft size={16} /></button></div><div className="mini-note"><div className="mini-note-icon"><Sparkles size={19} /></div><div><strong>فضای ذهنی آزادتر</strong><p>هر نکته‌ای از جلسه یا گفتگو را داخل پروژه‌اش ثبت کنید تا همیشه دم دست باشد.</p></div></div></div></div>
        </> : section === "projects" ? <><div className="page-heading"><div><div className="eyebrow">مدیریت پروژه‌ها</div><h1>پروژه‌ها</h1><p>همه پروژه‌ها و مسیر پیشرفت‌شان، در یک جا.</p></div><button className="button-primary" onClick={() => openModal("project", { status: "در حال انجام", color: colors[0], progress: 0 })}><Plus size={19} /> پروژه جدید</button></div><div className="list-toolbar"><div className="filter-tabs">{["همه", "در حال انجام", "در انتظار", "تکمیل شده"].map(s => <button key={s} className={statusFilter === s ? "filter-active" : ""} onClick={() => setStatusFilter(s)}>{s}</button>)}</div><div className="search-box"><Search size={18} /><input placeholder="جستجوی پروژه..." value={search} onChange={e => setSearch(e.target.value)} /></div></div>{visibleProjects.length ? <div className="projects-grid all-projects">{visibleProjects.map(p => <ProjectCard key={p.id} project={p} />)}</div> : <EmptyState icon={FolderKanban} title="پروژه‌ای پیدا نشد" text="جستجو یا فیلتر را تغییر دهید، یا پروژه جدیدی بسازید." />}</>
        : section === "followups" ? <><div className="page-heading"><div><div className="eyebrow">کارهای پیش‌رو</div><h1>پیگیری‌ها</h1><p>قدم‌های بعدی را مشخص کنید و چیزی را از یاد نبرید.</p></div><button className="button-primary" onClick={() => openModal("followup", { projectId: data.projects[0]?.id || 0 })}><Plus size={19} /> پیگیری جدید</button></div><div className="list-toolbar"><div className="filter-tabs">{["باز", "انجام‌شده", "همه"].map(s => <button key={s} className={taskFilter === s ? "filter-active" : ""} onClick={() => setTaskFilter(s)}>{s}</button>)}</div><div className="search-box"><Search size={18} /><input placeholder="جستجوی پیگیری..." value={search} onChange={e => setSearch(e.target.value)} /></div></div><div className="panel full-list-panel">{visibleTasks.length ? visibleTasks.map(t => <TaskRow key={t.id} task={t} />) : <EmptyState icon={CheckCircle2} title="پیگیری‌ای پیدا نشد" text="فعلاً کاری در این بخش ندارید." />}</div></>
        : section === "mcp" ? <McpSection onCopied={setToast} />
        : <><div className="page-heading"><div><div className="eyebrow">ارتباطات شما</div><h1>مخاطبین</h1><p>افراد مهم هر پروژه را همیشه در دسترس داشته باشید.</p></div><button className="button-primary" onClick={() => openModal("contact")}><Plus size={19} /> مخاطب جدید</button></div><div className="list-toolbar contacts-toolbar"><div className="list-count">{digits(data.contacts.length)} مخاطب در فضای کاری</div><div className="search-box"><Search size={18} /><input placeholder="جستجوی مخاطب..." value={search} onChange={e => setSearch(e.target.value)} /></div></div><div className="contacts-grid">{visibleContacts.map(c => <div className="contact-card" key={c.id}><div className="contact-card-top"><div className="contact-avatar large">{initials(c.name)}</div><div className="card-actions"><button className="icon-button tiny" title="ویرایش مخاطب" onClick={() => editContact(c)}><Pencil size={15} /></button><button className="icon-button tiny danger-on-hover" title="حذف مخاطب" onClick={() => remove("contact", c.id, c.name)}><Trash2 size={16} /></button></div></div><h3>{c.name}</h3><p>{c.role || "مخاطب"} {c.company ? `· ${c.company}` : ""}</p><div className="contact-divider" /><div className="contact-lines">{c.phone && <a href={`tel:${c.phone}`}><Phone size={16} />{c.phone}</a>}{c.email && <a href={`mailto:${c.email}`}><Mail size={16} />{c.email}</a>}{c.projectId && <button onClick={() => viewProject(c.projectId!)}><FolderKanban size={16} />{projectFor(c.projectId)?.name || "پروژه"}</button>}</div></div>)}</div>{!visibleContacts.length && <EmptyState icon={UsersRound} title="مخاطبی پیدا نشد" text="مخاطب جدید اضافه کنید یا عبارت جستجو را تغییر دهید." />}</>}
      </div>
    </main>
    {toast && <div className="toast"><CheckCircle2 size={18} />{toast}</div>}
    {modal && <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) setModal(null); }}><div className="modal-card" role="dialog" aria-modal="true"><div className="modal-top"><div><div className="eyebrow">{BRAND.name}</div><h2>{modal === "project" ? editId ? "ویرایش پروژه" : "پروژه جدید" : modal === "contact" ? editId ? "ویرایش مخاطب" : "مخاطب جدید" : modal === "activity" ? "ثبت در تاریخچه" : modal === "followup" ? editId ? "ویرایش پیگیری" : "پیگیری جدید" : "افزودن فایل"}</h2></div><button className="icon-button" onClick={() => setModal(null)}><X size={20} /></button></div>
      {modal === "file" ? <div className="modal-form"><label className="field"><span>دسته‌بندی</span><select value={value("category") || "فایل"} onChange={e => change("category", e.target.value)}><option>فایل</option><option>قرارداد</option><option>پیوست جلسه</option></select></label><input ref={fileInput} type="file" hidden onChange={e => { const file = e.target.files?.[0]; if (file) upload(file); }} /><button type="button" className="upload-area" onClick={() => fileInput.current?.click()}><UploadCloud size={30} /><strong>برای انتخاب فایل کلیک کنید</strong><span>تا سقف ۵ مگابایت · PDF، تصویر یا هر فایل دیگر</span></button><div className="modal-actions"><button className="button-secondary" onClick={() => setModal(null)}>انصراف</button></div></div> : <form className="modal-form" onSubmit={submit}>
        {modal === "project" && <><label className="field"><span>نام پروژه <b>*</b></span><input required placeholder="مثلاً طراحی وب‌سایت جدید" value={value("name")} onChange={e => change("name", e.target.value)} /></label><label className="field"><span>نام کارفرما / شرکت</span><input placeholder="نام کارفرما" value={value("client")} onChange={e => change("client", e.target.value)} /></label><label className="field"><span>توضیحات کوتاه</span><textarea rows={2} placeholder="این پروژه درباره چیست؟" value={value("description")} onChange={e => change("description", e.target.value)} /></label><div className="form-row"><label className="field"><span>وضعیت</span><select value={value("status") || "در حال انجام"} onChange={e => change("status", e.target.value)}><option>در حال انجام</option><option>در انتظار</option><option>تکمیل شده</option></select></label><div className="field"><span>موعد تحویل</span><JalaliDateInput value={value("dueDate")} onChange={v => change("dueDate", v)} /></div></div><label className="field"><span>درصد پیشرفت: {digits(Number(form.progress || 0))}٪</span><input type="range" min="0" max="100" value={Number(form.progress || 0)} onChange={e => change("progress", Number(e.target.value))} /></label><div className="field"><span>رنگ پروژه</span><div className="color-options">{colors.map(c => <button type="button" key={c} className={value("color") === c ? "selected-color" : ""} style={{ backgroundColor: c }} onClick={() => change("color", c)}>{value("color") === c && <Check size={15} />}</button>)}</div></div></>}
        {modal === "contact" && <><label className="field"><span>نام و نام خانوادگی <b>*</b></span><input required placeholder="نام مخاطب" value={value("name")} onChange={e => change("name", e.target.value)} /></label><div className="form-row"><label className="field"><span>سمت</span><input placeholder="مثلاً مدیر پروژه" value={value("role")} onChange={e => change("role", e.target.value)} /></label><label className="field"><span>شرکت</span><input placeholder="نام شرکت" value={value("company")} onChange={e => change("company", e.target.value)} /></label></div><div className="form-row"><label className="field"><span>شماره تماس</span><input placeholder="۰۹۱۲..." value={value("phone")} onChange={e => change("phone", e.target.value)} /></label><label className="field"><span>ایمیل</span><input type="email" dir="ltr" placeholder="name@example.com" value={value("email")} onChange={e => change("email", e.target.value)} /></label></div><label className="field"><span>پروژه مرتبط</span><select value={value("projectId")} onChange={e => change("projectId", e.target.value)}><option value="">بدون پروژه</option>{data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label></>}
        {modal === "activity" && <><label className="field"><span>نوع مورد</span><select value={value("kind") || "یادداشت"} onChange={e => change("kind", e.target.value)}><option>یادداشت</option><option>جلسه</option><option>گفتگو</option></select></label><label className="field"><span>عنوان <b>*</b></span><input required placeholder="مثلاً جلسه بررسی پیشنهاد" value={value("title")} onChange={e => change("title", e.target.value)} /></label><label className="field"><span>شرح و نکات مهم</span><textarea rows={5} placeholder="چه مواردی مطرح شد؟ چه تصمیمی گرفته شد؟" value={value("content")} onChange={e => change("content", e.target.value)} /></label></>}
        {modal === "followup" && <><label className="field"><span>عنوان پیگیری <b>*</b></span><input required placeholder="مثلاً ارسال پیشنهاد نهایی" value={value("title")} onChange={e => change("title", e.target.value)} /></label><label className="field"><span>پروژه مرتبط <b>*</b></span><select required value={value("projectId")} onChange={e => change("projectId", e.target.value)}><option value="">انتخاب پروژه</option>{data.projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><div className="form-row"><div className="field"><span>زمان پیگیری</span><JalaliDateInput value={value("dueDate")} onChange={v => change("dueDate", v)} withShortcuts /></div><label className="field"><span>اولویت</span><select value={value("priority") || "معمولی"} onChange={e => change("priority", e.target.value)}><option>معمولی</option><option>مهم</option></select></label></div></>}
        <div className="modal-actions"><button type="button" className="button-secondary" onClick={() => setModal(null)}>انصراف</button><button type="submit" disabled={busy} className="button-primary">{busy ? "در حال ذخیره..." : editId ? "ذخیره تغییرات" : "ثبت اطلاعات"} <ArrowLeft size={17} /></button></div>
      </form>}
    </div></div>}
  </div>;
}

function StatCard({ icon: Icon, label, value, foot, theme }: { icon: typeof FolderKanban; label: string; value: number; foot: string; theme: string }) { return <div className="stat-card"><div className={`stat-icon stat-${theme}`}><Icon size={21} strokeWidth={1.8} /></div><div className="stat-label">{label}</div><div className="stat-value">{digits(value)}</div><div className="stat-foot">{foot}</div></div>; }
function EmptyState({ icon: Icon, title, text }: { icon: typeof FolderKanban; title: string; text: string }) { return <div className="empty-state"><div className="empty-icon"><Icon size={23} strokeWidth={1.6} /></div><strong>{title}</strong><p>{text}</p></div>; }
