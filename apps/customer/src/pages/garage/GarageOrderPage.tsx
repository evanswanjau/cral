import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Icon, Plate, StatusBadge, formatKes, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { detailState } from "../../lib/listing-detail.js";
import {
  CONDITION_LABELS,
  FULFILMENT_LABELS,
  SERVICE_LABELS,
  acceptExtraQuote,
  cancelGarageOrder,
  carName,
  confirmGarageOrder,
  declineExtraQuote,
  getGarageOrder,
  orderStatusLabel,
  raiseGarageProblem,
} from "../../lib/garage-api.js";
import {
  actionLanded,
  canCancelOrder,
  canReport,
  extraAsk,
  extraCanUndo,
  garagePayView,
  garagePollMs,
  orderNext,
  orderTone,
  promptEndedAt,
  promptLive,
  type OrderAction,
} from "../../lib/garage-status.js";
import { OrderPay } from "../../components/garage/OrderPay.js";
import { OrderQuoteCard } from "../../components/garage/QuoteCard.js";
import { PageState } from "../../components/garage/PageState.js";
import { TextArea } from "../../components/garage/TextArea.js";
import "../../components/trip/trip.css";
import "../../components/account/account.css";

/**
 * `/garage/orders/:id`: one garage job or part order (Phase 4 GS3, PT1),
 * on v2 in Phase 7 C7a. Pay CRAL by M-Pesa (the C3 money moment), answer
 * extra work, then confirm or raise a problem; a ready one confirms
 * itself 72 h after ready unless a problem is raised. Never behind the
 * launch switch: it's the customer's own (R2).
 *
 * The order is read every 4 s while a prompt is live and every 10 s for
 * two minutes after one ends without money, so a late callback lands.
 * Actions are keyed per call and the API doesn't replay a key, so after
 * any failed action the order is read again: if it moved, it went
 * through and no error shows. Every amount is the API's. Not from a
 * canvas file.
 */

const KEYS: Record<OrderAction["kind"], string> = { confirm: "confirm", cancel: "cancel", "extra-yes": "yes", "extra-no": "no" };

export function GarageOrderPage(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const online = useOnline();
  const queryClient = useQueryClient();
  const endedAt = useRef<number | null>(null);
  const q = useQuery({
    queryKey: ["garage-orders", id],
    queryFn: () => getGarageOrder(id!),
    enabled: !!id,
    refetchInterval: (query) => {
      const now = Date.now();
      endedAt.current = promptEndedAt(query.state.data, endedAt.current, now);
      return garagePollMs(query.state.data, { endedAt: endedAt.current, now });
    },
  });
  const o = q.data;
  usePageTitle(o ? `${o.kind === "part" ? "Order" : "Job"} ${o.ref}` : "Your order");

  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [note, setNote] = useState("");
  const [noteError, setNoteError] = useState<string | null>(null);
  const [payBusy, setPayBusy] = useState(false);
  const inFlight = useRef(false);

  const view = o ? garagePayView(o, { sentAt, now }) : null;
  // A pay request in flight counts as live, before the read lands.
  const live = promptLive(view) || payBusy;

  // "Sent" turns into "still waiting" without waiting on a poll.
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [live]);

  const screen = detailState({ hasData: !!o, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  if (screen !== "ready" || !o) {
    return (
      <PageState
        state={screen === "ready" ? "loading" : screen}
        onRetry={() => void q.refetch()}
        notFound="That order isn't on your account"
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

  const isPart = o.kind === "part";
  const refresh = async () => {
    await queryClient.invalidateQueries({ queryKey: ["garage-orders"] });
    await queryClient.invalidateQueries({ queryKey: ["garage-requests"] });
  };

  async function act(action: OrderAction, fn: () => Promise<unknown>): Promise<boolean> {
    if (inFlight.current || payBusy) return false;
    inFlight.current = true;
    setProblem(null);
    setBusy(KEYS[action.kind]);
    try {
      await fn();
      await refresh();
      return true;
    } catch (err) {
      // It may have gone through before the answer was lost.
      const read = await q.refetch().catch(() => null);
      if (read?.data && actionLanded(action, read.data)) {
        void refresh();
        return true;
      }
      setProblem(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
      return false;
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  async function report(e: FormEvent) {
    e.preventDefault();
    if (inFlight.current) return;
    setNoteError(null);
    if (note.trim().length < 10) {
      setNoteError(isPart ? "Say what's wrong with the part." : "Say what's wrong, in a line or two.");
      return;
    }
    inFlight.current = true;
    setProblem(null);
    setBusy("problem");
    try {
      await raiseGarageProblem(o!.id, note.trim());
      await refresh();
      setReporting(false);
    } catch (err) {
      const read = await q.refetch().catch(() => null);
      if (read?.data?.status === "problem") setReporting(false);
      else setProblem(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  const original = o.quotes.find((x) => x.kind === "original");
  const extras = o.quotes.filter((x) => x.kind === "extra");
  const what = o.service_type ? SERVICE_LABELS[o.service_type] : (o.part_name ?? (isPart ? "A part" : "Garage work"));
  const offlineNote = !online && <p className="cral-row__meta">You're offline. This works once you're back.</p>;

  return (
    <div className="cral-trip">
      <Link to={`/garage/requests/${o.request_id}`} className="cral-trip__back">
        <Icon name="chevron-left" size={18} /> Your request
      </Link>
      <header className="cral-trip__head">
        <p className="cral-trip__ref">{what}</p>
        <h1 className="cr-title cral-trip__h">{o.car ? carName(o.car) : "Your car"}</h1>
        {o.car && <p className="cral-car__plate">{o.car.plate}</p>}
        <div style={{ marginTop: 10 }}>
          <Plate value={o.ref} kind={isPart ? "Order" : "Job"} />
        </div>
      </header>

      <div className="cral-trip__grid">
        <div className="cral-trip__main">
          <section className="cral-trip__card" aria-labelledby="order-status">
            <div>
              <StatusBadge tone={orderTone(o)} label={orderStatusLabel(o)} />
            </div>
            <h2 id="order-status" className="cral-trip__card-h">
              What happens next
            </h2>
            <p className="cral-trip__text" role="status">
              {orderNext(o)}
            </p>
            {o.status === "problem" && o.problem_note && <p className="cral-trip__text">You said: &ldquo;{o.problem_note}&rdquo;</p>}
            {o.resolution_note && (o.status === "completed" || o.status === "refunded") && (
              <p className="cral-trip__text">CRAL support: &ldquo;{o.resolution_note}&rdquo;</p>
            )}
            {o.status === "ready" && (
              <div className="cral-trip__actions">
                <Button
                  size="lg"
                  icon="check"
                  loading={busy === "confirm"}
                  disabled={!!busy || !online}
                  onClick={() => void act({ kind: "confirm" }, () => confirmGarageOrder(o.id))}
                >
                  {isPart ? "It's the right part" : "Confirm the job is done"}
                </Button>
              </div>
            )}
            {o.status === "ready" && offlineNote}
          </section>

          {view && (
            <OrderPay
              order={o}
              view={view}
              online={online}
              onSent={() => {
                const t = Date.now();
                setSentAt(t);
                setNow(t);
                return q.refetch();
              }}
              onRefresh={() => void q.refetch()}
              blocked={!!busy}
              onBusy={setPayBusy}
            />
          )}

          {original && <OrderQuoteCard q={original} title="The quote you accepted" />}

          {extras.map((x) => (
            <OrderQuoteCard key={x.id} q={x} title={isPart ? "Extra the dealer found" : "Extra work the garage found"}>
              {extraAsk(o, x) && (
                <div className="cral-row__ask">
                  <p className="cral-row__text">
                    Nothing is added unless you say yes and pay it. Say no and the {isPart ? "dealer" : "garage"} finishes what you agreed.
                  </p>
                  <div className="cral-row__actions">
                    <Button
                      loading={busy === "yes"}
                      disabled={!!busy || !online}
                      onClick={() => void act({ kind: "extra-yes", quoteId: x.id }, () => acceptExtraQuote(o.id, x.id))}
                    >
                      {`Yes, add ${formatKes(x.total.amount)}`}
                    </Button>
                    <Button
                      variant="secondary"
                      loading={busy === "no"}
                      disabled={!!busy || !online}
                      onClick={() => void act({ kind: "extra-no", quoteId: x.id }, () => declineExtraQuote(o.id, x.id))}
                    >
                      No, thanks
                    </Button>
                  </div>
                  {offlineNote}
                </div>
              )}
              {extraCanUndo(o, x, live) && (
                <div>
                  <button
                    type="button"
                    className="cral-textbtn"
                    disabled={!!busy || !online}
                    onClick={() => void act({ kind: "extra-no", quoteId: x.id }, () => declineExtraQuote(o.id, x.id))}
                  >
                    I've changed my mind
                  </button>
                </div>
              )}
            </OrderQuoteCard>
          ))}

          {canReport(o) &&
            (reporting ? (
              <form className="cral-trip__card" onSubmit={(e) => void report(e)} noValidate aria-labelledby="order-report">
                <h2 id="order-report" className="cral-trip__card-h">
                  {isPart ? "Report a wrong part" : "Something's wrong"}
                </h2>
                <TextArea
                  label={isPart ? "What's wrong with the part?" : "What's wrong?"}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={2000}
                  rows={4}
                  error={noteError ?? undefined}
                  hint={`CRAL holds your payment while support looks into it. The ${isPart ? "order" : "job"} won't confirm itself meanwhile.`}
                />
                <div className="cral-trip__actions">
                  <Button type="submit" variant="danger" loading={busy === "problem"} disabled={!!busy || !online}>
                    Send to CRAL support
                  </Button>
                  <Button variant="ghost" disabled={busy === "problem"} onClick={() => setReporting(false)}>
                    Back
                  </Button>
                </div>
                {offlineNote}
              </form>
            ) : (
              <div>
                <button type="button" className="cral-textbtn" onClick={() => setReporting(true)}>
                  {isPart ? "Wrong part?" : "Something's wrong?"}
                </button>
              </div>
            ))}

          {canCancelOrder(o, live) && (
            <div>
              <button type="button" className="cral-textbtn" disabled={!!busy || !online} onClick={() => void act({ kind: "cancel" }, () => cancelGarageOrder(o.id))}>
                {busy === "cancel" ? "Cancelling…" : isPart ? "Cancel this order" : "Cancel this job"}
              </button>
              <p className="cral-row__meta">Nothing has been charged yet.</p>
            </div>
          )}

          {problem && (
            <p className="cral-trip__error" role="alert">
              {problem}
            </p>
          )}
        </div>

        <aside className="cral-trip__aside" aria-label={isPart ? "The dealer" : "The garage"}>
          {o.outlet && (
            <div className="cral-trip__card">
              <p className="cral-trip__label">{isPart ? "Dealer" : "Garage"}</p>
              <p className="cral-trip__name">{o.outlet.name}</p>
              <p className="cral-trip__sub">
                {o.outlet.address}, {o.outlet.county}
              </p>
            </div>
          )}
          {isPart && o.part_condition && o.fulfilment && (
            <div className="cral-trip__card">
              <p className="cral-trip__label">The part</p>
              <p className="cral-trip__sub">
                {CONDITION_LABELS[o.part_condition]} · {FULFILMENT_LABELS[o.fulfilment]}
                {o.fulfilment === "delivered" && o.delivery_address ? ` · ${o.delivery_address}` : ""}
              </p>
            </div>
          )}
          <div className="cral-trip__card">
            <p className="cral-trip__label">Agreed total</p>
            <p className="cral-trip__amount">{formatKes(o.total.amount)}</p>
            {o.payment?.receipt && <p className="cral-trip__sub">Last M-Pesa receipt {o.payment.receipt}</p>}
          </div>
        </aside>
      </div>
    </div>
  );
}
