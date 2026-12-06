import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Button } from "./Button.js";

/** A shimmer block standing in for content while it loads (static under reduced motion). */
export function Skeleton({ w = "100%", h = 16, r = 8, style }: { w?: number | string; h?: number | string; r?: number; style?: CSSProperties }): JSX.Element {
  return <span className="cr-skel" aria-hidden="true" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

/** Line art for the states: a quiet road, a cone, a broken signal. */
function Art({ kind }: { kind: "empty" | "error" | "offline" | "clear" }) {
  const common = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;
  return (
    <svg className={`cr-state__art cr-state__art--${kind}`} width="120" height="80" viewBox="0 0 120 80" aria-hidden="true">
      <path d="M10 70h100" {...common} opacity=".35" />
      {kind === "empty" && (
        <>
          <path d="M40 70 54 22h12l14 48" {...common} opacity=".5" />
          <path className="cr-state__dash" d="M60 28v8M60 44v8M60 60v6" {...common} />
          <circle cx="96" cy="18" r="6" {...common} opacity=".5" />
        </>
      )}
      {kind === "error" && (
        <>
          <path d="M48 70 60 26l12 44Z" {...common} />
          <path d="M52 56h16M55 44h10" {...common} />
          <path d="M42 70h36" {...common} />
        </>
      )}
      {kind === "offline" && (
        <>
          <path d="M36 44a34 34 0 0 1 48 0M44 52a22 22 0 0 1 32 0" {...common} opacity=".45" />
          <circle cx="60" cy="62" r="3" fill="currentColor" />
          <path d="M34 24l52 44" {...common} />
        </>
      )}
      {kind === "clear" && (
        <>
          <circle cx="60" cy="38" r="20" {...common} />
          <path d="m51 38 6 6 12-12" {...common} />
        </>
      )}
    </svg>
  );
}

interface StateProps {
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}

function StateBox({ kind, title, children, action, live }: StateProps & { kind: "empty" | "error" | "offline" | "clear"; live?: boolean }) {
  return (
    <div className={`cr-state cr-state--${kind}`} role={live ? "status" : undefined}>
      <Art kind={kind} />
      <p className="cr-state__title">{title}</p>
      {children && <div className="cr-state__body">{children}</div>}
      {action && <div className="cr-state__action">{action}</div>}
    </div>
  );
}

export function EmptyState(props: StateProps): JSX.Element {
  return <StateBox kind="empty" {...props} />;
}

/** "Nothing waiting" - for queues and to-do lists that are done. */
export function ClearState(props: StateProps): JSX.Element {
  return <StateBox kind="clear" {...props} />;
}

export function ErrorState({ title = "That didn't load", children, onRetry }: Partial<StateProps> & { onRetry?: () => void }): JSX.Element {
  return (
    <StateBox kind="error" title={title} live action={onRetry && <Button variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>}>
      {children ?? "Check your connection and try again."}
    </StateBox>
  );
}

export function OfflineState({ onRetry }: { onRetry?: () => void }): JSX.Element {
  return (
    <StateBox kind="offline" title="You're offline" live action={onRetry && <Button variant="secondary" icon="refresh" onClick={onRetry}>Try again</Button>}>
      We'll pick up where you left off once you're back.
    </StateBox>
  );
}

/** A thin bar shown while a request is slow (over ~3 s), above whatever is on screen. */
export function SlowBar({ children = "Still loading - your connection is slow." }: { children?: ReactNode }): JSX.Element {
  return (
    <div className="cr-slowbar" role="status">
      <span className="cr-slowbar__run" aria-hidden="true" />
      {children}
    </div>
  );
}

/** Tracks the browser's online flag. */
export function useOnline(): boolean {
  const [on, setOn] = useState(() => (typeof navigator === "undefined" ? true : navigator.onLine));
  useEffect(() => {
    const up = () => setOn(true);
    const down = () => setOn(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => {
      window.removeEventListener("online", up);
      window.removeEventListener("offline", down);
    };
  }, []);
  return on;
}
