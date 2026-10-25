import { getFile } from "@/lib/crm";

export const dynamic = "force-dynamic";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const file = await getFile(Number((await params).id) || 0);
    const comma = file.dataUrl.indexOf(",");
    const body = Buffer.from(file.dataUrl.slice(comma + 1), "base64");
    return new Response(body, {
      headers: {
        "Content-Type": file.mime || "application/octet-stream",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch {
    return new Response("Not found", { status: 404 });
  }
}
