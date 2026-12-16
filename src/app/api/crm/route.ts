import { teamInfo } from "@/lib/team";
import { denied as forbidden } from "@/db";
import { NextRequest, NextResponse } from "next/server";
import * as crm from "@/lib/crm";
import * as portal from "@/lib/portal";
import { mailConfigured } from "@/lib/email";
import * as weekly from "@/lib/weekly";
import * as accounting from "@/lib/accounting";
import { withStaff } from "@/lib/route-auth";
import { crossOriginResponse, readJson, requestError } from "@/lib/request-security";

export const dynamic = "force-dynamic";
const DELETE_KINDS = new Set(["timeEntry", "clientUser", "company", "project", "contact", "activity", "followup", "followupComment", "file", "invoice", "receivedItem", "workspaceNote"]);
const fail = (error: unknown, fallback: string) => {
  if (forbidden(error)) return NextResponse.json({error:"دسترسی لازم را ندارید."},{status:403});
  const invalid = requestError(error);
  if (invalid) return invalid;
  if (error instanceof crm.CrmError) return NextResponse.json({ error: error.message }, { status: 400 });
  console.error(fallback, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
};

export async function GET(request: NextRequest) {
  return withStaff(request, () => get(request));
}
async function get(request: NextRequest) {

  try {
    const params = request.nextUrl.searchParams;
    // Lazy, small reads for data the dashboard payload no longer carries.
    const scope = params.get("scope");
    if (scope === "dailyActivity") {
      const ws = params.get("workspace") ?? "ALL";
      if (ws !== "BUSINESS" && ws !== "PERSONAL" && ws !== "ALL") throw new crm.CrmError("نوع فضای کاری نامعتبر است.");
      const result = await crm.listDailyActivity({
        date: params.get("date") ?? undefined,
        workspaceType: ws,
        limit: params.has("limit") ? Number(params.get("limit")) : undefined,
        beforeId: params.has("beforeId") ? Number(params.get("beforeId")) : undefined,
      });
      return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
    }
    if (scope === "activities") return NextResponse.json({ activities: await crm.listProjectActivities(Number(params.get("projectId")) || 0) });
    if (scope === "comments") return NextResponse.json({ comments: await crm.listFollowupComments(Number(params.get("followupId")) || 0) });
    if (scope === "time") {
      const month = params.get("month") ?? "";
      if (!/^\d{4}-\d{2}$/.test(month)) throw new crm.CrmError("ماه نامعتبر است (مثلاً 1405-08).");
      return NextResponse.json({ timeEntries: await portal.listTimeEntries({ month }) });
    }

    const ws = params.get("workspace");
    const workspaceType = ws === "PERSONAL" || ws === "BUSINESS" ? ws : undefined;
    // (The old `migrationCandidates` field duplicated a subset of `followups`, which the client already filters itself.)
    const [base, extra, money] = await Promise.all([crm.getAll({ workspaceType }), portal.getPortalAdminData(), accounting.getAccountingData()]);
    return NextResponse.json({ ...base, ...extra, ...money, team: await teamInfo(), mailConfigured: mailConfigured() }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return fail(error, "دریافت اطلاعات ممکن نشد.");
  }
}

export async function POST(request: NextRequest) {
  return withStaff(request, () => post(request));
}
async function post(request: NextRequest) {

  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  try {
    const body = await readJson(request);
    const { action } = body;
    const payload = (body.payload ?? {}) as Record<string, unknown>;
    if (typeof action !== "string" || !payload || typeof payload !== "object" || Array.isArray(payload)) return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
    const id = Number(payload.id) || 0;
    if (!Number.isSafeInteger(id) || id < 0) return NextResponse.json({ error: "شناسه نامعتبر است." }, { status: 400 });
    const [kind, verb] = action.split(".");
    if (action === "time.create") await portal.addTimeEntry(payload);
    else if (action === "time.update") await portal.updateTimeEntry(id, payload);
    else if (action === "clientUser.create") await portal.inviteClientUser(Number(payload.companyId) || 0, payload.email, payload.name);
    else if (action === "clientUser.primary") await portal.setPrimaryClientUser(Number(payload.companyId) || 0, id);
    else if (action === "clientUser.delete") await portal.deleteClientUser(id);
    else if (action === "comment.reply") await portal.addOwnerComment(Number(payload.companyId) || 0, { month: String(payload.month || ""), entryId: Number(payload.entryId) || undefined, taskId: Number(payload.taskId) || undefined, body: payload.body });
    else if (action === "report.send") { const r = await weekly.sendReport({ companyId: Number(payload.companyId) || 0, kind: payload.kind as weekly.SendOptions["kind"] || "week", anchor: String(payload.anchor || payload.weekStart || ""), from: payload.from ? String(payload.from) : undefined, until: payload.until ? String(payload.until) : undefined, activityIds: Array.isArray(payload.activityIds) ? payload.activityIds.map(Number) : undefined, sectionBy: payload.sectionBy ? String(payload.sectionBy) : undefined, note: String(payload.note ?? ""), to: payload.to ? String(payload.to) : undefined, cc: Array.isArray(payload.cc) ? payload.cc.map(String) : undefined, copyToOwner: payload.copyToOwner !== false, force: Boolean(payload.force), onlyToOwner: Boolean(payload.onlyToOwner) }); return NextResponse.json({ success: true, ...r }); }
    else if (action === "company.create") await crm.createCompany(payload);
    else if (action === "company.update") await crm.updateCompany(id, payload);
    else if (action === "project.create") await crm.createProject(payload);
    else if (action === "project.update") await crm.updateProject(id, payload);
    else if (action === "contact.create") await crm.createContact(payload);
    else if (action === "contact.update") await crm.updateContact(id, payload);
    else if (action === "activity.create") await crm.addActivity(payload);
    else if (action === "followup.create") await crm.createFollowup(payload);
    else if (action === "followup.update") await crm.updateFollowup(id, payload);
    else if (action === "followup.snooze") await crm.snoozeFollowup(id, payload);
    else if (action === "followup.toggle") await crm.setFollowupDone(id, Boolean(payload.isDone));
    else if (action === "followup.migrateWorkspace") {
      const wt = String(payload.workspaceType || "");
      if (wt !== "BUSINESS" && wt !== "PERSONAL") throw new crm.CrmError("نوع فضای کاری نامعتبر است.");
      await crm.migrateFollowupWorkspace(id, wt, Boolean(payload.includeChildren));
    }
    else if (action === "followup.recurrence.set") await crm.setFollowupRecurrence(Number(payload.templateFollowupId) || id, payload);
    else if (action === "followup.recurrence.remove") await crm.removeFollowupRecurrence(Number(payload.templateFollowupId) || id);
    else if (action === "personalCategory.create") return NextResponse.json({ success: true, category: await crm.createPersonalCategory(payload) });
    else if (action === "noteCategory.create") return NextResponse.json({ success: true, category: await crm.createNoteCategory(payload) });
    else if (action === "workspaceNote.create") return NextResponse.json({ success: true, note: await crm.createWorkspaceNote(payload) });
    else if (action === "workspaceNote.update") return NextResponse.json({ success: true, note: await crm.updateWorkspaceNote(id, payload) });
    else if (action === "followupComment.create") await crm.addFollowupComment(Number(payload.followupId) || 0, payload);
    else if (action === "file.create") await crm.createFile(payload);
    else if (action === "seller.update") await accounting.updateSeller(payload);
    else if (action === "contract.set") await accounting.setProjectContract(Number(payload.projectId) || 0, payload);
    else if (action === "invoice.create") return NextResponse.json({ success: true, invoice: await accounting.createInvoice(payload) });
    else if (action === "invoice.fromMilestone") return NextResponse.json({ success: true, invoice: await accounting.createInvoiceFromMilestone(Number(payload.milestoneId) || 0, payload) });
    else if (action === "invoice.update") await accounting.updateInvoice(id, payload);
    else if (action === "invoice.status") await accounting.setInvoiceStatus(id, String(payload.status || ""));
    else if (action === "receivedItem.create") await accounting.addReceivedItem(payload);
    else if (action === "receivedItem.update") await accounting.updateReceivedItem(id, payload);
    else if (action === "receivedItem.status") await accounting.changeReceivedStatus(id, payload);
    else if (action === "payment.create") await accounting.recordPayment(payload);
    else if (action === "payment.update") await accounting.updatePayment(id, payload);
    else if (action === "payment.delete") { const [p] = (await accounting.listPayments()).filter(x => x.id === id); await crm.remove("payment", id); await accounting.afterPaymentDeleted(p?.invoiceId ?? null); }
    else if (verb === "delete" && DELETE_KINDS.has(kind)) await crm.remove(kind as crm.Kind, id);
    else return NextResponse.json({ error: "درخواست نامعتبر است." }, { status: 400 });
    return NextResponse.json({ success: true });
  } catch (error) { return fail(error, "ذخیره اطلاعات ممکن نشد."); }
}
