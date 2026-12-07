import { useLayoutEffect, useRef, useState } from "react";

/**
 * Rolls text vertically when it changes: the old word slides up and out,
 * the new one comes up from below, and the box eases to the new width.
 * Screen readers just read the current text (no live region). Moved from
 * the R5 preview's `bits.tsx` in C1 so the Home hero uses the same piece.
 */
export function RollText({ text, className }: { text: string; className?: string }): JSX.Element {
  const [items, setItems] = useState<{ t: string; k: number; out?: boolean }[]>([{ t: text, k: 0 }]);
  const [w, setW] = useState<number | null>(null);
  const measure = useRef<HTMLSpanElement>(null);
  const n = useRef(0);

  useLayoutEffect(() => {
    if (measure.current) setW(measure.current.offsetWidth);
    setItems((cur) => {
      const last = cur[cur.length - 1];
      if (last && last.t === text) return cur;
      n.current += 1;
      return [...cur.filter((i) => !i.out).map((i) => ({ ...i, out: true })), { t: text, k: n.current }];
    });
  }, [text]);

  return (
    <span className={["cr-roll", className].filter(Boolean).join(" ")} style={w != null ? { width: w } : undefined}>
      <span ref={measure} className="cr-roll__measure" aria-hidden="true">
        {text}
      </span>
      <span className="cr-visually-hidden">{text}</span>
      {items.map((i) => (
        <span
          key={i.k}
          aria-hidden="true"
          className={i.out ? "cr-roll__item is-out" : i.k === 0 ? "cr-roll__item is-first" : "cr-roll__item"}
          onAnimationEnd={() => i.out && setItems((cur) => cur.filter((x) => x.k !== i.k))}
        >
          {i.t}
        </span>
      ))}
    </span>
  );
}
