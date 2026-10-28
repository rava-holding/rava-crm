import { appUrl, button, esc, layout, mailConfigured, ownerEmail, sendMail, type Attachment } from "@/lib/email";
import { buildWeeklyReport, listClientUsers, recordReportEmail, type WeeklyReport } from "@/lib/portal";
import { CrmError } from "@/lib/crm";
import { formatDate, formatHours, relativeLabel } from "@/lib/dates";
import { renderReportPdf } from "@/lib/pdf";

const range = (r: WeeklyReport) => `${formatDate(r.week.start)} تا ${formatDate(r.week.end, true)}`;

/** Plain-text weekly summary, auto-generated from the week's entries (shown in the preview, sent in the email). */
export function weeklySummaryText(r: WeeklyReport) {
  if (!r.totalMinutes) return "در این هفته ساعتی ثبت نشده است.";
  const lines = [`این هفته مجموعاً ${formatHours(r.totalMinutes)} ساعت کار انجام شد.`];
  if (r.byPerson.length > 1) lines.push(`سهم هر نفر: ${r.byPerson.map(p => `${p.name} ${formatHours(p.minutes)}`).join("، ")}`);
  for (const p of r.projects) {
    lines.push("", `${p.name} (${formatHours(p.minutes)} ساعت)`);
    for (const item of p.items) lines.push(`- ${item}`);
    if (p.moreItems) lines.push(`- و ${p.moreItems.toLocaleString("fa-IR")} مورد دیگر (جزئیات در فایل PDF)`);
  }
  return lines.join("\n");
}

export function weeklyHtml(r: WeeklyReport, note: string, summary: string) {
  const link = `${appUrl()}/client/${r.company.id}`;
  const cap = r.month.capMinutes ? `<p style="margin:0 0 6px">ساعت ${esc(r.month.label)} تا امروز: <b>${formatHours(r.month.minutes)}</b> از سقف ${formatHours(r.month.capMinutes)}${r.month.overCap ? ' — <b style="color:#c2413b">از سقف گذشته و نیازمند تایید شماست</b>' : ""}</p>` : "";
  const projects = r.projects.map(p => `<div style="margin:14px 0 4px"><b>${esc(p.name)}</b> <span style="color:#6f7d82">(${formatHours(p.minutes)} ساعت)</span></div><ul style="margin:0;padding:0 20px 0 0">${p.items.map(i => `<li>${esc(i)}</li>`).join("")}${p.moreItems ? `<li style="color:#6f7d82">و ${p.moreItems.toLocaleString("fa-IR")} مورد دیگر (جزئیات در فایل پیوست)</li>` : ""}</ul>`).join("");
  const people = r.byPerson.length > 1 ? `<p style="margin:6px 0">${r.byPerson.map(p => `${esc(p.name)}: ${formatHours(p.minutes)}`).join(" · ")}</p>` : "";
  const waiting = r.clientTasksOpen.length ? `<h3 style="margin:22px 0 4px;font-size:15px">کارهای منتظر شما</h3><ul style="margin:0;padding:0 20px 0 0">${r.clientTasksOpen.map(t => `<li>${esc(t.title)}${t.dueDate ? ` <span style="color:#6f7d82">(${esc(relativeLabel(t.dueDate))})</span>` : ""}</li>`).join("")}</ul>` : "";
  const next = r.teamTasksNext.length ? `<h3 style="margin:22px 0 4px;font-size:15px">کارهای پیش‌رو از سمت ما</h3><ul style="margin:0;padding:0 20px 0 0">${r.teamTasksNext.map(t => `<li>${esc(t.title)}</li>`).join("")}</ul>` : "";
  return layout(`گزارش هفتگی — ${r.company.name}`, `
<p style="margin:0 0 4px;color:#6f7d82">${esc(range(r))}</p>
${note ? `<p style="white-space:pre-wrap;background:#f3f5f6;border-radius:10px;padding:10px 14px;margin:12px 0">${esc(note)}</p>` : ""}
<p style="font-size:16px;margin:12px 0 6px">مجموع ساعت این هفته: <b>${formatHours(r.totalMinutes)}</b></p>
${people}${cap}
${r.totalMinutes ? projects : `<p>${esc(summary)}</p>`}
${waiting}${next}
${button(link, "مشاهده و تایید گزارش")}
<p style="font-size:12.5px;color:#6f7d82;margin:0">جزئیات کامل ورودی‌ها در فایل PDF پیوست است. برای دیدن گزارش آنلاین و تایید یا کامنت گذاشتن، با ایمیل خود وارد شوید.</p>`);
}

export async function sendWeeklyReport(opts: { companyId: number; weekStart?: string; note?: string; to?: string; cc?: string[]; copyToOwner?: boolean; force?: boolean; onlyToOwner?: boolean }) {
  if (!mailConfigured()) throw new CrmError("ارسال ایمیل پیکربندی نشده است.");
  const report = await buildWeeklyReport(opts.companyId, opts.weekStart);
  // Review copy: goes ONLY to the owner, never to a client, and is not recorded as "sent to the client".
  const review = !!opts.onlyToOwner;
  if (review && !ownerEmail()) throw new CrmError("ایمیل صاحب‌حساب (OWNER_EMAIL) تنظیم نشده است.");
  const users = await listClientUsers(opts.companyId);
  const allowed = users.map(u => u.email);
  // One main recipient (To:); by default the company's primary user. Everyone else is CC and only when asked.
  const to = review ? ownerEmail() : (opts.to ? opts.to.toLowerCase() : (users.find(u => u.isPrimary) ?? users[0])?.email);
  if (!to || (!review && !allowed.includes(to))) throw new CrmError("گیرنده‌ی اصلی نامعتبر است یا برای این شرکت کاربر کلاینتی ثبت نشده است.");
  const cc = review ? [] : [...new Set((opts.cc ?? []).map(e => e.toLowerCase()))].filter(e => allowed.includes(e) && e !== to);
  const recipients = [to, ...cc];
  if (!review && report.alreadySentAt && !opts.force) throw new CrmError("گزارش این هفته قبلاً ارسال شده است. برای ارسال دوباره، تایید کنید.");

  const note = [review ? "نسخه‌ی بررسی برای شماست؛ برای کارفرما ارسال نشده است." : "", (opts.note ?? "").trim()].filter(Boolean).join("\n");
  const summary = weeklySummaryText(report);
  let attachments: Attachment[] = [];
  let pdf = true;
  try { attachments = [{ filename: `گزارش-هفتگی-${report.company.name}-${report.week.start}.pdf`, content: await renderReportPdf(report), contentType: "application/pdf" }]; }
  catch (error) { pdf = false; console.error("weekly PDF failed, sending without it", error); }

  await sendMail({
    to, cc: cc.length ? cc : undefined, bcc: !review && opts.copyToOwner !== false && ownerEmail() ? ownerEmail() : undefined,
    subject: `${review ? "[نسخه‌ی بررسی] " : ""}گزارش هفتگی ${report.company.name} — ${range(report)}`,
    html: weeklyHtml(report, note, summary), attachments,
  });
  if (!review) await recordReportEmail(opts.companyId, report.week, [to, ...cc.map(e => `cc: ${e}`)], report.totalMinutes, note);
  return { to, cc, recipients, reviewOnly: review, pdf, week: report.week, totalMinutes: report.totalMinutes };
}
