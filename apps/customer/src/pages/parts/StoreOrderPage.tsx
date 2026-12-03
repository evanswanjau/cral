import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { ReviewItems } from "../../components/parts/Reviews.js";
import { ApiClientError } from "../../lib/api.js";
import { formatMoney } from "../../lib/catalog-api.js";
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

/**
 * `/parts-orders` and `/parts-orders/:id` (Phase 5 PT7, signed in): the
 * customer's parts store orders, one per shop of a checkout. What was
 * paid, how it reaches them, and the shop's address and hours to collect.
 * PT8: "Got it, all good", reporting a problem with some items (or that
 * nothing arrived), and cancelling an order the shop hasn't sent 3 days
 * after payment.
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
  if (o.status === "ready") return "Check the parts. Confirm they're right, or report a problem before the order confirms itself.";
  if (o.status === "problem") {
    return o.seller_disputed
      ? "The shop disagrees, so CRAL support is deciding. Your money stays with CRAL meanwhile."
      : "The shop has 48 hours to refund the parts you reported, or CRAL decides. Your money stays with CRAL meanwhile.";
  }
  if (o.status === "completed") return o.resolution_note ? `Settled: ${o.resolution_note}` : "Confirmed. The shop is paid.";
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

      <Actions o={o} />
      {o.status === "completed" && <ReviewItems orderId={o.id} items={o.items} />}
    </div>
  );
}

const REASONS: { value: ProblemReason; label: string }[] = [
  { value: "wrong_part", label: "Wrong part, doesn't fit" },
  { value: "damaged", label: "Damaged" },
  { value: "not_as_described", label: "Not as described" },
];

const btn = (primary: boolean) =>
  ({
    height: 46,
    padding: "0 18px",
    background: primary ? color.cruzBlue : "#FFFFFF",
    color: primary ? "#FFFFFF" : color.ink,
    border: primary ? "none" : `1px solid ${color.neutral[300]}`,
    borderRadius: 8,
    font: `600 14px/1 ${font.sans}`,
    cursor: "pointer",
  }) as const;

function Actions({ o }: { o: StoreOrder }): JSX.Element | null {
  const qc = useQueryClient();
  const [mode, setMode] = useState<null | "problem">(null);
  const [picked, setPicked] = useState<Record<string, ProblemReason>>({});
  const [notReceived, setNotReceived] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<StoreOrder>) {
    setBusy(true);
    setError(null);
    try {
      const updated = await fn();
      qc.setQueryData(["parts-order", o.id], updated);
      void qc.invalidateQueries({ queryKey: ["parts-orders"] });
      setMode(null);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "That didn't go through. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const canCancel = o.status === "paid" && o.cancellable_from !== null && new Date(o.cancellable_from).getTime() <= Date.now();
  if (o.status !== "ready" && !canCancel) {
    const refunded = o.items.filter((i) => i.status === "refunded").length;
    const open = o.items.filter((i) => i.status === "problem").length;
    return refunded || open ? (
      <p style={{ marginTop: 14, font: `400 13px/1.5 ${font.sans}`, color: color.neutral[600] }}>
        {refunded} refunded · {open} still open
      </p>
    ) : null;
  }

  return (
    <section style={{ ...box, padding: 16, marginTop: 14, display: "grid", gap: 12 }}>
      {error && (
        <p role="alert" style={{ margin: 0, color: "#A50E22", font: `400 14px/1.4 ${font.sans}` }}>
          {error}
        </p>
      )}
      {canCancel && (
        <>
          <p style={{ margin: 0, font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>
            The shop hasn't sent or readied this order 3 days after you paid. You can cancel it and get all {formatMoney(o.total)} back.
          </p>
          <div>
            <button type="button" style={btn(false)} disabled={busy} onClick={() => void run(() => cancelStoreOrder(o.id))}>
              Cancel and refund
            </button>
          </div>
        </>
      )}
      {o.status === "ready" && mode === null && (
        <>
          {o.auto_confirm_at && (
            <p style={{ margin: 0, font: `400 13px/1.5 ${font.sans}`, color: color.neutral[600] }}>
              Confirms itself on{" "}
              {new Date(o.auto_confirm_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi" })} unless
              you report a problem.
            </p>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" style={btn(true)} disabled={busy} onClick={() => void run(() => confirmStoreOrder(o.id))}>
              Got it, all good
            </button>
            <button type="button" style={btn(false)} onClick={() => setMode("problem")}>
              Report a problem
            </button>
          </div>
        </>
      )}
      {o.status === "ready" && mode === "problem" && (
        <>
          <label style={{ display: "flex", gap: 8, alignItems: "center", font: `600 14px/1.4 ${font.sans}`, color: color.ink }}>
            <input type="checkbox" checked={notReceived} onChange={(e) => setNotReceived(e.target.checked)} style={{ width: 20, height: 20 }} />
            Nothing arrived
          </label>
          {!notReceived &&
            o.items.map((i) => (
              <div key={i.id} style={{ display: "grid", gap: 6 }}>
                <span style={{ font: `600 14px/1.4 ${font.sans}`, color: color.ink }}>
                  {i.qty} × {i.title}
                </span>
                <select
                  value={picked[i.id] ?? ""}
                  onChange={(e) => {
                    const v = e.target.value as ProblemReason | "";
                    const nextPicked = { ...picked };
                    if (v) nextPicked[i.id] = v;
                    else delete nextPicked[i.id];
                    setPicked(nextPicked);
                  }}
                  aria-label={`Problem with ${i.title}`}
                  style={{ height: 44, padding: "0 10px", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 14px/1 ${font.sans}` }}
                >
                  <option value="">No problem with this one</option>
                  {REASONS.map((r) => (
                    <option key={r.value} value={r.value}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            maxLength={2000}
            placeholder="What's wrong? The shop and CRAL read this."
            style={{ padding: 10, border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 14px/1.45 ${font.sans}` }}
          />
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              style={btn(true)}
              disabled={busy || (!notReceived && Object.keys(picked).length === 0)}
              onClick={() =>
                void run(() =>
                  reportStoreOrderProblem(
                    o.id,
                    notReceived ? [{ item_id: o.items[0]!.id, reason: "not_received" }] : Object.entries(picked).map(([item_id, reason]) => ({ item_id, reason })),
                    note,
                  ),
                )
              }
            >
              Send to the shop
            </button>
            <button type="button" style={btn(false)} onClick={() => setMode(null)}>
              Back
            </button>
          </div>
          <p style={{ margin: 0, font: `400 12.5px/1.45 ${font.sans}`, color: color.neutral[600] }}>
            The money for these parts stays with CRAL. A refunded part goes back to the shop at the shop's cost.
          </p>
        </>
      )}
    </section>
  );
}
