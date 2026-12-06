import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconButton } from "./Button.js";
import { useDialog } from "./useDialog.js";

/** Keeps a closing dialog mounted long enough to play its exit. */
function usePresence(open: boolean, ms = 260): { mounted: boolean; shown: boolean } {
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(open);
  useEffect(() => {
    if (open) {
      setMounted(true);
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
      return () => cancelAnimationFrame(r);
    }
    setShown(false);
    const t = window.setTimeout(() => setMounted(false), ms);
    return () => window.clearTimeout(t);
  }, [open, ms]);
  return { mounted, shown };
}

export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Optional line under the title. */
  description?: string | undefined;
  children: ReactNode;
  /** Sticky action row at the bottom. */
  footer?: ReactNode;
  /** Render inside this element instead of document.body (the preview's phone frame). */
  container?: HTMLElement | null | undefined;
}

/**
 * Bottom sheet on a phone, centred dialog on a wide screen. Drag the handle
 * (or the header) down past 96 px, or flick it, to dismiss; Esc and the
 * scrim close it too. Focus is trapped while open and returns to the
 * opener on close.
 */
export function Sheet({ open, onClose, title, description, children, footer, container }: SheetProps): JSX.Element | null {
  const { mounted, shown } = usePresence(open);
  const panel = useDialog<HTMLDivElement>(open && mounted, onClose);
  const titleId = useId();
  const drag = useRef<{ y: number; t: number } | null>(null);
  const [dy, setDy] = useState(0);

  const down = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = { y: e.clientY, t: performance.now() };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    setDy(Math.max(0, e.clientY - drag.current.y));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) return;
    const dist = Math.max(0, e.clientY - drag.current.y);
    const speed = dist / Math.max(1, performance.now() - drag.current.t);
    drag.current = null;
    setDy(0);
    if (dist > 96 || speed > 0.6) onClose();
  };

  if (!mounted) return null;
  const target = container ?? document.body;

  return createPortal(
    <div className={shown ? "cr-sheet-root is-open" : "cr-sheet-root"} data-in-frame={container ? "" : undefined}>
      <div className="cr-scrim" onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        className={dy ? "cr-sheet is-dragging" : "cr-sheet"}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        style={dy ? { transform: `translateY(${dy}px)` } : undefined}
      >
        <div className="cr-sheet__grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="cr-sheet__handle" aria-hidden="true" />
          <div className="cr-sheet__head">
            <div>
              <h2 id={titleId} className="cr-sheet__title">
                {title}
              </h2>
              {description && <p className="cr-sheet__desc">{description}</p>}
            </div>
            <IconButton icon="x" label="Close" onClick={onClose} onPointerDown={(e) => e.stopPropagation()} />
          </div>
        </div>
        <div className="cr-sheet__body">{children}</div>
        {footer && <div className="cr-sheet__foot">{footer}</div>}
      </div>
    </div>,
    target,
  );
}

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Plain-text name for the dialog when `title` is not a string. */
  label?: string;
  children: ReactNode;
  footer?: ReactNode;
  width?: number;
  container?: HTMLElement | null | undefined;
}

/**
 * Stripe-style lookup panel: slides in from the right over a light scrim,
 * so the list behind stays in view and staff keep their place.
 */
export function SidePanel({ open, onClose, title, label, children, footer, width = 480, container }: SidePanelProps): JSX.Element | null {
  const { mounted, shown } = usePresence(open);
  const panel = useDialog<HTMLDivElement>(open && mounted, onClose);
  const titleId = useId();
  if (!mounted) return null;
  return createPortal(
    <div className={shown ? "cr-panel-root is-open" : "cr-panel-root"} data-in-frame={container ? "" : undefined}>
      <div className="cr-scrim cr-scrim--light" onClick={onClose} aria-hidden="true" />
      <aside
        ref={panel}
        className="cr-panel"
        role="dialog"
        aria-modal="true"
        {...(label ? { "aria-label": label } : { "aria-labelledby": titleId })}
        tabIndex={-1}
        style={{ width: `min(${width}px, 100%)` }}
      >
        <div className="cr-panel__head">
          <h2 id={titleId} className="cr-panel__title">
            {title}
          </h2>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="cr-panel__body">{children}</div>
        {footer && <div className="cr-panel__foot">{footer}</div>}
      </aside>
    </div>,
    container ?? document.body,
  );
}
