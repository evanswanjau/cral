import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, ErrorState, OfflineState, StatusBadge, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { TOW_STATUS, canAcceptTow, sortTows, towDay, towNext, towQuote, towTone } from "../../lib/towing-status.js";
import { acceptServiceQuote, listMyServiceRequests, REASON_LABEL, type ServiceRequest } from "../../lib/towing-api.js";
import "../account/account.css";

/**
 * A signed-in renter's towing requests, under the towing form and on its
 * Coming soon page (UI3), on v2 in Phase 7 C7c. Status in words with a
 * badge, the quote as CRAL sent it, and Accept (asked first) on a quoted
 * one. Renders nothing until there is a request, so a quiet first visit
 * stays quiet; a failed read says so, and once there are rows a failed
 * refresh still shows them.
 * Not from a canvas file.
 */

const KEY = ["service-requests", "mine"];

function TowRow({
  r,
  busy,
  locked,
  onAccept,
}: {
  r: ServiceRequest;
  busy: boolean;
  /** Another accept is in flight: one at a time. */
  locked: boolean;
  onAccept: (id: string) => Promise<boolean>;
}): JSX.Element {
  const online = useOnline();
  const [asking, setAsking] = useState(false);
  const opened = useRef(false);
  const askBox = useRef<HTMLDivElement>(null);
  const acceptBox = useRef<HTMLDivElement>(null);
  const quote = towQuote(r);
  // Focus follows the swap: into the question, and back to Accept after "Not now".
  useEffect(() => {
    if (asking) {
      opened.current = true;
      askBox.current?.querySelector("button")?.focus();
    } else if (opened.current) {
      acceptBox.current?.querySelector("button")?.focus();
    }
  }, [asking]);
  return (
    <li className="cral-row">
      <div className="cral-row__top">
        <div className="cral-row__main">
          <h3 className="cral-row__title" style={{ overflowWrap: "anywhere" }}>
            {REASON_LABEL[r.reason]} · {r.pickup_location}
          </h3>
          <p className="cral-row__meta">
            {r.destination_location ? `To ${r.destination_location} · ` : ""}
            {towDay(r.created_at)}
          </p>
        </div>
        <StatusBadge tone={towTone(r.status)} label={TOW_STATUS[r.status]} />
      </div>
      {quote && (
        <p className="cral-row__strong">
          Quote: <span className="cr-money">{quote}</span>
        </p>
      )}
      {r.quote_note && <p className="cral-row__text">{r.quote_note}</p>}
      {r.decline_reason && <p className="cral-row__text">{r.decline_reason}</p>}
      <p className="cral-row__text">{towNext(r)}</p>
      {canAcceptTow(r) &&
        (asking ? (
          <div className="cral-row__ask" ref={askBox}>
            <p className="cral-row__strong">{quote === "Price agreed on the call" ? "Accept the price agreed on the call?" : `Accept ${quote}?`}</p>
            <div className="cral-row__actions">
              <Button
                loading={busy}
                disabled={locked || !online}
                onClick={() =>
                  void onAccept(r.id).then((sent) => {
                    if (sent) setAsking(false);
                  })
                }
              >
                Yes, accept
              </Button>
              <Button variant="ghost" disabled={locked} onClick={() => setAsking(false)}>
                Not now
              </Button>
            </div>
          </div>
        ) : (
          <div className="cral-row__actions" ref={acceptBox}>
            <Button disabled={locked || !online} onClick={() => setAsking(true)}>
              Accept quote
            </Button>
          </div>
        ))}
    </li>
  );
}

export function YourTowRequests({ framed = true }: { framed?: boolean }): JSX.Element | null {
  const online = useOnline();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: KEY, queryFn: listMyServiceRequests });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const rows = sortTows(q.data?.data ?? []);
  const retry = () => void q.refetch();

  async function onAccept(id: string): Promise<boolean> {
    if (inFlight.current) return false;
    inFlight.current = true;
    setBusy(id);
    setError(null);
    try {
      await acceptServiceQuote(id);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't accept that quote. Check below, then try again.");
    } finally {
      // Read either way: a failure is usually the request having moved on, or a lost answer that landed.
      await queryClient.invalidateQueries({ queryKey: KEY });
      inFlight.current = false;
      setBusy(null);
    }
    return true;
  }

  let body: ReactNode;
  if (rows.length > 0) {
    body = (
      <ul className="cral-acct__list">
        {rows.map((r) => (
          <TowRow key={r.id} r={r} busy={busy === r.id} locked={busy !== null} onAccept={onAccept} />
        ))}
      </ul>
    );
  } else if (q.isPending && q.fetchStatus === "paused") {
    body = <OfflineState onRetry={retry} />;
  } else if (q.isError) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else {
    // Loading, or none yet: nothing, so a first visit stays quiet.
    return null;
  }

  const section = (
    <section className="cral-acct__section" aria-labelledby="your-tow-requests">
      <h2 id="your-tow-requests" className="cral-acct__sub" style={{ color: "var(--cr-ink)" }}>
        Your towing requests
      </h2>
      {error && (
        <p className="cral-acct__error" role="alert">
          {error}
        </p>
      )}
      {!online && rows.some(canAcceptTow) && <p className="cral-row__text">You're offline. Connect to accept a quote.</p>}
      {body}
    </section>
  );
  return framed ? <div className="cral-acct">{section}</div> : section;
}
