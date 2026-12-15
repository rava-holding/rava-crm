import { addDaysFromISO, toJalaliISO, toLatinDigits } from "@/lib/dates";
import { esc } from "@/lib/email";

const moneyFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const qtyFmt = new Intl.NumberFormat("en-US", { maximumFractionDigits: 2 });

/** Latin thousands-separated rials for invoice PDF. */
export function formatMoneyEn(rial: number) {
  return moneyFmt.format(Math.round(rial));
}

export function formatQuantityEn(n: number) {
  return qtyFmt.format(n % 1 ? Number(n.toFixed(2)) : n);
}

/** Jalali date as 1405/09/24 with Latin digits. */
export function formatJalaliDateSlash(iso: string) {
  const j = toJalaliISO(iso);
  return j ? toLatinDigits(j).replace(/-/g, "/") : "";
}

export function formatValidityMeta(issueDate: string, validDays: number) {
  if (!validDays) return "";
  const until = formatJalaliDateSlash(addDaysFromISO(issueDate, validDays));
  return until ? `${until} (${formatQuantityEn(validDays)} روز)` : `${formatQuantityEn(validDays)} روز`;
}

/** IDs and bank fields: Latin digits only, no thousands separators, keep leading zeros. */
export function formatPlainId(value: string) {
  return toLatinDigits(value.trim());
}

/** Persian/Arabic digits → Latin inside client-facing dynamic text. */
export function formatDisplayText(text: string) {
  return toLatinDigits(text);
}

export function ltrIsolate(text: string) {
  return `<span class="ltr">${esc(formatPlainId(text))}</span>`;
}

export function ltrRaw(text: string) {
  return `<span class="ltr">${esc(toLatinDigits(text))}</span>`;
}

export function moneyCell(rial: number) {
  return `<td class="n"><span class="ltr">${formatMoneyEn(rial)}</span></td>`;
}

export function fieldHtml(label: string, value: string, { id = false, text = false } = {}) {
  if (!value?.trim()) return "";
  const v = text ? esc(formatDisplayText(value)) : id ? ltrIsolate(value) : esc(value);
  return `<span class="k">${label}:</span> ${v}`;
}