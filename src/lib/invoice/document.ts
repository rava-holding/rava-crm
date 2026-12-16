import { esc } from "@/lib/email";
import { amountWordsSection } from "@/lib/invoice/sections/amount-words";
import { stampSection, signatureSection } from "@/lib/invoice/sections/footer";
import { invoiceHeader } from "@/lib/invoice/sections/header";
import { itemsSection } from "@/lib/invoice/sections/items";
import { collectNotes, notesSection } from "@/lib/invoice/sections/notes";
import { paymentSection } from "@/lib/invoice/sections/payment";
import { buyerSection, sellerSection } from "@/lib/invoice/sections/party";
import { invoiceStyles } from "@/lib/invoice/styles";
import type { InvoiceView } from "@/lib/invoice/types";

export function invoicePdfHtml(inv: InvoiceView) {
  const notes = collectNotes(inv);
  const pay = paymentSection(inv.seller);
  const bottom = notes.length || pay ? `<div class="bottom">${notesSection(notes)}${pay}</div>` : "";

  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><title>${esc(`${inv.kind} ${inv.number}`)}</title><style>${invoiceStyles()}</style></head><body>
${stampSection(inv.status)}
${invoiceHeader(inv)}
${sellerSection(inv.seller)}
${buyerSection(inv.buyer)}
${itemsSection(inv)}
${amountWordsSection(inv)}
${bottom}
${signatureSection()}
</body></html>`;
}