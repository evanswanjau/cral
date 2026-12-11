import { useEffect, useRef, useState, type ReactNode } from "react";
import { formatKes } from "./money.js";
import { prefersReducedMotion } from "./useDialog.js";

export interface SlipLine {
  id: string;
  label: string;
  /** Plex Mono detail, e.g. "KES 6,500 x 3 days". */
  detail?: string;
  cents: number;
}

export interface PriceSlipProps {
  lines: SlipLine[];
  totalLabel?: string;
  /** A short line under the total, e.g. a link to the terms. */
  footnote?: ReactNode;
  title?: string;
  /**
   * The total to show, when an API priced it (C3: the hire quote's own
   * `total`). Without it the slip sums its lines, as the preview does.
   */
  totalCents?: number;
  /** The figures shown are being replaced (a newer quote is loading). */
  busy?: boolean;
  /** Speak the total once it settles (default). Off for a read-only slip, so a page of them stays quiet. */
  announce?: boolean;
}

/** Tweens an integer-cents value toward `to` over `ms` (rounded every frame). */
function useCountTo(to: number, ms = 280): number {
  const [shown, setShown] = useState(to);
  const from = useRef(to);
  useEffect(() => {
    if (prefersReducedMotion()) {
      from.current = to;
      setShown(to);
      return;
    }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / ms);
      const eased = 1 - Math.pow(1 - t, 3);
      const v = Math.round(a + (to - a) * eased);
      setShown(v);
      from.current = v;
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [to, ms]);
  return shown;
}

/**
 * The live price slip: a paper receipt that builds line by line as dates
 * change. New lines slide in, the total rolls to its new value in Plex Mono.
 * Screen readers hear the final total once (a hidden live node), never the
 * rolling digits.
 */
export function PriceSlip({ lines, totalLabel = "Total", footnote, title = "Your price", totalCents, busy = false, announce: speak = true }: PriceSlipProps): JSX.Element {
  const total = totalCents ?? lines.reduce((s, l) => s + l.cents, 0);
  const rolling = useCountTo(total);
  const [announce, setAnnounce] = useState("");
  useEffect(() => {
    if (!speak) return;
    const t = window.setTimeout(() => setAnnounce(`${totalLabel} ${formatKes(total)}`), 400);
    return () => window.clearTimeout(t);
  }, [total, totalLabel, speak]);

  return (
    <section className={busy ? "cr-slip is-busy" : "cr-slip"} aria-label={title} aria-busy={busy || undefined}>
      <div className="cr-slip__paper">
        <p className="cr-slip__title">{title}</p>
        <ul className="cr-slip__lines">
          {lines.map((l) => (
            <li key={l.id} className="cr-slip__line">
              <span className="cr-slip__label">
                {l.label}
                {l.detail && <span className="cr-slip__detail">{l.detail}</span>}
              </span>
              <span className="cr-money">{formatKes(l.cents)}</span>
            </li>
          ))}
        </ul>
        <div className="cr-slip__total">
          <span>{totalLabel}</span>
          <span className="cr-money cr-slip__sum" aria-hidden="true">
            {formatKes(rolling)}
          </span>
          <span className="cr-visually-hidden">{formatKes(total)}</span>
        </div>
        {footnote && <div className="cr-slip__foot">{footnote}</div>}
      </div>
      <span className="cr-visually-hidden" aria-live="polite">
        {announce}
      </span>
    </section>
  );
}
