"use client";

import { useState } from "react";
import type { KeyboardEvent } from "react";
import { X } from "lucide-react";

const MAX_TAGS = 5;
const MAX_LENGTH = 30;

/** Chip input for time-entry tags: type + Enter (or comma) to add, click a suggestion to reuse an existing tag. */
export function TagInput({ value, onChange, suggestions }: { value: string[]; onChange: (tags: string[]) => void; suggestions: string[] }) {
  const [draft, setDraft] = useState("");
  const add = (raw: string) => {
    const tag = raw.replace(/\s+/g, " ").trim().slice(0, MAX_LENGTH);
    setDraft("");
    if (!tag || value.includes(tag) || value.length >= MAX_TAGS) return;
    onChange([...value, tag]);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === "," || e.key === "،") { e.preventDefault(); add(draft); }
    else if (e.key === "Backspace" && !draft && value.length) onChange(value.slice(0, -1));
  };
  const free = suggestions.filter(s => !value.includes(s)).slice(0, 8);
  return <div className="tag-input">
    <div className="tag-box">
      {value.map(t => <span className="tag-chip" key={t}>{t}<button type="button" aria-label={`حذف برچسب ${t}`} onClick={() => onChange(value.filter(x => x !== t))}><X size={12} /></button></span>)}
      {value.length < MAX_TAGS && <input placeholder={value.length ? "" : "مثلاً جریان — با Enter اضافه شود"} value={draft} maxLength={MAX_LENGTH} onChange={e => setDraft(e.target.value)} onKeyDown={onKey} onBlur={() => add(draft)} />}
    </div>
    {free.length > 0 && <div className="tag-suggest">{free.map(s => <button type="button" className="tag-chip soft" key={s} onClick={() => add(s)}>+ {s}</button>)}</div>}
  </div>;
}

/** Read-only tag chips for tables. */
export function TagChips({ tags }: { tags: string[] }) {
  return tags.length ? <>{tags.map(t => <span className="tag-chip" key={t}>{t}</span>)}</> : null;
}
