import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, Plate, StatusBadge, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { detailState } from "../../lib/listing-detail.js";
import { ORDER_STATUS_LABELS, acceptQuote, cancelGarageRequest, carName, getGarageRequest, requestTitle, type GarageRequest } from "../../lib/garage-api.js";
import { PART_ORDER_LABELS, requestStatusLine, requestTone } from "../../lib/garage-status.js";
import { QuoteCard } from "../../components/garage/QuoteCard.js";
import { PageState } from "../../components/garage/PageState.js";
import "../../components/trip/trip.css";
import "../../components/account/account.css";

/**
 * `/garage/requests/:id`: one garage request and its quotes, cheapest
 * first (Phase 4 GS2), on v2 in Phase 7 C7a. Accepting one (GS3) creates
 * the job and opens its page, where the customer pays CRAL by M-Pesa. A
 * parts request (PT1) reads the same, in dealer and part words. Never
 * behind the launch switch: it's the customer's own (R2).
 *
 * Accept is keyed per call and the API doesn't replay a key, so a retry
 * after a lost response is refused: on any accept error the request is
 * read again, and if it now has an order the page goes there. Not from a
 * canvas file.
 */
export function GarageRequestPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ["garage-requests", id], queryFn: () => getGarageRequest(id!), enabled: !!id });
  const r = q.data;
  usePageTitle(r ? `${requestTitle(r)} request` : "Your request");
  const [accepting, setAccepting] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const inFlight = useRef(false);

  const screen = detailState({ hasData: !!r, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  if (screen !== "ready" || !r) {
    return (
      <PageState
        state={screen === "ready" ? "loading" : screen}
        onRetry={() => void q.refetch()}
        notFound="That request isn't on your account"
        back={
          <span style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            <Link to="/my-cars" className="cral-trip__back">
              <Icon name="chevron-left" size={18} /> My cars
            </Link>
            <Link to="/my-parts" className="cral-trip__back">
              My parts
            </Link>
          </span>
        }
      />
    );
  }

  const isPart = r.kind === "part";
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["garage-requests"] });

  async function accept(quoteId: string) {
    if (inFlight.current) return;
    inFlight.current = true;
    setProblem(null);
    setAccepting(quoteId);
    try {
      const order = await acceptQuote(id!, quoteId);
      await refresh();
      navigate(`/garage/orders/${order.id}`);
    } catch (err) {
      // It may have gone through before the answer was lost.
      const now = await q.refetch().catch(() => null);
      const order = now?.data?.order;
      if (order) {
        navigate(`/garage/orders/${order.id}`);
      } else {
        setProblem(err instanceof ApiClientError ? err.message : "Couldn't accept that quote. Try again.");
        setAccepting(null);
      }
    } finally {
      inFlight.current = false;
    }
  }

  async function close() {
    if (inFlight.current) return;
    inFlight.current = true;
    setProblem(null);
    setClosing(true);
    try {
      queryClient.setQueryData<GarageRequest>(["garage-requests", id], await cancelGarageRequest(id!));
      await refresh();
      setConfirmClose(false);
    } catch (err) {
      // It may have closed before the answer was lost.
      const now = await q.refetch().catch(() => null);
      if (now?.data?.status === "cancelled") setConfirmClose(false);
      else setProblem(err instanceof ApiClientError ? err.message : "Couldn't close it. Try again.");
    } finally {
      inFlight.current = false;
      setClosing(false);
    }
  }

  const quotes = r.quotes ?? [];
  // "Lowest price" only when there's a choice: the cheapest still valid.
  const live = quotes.filter((x) => !x.expired);
  const bestId = live.length >= 2 ? live[0]?.id : undefined;
  const open = r.status === "open";
  const back = isPart ? (
    <Link to="/my-parts" className="cral-trip__back">
      <Icon name="chevron-left" size={18} /> My parts
    </Link>
  ) : (
    <Link to="/my-cars" className="cral-trip__back">
      <Icon name="chevron-left" size={18} /> My cars
    </Link>
  );

  return (
    <div className="cral-trip">
      {back}
      <header className="cral-trip__head">
        <p className="cral-trip__ref">
          {requestTitle(r)} · {r.county}
        </p>
        <h1 className="cr-title cral-trip__h">{r.car ? carName(r.car) : "Your car"}</h1>
        {r.car && <p className="cral-car__plate">{r.car.plate}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 10 }}>
          <StatusBadge tone={requestTone(r)} label={requestStatusLine(r)} />
          {r.garages_declined > 0 && (
            <span className="cral-row__meta">
              {r.garages_declined} said they can't do it
            </span>
          )}
        </div>
      </header>

      <div className="cral-trip__main">
        <section className="cral-trip__card" aria-labelledby="req-what">
          <h2 id="req-what" className="cral-trip__card-h">
            What you asked for
          </h2>
          <p className="cral-trip__text">{r.description}</p>
          {isPart && r.car?.chassis_number && <p className="cral-row__meta">Quoted against chassis {r.car.chassis_number}</p>}
          {isPart && r.delivery_address && <p className="cral-row__meta">Deliver to: {r.delivery_address}</p>}
        </section>

        {r.order && (
          <section className="cral-trip__card" aria-labelledby="req-order">
            <h2 id="req-order" className="cral-trip__card-h">
              {isPart ? "Your order" : "Your job"}
            </h2>
            <Plate value={r.order.ref} kind={isPart ? "Order" : "Job"} />
            <p className="cral-trip__text">{(isPart ? PART_ORDER_LABELS : ORDER_STATUS_LABELS)[r.order.status]}</p>
            <div className="cral-trip__actions">
              <Link to={`/garage/orders/${r.order.id}`} className="cr-btn cr-btn--primary cr-btn--md">
                <span className="cr-btn__face">
                  <span className="cr-btn__label">{isPart ? "Open the order" : "Open the job"}</span>
                  <Icon name="arrow-right" size={18} />
                </span>
              </Link>
            </div>
          </section>
        )}

        {open && quotes.length > 0 && (
          <p className="cral-acct__note">
            <Icon name="shield" size={18} />
            <span>
              {isPart
                ? "You pay CRAL by M-Pesa. CRAL holds it, and the dealer is paid only after you confirm it's the right part."
                : "You pay CRAL by M-Pesa. CRAL holds it, and the garage is paid only after you confirm the work is done."}
            </span>
          </p>
        )}

        {quotes.length === 0 && open && (
          <section className="cral-trip__card">
            <StatusBadge tone="pending" label="Waiting for quotes" />
            <p className="cral-trip__text">No quotes yet. Each one shows here and in your notifications as it comes in.</p>
          </section>
        )}

        {quotes.length > 0 && (
          <section className="cral-acct__section" aria-labelledby="req-quotes">
            <h2 id="req-quotes" className="cral-acct__sub" style={{ color: "var(--cr-ink)" }}>
              {quotes.length === 1 ? "1 quote" : `${quotes.length} quotes, cheapest first`}
            </h2>
            {quotes.map((quote, i) => (
              <QuoteCard
                key={quote.id}
                q={quote}
                rank={i}
                best={quote.id === bestId}
                headingLevel="h3"
                busy={accepting === quote.id}
                disabled={!online || (accepting !== null && accepting !== quote.id)}
                onAccept={open ? () => void accept(quote.id) : undefined}
              />
            ))}
          </section>
        )}

        {problem && (
          <p className="cral-trip__error" role="alert">
            {problem}
          </p>
        )}

        {open &&
          (confirmClose ? (
            <div className="cral-row__ask">
              <p className="cral-row__strong">
                Close this request? {isPart ? "Dealers" : "Garages"} can't quote on it after that.
              </p>
              <div className="cral-row__actions">
                <Button variant="danger" loading={closing} disabled={closing || !online} onClick={() => void close()}>
                  Yes, close it
                </Button>
                <Button variant="ghost" disabled={closing} onClick={() => setConfirmClose(false)}>
                  Keep it open
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <button type="button" className="cral-textbtn" onClick={() => setConfirmClose(true)}>
                Close this request
              </button>
            </div>
          ))}
      </div>
    </div>
  );
}
