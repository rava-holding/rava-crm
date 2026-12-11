// Turns a stored file (base64 data URL) into something an AI can read, and builds data URLs for AI uploads.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export const MAX_TEXT_CHARS = 120_000;

const TEXT_TYPES = /^(text\/|application\/(json|xml|csv|x-yaml|yaml|javascript|x-sh|sql)\b)/;
const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|xml|html?|ya?ml|log|ini|sql|js|ts|css)$/i;
const IMAGE_TYPES = /^image\/(png|jpe?g|gif|webp)$/;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const MIME_BY_EXT: Record<string, string> = {
  txt: "text/plain", md: "text/markdown", markdown: "text/markdown", csv: "text/csv", tsv: "text/tab-separated-values",
  json: "application/json", xml: "application/xml", html: "text/html", htm: "text/html", yaml: "application/yaml", yml: "application/yaml",
  pdf: "application/pdf", docx: DOCX, png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
};
export const guessMime = (name: string) => MIME_BY_EXT[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

export type FileContent =
  | { kind: "text"; text: string; truncated: boolean; pages?: number }
  | { kind: "image"; base64: string; mime: string }
  | { kind: "unsupported"; reason: string };

export function validateDataUrl(dataUrl: string, max = 7_000_000) {
  if (dataUrl.length > max || dataUrl.length < 10) return false;
  const match = /^data:([a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+)?(?:;charset=[a-z0-9-]+)?;base64,([A-Za-z0-9+/]+={0,2})$/i.exec(dataUrl);
  return !!match && (match[2].includes("=") ? match[2].length % 4 === 0 : match[2].length % 4 !== 1);
}

function decode(dataUrl: string) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0 || !dataUrl.startsWith("data:")) throw new Error("Invalid data URL");
  const header = dataUrl.slice(5, comma);
  const payload = dataUrl.slice(comma + 1);
  return header.endsWith(";base64") ? Buffer.from(payload, "base64") : Buffer.from(decodeURIComponent(payload), "utf8");
}

const BIDI_MARKS = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
const letterCount = (text: string) => text.match(/\p{L}/gu)?.length ?? 0;
// NFKC folds Arabic presentation forms (ﺳﺎﯾﺖ) back to normal Persian letters.
const cleanPdfText = (text: string) => text.replace(BIDI_MARKS, "").normalize("NFKC").replace(/\f/g, "\n\n").trim();

/**
 * Persian PDFs: poppler's pdftotext keeps right-to-left text in logical order, which pdf.js does not.
 * Its default mode suits normal PDFs (Word, browsers); -raw rescues visually-ordered ones, so keep whichever yields more text.
 * Returns null when pdftotext is unavailable.
 */
async function pdftotext(buffer: Buffer) {
  const dir = await mkdtemp(path.join(tmpdir(), "crm-pdf-"));
  try {
    const file = path.join(dir, "file.pdf");
    await writeFile(file, buffer);
    const opts = { maxBuffer: 20_000_000, timeout: 20_000 };
    const [reading, raw] = await Promise.all([
      exec("pdftotext", ["-enc", "UTF-8", file, "-"], opts),
      exec("pdftotext", ["-raw", "-enc", "UTF-8", file, "-"], opts),
    ]);
    const a = cleanPdfText(reading.stdout), b = cleanPdfText(raw.stdout);
    return { text: letterCount(a) >= letterCount(b) * 0.6 ? a : b, pages: reading.stdout.match(/\f/g)?.length };
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const clip = (text: string, pages?: number): FileContent => ({ kind: "text", text: text.slice(0, MAX_TEXT_CHARS), truncated: text.length > MAX_TEXT_CHARS, pages });

export async function readContent(file: { name: string; mime: string; dataUrl: string }): Promise<FileContent> {
  const mime = file.mime && file.mime !== "application/octet-stream" ? file.mime : guessMime(file.name);
  const buffer = decode(file.dataUrl);

  if (IMAGE_TYPES.test(mime)) return { kind: "image", base64: buffer.toString("base64"), mime };
  if (TEXT_TYPES.test(mime) || TEXT_EXT.test(file.name)) return clip(buffer.toString("utf8"));

  if (mime === "application/pdf" || /\.pdf$/i.test(file.name)) {
    let result = await pdftotext(buffer);
    if (!result) {
      const { extractText, getDocumentProxy } = await import("unpdf");
      const pdf = await getDocumentProxy(new Uint8Array(buffer));
      const { totalPages, text } = await extractText(pdf, { mergePages: true });
      result = { text: cleanPdfText(text), pages: totalPages };
    }
    if (!result.text) return { kind: "unsupported", reason: "این PDF متن قابل استخراج ندارد (احتمالاً اسکن‌شده است)." };
    return clip(result.text, result.pages);
  }
  if (mime === DOCX || /\.docx$/i.test(file.name)) {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer });
    return clip(value);
  }
  return { kind: "unsupported", reason: `خواندن این نوع فایل (${mime}) پشتیبانی نمی‌شود. فقط متن، PDF، Word (docx) و تصویر.` };
}

/** Data URL for a file the AI sends either as plain text or as base64. */
/** Byte size and sha256 of a stored file, so a round trip can be checked against the local original. */
export function fileDigest(dataUrl: string) {
  const bytes = decode(dataUrl);
  return { size: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export function toDataUrl(content: string, encoding: "text" | "base64", mime: string) {
  const base64 = encoding === "text" ? Buffer.from(content, "utf8").toString("base64") : content.replace(/\s+/g, "");
  if (encoding === "base64" && !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) return null;
  const type = encoding === "text" && !/charset=/i.test(mime) && mime.startsWith("text/") ? `${mime};charset=utf-8` : mime;
  return `data:${type};base64,${base64}`;
}
