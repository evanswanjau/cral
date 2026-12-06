import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { ApiClientError } from "../../lib/api.js";
import { COUNTIES } from "../../lib/kenya.js";
import { formatMoney } from "../../lib/catalog-api.js";
import {
  cartByShop,
  clearCart,
  createCheckout,
  getCheckout,
  payCheckout,
  previewCheckout,
  useCart,
  type CheckoutInput,
  type CheckoutPreview,
  type CheckoutProblem,
  type Fulfilment,
} from "../../lib/parts-store-api.js";
import { useLaunch } from "../../lib/launch.js";
import { ComingSoon } from "../ComingSoon.js";

/**
 * `/checkout` (Phase 5 PT7, signed in): the cart, priced by the server.
 * Per shop the customer picks delivery (the shop's own fee for the
 * address's county) or free pickup at the shop. One M-Pesa prompt pays
 * every shop; CRAL holds the money until the parts arrive. The parts are
 * held for 15 minutes once "Pay" is pressed. A price that changed since
 * the cart is shown here, before the prompt, never charged silently.
 *
 * Not from a canvas; built from tokens.ts.
 */

type Stage = { kind: "form" } | { kind: "paying"; checkoutId: string } | { kind: "done"; checkoutId: string };

function problemText(p: CheckoutProblem, titleOf: (id: string) => string, shopOf: (id: string) => string): string {
  switch (p.code) {
    case "product_unavailable":
      return `${titleOf(p.product_id)} isn't on sale any more. Remove it from your cart.`;
    case "sample_listing":
      return `${titleOf(p.product_id)} is a sample listing and can't be bought. Remove it from your cart.`;
    case "not_enough_stock":
      return p.available > 0
        ? `Only ${p.available} of ${titleOf(p.product_id)} left. Lower the quantity in your cart.`
        : `${titleOf(p.product_id)} has sold out. Remove it from your cart.`;
    case "delivery_unavailable":
      return `${shopOf(p.outlet_id)} doesn't deliver to that county. Choose pickup for it.`;
    case "delivery_address_required":
      return "Enter where the parts should be delivered.";
    case "checkout_over_mpesa_limit":
      return `That's more than one M-Pesa payment can take (${formatMoney({ amount: p.limit, currency: "KES" })}). Split your cart into two orders.`;
  }
}

const box = { border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF" } as const;
const field = { height: 46, padding: "0 12px", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 15px/1 ${font.sans}`, color: color.ink, width: "100%", boxSizing: "border-box" } as const;

export function Checkout(): JSX.Element {
  useSeo({ title: "Checkout", description: "Pay for your spare parts by M-Pesa.", path: "/checkout" });
  const cart = useCart();
  const groups = cartByShop(cart);
  const [choice, setChoice] = useState<Record<string, Fulfilment>>({});
  const [address, setAddress] = useState("");
  const [county, setCounty] = useState("");
  const [phone, setPhone] = useState("");
  const [stage, setStage] = useState<Stage>({ kind: "form" });
  // Parts switched off (R2): no new checkout. A checkout already paying or
  // done keeps its screen, so the route itself isn't gated.
  const launch = useLaunch();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const delivering = groups.some((g) => choice[g.shop_id] === "delivery");
  const input = useMemo<CheckoutInput>(
    () => ({
      lines: cart.map((l) => ({ product_id: l.product_id, qty: l.qty })),
      shops: groups.map((g) => ({ outlet_id: g.shop_id, fulfilment: choice[g.shop_id] ?? "pickup" })),
      delivery: delivering && county && address.trim().length >= 5 ? { address: address.trim(), county } : null,
    }),
    [cart, groups, choice, delivering, county, address],
  );

  const preview = useQuery({
    queryKey: ["checkout-preview", input],
    queryFn: () => previewCheckout(input),
    enabled: stage.kind === "form" && cart.length > 0,
  });
  const p: CheckoutPreview | undefined = preview.data;

  const checkout = useQuery({
    queryKey: ["checkout", stage.kind !== "form" ? stage.checkoutId : null],
    queryFn: () => getCheckout((stage as { checkoutId: string }).checkoutId),
    enabled: stage.kind !== "form",
    refetchInterval: (q) => (q.state.data?.status === "awaiting_payment" && q.state.data.payment?.status === "pending" ? 3000 : false),
  });
  const c = checkout.data;

  useEffect(() => {
    if (c?.status === "paid" && stage.kind === "paying") {
      clearCart(c.shops.flatMap((s) => s.lines.map((l) => l.product_id)));
      setStage({ kind: "done", checkoutId: c.id });
    }
  }, [c, stage]);

  const titleOf = (id: string) => cart.find((l) => l.product_id === id)?.title ?? "A part";
  const shopOf = (id: string) => groups.find((g) => g.shop_id === id)?.shop_name ?? "A shop";
  const wrap = { maxWidth: 880, margin: "0 auto", padding: "clamp(20px,3vw,40px) 16px clamp(40px,6vw,72px)" } as const;

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const created = await createCheckout(input);
      await payCheckout(created.id, phone);
      setStage({ kind: "paying", checkoutId: created.id });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function retry() {
    if (stage.kind !== "paying") return;
    setBusy(true);
    setError(null);
    try {
      await payCheckout(stage.checkoutId, phone);
      await checkout.refetch();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  if (stage.kind === "form" && launch.ready && !launch.services.parts) return <ComingSoon service="parts" />;

  if (stage.kind === "done" && c) {
    return (
      <div style={wrap}>
        <h1 style={{ margin: "0 0 8px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>Paid. Your order is in.</h1>
        <p style={{ margin: "0 0 18px", font: `400 15px/1.55 ${font.sans}`, color: color.neutral[700] }}>
          CRAL holds your {formatMoney(c.total)} until you confirm the parts arrived. Each shop has its part of the order
          {c.payment?.receipt ? ` · M-Pesa receipt ${c.payment.receipt}` : ""}.
        </p>
        <div style={{ display: "grid", gap: 10 }}>
          {c.orders.map((o) => (
            <Link key={o.id} to={`/parts-orders/${o.id}`} style={{ ...box, padding: "14px 16px", display: "flex", justifyContent: "space-between", textDecoration: "none", color: color.ink, font: `600 15px/1.3 ${font.sans}` }}>
              <span>
                {o.ref} · {c.shops.find((s) => s.outlet_id === o.outlet_id)?.name}
              </span>
              <span style={{ color: color.cruzBlue }}>Open ›</span>
            </Link>
          ))}
        </div>
      </div>
    );
  }

  if (stage.kind === "paying") {
    const status = c?.payment?.status;
    const stuck = status === "failed" || status === "expired" || status === "cancelled";
    const closed = c && c.status !== "awaiting_payment" && c.status !== "paid";
    return (
      <div style={wrap}>
        <h1 style={{ margin: "0 0 8px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>
          {closed ? "The hold ran out" : stuck ? "The payment didn't go through" : "Check your phone"}
        </h1>
        <p style={{ margin: "0 0 16px", font: `400 15px/1.55 ${font.sans}`, color: color.neutral[700] }}>
          {closed
            ? "Your parts were held for 15 minutes. Go back to your cart and check out again."
            : stuck
              ? (c?.payment?.failure_reason ?? "The M-Pesa prompt was cancelled or timed out. You can send it again.")
              : `Enter your M-Pesa PIN on ${phone} to pay ${c ? formatMoney(c.total) : ""}. This page updates by itself.`}
        </p>
        {error && <p role="alert" style={{ color: "#A50E22", font: `400 14px/1.4 ${font.sans}` }}>{error}</p>}
        {stuck && !closed && (
          <button type="button" disabled={busy} onClick={() => void retry()} style={{ height: 48, padding: "0 20px", background: color.cruzBlue, color: "#FFFFFF", border: "none", borderRadius: 8, font: `600 15px/1 ${font.sans}`, cursor: "pointer" }}>
            Send the prompt again
          </button>
        )}
        {closed && (
          <Link to="/cart" style={{ color: color.cruzBlue, fontWeight: 600 }}>
            Back to your cart
          </Link>
        )}
      </div>
    );
  }

  if (!cart.length) {
    return (
      <div style={wrap}>
        <h1 style={{ font: `700 28px/1.1 ${font.display}`, color: color.ink }}>Your cart is empty</h1>
        <Link to="/parts" style={{ color: color.cruzBlue, fontWeight: 600 }}>Browse spare parts</Link>
      </div>
    );
  }

  const blocking = p?.problems ?? [];
  const phoneOk = phone.replace(/\D/g, "").length >= 9;
  const canPay = !!p && blocking.length === 0 && phoneOk && !busy;

  return (
    <div style={wrap}>
      <h1 style={{ margin: "0 0 6px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>Checkout</h1>
      <p style={{ margin: "0 0 20px", font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>
        One M-Pesa payment for every shop. CRAL holds it until you confirm the parts arrived; a wrong part is refunded.
      </p>

      <div style={{ display: "grid", gap: 14 }}>
        {(p?.shops ?? []).map((s) => {
          const mode = choice[s.outlet_id] ?? "pickup";
          const feeFor = (m: { amount: number } | null) => (m === null ? "No delivery" : m.amount === 0 ? "Free delivery" : `${formatMoney({ amount: m.amount, currency: "KES" })} delivery`);
          return (
            <section key={s.outlet_id} style={{ ...box, overflow: "hidden" }}>
              <div style={{ padding: "12px 16px", borderBottom: `1px solid ${color.neutral[100]}`, font: `600 14px/1.3 ${font.sans}`, color: color.ink }}>
                {s.name} <span style={{ fontWeight: 400, color: color.neutral[600] }}>· {s.county}</span>
              </div>
              {s.lines.map((l) => (
                <div key={l.product_id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 16px", font: `400 14px/1.4 ${font.sans}`, color: color.ink }}>
                  <span>
                    {l.qty} × {l.title}
                  </span>
                  <span style={{ fontVariantNumeric: "tabular-nums" }}>{formatMoney(l.line)}</span>
                </div>
              ))}
              <div role="radiogroup" aria-label={`How you get ${s.name}'s parts`} style={{ display: "flex", gap: 8, padding: "10px 16px 14px", flexWrap: "wrap" }}>
                {(["pickup", "delivery"] as const).map((m) => {
                  const unavailable = m === "delivery" && s.delivery_in_county === null && s.delivery_elsewhere === null;
                  return (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={mode === m}
                      disabled={unavailable}
                      onClick={() => setChoice({ ...choice, [s.outlet_id]: m })}
                      className="cral-choice"
                      style={{ opacity: unavailable ? 0.5 : 1 }}
                    >
                      {m === "pickup"
                        ? "Collect at the shop · free"
                        : unavailable
                          ? "This shop doesn't deliver"
                          : `Deliver · ${feeFor(s.delivery_in_county)} in ${s.county}, ${feeFor(s.delivery_elsewhere).toLowerCase()} elsewhere`}
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}
        {preview.isLoading && <div style={{ ...box, padding: 16, color: color.neutral[600] }}>Pricing your cart…</div>}
      </div>

      {delivering && (
        <div style={{ ...box, padding: 16, marginTop: 14, display: "grid", gap: 10 }}>
          <div style={{ font: `600 14px/1.3 ${font.sans}`, color: color.ink }}>Deliver to</div>
          <select value={county} onChange={(e) => setCounty(e.target.value)} style={field} aria-label="County">
            <option value="">Pick the county</option>
            {COUNTIES.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
          <textarea
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="Estate or street, building, and how to find you"
            aria-label="Delivery address"
            style={{ ...field, height: "auto", padding: 12, lineHeight: 1.45 }}
          />
          <p style={{ margin: 0, font: `400 12.5px/1.45 ${font.sans}`, color: color.neutral[600] }}>
            Only the shops delivering to you see this and your phone number, until the order is done.
          </p>
        </div>
      )}

      {blocking.length > 0 && (
        <div role="alert" style={{ marginTop: 14, padding: "12px 14px", background: "#FFF3DB", border: "1px solid #F5D9A3", borderRadius: 10, font: `400 14px/1.5 ${font.sans}`, color: "#8A5200" }}>
          {blocking.map((b, i) => (
            <div key={i}>{problemText(b, titleOf, shopOf)}</div>
          ))}
          <Link to="/cart" style={{ color: color.cruzBlue, fontWeight: 600 }}>Edit your cart</Link>
        </div>
      )}

      <div style={{ ...box, padding: 16, marginTop: 14, display: "grid", gap: 12 }}>
        {p && (
          <div style={{ display: "grid", gap: 4, font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Parts</span>
              <span>{formatMoney(p.items_total)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span>Delivery</span>
              <span>{formatMoney(p.delivery_total)}</span>
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", font: `700 18px/1.4 ${font.display}` }}>
              <span>Total</span>
              <span>{formatMoney(p.total)}</span>
            </div>
          </div>
        )}
        <label style={{ display: "grid", gap: 6, font: `600 13px/1.3 ${font.sans}`, color: color.ink }}>
          M-Pesa number
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="0712 345 678" style={field} />
        </label>
        {error && <p role="alert" style={{ margin: 0, color: "#A50E22", font: `400 14px/1.4 ${font.sans}` }}>{error}</p>}
        <button
          type="button"
          disabled={!canPay}
          onClick={() => void pay()}
          style={{
            height: 52,
            background: canPay ? color.cruzBlue : color.neutral[200],
            color: canPay ? "#FFFFFF" : color.neutral[600],
            border: "none",
            borderRadius: 8,
            font: `600 16px/1 ${font.sans}`,
            cursor: canPay ? "pointer" : "default",
          }}
        >
          {busy ? "Sending the prompt…" : p ? `Pay ${formatMoney(p.total)} with M-Pesa` : "Pay with M-Pesa"}
        </button>
        <p style={{ margin: 0, font: `400 12.5px/1.45 ${font.sans}`, color: color.neutral[600] }}>
          Pressing Pay holds these parts for you for 15 minutes while you enter your PIN.
        </p>
      </div>
    </div>
  );
}
