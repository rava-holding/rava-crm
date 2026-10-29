import { esc } from "@/lib/email";
import { C } from "@/lib/brand";
import tokens from "../../brand/rava/tokens/tokens.json";
import { digits, formatDate, formatHours, jalaliMonth, monthLabel, toDate, toJalaliISO, weekRange } from "@/lib/dates";

// Dependency-free SVG charts for the PDF report. Right-to-left: the earliest item sits on the right.

// Brand chart colors only: series 1 green, 2 coral, 3 light green; further slices step through the green ramp.
export const PALETTE = [C["chart-1"], C["chart-2"], C["chart-3"], tokens.ramp.khalij["800"], tokens.ramp.coral["300"]];
const INK = C.text, MUTED = C["chart-axis"], GRID = C["chart-grid"];

type Entry = { workDate: string; minutes: number };
export type Bin = { label: string; minutes: number };

const addDays = (iso: string, n: number) => { const d = toDate(iso); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const daysBetween = (a: string, b: string) => Math.round((toDate(b).getTime() - toDate(a).getTime()) / 86_400_000);

/** Groups entries into days (≤31 days), Iranian weeks (≤190 days) or Jalali months, including empty buckets. */
export function timeBins(entries: Entry[], start: string, end: string): { bins: Bin[]; unit: "day" | "week" | "month" } {
  const span = daysBetween(start, end) + 1;
  const sum = (from: string, to: string) => entries.filter(e => e.workDate >= from && e.workDate <= to).reduce((a, e) => a + e.minutes, 0);
  if (span <= 31) {
    return { unit: "day", bins: Array.from({ length: span }, (_, i) => { const d = addDays(start, i); return { label: digits(Number(toJalaliISO(d).slice(8))), minutes: sum(d, d) }; }) };
  }
  if (span <= 190) {
    const bins: Bin[] = [];
    for (let s = weekRange(start).start; s <= end; s = addDays(s, 7)) bins.push({ label: formatDate(s), minutes: sum(s, addDays(s, 6)) });
    return { unit: "week", bins };
  }
  const months = [...new Set(Array.from({ length: span }, (_, i) => jalaliMonth(addDays(start, i))))];
  return { unit: "month", bins: months.map(m => ({ label: monthLabel(m), minutes: entries.filter(e => jalaliMonth(e.workDate) === m).reduce((a, e) => a + e.minutes, 0) })) };
}

// `anchor` is PHYSICAL here ("end" = text ends at x, i.e. extends leftwards). In a right-to-left SVG the browser swaps
// start/end, so they are swapped back; the Persian text keeps its own correct right-to-left order.
const text = (x: number, y: number, s: string, o: { size?: number; fill?: string; anchor?: string; weight?: number } = {}) => {
  const a = o.anchor === "end" ? "start" : o.anchor === "start" ? "end" : "middle";
  return `<text x="${x}" y="${y}" font-size="${o.size ?? 10}" fill="${o.fill ?? MUTED}" text-anchor="${a}" font-weight="${o.weight ?? 400}">${esc(s)}</text>`;
};

/** Vertical bars over time, newest on the left, plus a cumulative line when there are enough buckets. */
export function timelineChart(bins: Bin[], title: string, cumulative = true) {
  const W = 680, H = 220, left = 18, right = 14, top = 36, bottom = 40;
  const plotW = W - left - right, plotH = H - top - bottom;
  const max = Math.max(...bins.map(b => b.minutes), 30);
  const niceMax = Math.ceil(max / 60) * 60 || 60;
  const step = plotW / bins.length, bw = Math.min(34, step * 0.62);
  const xAt = (i: number) => W - right - step * (i + 0.5); // i = 0 is the earliest, drawn on the right
  const yAt = (m: number) => top + plotH - (m / niceMax) * plotH;
  const grid = [0, 0.5, 1].map(f => { const y = yAt(niceMax * f); return `<line x1="${left}" x2="${W - right}" y1="${y}" y2="${y}" stroke="${GRID}" stroke-width="1"/>${text(left, y - 3, formatHours(niceMax * f), { anchor: "start", size: 9 })}`; }).join("");
  const labelEvery = Math.max(1, Math.ceil(bins.length / 16));
  const bars = bins.map((b, i) => {
    const x = xAt(i), h = (b.minutes / niceMax) * plotH;
    return `${b.minutes ? `<rect x="${x - bw / 2}" y="${yAt(b.minutes)}" width="${bw}" height="${h}" rx="3" fill="${PALETTE[0]}"/>${text(x, yAt(b.minutes) - 4, formatHours(b.minutes), { size: 9, fill: INK, weight: 700 })}` : `<line x1="${x - bw / 4}" x2="${x + bw / 4}" y1="${yAt(0) - 1}" y2="${yAt(0) - 1}" stroke="${GRID}" stroke-width="2"/>`}${i % labelEvery === 0 ? text(x, H - bottom + 14, b.label, { size: 9 }) : ""}`;
  }).join("");
  let line = "";
  if (cumulative && bins.length >= 3) {
    let acc = 0; const total = bins.reduce((a, b) => a + b.minutes, 0);
    const pts = bins.map((b, i) => { acc += b.minutes; return [xAt(i), top + plotH - (acc / (total || 1)) * plotH] as const; });
    line = `<polyline points="${pts.map(p => p.join(",")).join(" ")}" fill="none" stroke="${C["chart-2"]}" stroke-width="2" stroke-linejoin="round"/>${pts.map(p => `<circle cx="${p[0]}" cy="${p[1]}" r="2.6" fill="${C["chart-2"]}"/>`).join("")}`;
  }
  const legend = `<g>${text(W - right, 12, title, { anchor: "end", size: 11, fill: INK, weight: 700 })}${cumulative && bins.length >= 3 ? `<circle cx="${left + 6}" cy="9" r="4" fill="${C["chart-2"]}"/>${text(left + 14, 12, "روند تجمعی (درصد از مجموع)", { anchor: "start", size: 9 })}` : ""}</g>`;
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="V, Tahoma, sans-serif">${legend}${grid}${bars}${line}</svg>`;
}

/** Donut with the share of each name, plus a legend of hours and percent. */
export function donutChart(items: { name: string; minutes: number }[], title: string) {
  const total = items.reduce((a, i) => a + i.minutes, 0) || 1;
  const W = 330, H = 190, cx = 255, cy = 100, r = 52, sw = 22, C = 2 * Math.PI * r;
  let offset = 0;
  const arcs = items.map((it, i) => { const len = (it.minutes / total) * C; const seg = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${PALETTE[i % PALETTE.length]}" stroke-width="${sw}" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-offset}" transform="rotate(-90 ${cx} ${cy})"/>`; offset += len; return seg; }).join("");
  const rows = items.slice(0, 6).map((it, i) => { const y = 52 + i * 22; return `<rect x="150" y="${y - 10}" width="10" height="10" rx="2" fill="${PALETTE[i % PALETTE.length]}"/>${text(144, y - 1, it.name, { anchor: "end", size: 11, fill: INK })}${text(10, y - 1, `${formatHours(it.minutes)} ساعت · ${digits(Math.round((it.minutes / total) * 100))}٪`, { anchor: "start", size: 10 })}`; }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="V, Tahoma, sans-serif">${text(W - 6, 14, title, { anchor: "end", size: 11, fill: INK, weight: 700 })}${arcs}${text(cx, cy - 2, formatHours(total), { size: 17, fill: INK, weight: 800 })}${text(cx, cy + 14, "ساعت", { size: 9 })}${rows}</svg>`;
}

/** Horizontal bars (one per name), longest on top. */
export function hbarChart(items: { name: string; minutes: number }[], title: string) {
  const W = 330, rowH = 28, H = 30 + items.length * rowH, labelW = 120, max = Math.max(...items.map(i => i.minutes), 1);
  const rows = items.map((it, i) => { const y = 34 + i * rowH, w = ((W - labelW - 54) * it.minutes) / max; return `${text(W - 6, y + 11, it.name.length > 22 ? `${it.name.slice(0, 21)}…` : it.name, { anchor: "end", size: 10.5, fill: INK })}<rect x="${W - labelW - w}" y="${y}" width="${Math.max(w, 2)}" height="14" rx="3" fill="${PALETTE[i % PALETTE.length]}"/>${text(W - labelW - w - 5, y + 11, formatHours(it.minutes), { anchor: "end", size: 10, fill: INK, weight: 700 })}`; }).join("");
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" xmlns="http://www.w3.org/2000/svg" font-family="V, Tahoma, sans-serif">${text(W - 6, 14, title, { anchor: "end", size: 11, fill: INK, weight: 700 })}${rows}</svg>`;
}
