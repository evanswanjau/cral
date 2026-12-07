import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Icon, OfflineState, Plate, PriceSlip, Select, Skeleton, formatKes, useOnline } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { COUNTIES } from "../../lib/kenya.js";
import { createKeyedAttempt, type KeyedAttempt } from "../../lib/keyed-attempt.js";
import {
  cartByShop,
  clearCart,
  createCheckout,
  getCheckout,
  payCheckout,
  previewCheckout,
  useCart,
  type Checkout as CheckoutRow,
  type CheckoutInput,
  type Fulfilment,
} from "../../lib/parts-store-api.js";
import { checkoutEndedAt, checkoutPayView, checkoutPollMs, checkoutScreen, closedWords, feeWords, problemText } from "../../lib/parts-checkout.js";
import { detailState } from "../../lib/listing-detail.js";
import { ApiClientError } from "../../lib/api.js";
import { PageState } from "../../components/garage/PageState.js";
import { useLaunch } from "../../lib/launch.js";
import { MpesaPay } from "../../components/pay/MpesaPay.js";
import { TextArea } from "../../components/garage/TextArea.js";
import { ComingSoon } from "../ComingSoon.js";
import "../../components/account/account.css";
import "../../components/garage/garage.css";
import "../../components/parts/store.css";

/**
 * `/checkout` (Phase 5 PT7, signed in), on v2 in Phase 7 C7b1: the cart,
 * priced by the server. Per shop the customer picks delivery (the shop's
 * own fee for the address's county) or free pickup. One M-Pesa prompt
 * pays every shop; CRAL holds the money until the parts arrive. A price
 * that changed since the cart is shown here, before the prompt.
 *
 * Two steps, so one checkout can never become two payments: the form only
 * creates the checkout (one keyed attempt; the API replays its answer, so
 * a lost answer and a retry are one checkout) and puts its id in the
 * address (`?checkout=`); every prompt is sent from that screen, for that
 * checkout. A reload mid-prompt comes back to the same payment. Not behind the launch switch (a payment
 * in progress lives here, R2); with parts off, only a new one is refused.
 * Not from a canvas file.
 */

const HOLD = "CRAL holds the money and pays each shop only after you confirm its parts arrived.";

function Done({ c }: { c: CheckoutRow }): JSX.Element {
  // The pay panel's status line is gone: say it here, and move focus.
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => h.current?.focus(), []);
  return (
    <div className="cral-acct">
      <div>
        <h1 ref={h} tabIndex={-1} role="status" className="cr-title cral-acct__h" style={{ outline: "none" }}>
          Paid. Your order is in.
        </h1>
        <p className="cral-acct__lede">
          CRAL holds your payment until you confirm the parts arrived.
          {c.payment?.receipt ? ` M-Pesa ${c.payment.receipt}.` : ""}
        </p>
      </div>
      <ul className="cral-acct__list">
        {c.orders.map((o) => (
          <li key={o.id} className="cral-row cral-row--link">
            <div className="cral-row__top">
              <div className="cral-row__main">
                <h2 className="cral-row__title">
                  <Link to={`/parts-orders/${o.id}`}>{c.shops.find((s) => s.outlet_id === o.outlet_id)?.name ?? "A shop"}</Link>
                </h2>
              </div>
              <Plate value={o.ref} kind="Order" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Paying({ id }: { id: string }): JSX.Element {
  const online = useOnline();
  const endedAt = useRef<number | null>(null);
  const q = useQuery({
    queryKey: ["checkout", id],
    queryFn: () => getCheckout(id),
    refetchInterval: (query) => {
      const now = Date.now();
      endedAt.current = checkoutEndedAt(query.state.data, endedAt.current, now);
      return checkoutPollMs(query.state.data, { endedAt: endedAt.current, now });
    },
  });
  const c = q.data;
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [, setBusy] = useState(false);
  const view = c ? checkoutPayView(c, { sentAt, now }) : null;
  const live = view === "sent" || view === "waiting";

  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [live]);

  // Paid: these parts leave the cart (once per device; a reload is harmless).
  useEffect(() => {
    if (c?.status === "paid") clearCart(c.shops.flatMap((s) => s.lines.map((l) => l.product_id)));
  }, [c]);

  const screen = checkoutScreen(c, true);
  const load = detailState({ hasData: !!c, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  if (load !== "ready" || !c) {
    return (
      <PageState
        state={load === "ready" ? "loading" : load}
        onRetry={() => void q.refetch()}
        notFound="That checkout isn't on your account"
        back={
          <Link to="/cart" className="cral-trip__back">
            <Icon name="chevron-left" size={18} /> Your cart
          </Link>
        }
      />
    );
  }
  if (screen === "done") return <Done c={c} />;
  if (screen === "closed") {
    const words = closedWords(c);
    return (
      <div className="cral-acct">
        <EmptyState
          title={words.title}
          action={
            <Link to="/cart" className="cr-btn cr-btn--primary cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Back to your cart</span>
              </span>
            </Link>
          }
        >
          {words.body}
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="cral-acct">
      <h1 className="cr-title cral-acct__h">Pay for your parts</h1>
      <PriceSlip
        title="Your order"
        lines={[
          { id: "items", label: "Parts", cents: c.items_total.amount },
          { id: "delivery", label: "Delivery", cents: c.delivery_total.amount },
        ]}
        totalCents={c.total.amount}
      />
      {view && (
        <MpesaPay
          view={view}
          amountCents={c.total.amount}
          reference={c.id}
          attemptFor={c.id}
          send={(phone, key) => payCheckout(c.id, phone, key)}
          holdLine={`${HOLD} Your parts are held for 15 minutes while you pay.`}
          failureReason={c.payment?.failure_reason ?? null}
          online={online}
          onSent={() => {
            const t = Date.now();
            setSentAt(t);
            setNow(t);
            return q.refetch();
          }}
          onRefresh={() => void q.refetch()}
          blocked={false}
          onBusy={setBusy}
        />
      )}
    </div>
  );
}

function CheckoutForm({ onCreated }: { onCreated: (id: string) => void }): JSX.Element {
  const online = useOnline();
  const cart = useCart();
  const groups = cartByShop(cart);
  const [choice, setChoice] = useState<Record<string, Fulfilment>>({});
  const [address, setAddress] = useState("");
  const [county, setCounty] = useState("");

  const delivering = groups.some((g) => choice[g.shop_id] === "delivery");
  const input = useMemo<CheckoutInput>(
    () => ({
      lines: cart.map((l) => ({ product_id: l.product_id, qty: l.qty })),
      shops: groups.map((g) => ({ outlet_id: g.shop_id, fulfilment: choice[g.shop_id] ?? "pickup" })),
      delivery: delivering && county && address.trim().length >= 5 ? { address: address.trim(), county } : null,
    }),
    [cart, groups, choice, delivering, county, address],
  );
  const preview = useQuery({ queryKey: ["checkout-preview", input], queryFn: () => previewCheckout(input), enabled: cart.length > 0, placeholderData: (prev) => prev });
  const p = preview.data;

  // One checkout per set of choices: a changed cart or choice is a new
  // attempt. The fields are locked while one is being created.
  const inputNow = useRef(input);
  inputNow.current = input;
  const inputKey = JSON.stringify(input);
  const create = useRef<{ for: string; attempt: KeyedAttempt<CheckoutRow> } | null>(null);
  if (!create.current || create.current.for !== inputKey) {
    create.current = { for: inputKey, attempt: createKeyedAttempt((key) => createCheckout(inputNow.current, key)) };
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tried, setTried] = useState(false);

  if (!cart.length) {
    return (
      <div className="cral-acct">
        <EmptyState
          title="Your cart is empty"
          action={
            <Link to="/parts" className="cr-btn cr-btn--primary cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Browse spare parts</span>
              </span>
            </Link>
          }
        />
      </div>
    );
  }

  const titleOf = (id: string) => cart.find((l) => l.product_id === id)?.title ?? "A part";
  const shopOf = (id: string) => groups.find((g) => g.shop_id === id)?.shop_name ?? "A shop";
  const problems = p?.problems ?? [];
  const needAddress = problems.some((b) => b.code === "delivery_address_required");
  const blocking = problems.filter((b) => b.code !== "delivery_address_required");
  const ready = !!p && problems.length === 0 && !preview.isFetching;

  async function proceed() {
    setTried(true);
    setError(null);
    if (!ready || busy) return;
    setBusy(true);
    try {
      const created = await create.current!.attempt.run();
      onCreated(created.id);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Couldn't hold your parts. Check your connection and try again.");
      void preview.refetch();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cral-acct">
      <div>
        <h1 className="cr-title cral-acct__h">Checkout</h1>
        <p className="cral-acct__lede">One M-Pesa payment for every shop. CRAL holds it until you confirm the parts arrived.</p>
      </div>

      {preview.isPending && preview.fetchStatus === "paused" ? (
        <OfflineState onRetry={() => void preview.refetch()} />
      ) : preview.isError && !p ? (
        online ? <ErrorState onRetry={() => void preview.refetch()} /> : <OfflineState onRetry={() => void preview.refetch()} />
      ) : !p ? (
        <div className="cral-acct__list" aria-busy="true">
          <Skeleton h={160} r={16} />
          <Skeleton h={160} r={16} />
        </div>
      ) : (
        p.shops.map((s) => {
          const mode = choice[s.outlet_id] ?? "pickup";
          const noDelivery = s.delivery_in_county === null && s.delivery_elsewhere === null;
          return (
            <section key={s.outlet_id} className="cral-shop" aria-labelledby={`co-${s.outlet_id}`}>
              <h2 id={`co-${s.outlet_id}`} className="cral-shop__head">
                {s.name} <span className="cral-shop__county">· {s.county}</span>
              </h2>
              {s.lines.map((l) => (
                <div key={l.product_id} className="cral-shop__line">
                  <div className="cral-shop__what">
                    <span className="cral-shop__title">
                      {l.qty} × {l.title}
                    </span>
                  </div>
                  <span className="cral-shop__sum">{formatKes(l.line.amount)}</span>
                </div>
              ))}
              <div className="cral-shop__choices">
                <ChipRow label={`How you get ${s.name}'s parts`}>
                  <Chip selected={mode === "pickup"} disabled={busy} onClick={() => setChoice({ ...choice, [s.outlet_id]: "pickup" })}>
                    Collect at the shop, free
                  </Chip>
                  <Chip selected={mode === "delivery"} disabled={noDelivery || busy} onClick={() => setChoice({ ...choice, [s.outlet_id]: "delivery" })}>
                    {noDelivery ? "This shop doesn't deliver" : "Deliver"}
                  </Chip>
                </ChipRow>
                {!noDelivery && (
                  <p className="cral-shop__meta">
                    {feeWords(s.delivery_in_county)} in {s.county}, {feeWords(s.delivery_elsewhere).toLowerCase()} elsewhere.
                  </p>
                )}
              </div>
            </section>
          );
        })
      )}

      {delivering && (
        <section className="cral-gar-form" aria-labelledby="co-deliver">
          <h2 id="co-deliver" className="cral-gar-form__h">
            Deliver to
          </h2>
          <Select
            label="County"
            icon="pin"
            value={county}
            disabled={busy}
            onChange={(e) => setCounty(e.target.value)}
            options={[{ value: "", label: "Pick the county" }, ...COUNTIES.map((k) => ({ value: k, label: k }))]}
          />
          <TextArea
            label="Delivery address"
            value={address}
            disabled={busy}
            onChange={(e) => setAddress(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Estate or street, building, and how to find you"
            error={needAddress && tried ? "Pick the county and enter where the parts should go." : undefined}
            hint="Only the shops delivering to you see this and your phone number, until the order is done."
          />
        </section>
      )}

      {blocking.length > 0 && (
        <div className="cral-warn" role="alert">
          {blocking.map((b, i) => (
            <span key={i}>{problemText(b, titleOf, shopOf)}</span>
          ))}
          <Link to="/cart">Edit your cart</Link>
        </div>
      )}

      {p && (
        <PriceSlip
          title="Your order"
          busy={preview.isFetching}
          lines={[
            { id: "items", label: "Parts", cents: p.items_total.amount },
            { id: "delivery", label: "Delivery", cents: p.delivery_total.amount },
          ]}
          totalCents={p.total.amount}
        />
      )}

      {p && (
        <Button size="lg" block loading={busy} disabled={busy || !online || preview.isFetching || blocking.length > 0} onClick={() => void proceed()}>
          {`Continue to pay ${formatKes(p.total.amount)}`}
        </Button>
      )}
      {error && (
        <p className="cral-acct__error" role="alert">
          {error}
        </p>
      )}
      {p && <p className="cral-shop__meta">Continuing holds these parts for you for 15 minutes while you pay by M-Pesa.</p>}
      {!online && <p className="cral-shop__meta">You're offline. Pay once you're back.</p>}
    </div>
  );
}

export function Checkout(): JSX.Element {
  useSeo({ title: "Checkout", description: "Pay for your spare parts by M-Pesa.", path: "/checkout" });
  const [params, setParams] = useSearchParams();
  const id = params.get("checkout");
  const launch = useLaunch();

  if (id) return <Paying id={id} />;
  // Parts switched off (R2): no new checkout; one in progress keeps its screen above.
  if (launch.ready && !launch.services.parts) return <ComingSoon service="parts" />;
  return <CheckoutForm onCreated={(created) => setParams({ checkout: created }, { replace: true })} />;
}


