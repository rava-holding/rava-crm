import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { esc } from "@/lib/email";
import { VAZIRMATN_WOFF2_BASE64 } from "@/lib/font-data";
import { formatDate, formatHours, relativeLabel } from "@/lib/dates";
import { noteToHtml } from "@/lib/markdown";
import { hbarChart, timeBins, timelineChart } from "@/lib/charts";
import { BRAND, C } from "@/lib/brand";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { toClientReport, type ClientReport, type WeeklyReport } from "@/lib/portal";
import { isSectionTag } from "@/lib/tags";

// Brand mark inlined into the PDF header (file is synced from rava-brand into public/brand).
const MARK = (() => { try { return `data:image/svg+xml;base64,${readFileSync(join(process.cwd(), "public/brand/mark-compact.svg")).toString("base64")}`; } catch { return ""; } })();

// PDF of the weekly report, printed from HTML by a headless Chrome so Persian shaping and RTL are correct.
// Chrome is installed once on the server (CHROME_PATH); on a Mac it falls back to the installed Google Chrome.

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chromePath = () => process.env.CHROME_PATH || (existsSync(MAC_CHROME) ? MAC_CHROME : "");

export function reportPdfHtml(input: ClientReport | WeeklyReport) {
  const r = toClientReport(input);
  const rows = [...r.entries].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
  const cap = r.month.capMinutes ? `<div class="chip ${r.month.overCap ? "bad" : ""}">ساعت ${esc(r.month.label)}: ${formatHours(r.month.minutes)} از سقف ${formatHours(r.month.capMinutes)}${r.month.overCap && !r.company.approvalNotRequired ? " — نیازمند تایید" : ""}</div>` : "";
  const hours = r.totalMinutes > 0;
  const tb = timeBins(r.entries, r.period.start, r.period.end);
  const unitTitle = { day: "ساعت در هر روز", week: "ساعت در هر هفته", month: "ساعت در هر ماه" }[tb.unit];
  const charts = hours ? `<h2>نمودارها</h2><div class="chart">${timelineChart(tb.bins, unitTitle)}</div>${r.projects.length > 1 ? `\n<div class="chart" style="margin-top:12px">${hbarChart(r.projects.map(p => ({ name: p.name, minutes: p.minutes })), "سهم هر پروژه", 680)}</div>` : ""}` : "";
  const months = r.byMonth.length > 1 && !r.company.approvalNotRequired ? `<h2>به تفکیک ماه</h2><table><thead><tr><th>ماه</th><th class="n">ساعت</th><th>وضعیت تایید</th></tr></thead><tbody>${r.approvals.map(m => `<tr><td>${esc(m.label)}</td><td class="n">${formatHours(m.minutes)}</td><td>${m.approval ? (m.approval.changedSince ? "پس از تایید تغییر کرده" : `تایید شده توسط ${esc(m.approval.by)}`) : "تایید نشده"}</td></tr>`).join("")}</tbody></table>` : "";
  const overlapNote = '<p class="muted" style="margin:4px 0 0">ورودی دارای چند مقدار، زیر هر مقدار شمرده می‌شود.</p>';
  const groupTables = r.tagGroups.map(g => `<h2>به تفکیک ${esc(g.group)}</h2><table class="small"><thead><tr><th>${esc(g.group)}</th><th class="n">ساعت</th></tr></thead><tbody>${g.rows.map(t => `<tr><td>${esc(t.name)}</td><td class="n">${formatHours(t.minutes)}</td></tr>`).join("")}${g.missingMinutes ? `<tr><td class="muted">بدون ${esc(g.group)}</td><td class="n">${formatHours(g.missingMinutes)}</td></tr>` : ""}</tbody></table>${g.hasOverlap ? overlapNote : ""}`).join("");
  const tagTable = r.byTag.length ? `<h2>به تفکیک برچسب</h2><table class="small"><thead><tr><th>برچسب</th><th class="n">ساعت</th></tr></thead><tbody>${r.byTag.map(t => `<tr><td>${esc(t.name)}</td><td class="n">${formatHours(t.minutes)}</td></tr>`).join("")}</tbody></table>${r.byTag.length > 1 && r.entries.some(e => e.tags.length > 1) ? '<p class="muted" style="margin:4px 0 0">ورودی دارای چند برچسب، زیر هر برچسب شمرده می‌شود.</p>' : ""}` : "";
  // Summary cards: total + up to three projects (max four cards).
  const cards = hours ? `<div class="cards"><div class="card"><div class="muted">مجموع ساعت</div><b>${formatHours(r.totalMinutes)}</b></div>${r.projects.slice(0, 3).map(p => `<div class="card"><div class="muted">${esc(p.name)}</div><b>${formatHours(p.minutes)}</b></div>`).join("")}</div>` : "";
  // Client PDFs never include the internal team-member column, giving 62% width to work descriptions.
  const th = '<colgroup><col style="width:12%"><col style="width:18%"><col style="width:8%"><col></colgroup><thead><tr><th>تاریخ</th><th>پروژه</th><th class="n">ساعت</th><th>شرح کار</th></tr></thead>';
  const rowHtml = (e: (typeof rows)[number]) => `<tr><td class="nw">${formatDate(e.workDate)}</td><td>${esc(e.projectName)}</td><td class="n">${formatHours(e.minutes)}</td><td>${esc(e.description || "—")}${e.tags.filter(t => !isSectionTag(t, r.sectionBy)).map(t => ` <span class="tag">${esc(t)}</span>`).join("")}</td></tr>`;
  const details = !rows.length ? "" : r.sections?.length
    ? r.sections.map(sec => `<h2>${esc(sec.name)} <span class="muted">— ${formatHours(sec.minutes)} ساعت</span></h2><table class="det">${th}<tbody>${[...sec.entries].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id).map(rowHtml).join("")}<tr class="sum"><td colspan="2">جمع</td><td class="n">${formatHours(sec.minutes)}</td><td></td></tr></tbody></table>`).join("")
    : `<h2>جزئیات ورودی‌های ساعت</h2><table class="det">${th}<tbody>${rows.map(rowHtml).join("")}</tbody></table>`;
  const acts = r.activities.included.length ? `<h2>گزارش فعالیت‌ها</h2>${r.activities.included.map(a => `<div class="act"><div class="act-h"><b>${esc(a.title)}</b><span>${esc(a.projectName)} · ${formatDate(a.date, true)}</span></div>${noteToHtml(a.content)}</div>`).join("")}` : "";
  const done = r.completedTasks.length ? `<h2>کارهای انجام‌شده</h2><ul class="plain">${r.completedTasks.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  const waiting = r.clientTasksOpen.length ? `<h2>کارهای منتظر کارفرما</h2><ul class="plain">${r.clientTasksOpen.map(t => `<li>${esc(t.title)}${t.dueDate ? ` <span class="muted">— ${esc(relativeLabel(t.dueDate))}</span>` : ""}</li>`).join("")}</ul>` : "";
  const next = r.teamTasksNext.length ? `<h2>کارهای پیش‌رو از سمت ما</h2><ul class="plain">${r.teamTasksNext.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>
@font-face { font-family: V; src: url(data:font/woff2;base64,${VAZIRMATN_WOFF2_BASE64}) format("woff2"); font-weight: 100 900; }
@page { size: A4; margin: 16mm 14mm; }
* { box-sizing: border-box; } body { font-family: V, Tahoma, sans-serif; color: ${C.text}; font-size: 11.5px; line-height: 1.9; margin: 0; }
h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 14px; margin: 20px 0 8px; break-after: avoid; } .sub { color: ${C["text-muted"]}; margin: 0 0 14px; break-after: avoid; } .muted { color: ${C["text-muted"]}; }
.top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid ${C["brand-primary"]}; padding-bottom: 10px; margin-bottom: 14px; }
.brand { color: ${C["brand-ink"]}; display: flex; align-items: center; gap: 8px;  font-weight: 700; } .total { font-size: 22px; font-weight: 800; color: ${C["brand-primary"]}; }
.chip { display: inline-block; background: ${C["brand-soft"]}; color: ${C["brand-primary-hover"]}; border-radius: 8px; padding: 3px 12px; margin: 0 0 8px; } .chip.bad { background: ${C["danger-bg"]}; color: ${C.danger}; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; margin-top: 12px; }
.chart { border: 1px solid ${C.border}; border-radius: 10px; padding: 10px 12px; break-inside: avoid; }
table { width: 100%; border-collapse: collapse; } th { text-align: right; color: ${C["text-muted"]}; font-weight: 600; font-size: 10.5px; padding: 6px 8px; border-bottom: 1px solid ${C["border-strong"]}; }
td { padding: 6px 8px; border-bottom: 1px solid ${C.border}; vertical-align: top; } td.n, th.n { white-space: nowrap; text-align: left; width: 1%; padding-left: 14px; } td.n { font-weight: 700; }
table.small { width: 60%; } table.det { table-layout: fixed; } td.nw { white-space: nowrap; }
tr { break-inside: avoid; } table.small { break-inside: avoid; } thead { display: table-header-group; } tr.sum td { font-weight: 700; border-top: 1px solid ${C["border-strong"]}; border-bottom: 0; }
.cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin: 0 0 12px; } .card { border: 1px solid ${C.border}; border-radius: 10px; padding: 8px 12px; break-inside: avoid; } .card b { display: block; font-size: 17px; color: ${C["brand-primary"]}; } .card .muted { font-size: 10.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .foot { margin-top: 22px; color: ${C["text-muted"]}; font-size: 10px; }
.act { border: 1px solid ${C.border}; border-radius: 10px; padding: 10px 14px; margin: 0 0 10px; } .act-h { display: flex; justify-content: space-between; gap: 10px; border-bottom: 1px solid ${C.border}; padding-bottom: 5px; margin-bottom: 6px; } .act-h span { color: #8b979b; font-size: 10.5px; }
.act h4 { font-size: 12.5px; margin: 10px 0 2px; color: ${C["brand-primary-hover"]}; } .act p { margin: 3px 0; } .act ul { margin: 3px 0; padding: 0 18px 0 0; } .act li { margin: 1px 0; } .act code { background: ${C.bg}; border-radius: 4px; padding: 0 4px; font-size: 10.5px; }
.tag { display: inline-block; background: ${C["brand-soft"]}; color: ${C["brand-primary-hover"]}; border-radius: 6px; padding: 0 7px; font-size: 10px; margin-right: 4px; }
ul.plain { margin: 0; padding: 0 18px 0 0; }
</style></head><body>
<div class="top"><div><div class="brand">${MARK ? `<img src="${MARK}" width="26" height="26" alt="">` : ""}${esc(BRAND.name)}</div><h1>${esc(r.period.title)} ${esc(r.company.name)}</h1><p class="sub" style="margin:0">${esc(r.period.label)}</p></div>${hours ? `<div style="text-align:left"><div class="sub" style="margin:0">مجموع ساعت</div><div class="total">${formatHours(r.totalMinutes)}</div></div>` : ""}</div>
${hours ? `${cap}${cards}${charts}${groupTables}${tagTable}${months}` : ""}
${acts}${done}${waiting}${next}
${details}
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
    const browser = await puppeteer.launch({ executablePath, headless: executablePath.includes("headless-shell") ? "shell" : true, args: ["--disable-gpu", "--disable-dev-shm-usage", "--disable-extensions", "--disable-background-networking", "--font-render-hinting=none", ...(process.env.CHROME_NO_SANDBOX === "1" ? ["--no-sandbox"] : [])] });
    const killer = setTimeout(() => { void browser.close().catch(() => {}); }, 45_000);
    try {
      const page = await browser.newPage();
      await page.setJavaScriptEnabled(false);
      await page.setRequestInterception(true);
      page.on("request", req => { const url = req.url(); if (url.startsWith("data:") || url.startsWith("blob:") || url.startsWith("about:")) void req.continue(); else void req.abort(); });
      await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
      await page.evaluate(() => document.fonts.ready);
      return Buffer.from(await page.pdf({ format: "A4", printBackground: true, preferCSSPageSize: true }));
    } finally { clearTimeout(killer); await browser.close().catch(() => {}); }
  });
  queue = job.catch(() => {});
  return job;
}

export const renderReportPdf = (r: ClientReport | WeeklyReport) => renderPdf(reportPdfHtml(r));
