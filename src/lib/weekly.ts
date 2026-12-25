import { demand } from "@/db";
import { RTL, appUrl, box, button, esc, layout, mailConfigured, ownerEmail, sendMail, type Attachment } from "@/lib/email";
import { C } from "@/lib/brand";
import { OWNER_NAME, redactTeamText, buildClientReport, listClientUsers, recordReportEmail, toClientReport, type ClientReport, type Report, type ReportOptions } from "@/lib/portal";
import { CrmError } from "@/lib/crm";
import { formatDate, formatHours, relativeLabel } from "@/lib/dates";
import { noteExcerpt } from "@/lib/markdown";
import { renderReportPdf } from "@/lib/pdf";

// Report emails for any period (week, month, season, whole engagement, custom): summary in the email, details in the PDF.

export const reportTitle = (r: ClientReport | Report) => `${r.period.title} — ${r.period.label}`;
// ASCII-only attachment names survive Exchange/OWA filename encoding and RTL display.
export const reportAttachmentFilename = (r: Pick<ClientReport | Report, "company" | "period">) =>
  `Rava-CRM-${r.period.kind}-report-company-${r.company.id}-${r.period.start}-to-${r.period.end}.pdf`;
const hasHours = (r: ClientReport | Report) => r.totalMinutes > 0;

/** Plain-text summary, auto-generated from the period's hours, completed tasks and the chosen activities. */
export function reportSummaryText(r: ClientReport | Report) {
  const lines: string[] = [];
  if (hasHours(r)) {
    lines.push(`در این بازه مجموعاً ${formatHours(r.totalMinutes)} ساعت کار انجام شد.`);
    if (r.byTag.length) lines.push(`به تفکیک برچسب: ${r.byTag.map(t => `${t.name} ${formatHours(t.minutes)}`).join("، ")}`);
    for (const g of r.tagGroups) lines.push(`به تفکیک ${g.group}: ${[...g.rows.map(t => `${t.name} ${formatHours(t.minutes)}`), ...(g.missingMinutes ? [`بدون ${g.group} ${formatHours(g.missingMinutes)}`] : [])].join("، ")}`);
    for (const p of r.projects) {
      lines.push("", `${p.name} (${formatHours(p.minutes)} ساعت)`);
      for (const item of p.items) lines.push(`- ${item}`);
      if (p.moreItems) lines.push(`- و ${p.moreItems.toLocaleString("fa-IR")} مورد دیگر (جزئیات در فایل PDF)`);
    }
  }
  if (r.activities.included.length) { lines.push("", "گزارش فعالیت‌ها:"); for (const a of r.activities.included) lines.push(`- ${a.title}`); }
  if (r.completedTasks.length) { lines.push("", "کارهای انجام‌شده:"); for (const t of r.completedTasks) lines.push(`- ${t.title}`); }
  return lines.length ? lines.join("\n") : "در این بازه ساعت یا فعالیتی برای گزارش ثبت نشده است.";
}
export const weeklySummaryText = reportSummaryText;

export function reportHtml(input: ClientReport | Report, note: string, summary: string, { pdf = true }: { pdf?: boolean } = {}) {
  const r = toClientReport(input);
  const link = `${appUrl()}/client/${r.company.id}`;
  const cap = r.month.capMinutes ? `<p style="margin:0 0 6px">ساعت ${esc(r.month.label)}: <b>${formatHours(r.month.minutes)}</b> از سقف ${formatHours(r.month.capMinutes)}${r.month.overCap && !r.company.approvalNotRequired ? ` — <b style="color:${C.danger}">از سقف گذشته و نیازمند تایید شماست</b>` : ""}</p>` : "";
  const hours = hasHours(r) ? `<p style="font-size:16px;margin:12px 0 6px">مجموع ساعت: <b>${formatHours(r.totalMinutes)}</b></p>
${r.byTag.length ? `<p style="margin:6px 0">به تفکیک برچسب: ${r.byTag.map(t => `<b>${esc(t.name)}</b>: ${formatHours(t.minutes)}`).join(" · ")}</p>` : ""}${r.tagGroups.map(g => `<p style="margin:6px 0;${RTL}" dir="rtl">به تفکیک ${esc(g.group)}: ${[...g.rows.map(t => `<b>${esc(t.name)}</b>: ${formatHours(t.minutes)}`), ...(g.missingMinutes ? [`بدون ${esc(g.group)}: ${formatHours(g.missingMinutes)}`] : [])].join(" · ")}</p>`).join("")}${cap}
${r.byMonth.length > 1 ? `<p style="margin:6px 0;color:${C["text-muted"]}">${r.byMonth.map(m => `${esc(m.label)}: ${formatHours(m.minutes)}`).join(" · ")}</p>` : ""}
${pdf
  ? `<ul style="margin:10px 0 0;padding:0 20px 0 0;${RTL}">${r.projects.map(p => `<li style="margin:4px 0;${RTL}"><b>${esc(p.name)}</b>: ${formatHours(p.minutes)} ساعت</li>`).join("")}</ul>`
  // No PDF attached (rendering failed): keep the work descriptions in the email itself.
  : r.projects.map(p => `<p style="margin:14px 0 4px;${RTL}"><b>${esc(p.name)}</b> <span style="color:${C["text-muted"]}">(${formatHours(p.minutes)} ساعت)</span></p><ul style="margin:0;padding:0 20px 0 0;${RTL}">${p.items.map(i => `<li>${esc(i)}</li>`).join("")}${p.moreItems ? `<li style="color:${C["text-muted"]}">و ${p.moreItems.toLocaleString("fa-IR")} مورد دیگر (در گزارش آنلاین)</li>` : ""}</ul>`).join("")}` : "";
  const acts = r.activities.included.length ? `<h3 style="margin:22px 0 6px;font-size:15px">گزارش فعالیت‌ها</h3>${r.activities.included.map(a => { const ex = noteExcerpt(a.content); return box(`<b>${esc(a.title)}</b> <span style="color:${C["text-muted"]};font-size:12px">${esc(formatDate(a.date, true))}</span><br>${esc(ex.text).replace(/\n/g, "<br>")}${ex.truncated ? `<br><span style="color:${C["text-muted"]};font-size:12.5px">${pdf ? "ادامه‌ی گزارش در فایل PDF پیوست است." : "ادامه‌ی گزارش در گزارش آنلاین است."}</span>` : ""}`); }).join("")}` : "";
  const done = r.completedTasks.length ? `<h3 style="margin:22px 0 4px;font-size:15px">کارهای انجام‌شده</h3><ul style="margin:0;padding:0 20px 0 0">${r.completedTasks.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  const waiting = r.clientTasksOpen.length ? `<h3 style="margin:22px 0 4px;font-size:15px">کارهای منتظر شما</h3><ul style="margin:0;padding:0 20px 0 0">${r.clientTasksOpen.map(t => `<li>${esc(t.title)}${t.dueDate ? ` <span style="color:${C["text-muted"]}">(${esc(relativeLabel(t.dueDate))})</span>` : ""}</li>`).join("")}</ul>` : "";
  const next = r.teamTasksNext.length ? `<h3 style="margin:22px 0 4px;font-size:15px">کارهای پیش‌رو از سمت ما</h3><ul style="margin:0;padding:0 20px 0 0">${r.teamTasksNext.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  const empty = !hasHours(r) && !r.activities.included.length && !r.completedTasks.length ? `<p>${esc(summary)}</p>` : "";
  return layout(`${r.period.title} — ${r.company.name}`, `
<p style="margin:0 0 4px;color:${C["text-muted"]}">${esc(r.period.label)}</p>
${note ? box(esc(note).replace(/\n/g, "<br>"), { margin: "12px 0" }) : ""}
${hours}${acts}${done}${waiting}${next}${empty}
${button(link, "مشاهده گزارش آنلاین")}
<p style="font-size:12.5px;color:${C["text-muted"]};margin:0">${pdf ? "شرح کامل کارها در فایل PDF پیوست است. " : ""}${r.company.approvalNotRequired ? 'برای دیدن گزارش آنلاین یا کامنت گذاشتن،' : 'برای دیدن گزارش آنلاین، تایید ساعت‌ها یا کامنت گذاشتن،'} با ایمیل خود وارد شوید.</p>
<p style="margin:18px 0 0;${RTL}">با تشکر،<br><b>${esc(OWNER_NAME)}</b></p>`);
}
export const weeklyHtml = reportHtml;

export type SendOptions = ReportOptions & { companyId: number; note?: string; to?: string; cc?: string[]; copyToOwner?: boolean; force?: boolean; onlyToOwner?: boolean };

/** Who a report would go to. Shared with the MCP confirmation step so the summary matches the real send. */
export function reportRecipients(users: { email: string; isPrimary: boolean }[], opts: { to?: string; cc?: string[]; onlyToOwner?: boolean }) {
  const review = !!opts.onlyToOwner;
  const allowed = users.map(u => u.email);
  // One main recipient (To:); by default the company's primary user. Everyone else is CC and only when asked.
  const to = review ? ownerEmail() : (opts.to ? opts.to.toLowerCase() : (users.find(u => u.isPrimary) ?? users[0])?.email);
  if (!to || (!review && !allowed.includes(to))) throw new CrmError("گیرنده‌ی اصلی نامعتبر است یا برای این شرکت کاربر کلاینتی ثبت نشده است.");
  const cc = review ? [] : [...new Set((opts.cc ?? []).map(e => e.toLowerCase()))].filter(e => allowed.includes(e) && e !== to);
  return { to, cc };
}

export async function sendReport(opts: SendOptions) {
  await demand("reports.send",null,opts.companyId);
  if (!mailConfigured()) throw new CrmError("ارسال ایمیل پیکربندی نشده است.");
  const report = await buildClientReport(opts.companyId, opts);
  // Review copy: goes ONLY to the owner, never to a client, and is not recorded as "sent to the client".
  const review = !!opts.onlyToOwner;
  if (review && !ownerEmail()) throw new CrmError("ایمیل صاحب‌حساب (OWNER_EMAIL) تنظیم نشده است.");
  const users = await listClientUsers(opts.companyId);
  const { to, cc } = reportRecipients(users, opts);
  if (!review && report.alreadySentAt && !opts.force) throw new CrmError("گزارش این بازه قبلاً ارسال شده است. برای ارسال دوباره، تایید کنید.");

  const note = [review ? "نسخه‌ی بررسی برای شماست؛ برای کارفرما ارسال نشده است." : "", await redactTeamText((opts.note ?? "").trim())].filter(Boolean).join("\n");
  const summary = reportSummaryText(report);
  let attachments: Attachment[] = [];
  let pdf = true;
  try { attachments = [{ filename: reportAttachmentFilename(report), content: await renderReportPdf(report), contentType: "application/pdf" }]; }
  catch (error) { pdf = false; console.error("report PDF failed, sending without it", error); }

  await sendMail({
    to, cc: cc.length ? cc : undefined, bcc: !review && opts.copyToOwner !== false && ownerEmail() ? ownerEmail() : undefined,
    subject: `${review ? "[نسخه‌ی بررسی] " : ""}${report.period.title} ${report.company.name} — ${report.period.label}`,
    html: reportHtml(report, note, summary, { pdf }),
    text: [note, `${report.period.title} ${report.company.name} — ${report.period.label}`, summary, `${appUrl()}/client/${report.company.id}`, `با تشکر، ${OWNER_NAME}`].filter(Boolean).join("\n\n"),
    attachments,
  });
  if (!review) await recordReportEmail(opts.companyId, report.week, [to, ...cc.map(e => `cc: ${e}`)], report.totalMinutes, note);
  return { to, cc, recipients: [to, ...cc], reviewOnly: review, pdf, period: { kind: report.period.kind, label: report.period.label, start: report.period.start, end: report.period.end }, totalMinutes: report.totalMinutes, activitiesIncluded: report.activities.included.length };
}
export const sendWeeklyReport = sendReport;
