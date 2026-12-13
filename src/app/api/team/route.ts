import { NextRequest } from "next/server";
import { ZodError } from "zod";
import { CrmError } from "@/lib/crm";
import { denied } from "@/db";
import { listReview, reviewQuery, listNotifications, teamAction, teamInfo } from "@/lib/team";
import { withStaff } from "@/lib/route-auth";
import { crossOriginResponse, readJson, requestError } from "@/lib/request-security";

const headers = { "Cache-Control": "private, no-store" };
export function GET(request: NextRequest) {
  return withStaff(request, async () => {
    const q = request.nextUrl.searchParams;
    if (q.get("scope") === "review") {
      const input = reviewQuery.safeParse({ kind: q.get("kind"), before: Number(q.get("before")) || undefined });
      if (!input.success) return Response.json({ error: "درخواست نامعتبر" }, { status: 400, headers });
      return Response.json(await listReview(input.data), { headers });
    }
    if (q.get("scope") === "notifications")
      return Response.json(await listNotifications(Number(q.get("before")) || undefined, q.get("unread") === "1"), {
        headers,
      });
    return Response.json(await teamInfo(), { headers });
  });
}
export function POST(request: Request) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  return withStaff(request, async () => {
    try {
      const { action, payload } = await readJson(request, 64000);
      return Response.json(await teamAction(String(action), payload), { headers });
    } catch (error) {
      if (denied(error)) throw error;
      const invalid = requestError(error);
      if (invalid) return invalid;
      const duplicate = (error as { cause?: { code?: string } }).cause?.code === "23505";
      const message =
        error instanceof CrmError
          ? error.message
          : error instanceof ZodError
            ? "اطلاعات فرم معتبر نیست."
            : duplicate
              ? "این نام یا ایمیل قبلاً ثبت شده است."
              : "عملیات انجام نشد. تنظیمات ارسال ایمیل را هم بررسی کنید.";
      return Response.json({ error: message }, { status: 400, headers });
    }
  });
}
