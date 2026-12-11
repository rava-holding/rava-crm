import { checkMcpToken } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";

export const dynamic = "force-dynamic";

function extractBearerToken(header: string | null) {
  const match = header?.match(/^Bearer\s+(\S+)\s*$/i);
  return match?.[1];
}

function withAuthHeaders(response: Response) {
  const headers = new Headers(response.headers);
  headers.set("Cache-Control", "no-store");
  headers.append("Vary", "Authorization");
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

// Bearer-token endpoint (Claude Code, Claude Desktop config, etc.).
async function handler(request: Request) {
  const token = extractBearerToken(request.headers.get("authorization"));
  if (!checkMcpToken(token)) {
    return new Response("Unauthorized", {
      status: 401,
      headers: { "WWW-Authenticate": "Bearer", "Cache-Control": "no-store", Vary: "Authorization" },
    });
  }
  return withAuthHeaders(await mcpHandler(request));
}

export { handler as GET, handler as POST, handler as DELETE };
