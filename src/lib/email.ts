import nodemailer, { type Transporter } from "nodemailer";
import { BRAND, C } from "@/lib/brand";

// Outgoing email. SMTP settings come from env (Gmail app password); the sender is one small function so it is easy to swap.

export type Attachment = { filename: string; content: Buffer; contentType?: string };
type Mail = { to: string | string[]; cc?: string | string[]; subject: string; html: string; text?: string; replyTo?: string; bcc?: string | string[]; attachments?: Attachment[] };

export const mailConfigured = () => !!(process.env.SMTP_USER && process.env.SMTP_PASS);
export const appUrl = () => (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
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

/** Minimal RTL email shell with inline styles (email clients ignore most CSS). */
export function layout(title: string, body: string) {
  return `<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<link href="https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;700&display=swap" rel="stylesheet">
<style>@font-face{font-family:"Vazirmatn";font-weight:100 900;src:url(${appUrl()}/api/font) format("woff2")}
body,td,div,p,li,h1,h3,a,b{font-family:"Vazirmatn",Tahoma,Arial,sans-serif}</style></head>
<body style="margin:0;background:${C.bg};padding:24px 12px;font-family:'Vazirmatn',Tahoma,Arial,sans-serif;color:${C.text};direction:rtl;text-align:right">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;margin:0 auto"><tr><td>
<div style="padding:0 4px 12px"><img src="${appUrl()}/brand/email-logo.png" alt="${esc(BRAND.name)}" height="40" style="height:40px;vertical-align:middle;border:0"> <span style="font-size:15px;font-weight:700;color:${C["brand-ink"]};vertical-align:middle;font-family:Manrope,Arial,sans-serif;padding:0 8px">${esc(BRAND.name)}</span></div>
<div style="background:#ffffff;border:1px solid ${C.border};border-radius:14px;padding:24px 22px;line-height:2;font-size:14px">
<h1 style="margin:0 0 12px;font-size:18px;color:${C.text}">${esc(title)}</h1>
${body}
</div>
<div style="font-size:12px;color:${C["text-muted"]};padding:14px 6px">این ایمیل را ${esc(BRAND.name)} فرستاده است.</div>
</td></tr></table></body></html>`;
}

export const button = (href: string, label: string) =>
  `<p style="margin:22px 0"><a href="${esc(href)}" style="background:${C["brand-primary"]};color:${C["on-brand"]};text-decoration:none;padding:11px 22px;border-radius:10px;font-weight:700;display:inline-block">${esc(label)}</a></p>`;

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
