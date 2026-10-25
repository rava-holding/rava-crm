import { checkMcpToken } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";

export const dynamic = "force-dynamic";

// Bearer-token endpoint (Claude Code, Claude Desktop config, etc.).
async function handler(request: Request) {
  const token = request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!checkMcpToken(token)) return new Response("Unauthorized", { status: 401, headers: { "WWW-Authenticate": "Bearer" } });
  return mcpHandler(request);
}

export { handler as GET, handler as POST, handler as DELETE };
