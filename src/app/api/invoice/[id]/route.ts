import { demand, denied as forbidden } from "@/db";
import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { getInvoice } from "@/lib/accounting";
import { invoicePdfHtml, renderInvoicePdf } from "@/lib/invoice-pdf";
import { withStaff } from "@/lib/route-auth";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return withStaff(request, () => get(request, { params }));
}
async function get(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {

  try {
    const inv = await getInvoice(Number((await params).id) || 0);
    const q = request.nextUrl.searchParams;
    if (q.get("html") || q.get("pdf")) await demand("finance.export",inv.projectId,inv.companyId);
    if (q.get("html")) return new Response(invoicePdfHtml(inv), { headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; sandbox; base-uri 'none'", "X-Content-Type-Options": "nosniff" } });
    if (q.get("pdf")) {
      const pdf = await renderInvoicePdf(inv);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${q.get("download") ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(`${inv.kind}-${inv.number}.pdf`).replace(/'/g, "%27")}`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    }
    return NextResponse.json(inv, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (forbidden(error)) throw error;
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("invoice error", error);
    return NextResponse.json({ error: "ساخت فاکتور ممکن نشد." }, { status: 500 });
  }
}
