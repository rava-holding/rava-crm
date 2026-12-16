import { esc } from "@/lib/email";
import { ltrIsolate } from "@/lib/invoice/format";
import type { InvoiceView } from "@/lib/invoice/types";

export function paymentSection(s: InvoiceView["seller"]) {
  if (!s.iban?.trim() && !s.accountNo?.trim()) return "";
  const rows = [
    s.bankName?.trim() && `<tr><td>بانک</td><td>${esc(s.bankName)}</td></tr>`,
    `<tr><td>به نام</td><td>${esc(s.name)}</td></tr>`,
    s.accountNo?.trim() && `<tr><td>شمارهٔ حساب</td><td>${ltrIsolate(s.accountNo)}</td></tr>`,
    s.iban?.trim() && `<tr><td>شمارهٔ شبا</td><td>${ltrIsolate(s.iban)}</td></tr>`,
  ].filter(Boolean);
  return `<div class="pay"><div class="h">اطلاعات پرداخت</div><table>${rows.join("")}</table></div>`;
}