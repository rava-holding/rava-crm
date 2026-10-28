import { NextRequest, NextResponse } from "next/server";
import { CLIENT_COOKIE, verifyClientSession } from "@/lib/auth";
import { CrmError } from "@/lib/crm";
import { addClientComment, approveMonth, clientToggleTask } from "@/lib/portal";
import { appUrl, esc, notifyOwner } from "@/lib/email";
import { formatHours } from "@/lib/dates";

// Client-side actions: approve a month, comment, tick off the client's own tasks. The owner gets an email for each.
export async function POST(request: NextRequest) {
  const email = await verifyClientSession(request.cookies.get(CLIENT_COOKIE)?.value);
  if (!email) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  try {
    const { action, companyId, month, entryId, taskId, body, isDone } = await request.json();
    const company = Number(companyId) || 0;
    const link = `${appUrl()}/#/companies/${company}`;

    if (action === "approve") {
      const a = await approveMonth(email, company, String(month));
      void notifyOwner(`${a.approverName || a.approverEmail} گزارش ${a.monthLabel} را تایید کرد`,
        `<p><b>${esc(a.approverName || a.approverEmail)}</b> (${esc(a.approverEmail)}) گزارش <b>${esc(a.monthLabel)}</b> شرکت <b>${esc(a.companyName)}</b> را تایید کرد.</p><p>مجموع ساعت تاییدشده: ${formatHours(a.approvedMinutes)}</p><p><a href="${esc(link)}">باز کردن شرکت در پیگیر</a></p>`);
    } else if (action === "comment") {
      const c = await addClientComment(email, company, { month: String(month || ""), entryId: Number(entryId) || undefined, taskId: Number(taskId) || undefined, body });
      void notifyOwner(`کامنت جدید از ${c.authorName} (${c.companyName})`, `<p><b>${esc(c.authorName)}</b> روی گزارش ${esc(c.companyName)} نوشت:</p><blockquote style="margin:8px 0;padding:10px 14px;background:#f3f5f6;border-radius:8px">${esc(c.body)}</blockquote><p><a href="${esc(link)}">باز کردن و پاسخ دادن</a></p>`);
    } else if (action === "task.toggle") {
      const t = await clientToggleTask(email, Number(taskId) || 0, Boolean(isDone));
      void notifyOwner(`${t.by} کار «${t.title}» را ${t.isDone ? "انجام‌شده" : "باز"} کرد`, `<p><b>${esc(t.by)}</b> وضعیت کار «${esc(t.title)}» را به <b>${t.isDone ? "انجام شد" : "باز"}</b> تغییر داد.</p><p><a href="${esc(`${appUrl()}/#/companies/${t.companyId}`)}">باز کردن در پیگیر</a></p>`);
    } else return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("client action error", error);
    return NextResponse.json({ error: "انجام عملیات ممکن نشد." }, { status: 500 });
  }
}
