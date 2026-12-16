import { readFileSync } from "node:fs";
import { join } from "node:path";
import { esc } from "@/lib/email";
import { formatJalaliDateSlash, formatValidityMeta, ltrRaw } from "@/lib/invoice/format";
import type { InvoiceView } from "@/lib/invoice/types";

const LOCKUP = (() => {
  try {
    return `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public/brand/rava-lockup.svg")).toString("base64")}`;
  } catch {
    return "";
  }
})();

export function invoiceHeader(inv: InvoiceView) {
  const validity =
    inv.kind === "پیش‌فاکتور" && inv.validDays
      ? `<br>اعتبار: <b>${formatValidityMeta(inv.issueDate, inv.validDays)}</b>`
      : "";
  return `<header>
  ${LOCKUP ? `<img src="${LOCKUP}" alt="rava">` : "<span></span>"}
  <div class="title"><h1>${esc(inv.kind)}</h1>${inv.title ? `<div class="sub">${esc(inv.title)}</div>` : ""}</div>
  <div class="meta">شمارهٔ ${esc(inv.kind)}: <b>${ltrRaw(inv.number)}</b><br>تاریخ صدور: <b>${formatJalaliDateSlash(inv.issueDate)}</b>${validity}</div>
</header>`;
}