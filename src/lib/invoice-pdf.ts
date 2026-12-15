import { invoicePdfHtml } from "@/lib/invoice/document";
import { renderPdf } from "@/lib/pdf";
import type { getInvoice } from "@/lib/accounting";

type Invoice = Awaited<ReturnType<typeof getInvoice>>;

export { invoicePdfHtml };
export const renderInvoicePdf = (inv: Invoice) => renderPdf(invoicePdfHtml(inv));