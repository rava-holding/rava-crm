import { esc } from "@/lib/email";

// Tiny renderer for the plain-text notes people write (## headings, - bullets, ۱. numbered lines, **bold**).
// Everything is HTML-escaped first, so notes can never inject markup into emails or PDFs.

const inline = (s: string) => esc(s).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/`([^`]+)`/g, "<code>$1</code>");

export function noteToHtml(text: string) {
  const out: string[] = [];
  let list: string[] | null = null;
  const flush = () => { if (list) { out.push(`<ul>${list.map(li => `<li>${li}</li>`).join("")}</ul>`); list = null; } };
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.trimEnd();
    const bullet = line.match(/^\s*[-•*]\s+(.*)$/);
    if (bullet) { (list ??= []).push(inline(bullet[1])); continue; }
    flush();
    const heading = line.match(/^(#{1,3})\s+(.*)$/);
    if (heading) out.push(`<h4>${inline(heading[2])}</h4>`);
    else if (line.trim()) out.push(`<p>${inline(line.trim())}</p>`);
  }
  flush();
  return out.join("");
}

/** Plain-text excerpt for emails: first ~`max` characters, cut at a sentence/line end, markdown marks removed. */
export function noteExcerpt(text: string, max = 380) {
  const plain = text.replace(/\r/g, "").split("\n").map(l => l.replace(/^#{1,3}\s+/, "").replace(/^\s*[-•*]\s+/, "• ").replace(/\*\*/g, "").trim()).filter(Boolean).join("\n");
  if (plain.length <= max) return { text: plain, truncated: false };
  const cut = plain.slice(0, max);
  const end = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf("."), cut.lastIndexOf("؛"));
  return { text: (end > max * 0.5 ? cut.slice(0, end + 1) : cut).trim(), truncated: true };
}
