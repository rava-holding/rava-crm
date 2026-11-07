import { verifyUploadToken } from "@/lib/auth";
import { createFile, CrmError, MAX_FILE_DATA_URL } from "@/lib/crm";
import { fileDigest, guessMime } from "@/lib/file-content";

export const dynamic = "force-dynamic";

// Upload a local file with one curl command: curl -F file=@contract.pdf <url from the create_upload_link MCP tool>.
// The token in the URL is signed, names the project and category, and expires after a few minutes.
const MAX_BODY = Math.ceil(MAX_FILE_DATA_URL * 0.75) + 64_000; // the ~5MB file limit plus multipart overhead

const json = (body: unknown, status = 200) => Response.json(body, { status });

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const link = await verifyUploadToken((await params).token);
  if (!link) return json({ error: "لینک آپلود نامعتبر است یا منقضی شده؛ با create_upload_link لینک تازه بگیرید." }, 401);
  if (Number(request.headers.get("content-length") || 0) > MAX_BODY) return json({ error: "حجم فایل باید کمتر از ۵ مگابایت باشد." }, 413);
  let form: FormData;
  try { form = await request.formData(); } catch { return json({ error: "بدنه‌ی درخواست باید multipart/form-data با فیلد file باشد." }, 400); }
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) return json({ error: "فیلد file خالی است (curl -F file=@path)." }, 400);
  const name = (String(form.get("name") ?? "").trim() || file.name || "file").normalize("NFC");
  const mime = file.type && file.type !== "application/octet-stream" ? file.type : guessMime(name);
  const dataUrl = `data:${mime};base64,${Buffer.from(await file.arrayBuffer()).toString("base64")}`;
  try {
    const saved = await createFile({ projectId: link.projectId, name, mime, dataUrl, category: link.category });
    return json({ ...saved, ...fileDigest(dataUrl) }, 201);
  } catch (error) {
    if (error instanceof CrmError) return json({ error: error.message }, 400);
    console.error("upload error", error);
    return json({ error: "خطای داخلی سرور" }, 500);
  }
}
