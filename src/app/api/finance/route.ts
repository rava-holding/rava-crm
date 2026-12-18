import { withStaff } from "@/lib/route-auth";
import {
  crossOriginResponse,
  readJson,
  requestError,
} from "@/lib/request-security";
import {
  allowedTotals,
  capabilities,
  report,
  write,
} from "@/lib/finance/service";
import { CrmError } from "@/lib/crm";
import { denied } from "@/db";
import { z } from "zod";
import { NextRequest } from "next/server";
const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
function handle(req: NextRequest, fn: () => Promise<unknown>) {
  return withStaff(req, async () => {
    try {
      return reply(await fn());
    } catch (err) {
      if (denied(err)) return reply({ error: "دسترسی ندارید" }, 403);
      return (
        requestError(err) ??
        reply(
          {
            error:
              err instanceof CrmError ? err.message : "خطا در اجرای درخواست",
          },
          err instanceof CrmError ? 400 : 500,
        )
      );
    }
  });
}
export function GET(req: NextRequest) {
  const query = req.nextUrl.searchParams;
  return handle(req, async () => {
    if (query.get("view") === "projects") return allowedTotals();
    if (query.get("view") === "capabilities") return capabilities();
    const book = z.enum(["PERSONAL", "BUSINESS"]).safeParse(query.get("book"));
    if (!book.success) throw new CrmError("دفتر را مشخص کنید");
    return report(
      book.data,
      query.get("asOf") || undefined,
      Number(query.get("before")) || undefined,
      Number(query.get("pendingBefore")) || undefined,
    );
  });
}
export function POST(req: NextRequest) {
  return (
    crossOriginResponse(req) ??
    handle(req, async () => write(await readJson(req)))
  );
}
