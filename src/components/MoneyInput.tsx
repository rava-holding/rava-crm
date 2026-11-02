"use client";

import { formatRial, formatToman, parseAmount } from "@/lib/money";

/** Rial amount field: groups digits while typing and shows the toman equivalent under it. Value is a plain number (or "" when empty). */
export function MoneyInput({ value, onChange, placeholder = "مبلغ به ریال", required, hint = true }: { value: number | ""; onChange: (value: number | "") => void; placeholder?: string; required?: boolean; hint?: boolean }) {
  return <>
    <input inputMode="numeric" dir="ltr" className="money-input" required={required} placeholder={placeholder} value={value === "" ? "" : formatRial(value)}
      onChange={e => { const raw = e.target.value.trim(); if (!raw) return onChange(""); const n = parseAmount(raw); if (n !== null && n >= 0) onChange(n); }} />
    {hint && value !== "" && value > 0 && <small className="money-hint">{formatToman(value)} تومان</small>}
  </>;
}
