/** Rules copied from the admin Portal's `dashboard-view.ts` (the apps stay separate). */

/**
 * A chart's value axis: round steps (1, 2 or 5 times a power of ten, in
 * whole `unit`s) from zero to just past the largest value, about `lines`
 * of them. Counts use unit 1; money uses 100, so every tick is a whole
 * shilling and prints with `kesFigure` (never divided here).
 */
export function niceScale(max: number, unit = 1, lines = 4): { top: number; ticks: number[] } {
  const units = Math.max(1, Math.ceil(max / unit));
  const raw = units / lines;
  let step = 1;
  if (raw > 1) {
    const pow = Math.pow(10, Math.floor(Math.log10(raw)));
    const f = raw / pow;
    step = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow;
  }
  const top = Math.ceil(units / step) * step;
  const ticks: number[] = [];
  for (let t = 0; t <= top; t += step) ticks.push(t * unit);
  return { top: top * unit, ticks };
}

/** "Good morning" from 05:00 to noon in Nairobi, "Good afternoon" until 17:00, "Good evening" otherwise. */
export function greeting(now: Date = new Date()): string {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", hour12: false }).format(now)) % 24;
  // The small hours belong to the evening before, not to the morning.
  return hour >= 5 && hour < 12 ? "Good morning" : hour >= 12 && hour < 17 ? "Good afternoon" : "Good evening";
}
