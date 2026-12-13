import { withStaff } from "@/lib/route-auth";
import { actor } from "@/db";
import { rotateKey } from "@/lib/team-auth";
import { crossOriginResponse, readJson } from "@/lib/request-security";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
export function GET(request: Request) {
  return withStaff(request, async () => {
    const owner = actor()?.id === 1;
    return Response.json({ owner, token: owner ? (process.env.MCP_TOKEN ?? "") : "" }, { headers });
  });
}
export function POST(request: Request) {
  return withStaff(request, async () => {
    const blocked = crossOriginResponse(request);
    if (blocked) return blocked;
    const { action } = await readJson(request);
    if (action !== "rotate" && action !== "revoke") return Response.json({ error: "عملیات نامعتبر" }, { status: 400 });
    return Response.json({ token: await rotateKey(action === "revoke") }, { headers });
  });
}
