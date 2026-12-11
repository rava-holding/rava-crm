"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { normalizeSearch } from "@/lib/tags";

// The project's own dropdowns. Never use the browser's native <select>/<datalist> (see CLAUDE.md).

export type Option = { value: string; label: string; tone?: "primary" | "success" | "warning" | "danger" | "muted" | "faint" };

type Place = { left: number; width: number; top?: number; bottom?: number; maxHeight: number };

/** Positions a fixed popover under (or above) its trigger and keeps it safely inside viewport bounds. */
function usePopover(
  open: boolean,
  close: () => void,
  trigger: React.RefObject<HTMLElement | null>,
  pop: React.RefObject<HTMLElement | null>,
  minWidth = 148,
) {
  const [place, setPlace] = useState<Place | null>(null);
  useLayoutEffect(() => {
    if (!open || !trigger.current) return;
    const compute = () => {
      const r = trigger.current!.getBoundingClientRect();
      const width = Math.min(Math.max(r.width, minWidth), window.innerWidth - 16);
      // Anchor flush to the inline-start (right edge in RTL) of the trigger when wider than the trigger.
      const isRtl = getComputedStyle(trigger.current!).direction === "rtl";
      const preferredLeft = isRtl ? r.right - width : r.left;
      const left = Math.max(8, Math.min(preferredLeft, window.innerWidth - width - 8));
      const below = window.innerHeight - r.bottom - 12, above = r.top - 12;
      const up = below < 210 && above > below;
      setPlace({
        left,
        width,
        maxHeight: Math.max(150, Math.min(300, up ? above : below)),
        ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }),
      });
    };
    compute();
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (!trigger.current?.contains(t) && !pop.current?.contains(t)) close(); };
    const onScroll = (e: Event) => { if (!pop.current?.contains(e.target as Node)) close(); };
    document.addEventListener("mousedown", onDown);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", compute);
    return () => { document.removeEventListener("mousedown", onDown); window.removeEventListener("scroll", onScroll, true); window.removeEventListener("resize", compute); };
  }, [open, close, trigger, pop, minWidth]);
  return place;
}
const style = (p: Place): CSSProperties => ({ position: "fixed", left: p.left, width: p.width, top: p.top, bottom: p.bottom, maxHeight: p.maxHeight });

export function Select({ value, onChange, options, placeholder = "انتخاب کنید", required, disabled, searchable, className = "", minPopWidth, ariaLabel }: {
  value: string; onChange: (value: string) => void; options: Option[]; placeholder?: string; required?: boolean; disabled?: boolean; searchable?: boolean; className?: string; minPopWidth?: number; ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const listId = useId();
  const close = useMemo(() => () => { setOpen(false); setQuery(""); }, []);
  const place = usePopover(open, close, trigger, pop, minPopWidth);
  const normQuery = normalizeSearch(query.trim());
  const shown = useMemo(() => options.filter(o => !normQuery || normalizeSearch(o.label).includes(normQuery)), [options, normQuery]);
  const selected = options.find(o => o.value === value);
  const withSearch = searchable ?? options.length > 7;

  useEffect(() => { if (open) pop.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" }); }, [open, active]);

  function openList() { if (disabled) return; setActive(Math.max(0, shown.findIndex(o => o.value === value))); setOpen(true); }
  function pick(o: Option) { onChange(o.value); close(); trigger.current?.focus(); }
  function onKey(e: KeyboardEvent) {
    if (e.key === "Escape" && open) { e.preventDefault(); e.stopPropagation(); close(); trigger.current?.focus(); return; }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (!open) return openList(); setActive(i => Math.min(shown.length - 1, Math.max(0, i + (e.key === "ArrowDown" ? 1 : -1)))); }
    else if ((e.key === "Enter" || e.key === " ") && open && shown[active] && !(e.key === " " && withSearch)) { e.preventDefault(); pick(shown[active]); }
    else if ((e.key === "Enter" || e.key === " ") && !open && e.target === trigger.current) { e.preventDefault(); openList(); }
    else if (e.key === "Home" && open) { e.preventDefault(); setActive(0); }
    else if (e.key === "End" && open) { e.preventDefault(); setActive(shown.length - 1); }
  }

  return <div className={`sel ${className}`} onKeyDown={onKey}>
    <button ref={trigger} type="button" className={`sel-trigger ${open ? "open" : ""} ${selected ? "" : "placeholder"}`} disabled={disabled} aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} aria-controls={listId} onClick={() => (open ? close() : openList())}>
      <span className="sel-val">
        {selected?.tone && <i className={`sel-dot sel-dot-${selected.tone}`} aria-hidden="true" />}
        <span>{selected ? selected.label : placeholder}</span>
      </span>
      <ChevronDown size={15} aria-hidden="true" />
    </button>
    {required && <input className="sel-proxy" tabIndex={-1} aria-hidden required value={value} onChange={() => {}} />}
    {open && place && <div ref={pop} id={listId} role="listbox" className="sel-pop" style={style(place)}>
      {withSearch && <div className="sel-search"><input aria-label="جستجو در گزینه‌ها" autoFocus placeholder="جستجو..." value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} /></div>}
      <div className="sel-list">{shown.length ? shown.map((o, i) => <div key={o.value} data-i={i} role="option" aria-selected={o.value === value} className={`sel-opt ${i === active ? "active" : ""} ${o.value === value ? "selected" : ""}`} onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); pick(o); }}><span className="sel-val">{o.tone && <i className={`sel-dot sel-dot-${o.tone}`} aria-hidden="true" />}<span>{o.label}</span></span>{o.value === value && <Check size={15} aria-hidden="true" />}</div>) : <div className="sel-empty">موردی پیدا نشد</div>}</div>
    </div>}
  </div>;
}

/** Text input with a styled suggestion list (replaces <input list> + <datalist>). Free text is allowed. */
export function ComboInput({ value, onChange, suggestions, placeholder, required, className = "", ariaLabel }: {
  value: string; onChange: (value: string) => void; suggestions: string[]; placeholder?: string; required?: boolean; className?: string; ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const input = useRef<HTMLInputElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const close = useMemo(() => () => setOpen(false), []);
  const place = usePopover(open, close, input, pop, 140);
  const normVal = normalizeSearch(value.trim());
  const shown = suggestions.filter(s => s !== value && (!normVal || normalizeSearch(s).includes(normVal)));
  return <div className={`sel ${className}`}>
    <input ref={input} className="sel-input" aria-label={ariaLabel} required={required} placeholder={placeholder} value={value} autoComplete="off"
      onFocus={() => setOpen(true)} onChange={e => { onChange(e.target.value); setOpen(true); setActive(-1); }}
      onKeyDown={e => {
        if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setActive(i => Math.min(shown.length - 1, i + 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setActive(i => Math.max(0, i - 1)); }
        else if (e.key === "Enter" && open && shown[active]) { e.preventDefault(); onChange(shown[active]); setOpen(false); }
        else if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); }
      }} />
    {open && shown.length > 0 && place && <div ref={pop} role="listbox" className="sel-pop" style={style(place)}><div className="sel-list">{shown.map((s, i) => <div key={s} role="option" aria-selected={false} className={`sel-opt ${i === active ? "active" : ""}`} onMouseEnter={() => setActive(i)} onMouseDown={e => { e.preventDefault(); onChange(s); setOpen(false); }}><span>{s}</span></div>)}</div></div>}
  </div>;
}
