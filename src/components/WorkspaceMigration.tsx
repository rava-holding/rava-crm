"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { digits, formatDate } from "@/lib/dates";

type Candidate = { id: number; title: string; dueDate: string; status: string };

type Act = (name: string, payload: Record<string, unknown>, success?: string) => Promise<boolean>;

export function WorkspaceMigrationModal({ candidates, act, onClose, onDone }: { candidates: Candidate[]; act: Act; onClose: () => void; onDone: () => void }) {
  const [picked, setPicked] = useState<Set<number>>(() => new Set(candidates.map(c => c.id)));
  const [busy, setBusy] = useState(false);

  const dismiss = useCallback(() => {
    try { localStorage.setItem("rava.personalMigrationDismissed", "1"); } catch {}
    onClose();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) {
        e.preventDefault();
        dismiss();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, dismiss]);

  const allPicked = picked.size === candidates.length;
  const toggleAll = () => setPicked(allPicked ? new Set() : new Set(candidates.map(c => c.id)));
  const toggle = (id: number) => setPicked(s => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function migrate() {
    if (!picked.size || busy) return;
    setBusy(true);
    try {
      for (const id of picked) {
        const ok = await act("followup.migrateWorkspace", { id, workspaceType: "PERSONAL", includeChildren: true }, undefined);
        if (!ok) return;
      }
      onDone();
      onClose();
    } finally { setBusy(false); }
  }

  return <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) dismiss(); }}>
    <div className="modal-card" role="dialog" aria-modal="true" aria-labelledby="migration-title">
      <div className="modal-top">
        <div>
          <div className="eyebrow">فضای شخصی</div>
          <h2 id="migration-title">انتقال تسک‌های بدون مشتری</h2>
          <p className="migration-lead">این تسک‌ها به هیچ شرکت یا پروژه‌ای متصل نیستند. موارد دلخواه را به فضای شخصی منتقل کنید یا بعداً تصمیم بگیرید.</p>
        </div>
        <button type="button" className="icon-button" aria-label="بستن" disabled={busy} onClick={dismiss}><X size={20} /></button>
      </div>
      <div className="modal-form migration-modal">
        <div className="migration-bar">
          <span className="list-count">{digits(picked.size)} از {digits(candidates.length)} مورد انتخاب شده</span>
          <button type="button" className="inline-link" onClick={toggleAll}>{allPicked ? "لغو انتخاب همه" : "انتخاب همه"}</button>
        </div>
        <ul className="migration-list">{candidates.map(c => <li key={c.id}><label className="migration-item"><input type="checkbox" checked={picked.has(c.id)} onChange={() => toggle(c.id)} /><span className="migration-item-text"><strong>{c.title}</strong><small>{c.dueDate ? formatDate(c.dueDate) : "بدون موعد"} · {c.status}</small></span></label></li>)}</ul>
        <div className="modal-actions">
          <button type="button" className="button-secondary" disabled={busy} onClick={dismiss}>بعداً</button>
          <button type="button" className="button-primary" disabled={busy || !picked.size} onClick={() => void migrate()}>
            {busy ? "در حال انتقال…" : `انتقال ${digits(picked.size)} تسک`} <ArrowLeft size={17} />
          </button>
        </div>
      </div>
    </div>
  </div>;
}
