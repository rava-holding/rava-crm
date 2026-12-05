import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { buildClientReport, buildReport } from "@/lib/portal";
import { reportSummaryText } from "@/lib/weekly";
import { renderReportPdf } from "@/lib/pdf";
import { donutChart, hbarChart, timelineChart, timeBins } from "@/lib/charts";
import type { PeriodKind } from "@/lib/dates";

export const dynamic = "force-dynamic";

const KINDS = ["week", "month", "quarter", "all", "custom"];

// Admin only (guarded by proxy.ts).
// GET ?companyId=&kind=week|month|quarter|all|custom&anchor=&from=&until=&activityIds=1,2&sectionBy=<group|tag:X|project>
//   default → client-safe preview; &internal=1 → internal managerial data (includes person/byPerson); &pdf=1 → client-safe PDF.
export async function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams;
    const kind = (KINDS.includes(q.get("kind") ?? "") ? q.get("kind") : "week") as PeriodKind;
    const companyId = Number(q.get("companyId")) || 0;
    const opts = {
      kind, anchor: q.get("anchor") || q.get("weekStart") || undefined, from: q.get("from") || undefined, until: q.get("until") || undefined,
      activityIds: (q.get("activityIds") ?? "").split(",").map(Number).filter(Boolean), sectionBy: q.get("sectionBy") || undefined,
    };
    if (q.get("pdf")) {
      const report = await buildClientReport(companyId, opts);
      const pdf = await renderReportPdf(report);
      return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(`${report.period.title}-${report.company.name}-${report.period.start}.pdf`)}`, "Cache-Control": "no-store" } });
    }
    const internal = q.get("internal") === "1";
    const internalReport = internal ? await buildReport(companyId, opts) : null;
    const report = internalReport ?? await buildClientReport(companyId, opts);
    const tb = timeBins(report.entries, report.period.start, report.period.end);
    const unitTitle = { day: "ساعت در هر روز", week: "ساعت در هر هفته", month: "ساعت در هر ماه" }[tb.unit];
    const charts = report.totalMinutes > 0 ? {
      timeline: timelineChart(tb.bins, unitTitle),
      ...(internalReport ? { people: internalReport.byPerson.length ? donutChart(internalReport.byPerson, "سهم هر نفر") : "" } : {}),
      projects: report.projects.length ? hbarChart(report.projects.map(p => ({ name: p.name, minutes: p.minutes })), "سهم هر پروژه") : "",
      tags: report.byTag.length ? hbarChart(report.byTag, "به تفکیک برچسب") : "",
    } : null;
    const timeline = { unit: tb.unit, title: unitTitle, bins: tb.bins };
    return NextResponse.json({ ...report, summary: reportSummaryText(report), charts, timeline }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("report error", error);
    return NextResponse.json({ error: "ساخت گزارش ممکن نشد." }, { status: 500 });
  }
}
