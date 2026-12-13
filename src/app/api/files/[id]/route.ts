import { getFile } from "@/lib/crm";
import { withStaff } from "@/lib/route-auth";
import { attachmentDisposition, safeDownloadMime } from "@/lib/request-security";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withStaff(request, () => get(request, { params }));
}
async function get(request: Request, { params }: { params: Promise<{ id: string }> }) {

  try {
    const raw = (await params).id;
    if (!/^[1-9]\d{0,9}$/.test(raw)) return new Response("Not found", { status: 404 });
    const file = await getFile(Number(raw));
    const comma = file.dataUrl.indexOf(",");
    if (comma < 0) return new Response("Not found", { status: 404 });
    const body = Buffer.from(file.dataUrl.slice(comma + 1), "base64");
    return new Response(new Uint8Array(body), { headers: { "Content-Type": safeDownloadMime(file.name, file.mime), "Content-Disposition": attachmentDisposition(file.name), "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox", "Referrer-Policy": "no-referrer" } });
  } catch { return new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } }); }
}
