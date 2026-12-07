import type { ReactNode } from "react";
import { Button, PriceSlip, Skeleton } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { slipLines, slipTotalLabel, type HireQuote } from "../../lib/hire-quote.js";
import "./booking.css";

/**
 * Where the live price slip is, from its quote query (Phase 7 C3):
 * - `none`: nothing to price yet (no dates, or a quoted listing);
 * - `loading`: the first quote for these dates;
 * - `refused`: the API said no (a 4xx: below the minimum, a driver with no
 *   rate for this unit, a sample) - its own words, and no request;
 * - `unavailable`: the price didn't load (network, 5xx, rate limit). The
 *   request is still allowed: nothing is charged by it, and the trip page
 *   shows the booking's own total before any prompt;
 * - `ready`, with `stale` while a newer quote replaces the one shown.
 */
export type SlipState =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "refused"; message: string }
  | { kind: "unavailable" }
  | { kind: "ready"; quote: HireQuote; stale: boolean };

export function slipState(q: {
  enabled: boolean;
  data: HireQuote | undefined;
  error: unknown;
  isPlaceholderData: boolean;
  isFetching: boolean;
}): SlipState {
  if (!q.enabled) return { kind: "none" };
  if (q.error && !q.isFetching) {
    const e = q.error;
    if (e instanceof ApiClientError && e.status >= 400 && e.status < 500 && e.status !== 429) {
      return { kind: "refused", message: e.message };
    }
    return { kind: "unavailable" };
  }
  // The API says this one is priced by quote (the listing changed since
  // the page loaded): no total to show, and nothing to book against here.
  if (q.data && (q.data.quoted || !q.data.total)) return { kind: "refused", message: "This one is priced by quote. Reload the page to ask for a price." };
  if (q.data) return { kind: "ready", quote: q.data, stale: q.isPlaceholderData };
  return { kind: "loading" };
}

/** True when "Request to book" may be pressed. A stale figure is never booked against. */
export function canRequest(s: SlipState): boolean {
  return s.kind === "unavailable" || (s.kind === "ready" && !s.stale);
}

export function HireSlip({ state, onRetry, footnote }: { state: SlipState; onRetry: () => void; footnote?: ReactNode }): JSX.Element | null {
  switch (state.kind) {
    case "none":
      return null;
    case "loading":
      return (
        <div aria-busy="true" aria-label="Your price">
          <Skeleton h={132} r={12} />
        </div>
      );
    case "refused":
      return (
        <p className="cral-book__note cral-book__note--warn" role="alert">
          {state.message}
        </p>
      );
    case "unavailable":
      return (
        <div className="cral-book__retry" role="status">
          <p className="cral-book__note">Couldn't load the price. You'll see it before you pay.</p>
          <Button variant="ghost" size="sm" icon="refresh" onClick={onRetry}>
            Try again
          </Button>
        </div>
      );
    case "ready":
      return (
        <PriceSlip
          lines={slipLines(state.quote)}
          totalCents={state.quote.total!.amount}
          totalLabel={slipTotalLabel(state.quote)}
          busy={state.stale}
          footnote={footnote}
        />
      );
  }
}
