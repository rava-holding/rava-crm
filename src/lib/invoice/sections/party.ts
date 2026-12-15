import { esc } from "@/lib/email";
import { fieldHtml } from "@/lib/invoice/format";
import type { PartyView } from "@/lib/invoice/types";

const row = (cells: string[]) => cells.filter(Boolean);

function partyTable(title: string, rows: string[][]) {
  const body = rows
    .filter(r => r.length)
    .map(r => `<tr>${r.map((c, i) => `<td${i === r.length - 1 && r.length < 4 ? ` colspan="${5 - r.length}"` : ""}>${c}</td>`).join("")}</tr>`)
    .join("");
  return `<table class="box"><tr><th class="band" colspan="4">${esc(title)}</th></tr>${body}</table>`;
}

export function sellerSection(s: PartyView) {
  const legal = s.personKind === "حقوقی";
  const rows = [
    row([
      fieldHtml(legal ? "نام شخص حقوقی" : "نام شخص حقیقی", s.name),
      fieldHtml(legal ? "شناسهٔ ملی" : "کد ملی", s.nationalId, { id: true }),
      fieldHtml("کد اقتصادی", s.economicCode, { id: true }),
      fieldHtml("شمارهٔ ثبت", s.registrationNo, { id: true }),
    ]),
    row([
      fieldHtml("نشانی", s.address, { text: true }),
      fieldHtml("کد پستی", s.postalCode, { id: true }),
      fieldHtml("تلفن", s.phone, { id: true }),
      fieldHtml("ایمیل", s.email, { id: true }),
    ]),
  ];
  return partyTable("مشخصات فروشنده", rows);
}

export function buyerSection(b: PartyView) {
  const rows = [
    row([
      fieldHtml("نام", b.name),
      fieldHtml("شناسهٔ ملی", b.nationalId, { id: true }),
      fieldHtml("کد اقتصادی", b.economicCode, { id: true }),
      fieldHtml("شمارهٔ ثبت", b.registrationNo, { id: true }),
    ]),
    row([
      fieldHtml("نشانی", b.address, { text: true }),
      fieldHtml("کد پستی", b.postalCode, { id: true }),
      fieldHtml("تلفن", b.phone, { id: true }),
    ]),
  ];
  return partyTable("مشخصات خریدار", rows);
}