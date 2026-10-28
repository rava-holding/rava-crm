import { existsSync } from "node:fs";
import puppeteer from "puppeteer-core";
import { esc } from "@/lib/email";
import { VAZIRMATN_WOFF2_BASE64 } from "@/lib/font-data";
import { formatDate, formatHours } from "@/lib/dates";
import { BRAND } from "@/lib/brand";
import type { WeeklyReport } from "@/lib/portal";

// PDF of the weekly report, printed from HTML by a headless Chrome so Persian shaping and RTL are correct.
// Chrome is installed once on the server (CHROME_PATH); on a Mac it falls back to the installed Google Chrome.

const MAC_CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const chromePath = () => process.env.CHROME_PATH || (existsSync(MAC_CHROME) ? MAC_CHROME : "");

export function reportPdfHtml(r: WeeklyReport) {
  const rows = [...r.entries].sort((a, b) => a.workDate.localeCompare(b.workDate) || a.id - b.id);
  const people = r.byPerson.map(p => `<tr><td>${esc(p.name)}</td><td class="n">${formatHours(p.minutes)}</td></tr>`).join("");
  const projects = r.projects.map(p => `<tr><td>${esc(p.name)}</td><td class="n">${formatHours(p.minutes)}</td></tr>`).join("");
  const cap = r.month.capMinutes ? `<div class="chip ${r.month.overCap ? "bad" : ""}">ساعت ${esc(r.month.label)} تا امروز: ${formatHours(r.month.minutes)} از سقف ${formatHours(r.month.capMinutes)}${r.month.overCap ? " — نیازمند تایید" : ""}</div>` : "";
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><style>
@font-face { font-family: V; src: url(data:font/woff2;base64,${VAZIRMATN_WOFF2_BASE64}) format("woff2"); font-weight: 100 900; }
@page { size: A4; margin: 16mm 14mm; }
* { box-sizing: border-box; } body { font-family: V, Tahoma, sans-serif; color: #1c2629; font-size: 11.5px; line-height: 1.9; margin: 0; }
h1 { font-size: 20px; margin: 0 0 2px; } h2 { font-size: 14px; margin: 20px 0 8px; } .sub { color: #66747a; margin: 0 0 14px; }
.top { display: flex; justify-content: space-between; align-items: flex-end; border-bottom: 2px solid #0f766e; padding-bottom: 10px; margin-bottom: 14px; }
.brand { color: #0f766e; font-weight: 700; } .total { font-size: 22px; font-weight: 800; color: #0f766e; }
.chip { display: inline-block; background: #e3f3f0; color: #0b5f58; border-radius: 8px; padding: 3px 12px; margin: 0 0 8px; } .chip.bad { background: #fdeceb; color: #a1302b; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
table { width: 100%; border-collapse: collapse; } th { text-align: right; color: #66747a; font-weight: 600; font-size: 10.5px; padding: 6px 8px; border-bottom: 1px solid #cfd8d8; }
td { padding: 6px 8px; border-bottom: 1px solid #e8eded; vertical-align: top; } td.n { white-space: nowrap; font-weight: 700; text-align: left; }
tr { break-inside: avoid; } .foot { margin-top: 22px; color: #8b979b; font-size: 10px; }
</style></head><body>
<div class="top"><div><div class="brand">${esc(BRAND.name)}</div><h1>گزارش هفتگی ${esc(r.company.name)}</h1><p class="sub" style="margin:0">${formatDate(r.week.start)} تا ${formatDate(r.week.end, true)}</p></div><div style="text-align:left"><div class="sub" style="margin:0">مجموع ساعت هفته</div><div class="total">${formatHours(r.totalMinutes)}</div></div></div>
${cap}
<div class="grid"><div><h2>به تفکیک نفر</h2><table>${people || "<tr><td>—</td></tr>"}</table></div><div><h2>به تفکیک پروژه</h2><table>${projects || "<tr><td>—</td></tr>"}</table></div></div>
<h2>جزئیات ورودی‌ها</h2>
<table><thead><tr><th>تاریخ</th><th>نفر</th><th>پروژه</th><th>ساعت</th><th>شرح کار</th></tr></thead><tbody>
${rows.map(e => `<tr><td>${formatDate(e.workDate)}</td><td>${esc(e.person)}</td><td>${esc(e.projectName)}</td><td class="n">${formatHours(e.minutes)}</td><td>${esc(e.description || "—")}</td></tr>`).join("") || '<tr><td colspan="5">در این هفته ساعتی ثبت نشده است.</td></tr>'}
</tbody></table>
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
