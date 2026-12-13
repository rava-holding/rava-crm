import { asStaff, denied } from "@/db";
import { consumeUploadToken, verifyUploadToken } from "@/lib/auth";
import { createFile, CrmError, MAX_FILE_DATA_URL } from "@/lib/crm";
import { fileDigest, guessMime } from "@/lib/file-content";
import { crossOriginResponse, readForm, requestError, safeFilename } from "@/lib/request-security";

export const dynamic = "force-dynamic";
const MAX_BODY = Math.ceil(MAX_FILE_DATA_URL * 0.75) + 64_000;
const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const blocked = crossOriginResponse(request);
  if (blocked) return blocked;
  const token = (await params).token;
  if (!(await verifyUploadToken(token))) return json({ error: "لینک آپلود نامعتبر است یا منقضی شده؛ با create_upload_link لینک تازه بگیرید." }, 401);
  try {
    const form = await readForm(request, MAX_BODY);
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return json({ error: "فیلد file خالی است (curl -F file=@path)." }, 400);
    if (file.size > Math.floor(MAX_FILE_DATA_URL * 0.75)) return json({ error: "حجم فایل باید کمتر از ۵ مگابایت باشد." }, 413);
    const name = safeFilename(String(form.get("name") ?? "").trim() || file.name || "file");
    const mime = file.type && file.type !== "application/octet-stream" ? file.type : guessMime(name);
    const dataUrl = `data:${mime};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
    const link = await consumeUploadToken(token);
    if (!link) return json({ error: "این لینک قبلاً مصرف شده یا منقضی شده است." }, 401);
    const saved = await asStaff({id:link.userId,source:"upload"},()=>createFile({ projectId: link.projectId, name, mime, dataUrl, category: link.category }));
    return json({ ...saved, ...fileDigest(dataUrl) }, 201);
  } catch (error) {
    if(denied(error)) return json({error:"دسترسی ندارید."},403);
    const invalid = requestError(error);
    if (invalid) return invalid;
    if (error instanceof CrmError) return json({ error: error.message }, 400);
    console.error("upload error", error);
    return json({ error: "خطای داخلی سرور" }, 500);
  }
}
