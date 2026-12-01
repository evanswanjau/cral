import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { formatMoney } from "../../lib/catalog-api.js";
import { CONDITION_LABEL, getStoreOrder, listStoreOrders, type PartCondition, type StoreOrder } from "../../lib/parts-store-api.js";

/**
 * `/parts-orders` and `/parts-orders/:id` (Phase 5 PT7, signed in): the
 * customer's parts store orders, one per shop of a checkout. What was
 * paid, how it reaches them, and the shop's address and hours to collect.
 * PT8 adds "Got it, all good" and reporting a problem with an item.
 *
 * Not from a canvas; built from tokens.ts.
 */

const STATUS_WORDS: Record<StoreOrder["status"], string> = {
  paid: "Paid · with the shop",
  in_progress: "Being got ready",
  ready: "Handed over",
  completed: "Done",
  problem: "Problem reported",
  cancelled: "Cancelled",
  refunded: "Refunded",
};

function next(o: StoreOrder): string {
  if (o.status === "paid" || o.status === "in_progress") {
    return o.fulfilment === "delivery"
      ? "The shop delivers it with its own rider. CRAL holds your payment until it arrives."
      : "Collect it from the shop below. CRAL holds your payment until you have it.";
  }
  if (o.status === "completed") return "Confirmed. The shop is paid.";
  if (o.status === "refunded") return "Your money is being sent back to the M-Pesa number it came from.";
  return "";
}

const wrap = { maxWidth: 880, margin: "0 auto", padding: "clamp(20px,3vw,40px) 16px clamp(40px,6vw,72px)" } as const;
const box = { border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF" } as const;

export function StoreOrders(): JSX.Element {
  useSeo({ title: "Parts orders", description: "Your parts orders.", path: "/parts-orders" });
  const { data, isLoading } = useQuery({ queryKey: ["parts-orders"], queryFn: listStoreOrders });
  return (
    <div style={wrap}>
      <h1 style={{ margin: "0 0 16px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>Parts orders</h1>
      {isLoading && <p>Loading…</p>}
      {data && data.data.length === 0 && (
        <p style={{ font: `400 15px/1.5 ${font.sans}`, color: color.neutral[600] }}>
          No orders yet. <Link to="/parts" style={{ color: color.cruzBlue, fontWeight: 600 }}>Browse spare parts</Link>
        </p>
      )}
      <div style={{ display: "grid", gap: 10 }}>
        {data?.data.map((o) => (
          <Link key={o.id} to={`/parts-orders/${o.id}`} style={{ ...box, padding: "14px 16px", display: "flex", justifyContent: "space-between", gap: 12, textDecoration: "none", color: color.ink, flexWrap: "wrap" }}>
            <span style={{ font: `600 15px/1.35 ${font.sans}` }}>
              {o.ref} · {o.shop?.name}
              <span style={{ display: "block", font: `400 13px/1.4 ${font.sans}`, color: color.neutral[600] }}>
                {o.items.map((i) => `${i.qty} × ${i.title}`).join(", ")}
              </span>
            </span>
            <span style={{ font: `600 14px/1.3 ${font.sans}`, color: color.neutral[700] }}>
              {formatMoney(o.total)} · {STATUS_WORDS[o.status]}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

export function StoreOrderPage(): JSX.Element {
  const { id } = useParams();
  const { data: o, isLoading, error } = useQuery({ queryKey: ["parts-order", id], queryFn: () => getStoreOrder(id!), enabled: !!id });
  useSeo({ title: o ? `Order ${o.ref}` : "Parts order", description: "A parts order.", path: `/parts-orders/${id ?? ""}` });
  if (isLoading) return <div style={wrap}>Loading…</div>;
  if (error || !o) {
    return (
      <div style={wrap}>
        <p>That order isn't on your account.</p>
        <Link to="/parts-orders" style={{ color: color.cruzBlue, fontWeight: 600 }}>Your parts orders</Link>
      </div>
    );
  }
  return (
    <div style={wrap}>
      <Link to="/parts-orders" style={{ font: `600 13px/1 ${font.sans}`, color: color.neutral[600], textDecoration: "none" }}>
        ← Parts orders
      </Link>
      <h1 style={{ margin: "10px 0 4px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>{o.ref}</h1>
      <p style={{ margin: "0 0 4px", font: `600 14px/1.4 ${font.sans}`, color: color.ink }}>{STATUS_WORDS[o.status]}</p>
      <p style={{ margin: "0 0 18px", font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>{next(o)}</p>

      <section style={{ ...box, overflow: "hidden" }}>
        {o.items.map((i) => (
          <div key={i.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 16px", borderBottom: `1px solid ${color.neutral[100]}`, flexWrap: "wrap" }}>
            <span style={{ font: `400 14px/1.4 ${font.sans}`, color: color.ink }}>
              <Link to={`/parts/p/${i.product_id}`} style={{ color: color.ink, fontWeight: 600, textDecoration: "none" }}>
                {i.qty} × {i.title}
              </Link>
              <span style={{ display: "block", color: color.neutral[600], fontSize: 13 }}>{CONDITION_LABEL[i.condition as PartCondition] ?? i.condition}</span>
            </span>
            <span style={{ font: `600 14px/1.4 ${font.sans}`, fontVariantNumeric: "tabular-nums" }}>{formatMoney(i.line)}</span>
          </div>
        ))}
        <div style={{ padding: "12px 16px", display: "grid", gap: 4, font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <span>{o.fulfilment === "delivery" ? "Delivery" : "Collected at the shop"}</span>
            <span>{formatMoney(o.delivery_fee)}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 700 }}>
            <span>Paid to CRAL</span>
            <span>{formatMoney(o.total)}</span>
          </div>
        </div>
      </section>

      <section style={{ ...box, padding: 16, marginTop: 14, display: "grid", gap: 6, font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>
        {o.fulfilment === "delivery" ? (
          <>
            <strong>Delivering to</strong>
            <span>
              {o.delivery_address}
              {o.delivery_county ? `, ${o.delivery_county}` : ""}
            </span>
            {o.shop && <span style={{ color: color.neutral[600] }}>From {o.shop.name}, {o.shop.county}{o.shop.phone ? ` · ${o.shop.phone}` : ""}</span>}
          </>
        ) : (
          o.shop && (
            <>
              <strong>Collect from {o.shop.name}</strong>
              <span>
                {o.shop.address}, {o.shop.county}
              </span>
              <span style={{ color: color.neutral[600] }}>
                {o.shop.opening_hours}
                {o.shop.phone ? ` · ${o.shop.phone}` : ""}
              </span>
            </>
          )
        )}
      </section>
    </div>
  );
}
