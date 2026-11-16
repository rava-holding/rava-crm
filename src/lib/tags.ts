// Tag conventions shared by the web app, reports, PDF, email and MCP.
// A tag is either plain ("جریان") or grouped ("نوع: جلسه" = group «نوع», value «جلسه»).

/** Unifies Arabic letter variants (ي→ی, ك→ک) and collapses whitespace. */
export const normalizeLetters = (s: string) => s.replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/\s+/g, " ").trim();

/** Search-grade normalisation: lowercase, letter variants and Persian/Arabic digits → ASCII digits. */
export const normalizeSearch = (s: string) => normalizeLetters(s.toLowerCase())
  .replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d)))
  .replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

export type ParsedTag = { group: string | null; value: string };

/** Splits at the first ":" (or full-width "："). If either side is empty it is a plain tag. */
export function parseTag(tag: string): ParsedTag {
  const text = normalizeLetters(tag);
  const i = text.search(/[:：]/);
  if (i < 0) return { group: null, value: text };
  const group = normalizeLetters(text.slice(0, i));
  const value = normalizeLetters(text.slice(i + 1));
  if (!group || !value) return { group: null, value: normalizeLetters(text.replace(/[:：]/g, " ")) };
  return { group, value };
}

export type SectionBy = { kind: "group" | "tag" | "project"; key: string };

/** `sectionBy` is a group name, `tag:<plain tag>`, or `project` (alias «پروژه»). Empty → null. */
export function parseSectionBy(input: string | null | undefined): SectionBy | null {
  const s = normalizeLetters(input ?? "");
  if (!s) return null;
  if (s === "project" || s === "پروژه") return { kind: "project", key: "project" };
  if (/^tag\s*:/i.test(s)) {
    const key = normalizeLetters(s.replace(/^tag\s*:/i, ""));
    return key ? { kind: "tag", key } : null;
  }
  return { kind: "group", key: s };
}

/** Distinct values of one group on an entry's tags, alphabetical (Persian collation). */
export function groupValues(tags: string[], group: string): string[] {
  const out = new Set<string>();
  for (const t of tags) { const p = parseTag(t); if (p.group === group) out.add(p.value); }
  return [...out].sort((a, b) => a.localeCompare(b, "fa"));
}

/** True when the tag is displayed by the section heading (so the table need not repeat it). */
export function isSectionTag(tag: string, by: SectionBy | null) {
  if (!by) return false;
  const p = parseTag(tag);
  if (by.kind === "group") return p.group === by.key;
  if (by.kind === "tag") return p.group === null && p.value === by.key;
  return false;
}
