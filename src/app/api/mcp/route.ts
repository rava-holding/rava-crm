import { mcpUser, mcpIdentity } from "@/lib/team-auth";
import { mcpHandler } from "@/lib/mcp";
import { crossOriginResponse } from "@/lib/request-security";

export const dynamic = "force-dynamic";

function extractBearerToken(header: string | null) {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1];
}

function withAuthHeaders(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.append("Vary", "Authorization");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handler(request: Request) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const token = extractBearerToken(request.headers.get("authorization"));
  const id = token && token.length <= 512 ? await mcpUser(token) : null;
  if (!id) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store", Vary: "Authorization" },
    });
  }
  return withAuthHeaders(await mcpIdentity.run(id, () => mcpHandler(request)));
}
export { handler as GET, handler as POST, handler as DELETE };