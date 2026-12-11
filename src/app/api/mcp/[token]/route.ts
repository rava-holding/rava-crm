import { checkMcpToken } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";
import { crossOriginResponse } from "@/lib/request-security";

export const dynamic = "force-dynamic";

function withSecretHeaders(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("Referrer-Policy", "no-referrer");
  headers.set("X-Robots-Tag", "noindex, nofollow");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

async function handler(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const token = (await params).token;
  if (token.length > 512 || !checkMcpToken(token)) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  }
  return withSecretHeaders(await mcpHandler(request));
}
export { handler as GET, handler as POST, handler as DELETE };