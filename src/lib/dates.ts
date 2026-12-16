import DateObject from "react-date-object";
import persian from "react-date-object/calendars/persian";
import gregorian from "react-date-object/calendars/gregorian";

// Dates are stored as Gregorian "YYYY-MM-DD" strings; everything shown to people is Jalali.
export const TIME_ZONE = "Asia/Tehran";

const short = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", timeZone: TIME_ZONE });
const full = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE });
const weekday = new Intl.DateTimeFormat("fa-IR-u-ca-persian", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: TIME_ZONE });
const isoInTehran = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TIME_ZONE });
const jalaliParts = new Intl.DateTimeFormat("en-u-ca-persian-nu-latn", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: TIME_ZONE });

export const toDate = (date: string) => new Date(date.includes("T") ? date : `${date}T12:00:00`);
export const digits = (n: number) => n.toLocaleString("fa-IR");

export function formatDate(date: string | Date | null | undefined, isFull = false) {
  if (!date) return "بدون تاریخ";
  return (isFull ? full : short).format(typeof date === "string" ? toDate(date) : date);
}
export const formatToday = () => weekday.format(new Date());

/** Today's date in Tehran as "YYYY-MM-DD". */
export const todayISO = () => isoInTehran.format(new Date());
/** Any Date → its calendar day in Tehran as "YYYY-MM-DD". */
export const dateToISO = (d: Date) => isoInTehran.format(d);

/** Today (Tehran) plus n days, as "YYYY-MM-DD". */
export function addDaysISO(days: number) {
  const d = toDate(todayISO());
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Gregorian ISO date plus n calendar days (Tehran noon anchor), as "YYYY-MM-DD". */
export function addDaysFromISO(iso: string, days: number) {
  const d = toDate(iso.slice(0, 10));
  d.setDate(d.getDate() + days);
  return dateToISO(d);
}

/** "1405-08-04" (Latin digits), handy for AI clients. */
export function toJalaliISO(date: string | Date | null | undefined) {
  if (!date) return "";
  const parsed = typeof date === "string" ? toDate(date) : date;
  if (Number.isNaN(parsed.getTime())) return "";
  const parts = jalaliParts.formatToParts(parsed);
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** Whole days from today (Tehran) until a "YYYY-MM-DD" date; negative when overdue. */
export function daysFromToday(date: string) {
  const ms = toDate(date.slice(0, 10)).getTime() - toDate(todayISO()).getTime();
  return Math.round(ms / 86_400_000);
}

/** Short relative label for follow-up dates: امروز، فردا، ۳ روز تأخیر … */
export function relativeLabel(date: string) {
  if (!date) return "بدون تاریخ";
  const d = daysFromToday(date);
  if (d === 0) return "امروز";
  if (d === 1) return "فردا";
  if (d === -1) return "دیروز";
  if (d < 0) return `${digits(-d)} روز تأخیر`;
  if (d <= 6) return `${digits(d)} روز دیگر`;
  return formatDate(date);
}

export const toLatinDigits = (s: string) => s.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/**
 * Normalizes a Jalali month key ("YYYY-MM" or "YYYY/MM", Latin/Persian/Arabic digits, month 01..12).
 * Returns "" for empty input and null when invalid.
 */
export function normalizeMonth(input: unknown): string | null {
  if (input === undefined || input === null) return "";
  if (typeof input !== "string" || !input.trim()) return "";
  const m = toLatinDigits(input.trim()).match(/^(\d{4})[-/](\d{1,2})$/);
  if (!m) return null;
  const month = Number(m[2]);
  if (month < 1 || month > 12) return null;
  return `${m[1]}-${String(month).padStart(2, "0")}`;
}

/**
 * Accepts "YYYY-MM-DD" in either calendar (Jalali when the year is below 1700,
 * "/" also allowed, Persian digits allowed) and returns Gregorian "YYYY-MM-DD".
 * Rejects nonexistent calendar dates (e.g. 2026-02-31 or 1405-07-31) and trailing garbage.
 * Returns "" for empty input and null when it cannot be parsed.
 */
export function normalizeDate(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return "";
  const m = toLatinDigits(input.trim()).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (y >= 1700) {
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
    return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  }
  const obj = new DateObject({ calendar: persian, year: y, month: mo, day: d });
  if (obj.year !== y || obj.month.number !== mo || obj.day !== d) return null;
  return obj.convert(gregorian).format("YYYY-MM-DD");
}

/* ---------- Jalali months, weeks and durations (time tracking) ---------- */

export const JALALI_MONTHS = ["فروردین", "اردیبهشت", "خرداد", "تیر", "مرداد", "شهریور", "مهر", "آبان", "آذر", "دی", "بهمن", "اسفند"];

/** Jalali month key "1405-08" for a Gregorian "YYYY-MM-DD". */
export const jalaliMonth = (date: string) => toJalaliISO(date).slice(0, 7);

/** "آبان ۱۴۰۵" for a key like "1405-08". */
export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return y && m ? `${JALALI_MONTHS[m - 1]} ${y.toLocaleString("fa-IR", { useGrouping: false })}` : key;
}

export const currentMonth = () => jalaliMonth(todayISO());

/** "1405-08" shifted by `delta` months ("1405-01", -1 → "1404-12"). */
export function shiftMonth(key: string, delta: number) {
  const [y, m] = key.split("-").map(Number);
  const index = y * 12 + (m - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`;
}

/**
 * Gregorian range covering a Jalali month key, usable as an indexed SQL pre-filter on text date columns.
 * `to` is the first day of the NEXT month (inclusive on purpose): callers still apply the exact `jalaliMonth()` check.
 */
export function jalaliMonthRange(key: string) {
  if (!/^\d{4}-\d{2}$/.test(key)) return null;
  const from = normalizeDate(`${key}-01`), to = normalizeDate(`${shiftMonth(key, 1)}-01`);
  return from && to ? { from, to } : null;
}

/** Iranian week: Saturday → Friday. Returns Gregorian ISO dates of the week containing `date`. */
export function weekRange(date: string) {
  const d = toDate(date);
  const sinceSaturday = (d.getDay() + 1) % 7; // Sat=0 … Fri=6
  const start = new Date(d); start.setDate(d.getDate() - sinceSaturday);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  const iso = (x: Date) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
  return { start: iso(start), end: iso(end) };
}

const toLatin = (s: string) => s.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d))).replace(/[٫,]/g, ".");

/** "1.5", "۱٫۵", "1:30", "90m", "2h" → whole minutes. Returns null if it cannot be read. */
export function parseDuration(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 60) : null;
  if (typeof input !== "string" || !input.trim()) return null;
  const s = toLatin(input.trim().toLowerCase());
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d+):(\d{1,2})$/))) return Number(m[1]) * 60 + Number(m[2]);
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*m(?:in)?$/))) return Math.round(Number(m[1]));
  if ((m = s.match(/^(\d+(?:\.\d+)?)\s*h?$/))) return Math.round(Number(m[1]) * 60);
  return null;
}

/** Smallest unit of logged time: half an hour. */
export const MINUTES_STEP = 30;

/** Hours as a plain number in Persian digits: 120 → "۲", 150 → "۲٫۵" (never "2:30"). */
export function formatHours(minutes: number) {
  return (minutes / 60).toLocaleString("fa-IR", { maximumFractionDigits: 2, useGrouping: false });
}

/** 90 → 1.5 (for charts and API consumers). */
export const toHours = (minutes: number) => Math.round((minutes / 60) * 100) / 100;

/* ---------- Report periods: week, Jalali month, Jalali season, whole engagement, custom ---------- */

export type PeriodKind = "week" | "month" | "quarter" | "all" | "custom";
export type Period = { kind: PeriodKind; label: string; title: string; start: string; end: string };

export const SEASONS = ["بهار", "تابستان", "پاییز", "زمستان"];
export const PERIOD_TITLES: Record<PeriodKind, string> = { week: "گزارش هفتگی", month: "گزارش ماهانه", quarter: "گزارش فصلی", all: "گزارش جامع", custom: "گزارش" };

const addDays = (iso: string, days: number) => { const d = toDate(iso); d.setDate(d.getDate() + days); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
/** First Gregorian day of a Jalali month ("1405-08" → "2026-10-24"). */
const monthStart = (y: number, m: number) => normalizeDate(`${y}-${String(m).padStart(2, "0")}-01`) as string;
const nextMonth = (y: number, m: number): [number, number] => (m === 12 ? [y + 1, 1] : [y, m + 1]);

/** Period containing `anchor` (default today). For "all", pass the earliest date as `from`; for "custom", `from` and `to`. */
export function periodRange(kind: PeriodKind, opts: { anchor?: string; from?: string; to?: string } = {}): Period {
  const anchor = opts.anchor || todayISO();
  const [y, m] = jalaliMonth(anchor).split("-").map(Number);
  const title = PERIOD_TITLES[kind];
  if (kind === "week") { const w = weekRange(anchor); return { kind, title, start: w.start, end: w.end, label: `${formatDate(w.start)} تا ${formatDate(w.end, true)}` }; }
  if (kind === "month") { const [ny, nm] = nextMonth(y, m); return { kind, title, start: monthStart(y, m), end: addDays(monthStart(ny, nm), -1), label: monthLabel(`${y}-${String(m).padStart(2, "0")}`) }; }
  if (kind === "quarter") {
    const q = Math.floor((m - 1) / 3), first = q * 3 + 1, [ny, nm] = nextMonth(y, first + 2);
    return { kind, title, start: monthStart(y, first), end: addDays(monthStart(ny, nm), -1), label: `${SEASONS[q]} ${y.toLocaleString("fa-IR", { useGrouping: false })}` };
  }
  const start = opts.from || anchor, end = opts.to || todayISO();
  if (kind === "all") return { kind, title, start, end, label: `از ${formatDate(start, true)} تا ${formatDate(end, true)}` };
  return { kind, title, start, end, label: `${formatDate(start, true)} تا ${formatDate(end, true)}` };
}

/** Moves a period one step back or forward (week / month / season). */
export function shiftPeriod(p: Period, direction: 1 | -1): Period {
  if (p.kind === "week") return periodRange("week", { anchor: addDays(p.start, 7 * direction) });
  const [y, m] = jalaliMonth(p.start).split("-").map(Number);
  const step = p.kind === "quarter" ? 3 : 1;
  let ny = y, nm = m + step * direction;
  while (nm > 12) { nm -= 12; ny++; }
  while (nm < 1) { nm += 12; ny--; }
  return periodRange(p.kind, { anchor: monthStart(ny, nm) });
}
