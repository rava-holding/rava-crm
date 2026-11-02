// Money helpers shared by client and server. Every amount is in rials (integers).

export type MoneyLine = { quantity: number; unitPrice: number; discount: number; vat: number };
export type MoneyDeduction = { amount: number; refundable?: boolean };

export const lineAmount = (l: MoneyLine) => Math.round(l.quantity * l.unitPrice);
export const lineNet = (l: MoneyLine) => lineAmount(l) - l.discount + l.vat;

export function invoiceTotals(lines: MoneyLine[], deductions: MoneyDeduction[], paid = 0) {
  const gross = lines.reduce((s, l) => s + lineAmount(l), 0);
  const discount = lines.reduce((s, l) => s + l.discount, 0);
  const vat = lines.reduce((s, l) => s + l.vat, 0);
  const total = gross - discount + vat;
  const deducted = deductions.reduce((s, d) => s + d.amount, 0);
  const held = deductions.filter(d => d.refundable !== false).reduce((s, d) => s + d.amount, 0);
  const payable = total - deducted;
  return { gross, discount, vat, total, deducted, held, payable, paid, remaining: Math.max(0, payable - paid) };
}
export type InvoiceTotals = ReturnType<typeof invoiceTotals>;

/** 1380000000 → "۱٬۳۸۰٬۰۰۰٬۰۰۰" */
export const formatRial = (rial: number) => Math.round(rial).toLocaleString("fa-IR");
/** 1380000000 → "۱۳۸٬۰۰۰٬۰۰۰" (toman) */
export const formatToman = (rial: number) => Math.round(rial / 10).toLocaleString("fa-IR");

/** Reads "1,380,000,000", "۱٬۳۸۰٬۰۰۰٬۰۰۰" or 1380000000 as an integer; null when it is not a number. */
export function parseAmount(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input) : null;
  if (typeof input !== "string") return null;
  const s = input.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[,٬\s_]/g, "").replace(/٫/g, ".");
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s));
}

const ONES = ["", "یک", "دو", "سه", "چهار", "پنج", "شش", "هفت", "هشت", "نه", "ده", "یازده", "دوازده", "سیزده", "چهارده", "پانزده", "شانزده", "هفده", "هجده", "نوزده"];
const TENS = ["", "", "بیست", "سی", "چهل", "پنجاه", "شصت", "هفتاد", "هشتاد", "نود"];
const HUNDREDS = ["", "صد", "دویست", "سیصد", "چهارصد", "پانصد", "ششصد", "هفتصد", "هشتصد", "نهصد"];
const SCALES = ["", "هزار", "میلیون", "میلیارد", "تریلیون"];

function under1000(n: number) {
  const parts: string[] = [];
  const h = Math.floor(n / 100), rest = n % 100;
  if (h) parts.push(HUNDREDS[h]);
  if (rest < 20) { if (rest) parts.push(ONES[rest]); }
  else { parts.push(TENS[Math.floor(rest / 10)]); if (rest % 10) parts.push(ONES[rest % 10]); }
  return parts.join(" و ");
}

/** 1380000000 → "یک میلیارد و سیصد و هشتاد میلیون" */
export function amountInWords(value: number): string {
  let n = Math.round(Math.abs(value));
  if (n === 0) return "صفر";
  const groups: string[] = [];
  for (let i = 0; n > 0; i++, n = Math.floor(n / 1000)) {
    const g = n % 1000;
    if (g) groups.unshift(`${under1000(g)}${SCALES[i] ? ` ${SCALES[i]}` : ""}`);
  }
  return `${value < 0 ? "منفی " : ""}${groups.join(" و ")}`;
}
