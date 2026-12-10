import { useRef, useState, type KeyboardEvent } from "react";
import { Icon, type IconName } from "./icons.js";
import { prefersReducedMotion } from "./useDialog.js";

export interface Photo {
  src: string;
  alt: string;
}

export interface PhotoStripProps {
  photos: Photo[];
  /** CSS aspect-ratio of the frame. */
  ratio?: string;
  /**
   * First-row / hero photos: photo 0 loads eagerly with high fetch
   * priority (it is likely the LCP). Everything else is lazy.
   */
  priority?: boolean;
  /** Accessible name of the strip, e.g. the listing title. */
  label: string;
  size?: "card" | "hero";
  /** A tap on a photo (not a swipe): cards use it to open the listing. */
  onOpen?: (() => void) | undefined;
  /**
   * What a missing or failed photo shows instead, on a neutral panel: the
   * kind of thing listed. Never a trust or status mark.
   */
  fallbackIcon?: IconName | undefined;
}

/** No photo, or one that didn't load. The browser's broken-image mark never shows. */
function NoPhoto({ icon, size, alt }: { icon: IconName; size: "card" | "hero"; alt?: string }): JSX.Element {
  return (
    <div className="cr-strip__none" {...(alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true })}>
      <Icon name={icon} size={size === "hero" ? 56 : 40} />
    </div>
  );
}

/**
 * Data costs money in Kenya, so a card loads ONE photo. Photos 2..n are not
 * even in the DOM until the person shows intent: the first swipe (scroll),
 * pointer down, or arrow press. Then they mount lazily, and the strip
 * scroll-snaps between them.
 */
export function PhotoStrip({ photos, ratio = "4 / 3", priority = false, label, size = "card", onOpen, fallbackIcon = "car" }: PhotoStripProps): JSX.Element {
  const [woken, setWoken] = useState(false);
  const [index, setIndex] = useState(0);
  const track = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  const many = photos.length > 1;
  const downAt = useRef<{ x: number; y: number } | null>(null);
  const shown = woken ? photos : photos.slice(0, 1);

  const wake = () => {
    if (!woken && many) setWoken(true);
  };

  const go = (to: number) => {
    wake();
    const n = Math.max(0, Math.min(photos.length - 1, to));
    setIndex(n);
    // Wait a frame so freshly woken slides exist before scrolling to them.
    requestAnimationFrame(() => {
      const el = track.current;
      if (el) el.scrollTo({ left: n * el.clientWidth, behavior: prefersReducedMotion() ? "auto" : "smooth" });
    });
  };

  const onScroll = () => {
    const el = track.current;
    if (!el) return;
    setIndex(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)));
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      go(index + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      go(index - 1);
    }
  };

  const dots = Math.min(photos.length, 5);
  const activeDot = photos.length <= 5 ? index : Math.round((index / (photos.length - 1)) * (dots - 1));

  return (
    <div
      className={`cr-strip cr-strip--${size}`}
      style={{ aspectRatio: ratio }}
      role="group"
      aria-roledescription="carousel"
      aria-label={label}
      onKeyDown={onKey}
    >
      <div
        ref={track}
        className="cr-strip__track"
        onScroll={() => {
          wake();
          onScroll();
        }}
        onPointerDown={(e) => {
          downAt.current = { x: e.clientX, y: e.clientY };
          wake();
        }}
        onTouchStart={wake}
        onClick={(e) => {
          const d = downAt.current;
          downAt.current = null;
          // A tap opens; a swipe (more than 8 px of travel) only scrolls.
          if (onOpen && (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) < 8)) onOpen();
        }}
      >
        {photos.length === 0 && <NoPhoto icon={fallbackIcon} size={size} />}
        {shown.map((p, i) => (
          <div className="cr-strip__slide" key={p.src} aria-hidden={i !== index || undefined}>
            {failed.has(p.src) ? (
              <NoPhoto icon={fallbackIcon} size={size} alt={p.alt} />
            ) : (
              <img
                src={p.src}
                alt={p.alt}
                decoding="async"
                loading={i === 0 && priority ? "eager" : "lazy"}
                // React 18 doesn't know fetchPriority yet; the lowercase
                // attribute reaches the DOM as-is.
                {...(i === 0 && priority ? { fetchpriority: "high" } : {})}
                draggable={false}
                onError={() => setFailed((cur) => new Set(cur).add(p.src))}
              />
            )}
          </div>
        ))}
      </div>
      {many && (
        <>
          <button
            type="button"
            className="cr-strip__nav cr-strip__nav--prev"
            aria-label="Previous photo"
            disabled={index === 0}
            onClick={() => go(index - 1)}
          >
            <Icon name="chevron-left" size={18} />
          </button>
          <button
            type="button"
            className="cr-strip__nav cr-strip__nav--next"
            aria-label="Next photo"
            disabled={index === photos.length - 1}
            onClick={() => go(index + 1)}
          >
            <Icon name="chevron-right" size={18} />
          </button>
          <div className="cr-strip__dots" aria-hidden="true">
            {Array.from({ length: dots }, (_, i) => (
              <span key={i} className={i === activeDot ? "is-on" : undefined} />
            ))}
          </div>
          <span className="cr-visually-hidden" aria-live="polite">
            {woken ? `Photo ${index + 1} of ${photos.length}` : ""}
          </span>
        </>
      )}
    </div>
  );
}
