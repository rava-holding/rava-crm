import { NextRequest, NextResponse } from "next/server";
import { CrmError } from "@/lib/crm";
import { addClientComment, approveMonth, clientToggleTask } from "@/lib/portal";
import { appUrl, esc, notifyOwner } from "@/lib/email";
import { formatHours } from "@/lib/dates";
import { requireClient } from "@/lib/route-auth";
import { crossOriginResponse, readJson, requestError } from "@/lib/request-security";

export async function POST(request: NextRequest) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const auth = await requireClient(request);
  if (auth.response) return auth.response;
  try {
    const { action, companyId, month, entryId, taskId, body, isDone } = await readJson(request, 32_768);
    const company = Number(companyId) || 0;
    const link = `${appUrl()}/#/companies/${company}`;
    if (action === "approve") {
      const a = await approveMonth(auth.email!, company, String(month));
      void notifyOwner(`${a.approverName || a.approverEmail} گزارش ${a.monthLabel} را تایید کرد`, `<p><b>${esc(a.approverName || a.approverEmail)}</b> (${esc(a.approverEmail)}) گزارش <b>${esc(a.monthLabel)}</b> شرکت <b>${esc(a.companyName)}</b> را تایید کرد.</p><p>مجموع ساعت تاییدشده: ${formatHours(a.approvedMinutes)}</p><p><a href="${esc(link)}">باز کردن شرکت در پیگیر</a></p>`);
    } else if (action === "comment") {
      const c = await addClientComment(auth.email!, company, { month: String(month || ""), entryId: Number(entryId) || undefined, taskId: Number(taskId) || undefined, body });
      void notifyOwner(`کامنت جدید از ${c.authorName} (${c.companyName})`, `<p><b>${esc(c.authorName)}</b> روی گزارش ${esc(c.companyName)} نوشت:</p><blockquote style="margin:8px 0;padding:10px 14px;background:#f3f5f6;border-radius:8px">${esc(c.body)}</blockquote><p><a href="${esc(link)}">باز کردن و پاسخ دادن</a></p>`);
    } else if (action === "task.toggle") {
      const t = await clientToggleTask(auth.email!, Number(taskId) || 0, isDone === true);
      void notifyOwner(`${t.by} کار «${t.title}» را ${t.isDone ? "انجام‌شده" : "باز"} کرد`, `<p><b>${esc(t.by)}</b> وضعیت کار «${esc(t.title)}» را به <b>${t.isDone ? "انجام شد" : "باز"}</b> تغییر داد.</p><p><a href="${esc(`${appUrl()}/#/companies/${t.companyId}`)}">باز کردن در پیگیر</a></p>`);
    } else return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error) {
    const invalid = requestError(error);
    if (invalid) return invalid;
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
    console.error("client action error", error);
    return NextResponse.json({ error: "انجام عملیات ممکن نشد." }, { status: 500 });
  }
}
