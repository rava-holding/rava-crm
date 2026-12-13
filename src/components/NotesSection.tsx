"use client";

import { useEffect, useMemo, useState } from "react";
import { Bot, Pin, Plus, RotateCcw, Search, Star, Trash2, X } from "lucide-react";
import {changeTeam} from "./TeamPanel";
import type {TeamInfo} from "@/lib/permissions";
import { useConfirm } from "@/components/ConfirmDialog";
import { ComboInput, Select } from "@/components/Select";
import { WORKSPACE_ALL, WORKSPACE_BUSINESS, WORKSPACE_PERSONAL, type WorkspaceFilter } from "@/lib/constants";
import { digits, formatDate } from "@/lib/dates";
import { normalizeSearch } from "@/lib/tags";

export type WorkspaceNoteRow = {
  ownerId:number;
  id: number;
  title: string;
  body: string;
  category: string;
  workspaceType: string;
  projectId: number | null;
  companyId: number | null;
  pinned: boolean;
  authorSource: string;
  updatedAt: string | Date;
  createdAt: string | Date;
};

type Act = (name: string, payload: Record<string, unknown>, success?: string) => Promise<boolean>;
type Project = { id: number; name: string };
type Company = { id: number; name: string };

export function NotesSection({ team, reload, notes, noteCategoryNames, workspace, projects, companies, act }: {
  team?:TeamInfo; reload:()=>Promise<unknown>;
  notes: WorkspaceNoteRow[];
  noteCategoryNames: string[];
  workspace: WorkspaceFilter;
  projects: Project[];
  companies: Company[];
  act: Act;
}) {
  const [category, setCategory] = useState("همه");
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<"create" | "edit" | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: "", body: "", category: "متفرقه", workspaceType: WORKSPACE_BUSINESS as string, projectId: "", companyId: "", pinned: false });
  const { ask, dialog: confirmDialog } = useConfirm();

  useEffect(() => {
    if (!modal) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) { e.preventDefault(); setModal(null); }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modal, busy]);

  const [view,setView]=useState("all");
  const [sharing,setSharing]=useState<WorkspaceNoteRow|null>(null);
  const [preview,setPreview]=useState<WorkspaceNoteRow|null>(null);
  const [recipients,setRecipients]=useState<number[]>([]);
  const [shareError,setShareError]=useState("");
  const workspaceNotes = useMemo(() => notes.filter(n => {
    if(view==="mine" && n.ownerId!==team?.me.id)return false;
    if(view==="received" && n.ownerId===team?.me.id)return false;
    if(view==="sent" && !team?.shares.some(s=>s.noteId===n.id))return false;
    const ws = n.workspaceType || WORKSPACE_BUSINESS;
    if (workspace === WORKSPACE_BUSINESS && ws !== WORKSPACE_BUSINESS) return false;
    if (workspace === WORKSPACE_PERSONAL && ws !== WORKSPACE_PERSONAL) return false;
    return true;
  }), [notes, workspace, view, team]);

  const categories = useMemo(() => [...new Set([...noteCategoryNames, ...workspaceNotes.map(n => n.category).filter(Boolean)])].sort((a, b) => a.localeCompare(b, "fa")), [noteCategoryNames, workspaceNotes]);
  const countByCat = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of workspaceNotes) {
      const cat = n.category || "متفرقه";
      map.set(cat, (map.get(cat) ?? 0) + 1);
    }
    return map;
  }, [workspaceNotes]);

  const search = normalizeSearch(query.trim());

  const visible = useMemo(() => workspaceNotes.filter(n => {
    if (category !== "همه" && (n.category || "متفرقه") !== category) return false;
    if (search && !normalizeSearch(`${n.title} ${n.body} ${n.category}`).includes(search)) return false;
    return true;
  }), [workspaceNotes, category, search]);

  const hasFilter = category !== "همه" || Boolean(query.trim());

  const openCreate = () => {
    setEditId(null);
    setForm({
      title: "",
      body: "",
      category: category !== "همه" ? category : (categories[0] ?? "متفرقه"),
      workspaceType: workspace === WORKSPACE_PERSONAL ? WORKSPACE_PERSONAL : WORKSPACE_BUSINESS,
      projectId: "",
      companyId: "",
      pinned: false,
    });
    setModal("create");
  };

  const openEdit = (n: WorkspaceNoteRow) => {
    if(n.ownerId!==team?.me.id){setPreview(n);return;}
    setEditId(n.id);
    setForm({
      title: n.title,
      body: n.body,
      category: n.category || "متفرقه",
      workspaceType: n.workspaceType || WORKSPACE_BUSINESS,
      projectId: n.projectId ? String(n.projectId) : "",
      companyId: n.companyId ? String(n.companyId) : "",
      pinned: n.pinned,
    });
    setModal("edit");
  };

  async function save() {
    if (busy || !form.body.trim()) return;
    setBusy(true);
    const payload = {
      title: form.title.trim(),
      body: form.body.trim(),
      category: form.category.trim() || "متفرقه",
      workspaceType: form.workspaceType,
      projectId: form.workspaceType === WORKSPACE_PERSONAL ? "" : form.projectId,
      companyId: form.workspaceType === WORKSPACE_PERSONAL ? "" : form.companyId,
      pinned: form.pinned ? 1 : 0,
    };
    try {
      const ok = modal === "edit" && editId
        ? await act("workspaceNote.update", { id: editId, ...payload }, "یادداشت ذخیره شد")
        : await act("workspaceNote.create", payload, "یادداشت ثبت شد");
      if (ok) { setModal(null); setEditId(null); }
    } finally { setBusy(false); }
  }

  async function togglePin(n: WorkspaceNoteRow) {
    await act("workspaceNote.update", { id: n.id, pinned: n.pinned ? 0 : 1 }, n.pinned ? "پین برداشته شد" : "در بالای لیست پین شد");
  }

  async function remove(n: WorkspaceNoteRow) {
    const ok = await ask({
      title: `حذف یادداشت «${n.title}»؟`,
      description: "این یادداشت از فهرست یادداشت‌های داخلی حذف می‌شود.",
      confirmLabel: "حذف یادداشت",
      tone: "danger",
    });
    if (!ok) return;
    await act("workspaceNote.delete", { id: n.id }, "یادداشت حذف شد");
  }

  const proj = (id: number | null) => (id ? projects.find(p => p.id === id) : undefined);
  const comp = (id: number | null) => (id ? companies.find(c => c.id === id) : undefined);

  return <>
    <div className="page-heading">
      <div>
        <div className="eyebrow"><span className="eyebrow-line" aria-hidden="true" />حافظهٔ داخلی</div>
        <h1>یادداشت‌ها</h1>
        <p>یادداشت‌های دسته‌بندی‌شده برای شما و دستیار هوشمند؛ هرگز در گزارش کارفرما نمایش داده نمی‌شوند.</p>
      </div>
      <div className="heading-actions">
        <button type="button" className="button-primary" onClick={openCreate}><Plus size={18} /> یادداشت جدید</button>
      </div>
    </div>

    <div className="team-buttons team-tabs">
    {[["all","همه"],["mine","یادداشت‌های من"],["received","مشترک با من"],["sent","اشتراک‌های من"]].map(([key,title])=><button key={key} className={view===key?"button-primary button-sm":"button-soft button-sm"} onClick={()=>{setView(key);setCategory("همه");}}>{title}</button>)}
    </div>
    <div className="list-toolbar notes-toolbar">
      <div className="filter-tabs filter-tabs-scroll" role="tablist" aria-label="فیلتر دسته‌بندی یادداشت‌ها">
        {["همه", ...categories].map(c => {
          const count = c === "همه" ? workspaceNotes.length : (countByCat.get(c) ?? 0);
          return (
            <button key={c} type="button" role="tab" aria-selected={category === c} className={category === c ? "filter-active" : ""} onClick={() => setCategory(c)}>
              <span>{c}</span>
              {c !== "همه" && count > 0 && <small className="tab-badge">{digits(count)}</small>}
            </button>
          );
        })}
      </div>
      <div className="search-box">
        <Search size={16} aria-hidden="true" />
        <input aria-label="جستجو در یادداشت‌ها" placeholder="جستجو در یادداشت‌ها…" value={query} onChange={e => setQuery(e.target.value)} />
        {query && <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => setQuery("")}><X size={14} /></button>}
      </div>
    </div>

    {visible.length ? (
      <div className="notes-grid">
        {visible.map(n => (
          <article key={n.id} className={`note-card panel ${n.pinned ? "note-pinned" : ""}`}>
            <div className="note-card-top">
              <button
                type="button"
                className={`icon-button tiny star-btn ${n.pinned ? "star-active" : ""}`}
                data-tip={n.pinned ? "برداشتن پین" : "پین کردن در بالا"}
                aria-label={n.pinned ? "برداشتن پین یادداشت" : "پین کردن یادداشت"}
                aria-pressed={n.pinned}
                hidden={n.ownerId!==team?.me.id} onClick={() => void togglePin(n)}
              >
                <Star size={15} fill={n.pinned ? "currentColor" : "none"} />
              </button>
              <span className="note-category-chip">{n.category || "متفرقه"}</span>
              {n.workspaceType === WORKSPACE_PERSONAL && <span className="badge-personal">شخصی</span>}
              {n.authorSource === "mcp" && <span className="note-ai-badge" data-tip="ثبت‌شده از طریق MCP" aria-label="ثبت‌شده از طریق MCP"><Bot size={14} /></span>}
              <span className="note-date">{formatDate(n.updatedAt)}</span>
            </div>
            <button type="button" className="note-title" onClick={() => openEdit(n)}>{n.title}</button>
            <p className="note-body-preview">{n.body.length > 260 ? `${n.body.slice(0, 257)}…` : n.body}</p>
            {(proj(n.projectId) || comp(n.companyId)) && (
              <div className="note-meta">{[comp(n.companyId)?.name, proj(n.projectId)?.name].filter(Boolean).join(" · ")}</div>
            )}
            <div className="note-card-actions">
              <button type="button" className="button-soft button-sm" onClick={() => openEdit(n)}>{n.ownerId===team?.me.id?"مشاهده و ویرایش":"مطالعه"}</button>
              {n.ownerId===team?.me.id?<><button className="button-soft button-sm" onClick={()=>{setRecipients(team.shares.filter(s=>s.noteId===n.id).map(s=>s.userId));setSharing(n);setShareError("");}}>{team.shares.some(s=>s.noteId===n.id)?"مدیریت اشتراک":"اشتراک‌گذاری"}</button>
              <button type="button" className="icon-button tiny danger-on-hover" aria-label={`حذف یادداشت ${n.title}`} data-tip="حذف" onClick={() => void remove(n)}><Trash2 size={15} /></button></>:<small>از {team?.people.find(p=>p.id===n.ownerId)?.name??"همکار"} · فقط خواندن</small>}
            </div>
          </article>
        ))}
      </div>
    ) : (
      <div className="panel">
        <div className="empty-state">
          <div className="empty-icon"><Pin size={22} strokeWidth={1.6} /></div>
          <strong>{hasFilter ? "یادداشتی با این فیلتر پیدا نشد" : "هنوز یادداشتی ثبت نشده"}</strong>
          <p>{hasFilter ? "دسته‌بندی یا عبارت جستجو را تغییر دهید." : "نکات مهم جلسات، تصمیم‌ها و ایده‌های داخلی را اینجا نگه دارید."}</p>
          {hasFilter
            ? <button type="button" className="button-soft empty-action" onClick={() => { setCategory("همه"); setQuery(""); }}><RotateCcw size={14} /> پاک کردن فیلترها</button>
            : <button type="button" className="button-primary empty-action" onClick={openCreate}><Plus size={16} /> یادداشت جدید</button>}
        </div>
      </div>
    )}

    {(sharing||preview)&&<div className="modal-backdrop">
      <div className="modal-card" role="dialog" aria-modal="true" aria-label="یادداشت مشترک">
        <div className="modal-top"><h2>{sharing?"اشتراک‌گذاری یادداشت":preview?.title}</h2><button className="icon-button" aria-label="بستن" onClick={()=>{setSharing(null);setPreview(null)}}><X size={18}/></button></div>
        {preview?<div className="modal-form team-note">{preview.body}</div>:sharing&&<div className="modal-form">
          <strong>{sharing.title}</strong><p>فقط افراد انتخاب‌شده این یادداشت را می‌خوانند. با برداشتن تیک، دسترسی قطع می‌شود.</p>
          <div className="team-checks">{team?.people.filter(p=>p.id!==team.me.id).map(p=><label key={p.id}><input type="checkbox" checked={recipients.includes(p.id)} onChange={e=>setRecipients(e.target.checked?[...recipients,p.id]:recipients.filter(id=>id!==p.id))}/>{p.name}</label>)}</div>
          {shareError&&<span role="alert">{shareError}</span>}
          <button className="button-primary" disabled={busy} onClick={async()=>{
            setBusy(true);
            try{await changeTeam("share",{noteId:sharing.id,userIds:recipients});await reload();setSharing(null);}
            catch(e){setShareError(e instanceof Error?e.message:"خطا در اشتراک");}finally{setBusy(false);}
          }}>{recipients.length?"ذخیره دسترسی":"خصوصی کردن"}</button>
        </div>}
      </div>
    </div>}
    {modal && (
      <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) setModal(null); }}>
        <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="note-modal-title">
          <div className="modal-top">
            <div>
              <div className="eyebrow">یادداشت داخلی</div>
              <h2 id="note-modal-title">{modal === "edit" ? "ویرایش یادداشت" : "یادداشت جدید"}</h2>
            </div>
            <button type="button" className="icon-button" aria-label="بستن پنجره" disabled={busy} onClick={() => setModal(null)}><X size={20} /></button>
          </div>
          <div className="modal-form">
            <label className="field"><span>عنوان</span><input placeholder="اختیاری — از خط اول متن ساخته می‌شود" value={form.title} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} /></label>
            <label className="field">
              <span>متن <b>*</b></span>
              <textarea
                rows={8}
                required
                autoFocus
                placeholder="محتوای یادداشت را بنویسید…"
                value={form.body}
                onChange={e => setForm(f => ({ ...f, body: e.target.value }))}
                onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void save(); } }}
              />
            </label>
            <div className="form-row">
              <label className="field"><span>دسته</span><ComboInput value={form.category} onChange={v => setForm(f => ({ ...f, category: v }))} suggestions={categories} placeholder="متفرقه" /></label>
              {workspace === WORKSPACE_ALL && <label className="field"><span>فضا</span><Select value={form.workspaceType} onChange={v => setForm(f => ({ ...f, workspaceType: v, ...(v === WORKSPACE_PERSONAL ? { projectId: "", companyId: "" } : {}) }))} options={[{ value: WORKSPACE_BUSINESS, label: "کار" }, { value: WORKSPACE_PERSONAL, label: "شخصی" }]} /></label>}
            </div>
            {form.workspaceType === WORKSPACE_BUSINESS && (
              <div className="form-row">
                <label className="field"><span>پروژه (اختیاری)</span><Select searchable value={form.projectId} onChange={v => setForm(f => ({ ...f, projectId: v }))} options={[{ value: "", label: "— بدون پروژه —" }, ...projects.map(p => ({ value: String(p.id), label: p.name }))]} /></label>
                <label className="field"><span>شرکت (اختیاری)</span><Select searchable value={form.companyId} onChange={v => setForm(f => ({ ...f, companyId: v }))} options={[{ value: "", label: "— بدون شرکت —" }, ...companies.map(c => ({ value: String(c.id), label: c.name }))]} /></label>
              </div>
            )}
            <label className="weekly-check"><input type="checkbox" checked={form.pinned} onChange={e => setForm(f => ({ ...f, pinned: e.target.checked }))} />پین در بالای لیست</label>
            <div className="modal-actions">
              <button type="button" className="button-secondary" onClick={() => setModal(null)} disabled={busy}>انصراف</button>
              <button type="button" className="button-primary" disabled={busy || !form.body.trim()} onClick={() => void save()}>{busy ? "در حال ذخیره…" : "ذخیره"}</button>
            </div>
          </div>
        </div>
      </div>
    )}
    {confirmDialog}
  </>;
}
