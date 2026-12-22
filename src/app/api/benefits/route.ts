import { NextRequest } from "next/server";
import { z } from "zod";
import { denied } from "@/db";
import { CrmError } from "@/lib/crm";
import { withStaff } from "@/lib/route-auth";
import { crossOriginResponse, readJson, requestError } from "@/lib/request-security";
import { benefitQuery, listBenefits, postBenefit, reverseBenefit } from "@/lib/benefits";

const reply = (data: unknown, status = 200) =>
  Response.json(data, { status, headers: { "Cache-Control": "private, no-store" } });
function handle(req: Request, fn: () => Promise<unknown>) {
  return withStaff(req, async () => {
    try { return reply(await fn()); }
    catch (error) {
      if (denied(error)) return reply({ error: "دسترسی لازم را ندارید." }, 403);
      return requestError(error) ?? reply({ error: error instanceof CrmError ? error.message :
        error instanceof z.ZodError ? "اطلاعات نامعتبر است." : "عملیات انجام نشد." },
      error instanceof CrmError || error instanceof z.ZodError ? 400 : 500);
    }
  });
}
export function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  return handle(req, () => listBenefits(benefitQuery.parse({
    userId: q.has("userId") ? Number(q.get("userId")) : undefined,
    before: q.has("before") ? Number(q.get("before")) : undefined,
  })));
}
export function POST(req: Request) {
  return crossOriginResponse(req) ?? handle(req, async () => {
    const { action, payload } = await readJson(req, 8000);
    if (action === "post") return postBenefit(payload);
    if (action === "reverse") return reverseBenefit(payload);
    throw new CrmError("عملیات نامعتبر است.");
  });
}
