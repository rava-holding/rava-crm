import nodemailer, { type Transporter } from "nodemailer";
import { BRAND, C } from "@/lib/brand";

// Outgoing email. SMTP settings come from env (Gmail app password); the sender is one small function so it is easy to swap.

export type Attachment = { filename: string; content: Buffer; contentType?: string };
type Mail = { to: string | string[]; cc?: string | string[]; subject: string; html: string; text?: string; replyTo?: string; bcc?: string | string[]; attachments?: Attachment[] };

export const mailConfigured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
// Links in client emails must be public https URLs: Exchange/OWA users cannot open localhost. Env values that are unset or point at a local/private host fall back to production.
const PUBLIC_APP_URL = "https://crm.hrcore.ir";
// Keep links current even when an existing deployment still has the previous domain in APP_URL.
const isLegacyUrl = (url: string) => /^https?:\/\/crm\.dailyrecipeboxx\.com(?=[:/]|$)/i.test(url);
const isLocalUrl = (url: string) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/i.test(url);
export const appUrl = () => {
  const configured = (process.env.APP_URL || "").trim();
  try {
    const url = new URL(configured);
    if (url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash && !isLocalUrl(url.origin) && !isLegacyUrl(url.origin)) return url.origin;
  } catch { /* invalid APP_URL falls back to the canonical public URL */ }
  return PUBLIC_APP_URL;
};
export const ownerEmail = () => process.env.OWNER_EMAIL || process.env.SMTP_USER || "";

let transport: Transporter | undefined;
function getTransport() {
  if (!mailConfigured()) throw new Error("ایمیل پیکربندی نشده است (SMTP_USER / SMTP_PASS).");
  return transport ??= nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port: Number(process.env.SMTP_PORT || 465),
    secure: Number(process.env.SMTP_PORT || 465) === 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 15_000, socketTimeout: 30_000,
  });
}

export async function sendMail(mail: Mail) {
  await getTransport().sendMail({
    from: process.env.SMTP_FROM || `${BRAND.name} <${process.env.SMTP_USER}>`,
    to: mail.to, cc: mail.cc, bcc: mail.bcc, subject: mail.subject, html: mail.html,
    text: mail.text ?? mail.html.replace(/<style[\s\S]*?<\/style>/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    replyTo: mail.replyTo ?? ownerEmail(), attachments: mail.attachments,
  });
}

/** Fire-and-forget heads-up for the owner; never throws. */
export async function notifyOwner(subject: string, html: string) {
  try { if (mailConfigured() && ownerEmail()) await sendMail({ to: ownerEmail(), subject, html: layout(subject, html) }); }
  catch (error) { console.error("owner notification failed", error); }
}

export const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Exchange / Outlook Web rules (.claude/rules/email-exchange-compat.mdc): boxes are single-cell tables (no div cards, no border-radius),
// dir="rtl" + direction/text-align inline on every element, inline styles only, a safe font stack, absolute public links, PNG logo.
export const FONT = "Tahoma,Arial,sans-serif";
export const RTL = `direction:rtl;text-align:right;font-family:${FONT};`;

/** Highlighted block (note, activity card, warning): a one-cell table, which OWA renders reliably. */
export function box(inner: string, opts: { bg?: string; border?: string; margin?: string } = {}) {
  const bg = opts.bg ?? C.bg;
  return `<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin:${opts.margin ?? "10px 0"};border-collapse:collapse"><tr><td dir="rtl" bgcolor="${bg}" style="${RTL}background-color:${bg};${opts.border ? `border:1px solid ${opts.border};` : ""}padding:10px 14px;line-height:1.9;font-size:14px">${inner}</td></tr></table>`;
}

/** Minimal RTL email shell: nested tables + inline styles only. */
export function layout(title: string, body: string) {
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body dir="rtl" style="margin:0;padding:0;background-color:${C.bg};${RTL}color:${C.text}">
<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="${C.bg}" style="background-color:${C.bg}"><tr><td dir="rtl" align="center" style="padding:24px 12px;${RTL}">
<table role="presentation" dir="rtl" width="600" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;margin:0 auto"><tr><td dir="rtl" style="${RTL}">
<table role="presentation" dir="rtl" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 12px"><tr>
<td dir="rtl" style="${RTL}padding:0 4px"><img src="${appUrl()}/brand/email-logo.png" alt="${esc(BRAND.name)}" width="40" height="40" style="display:block;border:0;width:40px;height:40px"></td>
<td dir="rtl" style="${RTL}padding:0 8px;font-size:15px;font-weight:bold;color:${C["brand-ink"]}">${esc(BRAND.name)}</td></tr></table>
<table role="presentation" dir="rtl" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse"><tr><td dir="rtl" bgcolor="#ffffff" style="${RTL}background-color:#ffffff;border:1px solid ${C.border};padding:24px 22px;line-height:2;font-size:14px">
<h1 style="margin:0 0 12px;font-size:18px;${RTL}color:${C.text}">${esc(title)}</h1>
${body}
</td></tr></table>
<p style="margin:0;${RTL}font-size:12px;color:${C["text-muted"]};padding:14px 6px">این ایمیل را ${esc(BRAND.name)} فرستاده است.</p>
</td></tr></table></td></tr></table></body></html>`;
}

/** Bulletproof button: the colour lives on the <td>, so Outlook keeps it. */
export const button = (href: string, label: string) =>
  `<table role="presentation" dir="rtl" cellpadding="0" cellspacing="0" border="0" style="margin:22px 0"><tr><td dir="rtl" bgcolor="${C["brand-primary"]}" style="background-color:${C["brand-primary"]};padding:11px 22px"><a href="${esc(href)}" style="color:${C["on-brand"]};text-decoration:none;font-weight:bold;font-family:${FONT};display:inline-block">${esc(label)}</a></td></tr></table>`;

export async function sendLoginEmail(to: string, name: string, token: string) {
  const link = `${appUrl()}/api/client/verify?token=${encodeURIComponent(token)}`;
  await sendMail({
    to, subject: `لینک ورود به ${BRAND.name}`,
    html: layout("لینک ورود", `<p>${name ? `سلام ${esc(name)}،` : "سلام،"}</p>
<p>برای ورود به گزارش ساعت‌ها و کارهای خودتان روی دکمه‌ی زیر بزنید. این لینک ۱۵ دقیقه معتبر است و فقط یک بار کار می‌کند.</p>
${button(link, "ورود به گزارش")}
<p style="font-size:12px;color:${C["text-muted"]}">اگر شما درخواست ورود نکرده‌اید، این ایمیل را نادیده بگیرید.</p>`),
  });
}
