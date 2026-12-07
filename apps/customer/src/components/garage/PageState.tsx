import type { ReactNode } from "react";
import { EmptyState, ErrorState, OfflineState, Skeleton, SlowBar } from "@cral/ui/v2";
import type { DetailState } from "../../lib/listing-detail.js";
import { useSlow } from "../../lib/use-slow.js";
import "../trip/trip.css";

/**
 * The not-ready screens of a garage page (Phase 7 C7a), from `detailState`:
 * a skeleton (with the slow bar), offline, error, or not on your account.
 */
export function PageState({
  state,
  onRetry,
  notFound,
  back,
}: {
  state: Exclude<DetailState, "ready">;
  onRetry: () => void;
  notFound: string;
  back: ReactNode;
}): JSX.Element {
  const slow = useSlow(state === "loading");
  return (
    <div className="cral-trip">
      {back}
      {state === "loading" ? (
        <div className="cral-trip__main" aria-busy="true" style={{ marginTop: 8 }}>
          {slow && <SlowBar />}
          <Skeleton h={36} w={280} />
          <Skeleton h={160} r={16} />
          <Skeleton h={220} r={16} />
        </div>
      ) : state === "offline" ? (
        <OfflineState onRetry={onRetry} />
      ) : state === "error" ? (
        <ErrorState onRetry={onRetry} />
      ) : (
        <EmptyState title={notFound} />
      )}
    </div>
  );
}
