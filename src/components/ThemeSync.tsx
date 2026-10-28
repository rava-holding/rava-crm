"use client";

import { useLayoutEffect } from "react";
import { THEME_KEY } from "@/lib/theme";

// In production React strips the data-theme attribute the <head> script set on <html> while hydrating.
// Re-apply the saved theme right after hydration (before paint) so a refresh keeps dark mode.
export function ThemeSync() {
  useLayoutEffect(() => {
    let pref = "system";
    try { pref = localStorage.getItem(THEME_KEY) ?? "system"; } catch {}
    const dark = pref === "dark" || (pref !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, []);
  return null;
}
