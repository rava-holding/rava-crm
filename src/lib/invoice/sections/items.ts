import { esc } from "@/lib/email";
import { formatDisplayText, formatMoneyEn, formatQuantityEn, moneyCell } from "@/lib/invoice/format";
import { lineAmount, lineNet } from "@/lib/money";
import type { InvoiceView } from "@/lib/invoice/types";

const TH = `<thead><tr>
<th style="width:4%">ردیف</th>
<th>شرح کالا یا خدمات</th>
<th style="width:6%">تعداد</th>
<th style="width:11%">مبلغ واحد<br>(ریال)</th>
<th style="width:11%">مبلغ کل<br>(ریال)</th>
<th style="width:8%">تخفیف<br>(ریال)</th>
<th style="width:10%">مالیات و عوارض<br>(ریال)</th>
<th style="width:12%">مبلغ نهایی<br>(ریال)</th>
</tr></thead>`;

export function itemsSection(inv: InvoiceView) {
  const t = inv.totals;
  const lines = inv.lines
    .map((l, i) => `<tr>
<td><span class="ltr">${formatQuantityEn(i + 1)}</span></td>
<td class="desc">${esc(formatDisplayText(l.description))}</td>
<td><span class="ltr">${formatQuantityEn(l.quantity)}</span></td>
${moneyCell(l.unitPrice)}
${moneyCell(lineAmount(l))}
${moneyCell(l.discount)}
${moneyCell(l.vat)}
${moneyCell(lineNet(l))}
</tr>`)
    .join("");
  const deductions = inv.deductions
    .map(d => `<tr class="minus"><td colspan="7" class="lbl">${esc(formatDisplayText(d.title))}</td><td class="n"><span class="ltr">(${formatMoneyEn(d.amount)})</span></td></tr>`)
    .join("");
  const payableRow = inv.deductions.length
    ? `<tr class="total"><td colspan="7" class="lbl">خالص قابل پرداخت</td><td class="n"><span class="ltr">${formatMoneyEn(t.payable)}</span></td></tr>`
    : "";

  return `<table class="items">${TH}<tbody>
${lines}
<tr class="sum"><td colspan="4" class="lbl">جمع کل</td>
<td class="n"><span class="ltr">${formatMoneyEn(t.gross)}</span></td>
<td class="n"><span class="ltr">${formatMoneyEn(t.discount)}</span></td>
<td class="n"><span class="ltr">${formatMoneyEn(t.vat)}</span></td>
<td class="n"><span class="ltr">${formatMoneyEn(t.total)}</span></td></tr>
${deductions}
${payableRow}
</tbody></table>`;
}