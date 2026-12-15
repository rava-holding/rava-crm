import { formatMoneyEn } from "@/lib/invoice/format";
import { amountInWords } from "@/lib/money";
import type { InvoiceView } from "@/lib/invoice/types";

export function amountWordsSection(inv: InvoiceView) {
  const payable = inv.totals.payable;
  return `<p class="words">به حروف: <b>${amountInWords(payable)} ریال</b> (معادل <span class="ltr">${formatMoneyEn(payable / 10)}</span> تومان)</p>`;
}