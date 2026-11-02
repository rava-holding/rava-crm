import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { getInvoice } from "@/lib/accounting";
import { invoicePdfHtml, renderInvoicePdf } from "@/lib/invoice-pdf";

export const dynamic = "force-dynamic";

// Admin only (guarded by proxy.ts). GET → the invoice as JSON; ?pdf=1 → the PDF; ?html=1 → the printable HTML (preview).
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const inv = await getInvoice(Number((await params).id) || 0);
    const q = request.nextUrl.searchParams;
    if (q.get("html")) return new Response(invoicePdfHtml(inv), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
    if (q.get("pdf")) {
      const pdf = await renderInvoicePdf(inv);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(`${inv.kind}-${inv.number}.pdf`)}`, "Cache-Control": "no-store" } });
    }
    return NextResponse.json(inv, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("invoice error", error);
    return NextResponse.json({ error: "ساخت فاکتور ممکن نشد." }, { status: 500 });
  }
}
