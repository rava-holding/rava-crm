import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { buildWeeklyReport } from "@/lib/portal";
import { weeklySummaryText } from "@/lib/weekly";
import { renderReportPdf } from "@/lib/pdf";

export const dynamic = "force-dynamic";

// Admin only (guarded by proxy.ts). GET ?companyId=&weekStart= → preview data; &pdf=1 → the PDF itself.
export async function GET(request: NextRequest) {
  try {
    const companyId = Number(request.nextUrl.searchParams.get("companyId")) || 0;
    const weekStart = request.nextUrl.searchParams.get("weekStart") || undefined;
    const report = await buildWeeklyReport(companyId, weekStart);
    if (request.nextUrl.searchParams.get("pdf")) {
      const pdf = await renderReportPdf(report);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(`گزارش-هفتگی-${report.company.name}-${report.week.start}.pdf`)}`, "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ ...report, summary: weeklySummaryText(report) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("report error", error);
    return NextResponse.json({ error: "ساخت گزارش ممکن نشد." }, { status: 500 });
  }
}
