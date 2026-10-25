export const dynamic = "force-dynamic";

// Logged-in only (guarded by proxy.ts): gives the MCP page the secret token to build connection snippets.
export async function GET() {
  return Response.json({ token: process.env.MCP_TOKEN ?? "" }, { headers: { "Cache-Control": "no-store" } });
}
