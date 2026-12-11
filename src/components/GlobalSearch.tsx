"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Building2, ClipboardList, FolderKanban, Search, StickyNote, UsersRound, X } from "lucide-react";
import { normalizeSearch } from "@/lib/tags";

export type SearchTarget = { section: "projects" | "companies" | "followups" | "notes" | "contacts"; id: number | null };
type Item = { key: string; group: string; title: string; sub: string; target: SearchTarget; icon: typeof Search };
type Source = {
  companies: { id: number; name: string; industry: string }[];
  projects: { id: number; name: string; client: string }[];
  followups: { id: number; projectId: number | null; title: string; workspaceType?: string }[];
  contacts: { id: number; projectId: number | null; companyId: number | null; name: string; role: string; company: string }[];
  workspaceNotes?: { id: number; title: string; body: string; category: string; workspaceType?: string }[];
};

export type ActiveWorkspace = "ALL" | "BUSINESS" | "PERSONAL";

// Normalise Arabic/Persian letter variants and digits so "ي" finds "ی" and "۱" finds "1".
const norm = normalizeSearch;

export function GlobalSearch({ data, workspace = "BUSINESS", onPick }: { data: Source; workspace?: ActiveWorkspace; onPick: (t: SearchTarget) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();

  const results = useMemo<Item[]>(() => {
    const n = norm(q);
    if (!n) return [];
    const has = (...parts: string[]) => norm(parts.join(" ")).includes(n);
    const projectName = (id: number | null) => data.projects.find(p => p.id === id)?.name ?? "";
    const out: Item[] = [];
    if (workspace === "BUSINESS" || workspace === "ALL") {
      data.companies.filter(c => has(c.name, c.industry)).slice(0, 4).forEach(c => out.push({ key: `c${c.id}`, group: "شرکت‌ها", title: c.name, sub: c.industry, target: { section: "companies", id: c.id }, icon: Building2 }));
      data.projects.filter(p => has(p.name, p.client)).slice(0, 5).forEach(p => out.push({ key: `p${p.id}`, group: "پروژه‌ها", title: p.name, sub: p.client, target: { section: "projects", id: p.id }, icon: FolderKanban }));
      data.contacts.filter(c => has(c.name, c.company, c.role)).slice(0, 4).forEach(c => out.push({ key: `k${c.id}`, group: "مخاطبین", title: c.name, sub: [c.role, c.company].filter(Boolean).join(" • "), target: c.companyId ? { section: "companies", id: c.companyId } : c.projectId ? { section: "projects", id: c.projectId } : { section: "contacts", id: null }, icon: UsersRound }));
    }
    const taskWs = (t: Source["followups"][number]) => t.workspaceType ?? "BUSINESS";
    const taskMatches = (t: Source["followups"][number]) => (workspace === "ALL" || taskWs(t) === workspace) && has(t.title);
    const taskGroup = workspace === "PERSONAL" ? "کارهای شخصی" : workspace === "ALL" ? "تسک‌ها (همه)" : "تسک‌ها";
    data.followups.filter(taskMatches).slice(0, workspace === "ALL" ? 8 : 5).forEach(t => {
      const personal = taskWs(t) === "PERSONAL";
      out.push({ key: `t${t.id}`, group: taskGroup, title: t.title, sub: personal ? "شخصی" : projectName(t.projectId), target: { section: "followups", id: t.id }, icon: ClipboardList });
    });
    const noteWs = (n: NonNullable<Source["workspaceNotes"]>[number]) => n.workspaceType ?? "BUSINESS";
    const noteMatches = (n: NonNullable<Source["workspaceNotes"]>[number]) => (workspace === "ALL" || noteWs(n) === workspace) && has(n.title, n.body, n.category);
    (data.workspaceNotes ?? []).filter(noteMatches).slice(0, 4).forEach(n => {
      out.push({ key: `n${n.id}`, group: "یادداشت‌ها", title: n.title, sub: n.category, target: { section: "notes", id: n.id }, icon: StickyNote });
    });
    return out;
  }, [q, data, workspace]);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); setOpen(true); } };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, []);

  const pick = (item: Item) => { onPick(item.target); setOpen(false); setQ(""); (document.activeElement as HTMLElement | null)?.blur(); };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { setOpen(false); input.current?.blur(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive(i => Math.min(i + 1, results.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(i => Math.max(i - 1, 0)); }
    else if (e.key === "Enter" && results[active]) { e.preventDefault(); pick(results[active]); }
  };

  const expanded = open && Boolean(q.trim());
  const placeholder = workspace === "PERSONAL"
    ? "جستجو در کارهای شخصی و یادداشت‌ها…"
    : "جستجو در تسک‌ها، پروژه‌ها، شرکت‌ها و یادداشت‌ها…";

  return <div className="global-search" ref={box}>
    <div className="search-box">
      <Search size={16} aria-hidden="true" />
      <input
        ref={input}
        role="combobox"
        aria-label="جستجوی سراسری"
        aria-expanded={expanded}
        aria-controls={listId}
        aria-autocomplete="list"
        value={q}
        placeholder={placeholder}
        onChange={e => { setQ(e.target.value); setActive(0); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      {q
        ? <button type="button" className="icon-button tiny" aria-label="پاک کردن جستجو" onClick={() => { setQ(""); input.current?.focus(); }}><X size={14} /></button>
        : <kbd className="search-kbd" aria-hidden="true">⌘K</kbd>}
    </div>
    {expanded && <div id={listId} role="listbox" className="search-pop">
      {results.length === 0
        ? <div className="search-empty">موردی برای «{q.trim()}» پیدا نشد.</div>
        : <>
          {results.map((r, i) => <div key={r.key}>
            {(i === 0 || results[i - 1].group !== r.group) && <div className="search-group">{r.group}</div>}
            <button type="button" role="option" aria-selected={i === active} className={`search-item ${i === active ? "search-item-active" : ""}`} onMouseEnter={() => setActive(i)} onClick={() => pick(r)}>
              <r.icon size={15} aria-hidden="true" /><span className="search-item-title">{r.title}</span>{r.sub && <small>{r.sub}</small>}
            </button>
          </div>)}
          <div className="search-pop-foot" aria-hidden="true">
            <span><kbd>↑↓</kbd> حرکت</span>
            <span><kbd>Enter</kbd> باز کردن</span>
            <span><kbd>Esc</kbd> بستن</span>
          </div>
        </>}
    </div>}
  </div>;
}
