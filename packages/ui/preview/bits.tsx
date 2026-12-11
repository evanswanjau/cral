import type { ReactNode } from "react";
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

// RollText moved to v2 in C1 (the Home hero uses it); re-exported for the screens.
export { RollText } from "../src/v2/RollText.js";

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
