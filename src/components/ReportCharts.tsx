"use client";

import { useState } from "react";
import { digits, formatHours } from "@/lib/dates";

// Theme-aware report charts for the web page (the PDF keeps using the string SVGs in lib/charts.ts).
export type Bin = { label: string; minutes: number };
export type Group = { name: string; minutes: number };

export const SERIES = [
  "var(--chart-1)", "var(--chart-2)", "var(--chart-3)",
  "color-mix(in srgb, var(--chart-1) 55%, var(--surface))", "color-mix(in srgb, var(--chart-2) 55%, var(--surface))",
];
const pct = (part: number, total: number) => digits(Math.round((part / (total || 1)) * 100));

export function ChartCard({ title, hint, children, wide }: { title: string; hint?: string; children: React.ReactNode; wide?: boolean }) {
  return <section className={`panel rc-card${wide ? " rp-wide" : ""}`}>
    <header className="rc-head"><h3>{title}</h3>{hint && <span>{hint}</span>}</header>
    {children}
  </section>;
}

/** Bars per bucket (earliest on the right). */
export function TimelineChart({ bins }: { bins: Bin[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 900, L = 16, R = 44, plotW = W - L - R;
  const H = 260, T = 24, B = 34, plotH = H - T - B;
  const max = Math.max(...bins.map(b => b.minutes), 30);
  const niceMax = Math.ceil(max / 60) * 60 || 60;
  const step = plotW / bins.length, bw = Math.min(30, step * 0.58);
  const xAt = (i: number) => W - R - step * (i + 0.5);
  const yAt = (m: number) => T + plotH - (m / niceMax) * plotH;
  const every = Math.max(1, Math.ceil(bins.length / 12));
  const tipPct = hover !== null ? Math.min(88, Math.max(12, (xAt(hover) / W) * 100)) : 50;

  return <div className="rc-timeline" onMouseLeave={() => setHover(null)}>
    <svg viewBox={`0 0 ${W} ${H}`} className="rc-svg" style={{ direction: "ltr" }} role="img" aria-label="نمودار زمانی ساعت‌های ثبت‌شده">
      {[0, 0.5, 1].map(f => <g key={f}>
        <line x1={L} x2={W - R} y1={yAt(niceMax * f)} y2={yAt(niceMax * f)} className="rc-grid" />
        <text x={W - R + 10} y={yAt(niceMax * f) + 5} className="rc-axis" textAnchor="start">{formatHours(niceMax * f)}</text>
      </g>)}
      {hover !== null && <rect x={xAt(hover) - step / 2} y={T} width={step} height={plotH} className="rc-hl" />}
      {bins.map((b, i) => {
        const x = xAt(i);
        return <g key={i} onMouseEnter={() => setHover(i)}>
          <rect x={x - step / 2} y={0} width={step} height={H} fill="transparent" />
          {b.minutes ? <rect x={x - bw / 2} y={yAt(b.minutes)} width={bw} height={Math.max(3, (b.minutes / niceMax) * plotH)} rx={5} fill={SERIES[0]} className="rc-bar" />
            : <circle cx={x} cy={yAt(0) - 3} r={2} className="rc-zero" />}
          {b.minutes > 0 && <text x={x} y={yAt(b.minutes) - 8} className="rc-value" textAnchor="middle">{formatHours(b.minutes)}</text>}
          {i % every === 0 && <text x={x} y={H - 10} className="rc-axis" textAnchor="middle">{b.label}</text>}
        </g>;
      })}
    </svg>
    {hover !== null && <div className="rc-tip" style={{ left: `${tipPct}%` }}>
      <strong>{bins[hover].label}</strong>
      <span>{formatHours(bins[hover].minutes)} ساعت</span>
    </div>}
  </div>;
}

/** Donut with an HTML legend (name, hours, percent). */
export function DonutChart({ items }: { items: Group[] }) {
  const total = items.reduce((a, i) => a + i.minutes, 0) || 1;
  const r = 52, sw = 20, C = 2 * Math.PI * r;
  const segments = items.reduce<{ name: string; len: number; offset: number; color: string }[]>((acc, it, i) => {
    const len = (it.minutes / total) * C;
    const prev = acc.at(-1);
    acc.push({ name: it.name, len, offset: prev ? prev.offset + prev.len : 0, color: SERIES[i % SERIES.length] });
    return acc;
  }, []);
  return <div className="rc-donut">
    <svg viewBox="0 0 140 140" className="rc-donut-svg" role="img" aria-label={`مجموع ${formatHours(total)} ساعت`}>
      <circle cx="70" cy="70" r={r} fill="none" className="rc-track" strokeWidth={sw} />
      {segments.map(seg => <circle key={seg.name} cx="70" cy="70" r={r} fill="none" stroke={seg.color} strokeWidth={sw} strokeDasharray={`${seg.len} ${C - seg.len}`} strokeDashoffset={-seg.offset} transform="rotate(-90 70 70)" />)}
      <text x="70" y="70" textAnchor="middle" className="rc-donut-num">{formatHours(total)}</text>
      <text x="70" y="88" textAnchor="middle" className="rc-axis">ساعت</text>
    </svg>
    <ul className="rc-list">
      {items.map((it, i) => <li key={it.name}><i style={{ background: SERIES[i % SERIES.length] }} aria-hidden="true" /><span className="rc-name">{it.name}</span><b>{formatHours(it.minutes)} ساعت</b><em>{pct(it.minutes, total)}٪</em></li>)}
    </ul>
  </div>;
}

/** Horizontal bars as an HTML list, longest first. */
export function HBarList({ items }: { items: Group[] }) {
  const total = items.reduce((a, i) => a + i.minutes, 0) || 1;
  const max = Math.max(...items.map(i => i.minutes), 1);
  return <ul className="rc-hbars">
    {items.map((it, i) => <li key={it.name}>
      <div className="rc-hrow"><span className="rc-name">{it.name}</span><b>{formatHours(it.minutes)} ساعت <em>· {pct(it.minutes, total)}٪</em></b></div>
      <div className="rc-htrack"><div style={{ width: `${Math.max(3, (it.minutes / max) * 100)}%`, background: SERIES[i % SERIES.length] }} /></div>
    </li>)}
  </ul>;
}
