import { describe, expect, it } from "vitest";
import { reportPdfHtml } from "@/lib/pdf";
import { reportSummaryText, reportHtml } from "@/lib/weekly";
import { buildSections, buildTagGroups, groupByTag, groupByTagAll } from "@/lib/portal";
import { parseSectionBy } from "@/lib/tags";

const e = (id: number, minutes: number, tags: string[]) => ({ id, minutes, tags, projectName: "پ", person: "ا", description: `کار ${id}`, workDate: "2026-11-01" }) as never;
const entries = [e(1, 60, ["نوع: جلسه", "درخواست: سهیل", "جریان"]), e(2, 120, ["نوع: توسعه"]), e(3, 30, [])];

function report(sectionBy: string | null) {
  const by = parseSectionBy(sectionBy);
  return {
    company: { id: 1, name: "ش", approvalNotRequired: true }, period: { kind: "month", title: "گزارش ماهانه", label: "آبان", start: "2026-11-01", end: "2026-11-30" },
    entries, totalMinutes: 210, byPerson: [{ name: "ا", minutes: 210 }], byTag: groupByTag(entries), byTagAll: groupByTagAll(entries), tagGroups: buildTagGroups(entries),
    sectionBy: by, sections: by ? buildSections(entries, by) : null, projects: [{ name: "پ", minutes: 210, items: ["x"], moreItems: 0 }], byMonth: [], approvals: [],
    activities: { available: [], included: [] }, completedTasks: [], clientTasksOpen: [], teamTasksNext: [],
    month: { key: "1405-08", label: "آبان", minutes: 210, capMinutes: null, overCap: false, approval: null }, alreadySentAt: null,
  } as never;
}

describe("report rendering", () => {
  it("PDF with sections: headings, subtotal rows, group tables, hidden section tags", () => {
    const html = reportPdfHtml(report("نوع"));
    expect(html).toContain("به تفکیک نوع"); expect(html).toContain("به تفکیک درخواست");
    expect(html.match(/class="sum"/g)).toHaveLength(3);
    expect(html).not.toContain('class="tag">نوع: جلسه');
    expect(html).toContain('class="tag">درخواست: سهیل');
  });
  it("PDF without sections keeps the single detail table", () => {
    const html = reportPdfHtml(report(null));
    expect(html).toContain("جزئیات ورودی‌های ساعت"); expect(html).not.toContain('class="sum"');
  });
  it("summary text and email mention each group", () => {
    const r = report("نوع");
    expect(reportSummaryText(r)).toContain("به تفکیک نوع:");
    expect(reportHtml(r, "", "s")).toContain("به تفکیک نوع");
  });
});
