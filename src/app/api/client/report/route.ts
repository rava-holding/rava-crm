import { NextRequest, NextResponse } from "next/server";
import { CLIENT_COOKIE, verifyClientSession } from "@/lib/auth";
import { CrmError } from "@/lib/crm";
import { getClientReport } from "@/lib/portal";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const email = await verifyClientSession(request.cookies.get(CLIENT_COOKIE)?.value);
  if (!email) return NextResponse.json({ error: "ابتدا وارد شوید." }, { status: 401 });
  try {
    const companyId = Number(request.nextUrl.searchParams.get("companyId")) || 0;
    const month = request.nextUrl.searchParams.get("month") || undefined;
    return NextResponse.json(await getClientReport(email, companyId, month && /^\d{4}-\d{2}$/.test(month) ? month : undefined), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof CrmError) return NextResponse.json({ error: error.message }, { status: 403 });
    console.error("client report error", error);
    return NextResponse.json({ error: "دریافت گزارش ممکن نشد." }, { status: 500 });
  }
}
