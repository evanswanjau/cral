import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { niceScale } from "../../lib/chart-scale.js";
import { cn } from "@/lib/utils";

/**
 * Today's charts, copied from the admin Portal's `Charts.tsx` (2026-12-24;
 * the apps stay separate): plain SVG, no charting library.
 * Each chart measures its own width and draws in real pixels, so text
 * never scales with the plot. Colours are Tailwind classes from the app
 * theme (tokens.ts); no hex is typed here. One value axis per chart, a
 * legend for two series, a hover readout per day, and a visually hidden
 * list of every value so nothing is reachable by hover alone.
 */

export interface ChartSeries {
  name: string;
  values: number[];
  /** SVG classes for the mark, e.g. "fill-primary" or "stroke-primary". */
  mark: string;
  /** Background class for the legend and readout swatch, e.g. "bg-primary". */
  swatch: string;
}

interface FrameProps {
  /** One hover heading per day: "Mon 15 Dec". */
  headings: string[];
  /** One word per day for the axis: "5 Dec", "Today". */
  axis: string[];
  series: ChartSeries[];
  /** How a value prints on the axis and in the readout. */
  format: (v: number) => string;
  /** The axis steps in whole units of this (1 for counts, 100 for money in cents). */
  unit?: number;
  /** The chart's name for a screen reader. */
  label: string;
  height?: number;
  /** Draw the second series inside the first one's bar (a part of it, like a fee inside takings) instead of beside it. */
  inside?: boolean;
  /** The last day is still running: its bars are drawn faint and its readout says "so far". */
  partLast?: boolean;
}

function useWidth<T extends HTMLElement>(): [RefObject<T>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setW(Math.floor(el.getBoundingClientRect().width));
    const ro = new ResizeObserver((entries) => setW(Math.floor(entries[0]?.contentRect.width ?? 0)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const TOP = 10;
const BOTTOM = 24;
const RIGHT = 8;
const AXIS_TEXT = "fill-neutral-600 font-mono text-[11px]";

/** The shared plot geometry: a left gutter sized to the widest tick, one slot per day. */
function frame(w: number, h: number, n: number, ticks: number[], format: (v: number) => string) {
  const widest = ticks.reduce((m, t) => Math.max(m, format(t).length), 1);
  const left = Math.round(widest * 6.8) + 12;
  const plotW = Math.max(0, w - left - RIGHT);
  const plotH = h - TOP - BOTTOM;
  const slot = n > 0 ? plotW / n : 0;
  // A day label needs about 48 px; always keep the last one (today).
  const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(plotW / 48))));
  return { left, plotW, plotH, slot, every };
}

function Grid({ ticks, top, left, w, plotH, format }: { ticks: number[]; top: number; left: number; w: number; plotH: number; format: (v: number) => string }): JSX.Element {
  return (
    <g aria-hidden="true">
      {ticks.map((t) => {
        const y = TOP + plotH - (top === 0 ? 0 : (t / top) * plotH);
        return (
          <g key={t}>
            <line x1={left} x2={w - RIGHT} y1={y} y2={y} className={t === 0 ? "stroke-neutral-300" : "stroke-neutral-200"} strokeWidth="1" strokeDasharray={t === 0 ? undefined : "3 4"} />
            <text x={left - 8} y={y + 3.5} textAnchor="end" className={AXIS_TEXT}>
              {format(t)}
            </text>
          </g>
        );
      })}
    </g>
  );
}

function DayAxis({ axis, left, slot, every, y }: { axis: string[]; left: number; slot: number; every: number; y: number }): JSX.Element {
  const last = axis.length - 1;
  return (
    <g aria-hidden="true">
      {axis.map((word, i) =>
        (last - i) % every === 0 ? (
          <text key={i} x={left + (i + 0.5) * slot} y={y} textAnchor="middle" className={cn(AXIS_TEXT, i === last && "fill-neutral-900 font-semibold")}>
            {word}
          </text>
        ) : null,
      )}
    </g>
  );
}

function Readout({ x, w, heading, series, index, format }: { x: number; w: number; heading: string; series: ChartSeries[]; index: number; format: (v: number) => string }): JSX.Element {
  const flip = x > w / 2;
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-1 z-10 min-w-[150px] rounded-lg border border-border bg-popover px-3 py-2 text-[12px] text-popover-foreground shadow-md"
      style={{ left: x, transform: flip ? "translateX(calc(-100% - 14px))" : "translateX(14px)" }}
    >
      <p className="m-0 mb-1 font-semibold">{heading}</p>
      {series.map((s) => (
        <p key={s.name} className="m-0 flex items-center gap-2 leading-5">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", s.swatch)} />
          <span className="flex-1 text-muted-foreground">{s.name}</span>
          <span className="font-mono font-medium [font-variant-numeric:tabular-nums]">{format(s.values[index] ?? 0)}</span>
        </p>
      ))}
    </div>
  );
}

/** Every value in words, for a screen reader and for anyone without a pointer. */
function ValueList({ headings, series, format }: { headings: string[]; series: ChartSeries[]; format: (v: number) => string }): JSX.Element {
  return (
    <ul className="sr-only">
      {headings.map((h, i) => (
        <li key={i}>
          {h}: {series.map((s) => `${format(s.values[i] ?? 0)} ${s.name.toLowerCase()}`).join(", ")}
        </li>
      ))}
    </ul>
  );
}

export function Legend({ series }: { series: ChartSeries[] }): JSX.Element {
  return (
    <ul className="m-0 flex list-none flex-wrap gap-x-4 gap-y-1 p-0 text-[12px] text-muted-foreground">
      {series.map((s) => (
        <li key={s.name} className="flex items-center gap-1.5">
          <span className={cn("h-2.5 w-2.5 rounded-[3px]", s.swatch)} aria-hidden="true" />
          {s.name}
        </li>
      ))}
    </ul>
  );
}

/**
 * A smooth line through the points that never overshoots them (monotone
 * cubic): a day at zero stays on the baseline, a peak stays the peak.
 */
function curve(p: Array<[number, number]>): string {
  const n = p.length;
  if (n === 0) return "";
  const at = (i: number): [number, number] => p[i] ?? [0, 0];
  const f = (v: number) => v.toFixed(1);
  if (n < 3) return p.map(([x, y], i) => `${i === 0 ? "M" : "L"}${f(x)},${f(y)}`).join("");
  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(at(i + 1)[0] - at(i)[0]);
    slope.push((at(i + 1)[1] - at(i)[1]) / (dx[i] || 1));
  }
  const m: number[] = [slope[0] ?? 0];
  for (let i = 1; i < n - 1; i++) {
    const a = slope[i - 1] ?? 0;
    const b = slope[i] ?? 0;
    m.push(a * b <= 0 ? 0 : (a + b) / 2);
  }
  m.push(slope[n - 2] ?? 0);
  for (let i = 0; i < n - 1; i++) {
    const sl = slope[i] ?? 0;
    if (sl === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = (m[i] ?? 0) / sl;
    const b = (m[i + 1] ?? 0) / sl;
    const h = Math.hypot(a, b);
    if (h > 3) {
      m[i] = (3 / h) * a * sl;
      m[i + 1] = (3 / h) * b * sl;
    }
  }
  let d = `M${f(at(0)[0])},${f(at(0)[1])}`;
  for (let i = 0; i < n - 1; i++) {
    const [x0, y0] = at(i);
    const [x1, y1] = at(i + 1);
    const t = (dx[i] ?? 0) / 3;
    d += `C${f(x0 + t)},${f(y0 + (m[i] ?? 0) * t)} ${f(x1 - t)},${f(y1 - (m[i + 1] ?? 0) * t)} ${f(x1)},${f(y1)}`;
  }
  return d;
}

/** The soft fill under a line: the theme's primary, fading to nothing at the baseline. */
function Fade({ id }: { id: string }): JSX.Element {
  return (
    <defs>
      <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
        <stop offset="0%" className="[stop-color:hsl(var(--primary))]" stopOpacity="0.28" />
        <stop offset="100%" className="[stop-color:hsl(var(--primary))]" stopOpacity="0" />
      </linearGradient>
    </defs>
  );
}

/** A bar with a rounded top, square on the baseline. */
function barPath(x: number, y: number, w: number, h: number): string {
  const r = Math.min(5, w / 2, h);
  return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
}

/**
 * Bars per day on one axis: side by side per series, or the second series
 * inside the first when it is a part of it. A day still running is drawn
 * faint, so a part-day never reads as a drop.
 */
export function BarChart({ headings, axis, series, format, unit = 1, label, height = 220, inside = false, partLast = false }: FrameProps): JSX.Element {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const n = headings.length;
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const { top, ticks } = niceScale(max, unit);
  const f = frame(w, height, n, ticks, format);
  const k = inside ? 1 : Math.max(1, series.length);
  const gap = f.slot < 30 ? 1 : 3;
  const room = f.slot < 30 ? 4 : 10;
  const barW = Math.max(2, Math.min(inside ? 30 : 18, (f.slot - room - gap * (k - 1)) / k));
  const groupW = barW * k + gap * (k - 1);
  return (
    <div ref={ref} className="relative" style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label} className="block" onMouseLeave={() => setHover(null)}>
          <Grid ticks={ticks} top={top} left={f.left} w={w} plotH={f.plotH} format={format} />
          {headings.map((_, i) => {
            const x0 = f.left + i * f.slot;
            const part = partLast && i === n - 1;
            return (
              <g key={i}>
                {hover === i && <rect x={x0 + 2} y={TOP} width={Math.max(0, f.slot - 4)} height={f.plotH} rx="6" className="fill-neutral-100" />}
                {series.map((s, j) => {
                  const v = s.values[i] ?? 0;
                  if (v <= 0) return null;
                  const h = Math.max(2, (v / top) * f.plotH);
                  return <path key={s.name} d={barPath(x0 + (f.slot - groupW) / 2 + (inside ? 0 : j) * (barW + gap), TOP + f.plotH - h, barW, h)} className={s.mark} opacity={part ? 0.45 : 1} />;
                })}
                <rect x={x0} y={0} width={f.slot} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
              </g>
            );
          })}
          <DayAxis axis={axis} left={f.left} slot={f.slot} every={f.every} y={height - 6} />
        </svg>
      )}
      {hover !== null && <Readout x={f.left + (hover + 0.5) * f.slot} w={w} heading={`${headings[hover] ?? ""}${partLast && hover === n - 1 ? ", so far" : ""}`} series={series} index={hover} format={format} />}
      <ValueList headings={headings.map((h, i) => (partLast && i === n - 1 ? `${h}, so far` : h))} series={series} format={format} />
    </div>
  );
}

/** A tile's 14-day trace: no axes, no numbers, decoration beside a figure that is printed in full. */
export function Spark({ values, height = 44 }: { values: number[]; height?: number }): JSX.Element {
  const [ref, w] = useWidth<HTMLDivElement>();
  const fade = useId();
  const n = values.length;
  const max = Math.max(0, ...values);
  const pad = 4;
  const xOf = (i: number) => (n <= 1 ? w / 2 : pad + (i / (n - 1)) * (w - pad * 2));
  const yOf = (v: number) => height - pad - (max === 0 ? 0 : (v / max) * (height - pad * 2));
  const d = curve(values.map((v, i): [number, number] => [xOf(i), yOf(v)]));
  return (
    <div ref={ref} aria-hidden="true" style={{ height }}>
      {w > 0 && n > 0 && (
        <svg width={w} height={height} className="block">
          {max === 0 ? (
            <line x1={pad} x2={w - pad} y1={height - pad} y2={height - pad} className="stroke-neutral-300" strokeWidth="1.5" strokeLinecap="round" />
          ) : (
            <>
              <Fade id={fade} />
              <path d={`${d}L${xOf(n - 1).toFixed(1)},${height}L${xOf(0).toFixed(1)},${height}Z`} fill={`url(#${fade})`} />
              <path d={d} fill="none" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" className="stroke-primary" />
              <circle cx={xOf(n - 1)} cy={yOf(values[n - 1] ?? 0)} r="3" strokeWidth="2" className="fill-primary stroke-card" />
            </>
          )}
        </svg>
      )}
    </div>
  );
}
