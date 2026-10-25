import { checkMcpToken } from "@/lib/auth";
import { mcpHandler } from "@/lib/mcp";

export const dynamic = "force-dynamic";

// Secret-URL endpoint for clients that only support "no auth" connectors (Claude.ai, ChatGPT).
async function handler(request: Request, { params }: { params: Promise<{ token: string }> }) {
  if (!checkMcpToken((await params).token)) return new Response("Not found", { status: 404 });
  return mcpHandler(request);
}

export { handler as GET, handler as POST, handler as DELETE };
