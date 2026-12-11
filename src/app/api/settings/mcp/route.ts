import { requireAdmin } from "@/lib/route-auth";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const denied = await requireAdmin(request);
  if (denied) return denied;
  return Response.json({ token: process.env.MCP_TOKEN ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
