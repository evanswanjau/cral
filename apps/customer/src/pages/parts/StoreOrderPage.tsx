import { useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Plate, PriceSlip, Select, Skeleton, SlowBar, StatusBadge, formatKes, useOnline } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { useSlow } from "../../lib/use-slow.js";
import { detailState } from "../../lib/listing-detail.js";
import { ReviewItems } from "../../components/parts/Reviews.js";
import { ApiClientError } from "../../lib/api.js";
import {
  CONDITION_LABEL,
  cancelStoreOrder,
  confirmStoreOrder,
  getStoreOrder,
  listStoreOrders,
  reportStoreOrderProblem,
  type PartCondition,
  type ProblemReason,
  type StoreOrder,
} from "../../lib/parts-store-api.js";
import { STORE_STATUS, canCancelStore, storeActionLanded, storeNext, storeTone } from "../../lib/parts-checkout.js";
import { fmtDateTime } from "../../lib/garage-status.js";
import { PageState } from "../../components/garage/PageState.js";
import { useLaunch } from "../../lib/launch.js";
import { TextArea } from "../../components/garage/TextArea.js";
import "../../components/account/account.css";
import "../../components/trip/trip.css";
import "../../components/garage/garage.css";
import "../../components/parts/store.css";

/**
 * `/parts-orders` and `/parts-orders/:id` (Phase 5 PT7-PT8, signed in), on
 * v2 in Phase 7 C7b1: the customer's store orders, one per shop of a
 * checkout. What was paid, how it reaches them, the shop's address and
 * hours; "Got it, all good", a problem with some items (or nothing
 * arrived), and cancelling an order the shop hasn't sent 3 days after
 * payment. Never behind the launch switch (R2). Not from a canvas file.
 */

export function StoreOrders(): JSX.Element {
  useSeo({ title: "Parts orders", description: "Your parts orders.", path: "/parts-orders" });
  const online = useOnline();
  const q = useQuery({ queryKey: ["parts-orders"], queryFn: listStoreOrders });
  const rows = q.data?.data ?? [];
  const loading = q.isPending && q.fetchStatus === "fetching";
  const slow = useSlow(loading);
  const retry = () => void q.refetch();

  let body: ReactNode;
  if (rows.length === 0 && q.isPending && q.fetchStatus === "paused") body = <OfflineState onRetry={retry} />;
  else if (rows.length === 0 && q.isError) body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  else if (loading)
    body = (
      <div className="cral-acct__list" aria-busy="true">
        <Skeleton h={88} r={12} />
        <Skeleton h={88} r={12} />
      </div>
    );
  else if (rows.length === 0) body = <EmptyState title="No parts orders yet">Parts you buy from shops on CRAL show here.</EmptyState>;
  else
    body = (
      <ul className="cral-acct__list">
        {rows.map((o) => (
          <li key={o.id} className="cral-row cral-row--link">
            <div className="cral-row__top">
              <div className="cral-row__main">
                <h2 className="cral-row__title">
                  <Link to={`/parts-orders/${o.id}`}>{o.shop?.name ?? "A shop"}</Link>
                </h2>
                <p className="cral-row__meta">
                  <span className="cral-row__ref">{o.ref}</span> · {o.items.map((i) => `${i.qty} × ${i.title}`).join(", ")}
                </p>
              </div>
              <StatusBadge tone={storeTone(o)} label={STORE_STATUS[o.status]} />
            </div>
            <span className="cral-row__amount">{formatKes(o.total.amount)}</span>
          </li>
        ))}
      </ul>
    );

  return (
    <div className="cral-acct">
      <h1 className="cr-title cral-acct__h">Parts orders</h1>
      {slow && <SlowBar />}
      {body}
    </div>
  );
}

const REASONS: { value: ProblemReason | ""; label: string }[] = [
  { value: "", label: "No problem with this one" },
  { value: "wrong_part", label: "Wrong part, doesn't fit" },
  { value: "damaged", label: "Damaged" },
  { value: "not_as_described", label: "Not as described" },
];

/** Confirm, report a problem, or cancel after 3 days. Re-reads after a failed call. */
function Actions({ o, refetch }: { o: StoreOrder; refetch: () => Promise<{ data?: StoreOrder | undefined }> }): JSX.Element | null {
  const qc = useQueryClient();
  const online = useOnline();
  const [mode, setMode] = useState<null | "problem" | "cancel">(null);
  const [picked, setPicked] = useState<Record<string, ProblemReason>>({});
  const [notReceived, setNotReceived] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  async function run(kind: "confirm" | "cancel" | "problem", fn: () => Promise<StoreOrder>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setError(null);
    try {
      qc.setQueryData(["parts-order", o.id], await fn());
      void qc.invalidateQueries({ queryKey: ["parts-orders"] });
      setMode(null);
    } catch (err) {
      // It may have gone through before the answer was lost.
      const read = await refetch().catch(() => null);
      if (read?.data && storeActionLanded(kind, read.data)) setMode(null);
      else setError(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  }

  const canCancel = canCancelStore(o, Date.now());
  if (o.status !== "ready" && !canCancel) {
    const refunded = o.items.filter((i) => i.status === "refunded").length;
    const open = o.items.filter((i) => i.status === "problem").length;
    return refunded || open ? (
      <p className="cral-row__meta">
        {refunded} refunded · {open} still open
      </p>
    ) : null;
  }

  const offline = !online && <p className="cral-row__meta">You're offline. This works once you're back.</p>;
  const errorLine = error && (
    <p className="cral-trip__error" role="alert">
      {error}
    </p>
  );

  if (canCancel) {
    return (
      <section className="cral-trip__card cral-trip__card--warn" aria-labelledby="po-cancel">
        <h2 id="po-cancel" className="cral-trip__card-h">
          Not sent yet
        </h2>
        <p className="cral-trip__text">The shop hasn't sent or readied this order 3 days after you paid. You can cancel it and get all {formatKes(o.total.amount)} back.</p>
        {mode === "cancel" ? (
          <div className="cral-row__actions">
            <Button variant="danger" loading={busy === "cancel"} disabled={!!busy || !online} onClick={() => void run("cancel", () => cancelStoreOrder(o.id))}>
              Yes, cancel and refund
            </Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => setMode(null)}>
              Keep waiting
            </Button>
          </div>
        ) : (
          <div>
            <Button variant="secondary" onClick={() => setMode("cancel")}>
              Cancel and refund
            </Button>
          </div>
        )}
        {offline}
        {errorLine}
      </section>
    );
  }

  const chosen = Object.keys(picked).length;
  return (
    <section className="cral-trip__card" aria-labelledby="po-check">
      <h2 id="po-check" className="cral-trip__card-h">
        {mode === "problem" ? "Report a problem" : "Check your parts"}
      </h2>
      {mode !== "problem" ? (
        <>
          {o.auto_confirm_at && <p className="cral-trip__text">Confirms itself on {fmtDateTime(o.auto_confirm_at)} unless you report a problem.</p>}
          <div className="cral-trip__actions">
            <Button size="lg" icon="check" loading={busy === "confirm"} disabled={!!busy || !online} onClick={() => void run("confirm", () => confirmStoreOrder(o.id))}>
              Got it, all good
            </Button>
            <Button variant="secondary" size="lg" onClick={() => setMode("problem")}>
              Report a problem
            </Button>
          </div>
        </>
      ) : (
        <>
          <label className="cral-row__strong" style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 44 }}>
            <input type="checkbox" checked={notReceived} onChange={(e) => setNotReceived(e.target.checked)} style={{ width: 20, height: 20 }} />
            Nothing arrived
          </label>
          {!notReceived &&
            o.items.map((i) => (
              <Select
                key={i.id}
                label={`${i.qty} × ${i.title}`}
                value={picked[i.id] ?? ""}
                onChange={(e) => {
                  const v = e.target.value as ProblemReason | "";
                  const next = { ...picked };
                  if (v) next[i.id] = v;
                  else delete next[i.id];
                  setPicked(next);
                }}
                options={REASONS.map((r) => ({ value: r.value, label: r.label }))}
              />
            ))}
          <TextArea label="What's wrong?" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} hint="The shop and CRAL read this." />
          <div className="cral-trip__actions">
            <Button
              variant="danger"
              loading={busy === "problem"}
              disabled={!!busy || !online || (!notReceived && chosen === 0) || o.items.length === 0}
              onClick={() =>
                void run("problem", () =>
                  reportStoreOrderProblem(
                    o.id,
                    notReceived ? [{ item_id: o.items[0]!.id, reason: "not_received" }] : Object.entries(picked).map(([item_id, reason]) => ({ item_id, reason })),
                    note,
                  ),
                )
              }
            >
              Send to the shop
            </Button>
            <Button variant="ghost" disabled={!!busy} onClick={() => setMode(null)}>
              Back
            </Button>
          </div>
          <p className="cral-row__meta">The money for these parts stays with CRAL. A refunded part goes back to the shop at the shop's cost.</p>
        </>
      )}
      {offline}
      {errorLine}
    </section>
  );
}

export function StoreOrderPage(): JSX.Element {
  const { id } = useParams();
  const online = useOnline();
  // Links into the shop only while parts is open (R2).
  const shopOpen = useLaunch().services.parts;
  const q = useQuery({ queryKey: ["parts-order", id], queryFn: () => getStoreOrder(id!), enabled: !!id });
  const o = q.data;
  useSeo({ title: o ? `Order ${o.ref}` : "Parts order", description: "A parts order.", path: `/parts-orders/${id ?? ""}` });
  const screen = detailState({ hasData: !!o, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const back = (
    <Link to="/parts-orders" className="cral-trip__back">
      <Icon name="chevron-left" size={18} /> Parts orders
    </Link>
  );
  if (screen !== "ready" || !o) {
    return <PageState state={screen === "ready" ? "loading" : screen} onRetry={() => void q.refetch()} notFound="That order isn't on your account" back={back} />;
  }

  const lines = [
    ...o.items.map((i) => ({
      id: i.id,
      label: `${i.qty} × ${i.title}`,
      detail: `${CONDITION_LABEL[i.condition as PartCondition] ?? i.condition}${i.status === "refunded" ? " · Refunded" : i.status === "problem" ? " · Problem reported" : ""}`,
      cents: i.line.amount,
    })),
    { id: "fee", label: o.fulfilment === "delivery" ? "Delivery" : "Collected at the shop", cents: o.delivery_fee.amount },
  ];

  return (
    <div className="cral-trip">
      {back}
      <header className="cral-trip__head">
        <h1 className="cr-title cral-trip__h">{o.shop?.name ?? "Your parts order"}</h1>
        <div style={{ marginTop: 10 }}>
          <Plate value={o.ref} kind="Order" />
        </div>
      </header>
      <div className="cral-trip__grid">
        <div className="cral-trip__main">
          <section className="cral-trip__card" aria-labelledby="po-status">
            <div>
              <StatusBadge tone={storeTone(o)} label={STORE_STATUS[o.status]} />
            </div>
            <h2 id="po-status" className="cral-trip__card-h">
              What happens next
            </h2>
            <p className="cral-trip__text" role="status">
              {storeNext(o)}
            </p>
          </section>
          <Actions o={o} refetch={() => q.refetch()} />
          <PriceSlip title="Paid to CRAL" lines={lines} totalCents={o.total.amount} totalLabel="Paid" />
          {shopOpen && (
            <ul className="cral-acct__list" aria-label="The parts in this order">
              {o.items.map((i) => (
                <li key={i.id}>
                  <Link to={`/parts/p/${i.product_id}`} className="cral-row__link">
                    {i.title} <Icon name="arrow-right" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {o.status === "completed" && <ReviewItems orderId={o.id} items={o.items} />}
        </div>
        <aside className="cral-trip__aside" aria-label="The shop">
          {o.fulfilment === "delivery" ? (
            <div className="cral-trip__card">
              <p className="cral-trip__label">Delivering to</p>
              <p className="cral-trip__sub">
                {o.delivery_address}
                {o.delivery_county ? `, ${o.delivery_county}` : ""}
              </p>
              {o.shop && (
                <p className="cral-trip__sub">
                  From {o.shop.name}, {o.shop.county}
                  {o.shop.phone ? ` · ${o.shop.phone}` : ""}
                </p>
              )}
            </div>
          ) : (
            o.shop && (
              <div className="cral-trip__card">
                <p className="cral-trip__label">Collect from</p>
                <p className="cral-trip__name">{o.shop.name}</p>
                <p className="cral-trip__sub">
                  {o.shop.address}, {o.shop.county}
                </p>
                <p className="cral-trip__sub">
                  {o.shop.opening_hours}
                  {o.shop.phone ? ` · ${o.shop.phone}` : ""}
                </p>
              </div>
            )
          )}
        </aside>
      </div>
    </div>
  );
}
