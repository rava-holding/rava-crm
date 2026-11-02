import { readFileSync } from "node:fs";
import { join } from "node:path";
import { esc } from "@/lib/email";
import { VAZIRMATN_WOFF2_BASE64 } from "@/lib/font-data";
import { C } from "@/lib/brand";
import { toJalaliISO } from "@/lib/dates";
import { amountInWords, formatRial, formatToman, lineAmount, lineNet } from "@/lib/money";
import { renderPdf } from "@/lib/pdf";
import type { getInvoice } from "@/lib/accounting";

// Pre-invoice / invoice PDF: the usual Iranian landscape form (seller, buyer, 8-column item table), in the Rava look.

type Invoice = Awaited<ReturnType<typeof getInvoice>>;

// The issuer is Rava Holding, so the header carries the holding lockup (synced into public/brand by apply-rava-brand.sh).
const LOCKUP = (() => { try { return `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public/brand/rava-lockup.svg")).toString("base64")}`; } catch { return ""; } })();

const fa = (s: string) => s.replace(/\d/g, d => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]);
const jdate = (iso: string) => fa(toJalaliISO(iso).replace(/-/g, "/"));
const num = (n: number) => fa(String(n % 1 ? Number(n.toFixed(2)) : n));
const ltr = (s: string) => `<span class="ltr">${esc(s)}</span>`;
const field = (label: string, value: string, latin = false) => value ? `<span class="k">${label}:</span> ${latin ? ltr(value) : esc(value)}` : "";
const cells = (xs: string[]) => xs.filter(Boolean);

export function invoicePdfHtml(inv: Invoice) {
  const s = inv.seller, b = inv.buyer, t = inv.totals;
  const legalSeller = s.personKind === "حقوقی";
  const sellerRows = [
    cells([field(legalSeller ? "نام شخص حقوقی" : "نام شخص حقیقی", s.name), field(legalSeller ? "شناسهٔ ملی" : "کد ملی", s.nationalId, true), field("کد اقتصادی", s.economicCode, true), field("شمارهٔ ثبت", s.registrationNo, true)]),
    cells([field("نشانی", s.address), field("کد پستی", s.postalCode, true), field("تلفن", s.phone, true), field("ایمیل", s.email, true)]),
  ];
  const buyerRows = [
    cells([field("نام", b.name), field("شناسهٔ ملی", b.nationalId, true), field("کد اقتصادی", b.economicCode, true), field("شمارهٔ ثبت", b.registrationNo, true)]),
    cells([field("نشانی", b.address), field("کد پستی", b.postalCode, true), field("تلفن", b.phone, true)]),
  ];
  const party = (title: string, rows: string[][]) => `<table class="box"><tr><th class="band" colspan="4">${title}</th></tr>${rows.filter(r => r.length).map(r => `<tr>${r.map((c, i) => `<td${i === r.length - 1 && r.length < 4 ? ` colspan="${5 - r.length}"` : ""}>${c}</td>`).join("")}</tr>`).join("")}</table>`;

  const lines = inv.lines.map((l, i) => `<tr><td>${num(i + 1)}</td><td class="desc">${esc(l.description)}</td><td>${num(l.quantity)}</td><td class="n">${formatRial(l.unitPrice)}</td><td class="n">${formatRial(lineAmount(l))}</td><td class="n">${formatRial(l.discount)}</td><td class="n">${formatRial(l.vat)}</td><td class="n">${formatRial(lineNet(l))}</td></tr>`).join("");
  const deductions = inv.deductions.map(d => `<tr class="minus"><td colspan="7" class="lbl">${esc(d.title)}</td><td class="n">(${formatRial(d.amount)})</td></tr>`).join("");
  const notes = [
    ...inv.notes.split("\n").map(x => x.trim()).filter(Boolean),
    s.vatRegistered ? "" : `فروشنده${s.personKind === "حقیقی" ? " شخص حقیقی و" : ""} غیرمشمول مالیات بر ارزش افزوده است.`,
    s.footerNote,
  ].filter(Boolean);
  const pay = s.iban || s.accountNo ? `<div class="pay"><div class="h">اطلاعات پرداخت</div><table>${[
    s.bankName && `<tr><td>بانک</td><td>${esc(s.bankName)}</td></tr>`,
    `<tr><td>به نام</td><td>${esc(s.name)}</td></tr>`,
    s.accountNo && `<tr><td>شمارهٔ حساب</td><td>${ltr(s.accountNo)}</td></tr>`,
    s.iban && `<tr><td>شمارهٔ شبا</td><td>${ltr(s.iban)}</td></tr>`,
  ].filter(Boolean).join("")}</table></div>` : "";
  const stamp = inv.status === "پیش‌نویس" ? "پیش‌نویس" : inv.status === "باطل" ? "باطل" : "";

  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(`${inv.kind} ${inv.number}`)}</title><style>
@font-face { font-family: V; src: url(data:font/woff2;base64,${VAZIRMATN_WOFF2_BASE64}) format("woff2"); font-weight: 100 900; }
@page { size: A4 landscape; margin: 10mm 12mm; }
* { box-sizing: border-box; }
body { font-family: V, Tahoma, sans-serif; color: ${C.text}; font-size: 11.5px; line-height: 1.55; margin: 0; }
.ltr { direction: ltr; unicode-bidi: isolate; }
header { display: flex; justify-content: space-between; align-items: center; padding-bottom: 8px; border-bottom: 2px solid ${C["brand-ink"]}; }
header img { height: 34px; }
header .title { text-align: center; }
h1 { font-size: 20px; font-weight: 700; color: ${C["brand-ink"]}; margin: 0; line-height: 1.3; }
.sub { font-size: 11px; color: ${C["text-muted"]}; }
.meta { font-size: 11px; line-height: 1.8; min-width: 150px; } .meta b { color: ${C["brand-ink"]}; font-weight: 600; }
table { width: 100%; border-collapse: collapse; }
.box { margin-top: 8px; border: 1px solid ${C["border-strong"]}; }
.box th.band { background: ${C["brand-ink"]}; color: ${C["on-brand"]}; font-weight: 500; text-align: center; padding: 3px; }
.box td { padding: 4px 10px; border-top: 1px solid ${C.border}; vertical-align: top; }
.k { color: ${C["text-muted"]}; }
.items { margin-top: 8px; font-size: 11.2px; }
.items th { background: ${C["brand-soft"]}; color: ${C["brand-ink"]}; font-weight: 600; border: 1px solid ${C["border-strong"]}; padding: 5px; text-align: center; line-height: 1.35; }
.items td { border: 1px solid ${C["border-strong"]}; padding: 6px 7px; text-align: center; vertical-align: middle; }
.items td.desc { text-align: right; } .items td.n { white-space: nowrap; font-variant-numeric: tabular-nums; } .items td.lbl { text-align: left; }
.items tr.sum td { background: ${C["surface-2"]}; font-weight: 600; }
.items tr.minus td { color: ${C.danger}; }
.items tr.total td { background: ${C["brand-soft"]}; color: ${C["brand-ink"]}; font-weight: 800; font-size: 13px; }
.words { margin: 5px 0 0; } .words b { color: ${C["brand-ink"]}; }
.bottom { display: flex; gap: 10px; margin-top: 8px; }
.bottom > div { border: 1px solid ${C["border-strong"]}; padding: 5px 10px; }
.notes { flex: 1.6; font-size: 10.6px; } .notes ul { margin: 0; padding: 0 14px 0 0; }
.pay { flex: 1; background: ${C["brand-soft"]}; border-color: ${C["brand-soft"]} !important; } .pay td { padding: 1px 0; } .pay td:first-child { color: ${C["text-muted"]}; width: 32%; }
.h { font-weight: 700; color: ${C["brand-primary"]}; margin-bottom: 2px; }
.sign { display: flex; justify-content: space-around; margin-top: 20px; color: ${C["text-muted"]}; }
.stamp { position: fixed; top: 38%; left: 0; right: 0; text-align: center; font-size: 110px; font-weight: 800; color: ${C.danger}; opacity: .08; transform: rotate(-12deg); }
</style></head><body>
${stamp ? `<div class="stamp">${stamp}</div>` : ""}
<header>
  ${LOCKUP ? `<img src="${LOCKUP}" alt="rava">` : "<span></span>"}
  <div class="title"><h1>${esc(inv.kind)}</h1>${inv.title ? `<div class="sub">${esc(inv.title)}</div>` : ""}</div>
  <div class="meta">شمارهٔ ${esc(inv.kind)}: <b>${ltr(inv.number)}</b><br>تاریخ صدور: <b>${jdate(inv.issueDate)}</b>${inv.kind === "پیش‌فاکتور" && inv.validDays ? `<br>اعتبار: ${num(inv.validDays)} روز` : ""}</div>
</header>
${party("مشخصات فروشنده", sellerRows)}
${party("مشخصات خریدار", buyerRows)}
<table class="items">
  <tr><th style="width:4%">ردیف</th><th>شرح کالا یا خدمات</th><th style="width:6%">تعداد</th><th style="width:12%">مبلغ واحد<br>(ریال)</th><th style="width:12%">مبلغ کل<br>(ریال)</th><th style="width:8%">تخفیف<br>(ریال)</th><th style="width:10%">مالیات و عوارض<br>ارزش افزوده (ریال)</th><th style="width:13%">مبلغ کل پس از کسر<br>تخفیف و مالیات (ریال)</th></tr>
  ${lines}
  <tr class="sum"><td colspan="4" class="lbl">جمع کل</td><td class="n">${formatRial(t.gross)}</td><td class="n">${formatRial(t.discount)}</td><td class="n">${formatRial(t.vat)}</td><td class="n">${formatRial(t.total)}</td></tr>
  ${deductions}
  ${inv.deductions.length ? `<tr class="total"><td colspan="7" class="lbl">خالص قابل پرداخت</td><td class="n">${formatRial(t.payable)}</td></tr>` : ""}
</table>
<p class="words">به حروف: <b>${amountInWords(t.payable)} ریال</b> (معادل ${formatToman(t.payable)} تومان)</p>
${notes.length || pay ? `<div class="bottom">${notes.length ? `<div class="notes"><div class="h">توضیحات</div><ul>${notes.map(n => `<li>${esc(n)}</li>`).join("")}</ul></div>` : ""}${pay}</div>` : ""}
<div class="sign"><div>امضای فروشنده</div><div>مهر و امضای خریدار</div></div>
</body></html>`;
}

export const renderInvoicePdf = (inv: Invoice) => renderPdf(invoicePdfHtml(inv));
