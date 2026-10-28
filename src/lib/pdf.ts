import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { esc } from "@/lib/email";
import { VAZIRMATN_WOFF2_BASE64 } from "@/lib/font-data";
import { formatDate, formatHours, relativeLabel } from "@/lib/dates";
import { noteToHtml } from "@/lib/markdown";
import { donutChart, hbarChart, timeBins, timelineChart } from "@/lib/charts";
import { BRAND } from "@/lib/brand";
import type { WeeklyReport } from "@/lib/portal";

// PDF of the weekly report, printed from HTML by a headless Chrome so Persian shaping and RTL are correct.
// Chrome is installed once on the server (CHROME_PATH); on a Mac it falls back to the installed Google Chrome.

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chromePath = () => process.env.CHROME_PATH || (existsSync(MAC_CHROME) ? MAC_CHROME : "");

export function reportPdfHtml(r: WeeklyReport) {
  const rows = [...r.entries].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
  const cap = r.month.capMinutes ? `<div class="chip ${r.month.overCap ? "bad" : ""}">ساعت ${esc(r.month.label)}: ${formatHours(r.month.minutes)} از سقف ${formatHours(r.month.capMinutes)}${r.month.overCap ? " — نیازمند تایید" : ""}</div>` : "";
  const hours = r.totalMinutes > 0;
  const tb = timeBins(r.entries, r.period.start, r.period.end);
  const unitTitle = { day: "ساعت در هر روز", week: "ساعت در هر هفته", month: "ساعت در هر ماه" }[tb.unit];
  const charts = hours ? `<h2>نمودارها</h2><div class="chart">${timelineChart(tb.bins, unitTitle, tb.bins.length > 14 || tb.unit !== "day")}</div>
<div class="grid">${r.byPerson.length ? `<div class="chart">${donutChart(r.byPerson, "سهم هر نفر")}</div>` : ""}<div class="chart">${hbarChart(r.projects.map(p => ({ name: p.name, minutes: p.minutes })), "سهم هر پروژه")}</div></div>` : "";
  const months = r.byMonth.length > 1 ? `<h2>به تفکیک ماه</h2><table><thead><tr><th>ماه</th><th>ساعت</th><th>وضعیت تایید</th></tr></thead><tbody>${r.approvals.map(m => `<tr><td>${esc(m.label)}</td><td class="n">${formatHours(m.minutes)}</td><td>${m.approval ? (m.approval.changedSince ? "پس از تایید تغییر کرده" : `تایید شده توسط ${esc(m.approval.by)}`) : "تایید نشده"}</td></tr>`).join("")}</tbody></table>` : "";
  const acts = r.activities.included.length ? `<h2>گزارش فعالیت‌ها</h2>${r.activities.included.map(a => `<div class="act"><div class="act-h"><b>${esc(a.title)}</b><span>${esc(a.projectName)} · ${formatDate(a.date, true)}</span></div>${noteToHtml(a.content)}</div>`).join("")}` : "";
  const done = r.completedTasks.length ? `<h2>کارهای انجام‌شده</h2><ul class="plain">${r.completedTasks.map(t => `<li>${esc(t.title)}${t.assignee ? ` <span class="muted">— ${esc(t.assignee)}</span>` : ""}</li>`).join("")}</ul>` : "";
  const waiting = r.clientTasksOpen.length ? `<h2>کارهای منتظر کارفرما</h2><ul class="plain">${r.clientTasksOpen.map(t => `<li>${esc(t.title)}${t.dueDate ? ` <span class="muted">— ${esc(relativeLabel(t.dueDate))}</span>` : ""}</li>`).join("")}</ul>` : "";
  const next = r.teamTasksNext.length ? `<h2>کارهای پیش‌رو از سمت ما</h2><ul class="plain">${r.teamTasksNext.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>
@font-face { font-family: V; src: url(data:font/woff2;base64,${VAZIRMATN_WOFF2_BASE64}) format("woff2"); font-weight: 100 900; }
@page { size: A4; margin: 16mm 14mm; }
* { box-sizing: border-box; } body { font-family: V, Tahoma, sans-serif; color: #1c2629; font-size: 11.5px; line-height: 1.9; margin: 0; }
h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 14px; margin: 20px 0 8px; break-after: avoid; } .sub { color: #66747a; margin: 0 0 14px; } .muted { color: #8b979b; }
.top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 14px; }
.brand { color: #0f766e; font-weight: 700; } .total { font-size: 22px; font-weight: 800; color: #0f766e; }
.chip { display: inline-block; background: #e3f3f0; color: #0b5f58; border-radius: 8px; padding: 3px 12px; margin: 0 0 8px; } .chip.bad { background: #fdeceb; color: #a1302b; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
.chart { border: 1px solid #e3e8e8; border-radius: 10px; padding: 10px 12px; break-inside: avoid; }
table { width: 100%; border-collapse: collapse; } th { text-align: right; color: #66747a; font-weight: 600; font-size: 10.5px; padding: 6px 8px; border-bottom: 1px solid #cfd8d8; }
td { padding: 6px 8px; border-bottom: 1px solid #e8eded; vertical-align: top; } td.n { white-space: nowrap; font-weight: 700; text-align: left; }
tr { break-inside: avoid; } .foot { margin-top: 22px; color: #8b979b; font-size: 10px; }
.act { border: 1px solid #e3e8e8; border-radius: 10px; padding: 10px 14px; margin: 0 0 10px; } .act-h { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid #eef1f1; padding-bottom: 5px; margin-bottom: 6px; } .act-h span { color: #8b979b; font-size: 10.5px; }
.act h4 { font-size: 12.5px; margin: 10px 0 2px; color: #0b5f58; } .act p { margin: 3px 0; } .act ul { margin: 3px 0; padding: 0 18px 0 0; } .act li { margin: 1px 0; } .act code { background: #f1f4f4; border-radius: 4px; padding: 0 4px; font-size: 10.5px; }
ul.plain { margin: 0; padding: 0 18px 0 0; }
</style></head><body>
<div class="top"><div><div class="brand">${esc(BRAND.name)}</div><h1>${esc(r.period.title)} ${esc(r.company.name)}</h1><p class="sub" style="margin:0">${esc(r.period.label)}</p></div>${hours ? `<div style="text-align:left"><div class="sub" style="margin:0">مجموع ساعت</div><div class="total">${formatHours(r.totalMinutes)}</div></div>` : ""}</div>
${hours ? `${cap}${charts}${months}` : ""}
${acts}${done}${waiting}${next}
${rows.length ? `<h2>جزئیات ورودی‌های ساعت</h2><table><thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th></tr></thead><tbody>
${rows.map(e => `<tr><td>${formatDate(e.workDate)}</td><td>${esc(e.person)}</td><td>${esc(e.projectName)}</td><td class="n">${formatHours(e.minutes)}</td><td>${esc(e.description || "—")}</td></tr>`).join("")}
</tbody></table>` : ""}
${!hours && !acts && !done ? '<p class="sub">در این بازه ساعت یا فعالیتی برای گزارش ثبت نشده است.</p>' : ""}
<div class="foot">تولیدشده توسط ${esc(BRAND.name)}</div></body></html>`;
}

let queue: Promise<unknown> = Promise.resolve();

/** Renders HTML to a PDF buffer. One at a time (the server is small), with a hard timeout. */
export function renderPdf(html: string): Promise<Buffer> {
  const job = queue.then(async () => {
    const executablePath = chromePath();
    if (!executablePath) throw new Error("Chrome برای ساخت PDF نصب نشده است (CHROME_PATH).");
    // chrome-headless-shell (installed on the server) needs the "shell" mode; a full Chrome (Mac) uses the new headless.
    const browser = await puppeteer.launch({ executablePath, headless: executablePath.includes("headless-shell") ? "shell" : true, args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--disable-extensions", "--font-render-hinting=none"] });
    const killer = setTimeout(() => { void browser.close().catch(() => {}); }, 45_000);
    try {
      const page = await browser.newPage();
      await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
    } finally { clearTimeout(killer); await browser.close().catch(() => {}); }
  });
  queue = job.catch(() => {});
  return job;
}

export const renderReportPdf = (r: WeeklyReport) => renderPdf(reportPdfHtml(r));
