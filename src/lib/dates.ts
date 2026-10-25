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

/** Today (Tehran) plus n days, as "YYYY-MM-DD". */
export function addDaysISO(days: number) {
  const d = toDate(todayISO());
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** "1405-08-04" (Latin digits), handy for AI clients. */
export function toJalaliISO(date: string | Date | null | undefined) {
  if (!date) return "";
  const parts = jalaliParts.formatToParts(typeof date === "string" ? toDate(date) : date);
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

const toLatinDigits = (s: string) => s.replace(/[۰-۹]/g, d => String("۰۱۲۳۴۵۶۷۸۹".indexOf(d))).replace(/[٠-٩]/g, d => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));

/**
 * Accepts "YYYY-MM-DD" in either calendar (Jalali when the year is below 1700,
 * "/" also allowed, Persian digits allowed) and returns Gregorian "YYYY-MM-DD".
 * Returns "" for empty input and null when it cannot be parsed.
 */
export function normalizeDate(input: unknown): string | null {
  if (typeof input !== "string" || !input.trim()) return "";
  const m = toLatinDigits(input.trim()).match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  if (y >= 1700) return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const obj = new DateObject({ calendar: persian, year: y, month: mo, day: d });
  return obj.convert(gregorian).format("YYYY-MM-DD");
}
