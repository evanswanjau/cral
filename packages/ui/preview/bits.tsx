import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../src/v2/icons.js";
import { ErrorState, OfflineState, Skeleton, SlowBar } from "../src/v2/States.js";
import { useFrame } from "./frame.js";
import { logoUrl } from "./sample-data.js";

/** Customer site header used by the customer mock-ups (screen-local until R6). */
export function SiteHeader({ back }: { back?: string }): JSX.Element {
  return (
    <header className="pv-site-head">
      {back ? (
        <a href={back} className="cr-iconbtn" aria-label="Back">
          <Icon name="chevron-left" size={22} />
        </a>
      ) : (
        <a href="#/home" className="pv-logo">
          <img src={logoUrl} alt="CRAL home" width={58} height={30} />
        </a>
      )}
      <span className="pv-site-head__gap" />
      <a href="#/home" className="pv-site-head__link">Sign in</a>
    </header>
  );
}

/**
 * Rolls text vertically when it changes: the old word slides up and out,
 * the new one comes up from below, and the box eases to the new width.
 * Screen readers just read the current text (no live region).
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
    <span className={["pv-roll", className].filter(Boolean).join(" ")} style={w != null ? { width: w } : undefined}>
      <span ref={measure} className="pv-roll__measure" aria-hidden="true">
        {text}
      </span>
      <span className="cr-visually-hidden">{text}</span>
      {items.map((i) => (
        <span
          key={i.k}
          aria-hidden="true"
          className={i.out ? "pv-roll__item is-out" : i.k === 0 ? "pv-roll__item is-first" : "pv-roll__item"}
          onAnimationEnd={() => i.out && setItems((cur) => cur.filter((x) => x.k !== i.k))}
        >
          {i.t}
        </span>
      ))}
    </span>
  );
}

/**
 * Wraps a data region with the shell's Data toggle: draws loading, error,
 * offline and slow states around the real content. Empty is the screen's own.
 */
export function DataRegion({ children, skeleton, onRetry }: { children: ReactNode; skeleton: ReactNode; onRetry?: () => void }): JSX.Element {
  const { state } = useFrame();
  if (state === "loading") return <div aria-busy="true">{skeleton}</div>;
  if (state === "error") return <ErrorState onRetry={onRetry ?? (() => undefined)} />;
  if (state === "offline") return <OfflineState onRetry={onRetry ?? (() => undefined)} />;
  if (state === "slow")
    return (
      <>
        <SlowBar />
        <div aria-busy="true">{skeleton}</div>
      </>
    );
  return <>{children}</>;
}

export function CardSkeletons({ n = 3 }: { n?: number }): JSX.Element {
  return (
    <div className="pv-grid">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} style={{ display: "grid", gap: 8 }}>
          <Skeleton h={0} r={12} style={{ aspectRatio: "4 / 3", height: "auto" }} />
          <Skeleton w="70%" h={16} />
          <Skeleton w="45%" h={14} />
          <Skeleton w="30%" h={16} />
        </div>
      ))}
    </div>
  );
}
