"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Monitor, Moon, Sun } from "lucide-react";
import { THEME_KEY as KEY } from "@/lib/theme";

type Pref = "system" | "light" | "dark";
const listeners = new Set<() => void>();

function readPref(): Pref {
  try { const v = localStorage.getItem(KEY); return v === "light" || v === "dark" ? v : "system"; } catch { return "system"; }
}
function apply(pref: Pref) {
  const dark = pref === "dark" || (pref === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}
function setPref(pref: Pref) {
  try { if (pref === "system") localStorage.removeItem(KEY); else localStorage.setItem(KEY, pref); } catch {}
  apply(pref);
  listeners.forEach(l => l());
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

const next: Record<Pref, Pref> = { system: "light", light: "dark", dark: "system" };
const labels: Record<Pref, string> = { system: "تم: مطابق سیستم", light: "تم: روشن", dark: "تم: تیره" };
const icons = { system: Monitor, light: Sun, dark: Moon };

/** Cycles system → light → dark. The initial theme is set before paint by the inline script in layout.tsx. */
export function ThemeToggle() {
  const pref = useSyncExternalStore(subscribe, readPref, () => "system" as Pref);
  useEffect(() => {
    if (pref !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => apply("system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [pref]);
  const Icon = icons[pref];
  return <button type="button" className="icon-button bordered" data-tip={labels[pref]} aria-label={labels[pref]} onClick={() => setPref(next[pref])}><Icon size={17} /></button>;
}

