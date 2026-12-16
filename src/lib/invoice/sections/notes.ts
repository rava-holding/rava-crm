import { esc } from "@/lib/email";
import { formatDisplayText } from "@/lib/invoice/format";
import type { InvoiceView } from "@/lib/invoice/types";

function vatRegistered(s: InvoiceView["seller"]) {
  return s.vatRegistered === "1" || s.vatRegistered === "true";
}

export function collectNotes(inv: InvoiceView) {
  const s = inv.seller;
  return [
    ...inv.notes.split("\n").map(x => x.trim()).filter(Boolean),
    vatRegistered(s) ? "" : `فروشنده${s.personKind === "حقیقی" ? " شخص حقیقی و" : ""} غیرمشمول مالیات بر ارزش افزوده است.`,
    s.footerNote?.trim() ?? "",
  ].filter(Boolean);
}

export function notesSection(notes: string[]) {
  if (!notes.length) return "";
  return `<div class="notes"><div class="h">توضیحات</div><ul>${notes.map(n => `<li>${esc(formatDisplayText(n))}</li>`).join("")}</ul></div>`;
}