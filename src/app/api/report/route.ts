import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { buildReport } from "@/lib/portal";
import { reportSummaryText } from "@/lib/weekly";
import { renderReportPdf } from "@/lib/pdf";
import type { PeriodKind } from "@/lib/dates";

export const dynamic = "force-dynamic";

const KINDS = ["week", "month", "quarter", "all", "custom"];

// Admin only (guarded by proxy.ts).
// GET ?companyId=&kind=week|month|quarter|all|custom&anchor=&from=&until=&activityIds=1,2  → preview data; &pdf=1 → the PDF itself.
export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams;
    const kind = (KINDS.includes(q.get("kind") ?? "") ? q.get("kind") : "week") as PeriodKind;
    const report = await buildReport(Number(q.get("companyId")) || 0, {
      kind, anchor: q.get("anchor") || q.get("weekStart") || undefined, from: q.get("from") || undefined, until: q.get("until") || undefined,
      activityIds: (q.get("activityIds") ?? "").split(",").map(Number).filter(Boolean),
    });
    if (q.get("pdf")) {
      const pdf = await renderReportPdf(report);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(`${report.period.title}-${report.company.name}-${report.period.start}.pdf`)}`, "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ ...report, summary: reportSummaryText(report) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("report error", error);
    return NextResponse.json({ error: "ساخت گزارش ممکن نشد." }, { status: 500 });
  }
}
