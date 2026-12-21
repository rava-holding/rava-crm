import { cookies } from "next/headers";
import { asStaff, denied } from "@/db";
import { sessionUser, SESSION_COOKIE } from "@/lib/auth";
import { readVault, writeVault } from "@/lib/owner-vault";

function reply(status: number, value: unknown = null) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
async function handle(request: Request) {
  try {
    if (
      request.headers.get("sec-fetch-site") !== "same-origin" ||
      request.headers.get("x-rava-vault") !== "1"
    )
      return reply(403);
    const id = await sessionUser((await cookies()).get(SESSION_COOKIE)?.value);
    if (id !== 1) return reply(403);
    const identity = { id, source: "web" } as const;
    if (request.method === "GET")
      return reply(200, await asStaff(identity, readVault));
    if (
      request.headers.get("content-type") !== "application/json" ||
      Number(request.headers.get("content-length")) > 300000
    )
      return reply(400);
    const body = await request.json().catch(() => null);
    const result = await asStaff(identity, () => writeVault(body));
    return typeof result === "number" ? reply(result) : reply(200, result);
  } catch (error) {
    return reply(denied(error) ? 403 : 500);
  }
}
export const GET = handle;
export const PUT = handle;
