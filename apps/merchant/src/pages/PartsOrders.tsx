import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { P } from "../components/portal/styles.js";
import { O } from "../components/onboarding/styles.js";
import {
  CONDITION_SHORT,
  fmtKes,
  useShopOrder,
  useShopOrderAction,
  useShopOrders,
  type PartCondition,
  type ShopOrder,
  type ShopOrderStatus,
} from "../lib/parts-products-api.js";
import { useToast } from "../components/portal/Toast.js";
import { usePageTitle } from "../lib/use-page-title.js";

const REASON_WORDS: Record<string, string> = {
  wrong_part: "Wrong part",
  damaged: "Damaged",
  not_as_described: "Not as described",
  not_received: "Not received",
};

/**
 * "Parts orders" (Phase 5 PT7, docs/decisions/parts.md): what customers
 * bought from this shop through the store, one order per checkout. The
 * shop sees what it keeps in shillings, never CRAL's fee or its rate; the
 * customer's phone and address only on a delivery while it is open. PT8
 * adds dispatch, ready for collection and problems.
 *
 * Not from a canvas; built from tokens.ts and the portal's list idiom.
 */

const STATUS: Record<ShopOrderStatus, { label: string; core: string; tint: string; border: string; text: string }> = {
  paid: { label: "Paid · to send", core: "#C77400", tint: "#FFF3DB", border: "#F5D9A3", text: "#8A5200" },
  in_progress: { label: "Getting it ready", core: "#0B7BC1", tint: "#E1F1FA", border: "#A9D6EE", text: "#075D93" },
  ready: { label: "Handed over", core: "#0B7BC1", tint: "#E1F1FA", border: "#A9D6EE", text: "#075D93" },
  completed: { label: "Confirmed", core: "#0B8A5B", tint: "#DDF3E9", border: "#A8DEC7", text: "#076945" },
  problem: { label: "Problem reported", core: "#D81E32", tint: "#FDE7EA", border: "#F7BDC5", text: "#A50E22" },
  cancelled: { label: "Cancelled", core: "#838C9B", tint: "#F1F3F6", border: "#CDD2DA", text: "#5A6373" },
  refunded: { label: "Refunded", core: "#838C9B", tint: "#F1F3F6", border: "#CDD2DA", text: "#5A6373" },
};

const FILTERS: { key: "active" | "to_send" | "done" | "all"; label: string }[] = [
  { key: "active", label: "Open" },
  { key: "to_send", label: "To send" },
  { key: "done", label: "Done" },
  { key: "all", label: "All" },
];

function StatusTag({ s }: { s: ShopOrderStatus }): JSX.Element {
  const m = STATUS[s];
  return (
    <span style={{ ...P.statusTag, background: m.tint, border: `1px solid ${m.border}`, color: m.text }}>
      <span style={{ ...P.statusDot, background: m.core }} />
      {m.label}
    </span>
  );
}

export function PartsOrderList(): JSX.Element {
  usePageTitle("Parts orders");
  const navigate = useNavigate();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("active");
  const { data, isPending } = useShopOrders(filter);
  return (
    <div>
      <div style={P.listHead}>
        <div>
          <h1 style={P.h1}>Parts orders</h1>
          <p style={P.lede}>
            Parts customers bought from your shop. They have paid CRAL; you're paid once they confirm the part arrived.
          </p>
        </div>
      </div>
      <div style={P.filterRow}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            style={{ ...P.filterPill, background: filter === f.key ? "#0F23A8" : "#FFFFFF", color: filter === f.key ? "#FFFFFF" : "#333B4A", borderColor: filter === f.key ? "#0F23A8" : "#E4E7EC" }}
          >
            {f.label}
            {f.key === "to_send" && data?.counts.to_send ? ` · ${data.counts.to_send}` : ""}
          </button>
        ))}
      </div>
      <div style={P.table}>
        {isPending || !data ? (
          <div style={{ ...P.emptyWrap, color: "#838C9B" }}>Loading…</div>
        ) : data.data.length === 0 ? (
          <div style={P.emptyWrap}>
            <div style={P.emptyTitle}>No orders here</div>
            <p style={P.emptyBody}>When a customer buys one of your products, the order shows here and you get a notification.</p>
          </div>
        ) : (
          data.data.map((o) => (
            <div
              key={o.id}
              className="m-trow"
              style={{ ...P.row, gridTemplateColumns: "minmax(0,2fr) 170px 120px 20px" }}
              onClick={() => navigate(`/parts-orders/${o.id}`)}
              onMouseEnter={(e) => (e.currentTarget.style.background = "#FAFBFC")}
              onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
            >
              <div style={P.rowTitleWrap}>
                <div style={P.rowTitleLine}>
                  <span style={P.rowTitle}>{o.ref}</span>
                </div>
                <div style={P.rowMeta}>
                  {o.items.map((i) => `${i.qty} × ${i.title}`).join(", ")} · {o.fulfilment === "delivery" ? "Deliver" : "Collect"}
                </div>
              </div>
              <StatusTag s={o.status} />
              <span style={{ ...P.rateLabel, textAlign: "left", color: "#0B0F1A" }}>{fmtKes(o.take_home)}</span>
              <span style={P.chevron}>›</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function PartsOrderDetail(): JSX.Element {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const { data: o, isPending, error } = useShopOrder(orderId);
  usePageTitle(o ? `Order ${o.ref}` : "Parts order");
  if (isPending) return <div style={{ color: "#838C9B" }}>Loading…</div>;
  if (error || !o) {
    return (
      <div>
        <button type="button" style={P.backLink} onClick={() => navigate("/parts-orders")}>← Parts orders</button>
        <p style={P.lede}>That order isn't on your account.</p>
      </div>
    );
  }
  return <Detail o={o} onBack={() => navigate("/parts-orders")} />;
}

function Detail({ o, onBack }: { o: ShopOrder; onBack: () => void }): JSX.Element {
  return (
    <div>
      <button type="button" style={P.backLink} onClick={onBack}>← Parts orders</button>
      <div style={P.mastCard}>
        <div style={P.mastTop}>
          <div>
            <div style={P.mastTagRow}>
              <StatusTag s={o.status} />
            </div>
            <h1 style={P.mastH1}>{o.ref}</h1>
            <div style={P.mastSub}>
              {o.fulfilment === "delivery" ? `Deliver with your own rider${o.delivery_county ? ` to ${o.delivery_county}` : ""}` : "The customer collects it from your shop"}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={P.mastRefLabel}>YOU KEEP</div>
            <div style={P.mastRef}>{fmtKes(o.take_home)}</div>
          </div>
        </div>
      </div>

      <ShopActions o={o} />

      <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
        <div style={P.cardHead}>
          <span style={P.cardTitle}>Parts</span>
        </div>
        {o.items.map((i) => (
          <div key={i.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "12px 18px", borderBottom: "1px solid #F1F3F6", flexWrap: "wrap" }}>
            <div>
              <div style={{ font: "600 14px/1.35 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
                {i.qty} × {i.title}
              </div>
              <div style={{ font: "400 12.5px/1.4 'Instrument Sans',sans-serif", color: "#5A6373" }}>{CONDITION_SHORT[i.condition as PartCondition] ?? i.condition}</div>
              {i.status !== "ok" && (
                <div style={{ font: "600 12.5px/1.4 'Instrument Sans',sans-serif", color: i.status === "refunded" ? "#5A6373" : "#A50E22" }}>
                  {i.status === "refunded" ? "Refunded" : `Problem: ${REASON_WORDS[i.problem_reason ?? ""] ?? "reported"}`}
                  {i.problem_note && i.status === "problem" ? ` · "${i.problem_note}"` : ""}
                </div>
              )}
            </div>
            <div style={{ textAlign: "right", font: "400 13px/1.45 'Instrument Sans',sans-serif", color: "#5A6373" }}>
              <div style={{ color: "#0B0F1A", fontWeight: 600 }}>{fmtKes(i.line)}</div>
              you keep {fmtKes(i.take_home)}
            </div>
          </div>
        ))}
        <dl style={{ margin: 0, padding: 18, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(180px,1fr))", gap: "12px 20px" }}>
          {(
            [
              ["CUSTOMER PAID", fmtKes(o.total)],
              ["DELIVERY FEE (ALL YOURS)", fmtKes(o.delivery_fee)],
              ["YOU KEEP", fmtKes(o.take_home)],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt style={O.panelGroupLabel}>{k}</dt>
              <dd style={{ margin: "4px 0 0", font: "600 15px/1.3 'IBM Plex Mono',monospace", color: "#0B0F1A" }}>{v}</dd>
            </div>
          ))}
        </dl>
      </div>

      <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
        <div style={P.cardHead}>
          <span style={P.cardTitle}>Customer</span>
        </div>
        <div style={{ padding: 18, display: "grid", gap: 6, font: "400 14px/1.5 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
          <span>{o.customer.first_name ?? "Customer"}</span>
          {o.customer.phone && <span style={{ fontFamily: "'IBM Plex Mono',monospace" }}>{o.customer.phone}</span>}
          {o.customer.delivery_address && <span>{o.customer.delivery_address}</span>}
        </div>
        <div style={P.cardFoot}>
          {o.fulfilment === "delivery"
            ? "Their phone and address are for this delivery only, and disappear once the order is done."
            : "They come to your shop to collect. Have the part ready and check it's the one on this order."}
        </div>
      </div>
    </div>
  );
}

/**
 * What the shop can do next (PT8): mark it sent / ready to collect, then
 * delivered / collected; on a problem, refund the reported parts (once
 * they're back, at the shop's cost) or tell CRAL why not.
 */
function ShopActions({ o }: { o: ShopOrder }): JSX.Element | null {
  const flash = useToast();
  const a = useShopOrderAction(o.id);
  const [pick, setPick] = useState<string[]>([]);
  const [disputing, setDisputing] = useState(false);
  const [note, setNote] = useState("");
  const fail = (err: unknown) => flash(err instanceof Error ? err.message : "Something went wrong. Try again.", "#FF8A8A");
  const primary = { ...P.actionBtn, minHeight: 44, background: "#0F23A8", color: "#FFFFFF", borderColor: "#0F23A8" };
  const delivery = o.fulfilment === "delivery";
  const problemItems = o.items.filter((i) => i.status === "problem");

  if (o.status === "paid" || o.status === "in_progress") {
    return (
      <div style={{ ...P.card, marginTop: 16, maxWidth: 820, padding: 18, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {o.status === "paid" && (
          <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} disabled={a.sent.isPending} onClick={() => a.sent.mutate(undefined, { onError: fail })}>
            {delivery ? "Mark sent" : "Ready to collect"}
          </button>
        )}
        <button type="button" style={primary} disabled={a.handedOver.isPending} onClick={() => a.handedOver.mutate(undefined, { onSuccess: () => flash("Handed over. The customer has 72 hours to check.", "#57D69E"), onError: fail })}>
          {delivery ? "Delivered" : "Collected"}
        </button>
        <span style={{ ...P.lede, margin: 0, fontSize: 13 }}>
          {o.status === "paid" ? "Not sent 3 days after payment, the customer may cancel and be refunded." : "Mark it handed over once the customer has it."}
        </span>
      </div>
    );
  }
  if (o.status === "ready") {
    return (
      <div style={{ ...P.card, marginTop: 16, maxWidth: 820, padding: 18 }}>
        <span style={{ ...P.lede, margin: 0 }}>Handed over. The customer has until {o.auto_confirm_at ? new Date(o.auto_confirm_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "72 hours"} to report a problem; after that it confirms and joins your next payout.</span>
      </div>
    );
  }
  if (o.status !== "problem") return null;
  return (
    <div style={{ ...P.noteCard, marginTop: 16, maxWidth: 820 }}>
      <div style={{ ...P.noteBar, background: "#D81E32" }} />
      <div style={{ ...P.noteBody, display: "grid", gap: 10 }}>
        <div style={P.noteKickerRow}>
          <span style={{ ...P.noteRule, background: "#D81E32" }} />
          <span style={P.noteKicker}>PROBLEM REPORTED</span>
        </div>
        <p style={P.noteText}>
          {o.problem_note ? `"${o.problem_note}" ` : ""}
          {o.seller_disputed
            ? "You told CRAL why you disagree. CRAL support decides and you'll get a notification."
            : `Refund the parts if they come back to you, or tell CRAL why not${o.seller_answer_by ? ` by ${new Date(o.seller_answer_by).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}. After that CRAL decides.`}
        </p>
        {!o.seller_disputed && (
          <>
            {problemItems.map((i) => (
              <label key={i.id} style={{ display: "flex", gap: 8, alignItems: "center", font: "400 14px/1.4 'Instrument Sans',sans-serif" }}>
                <input type="checkbox" checked={pick.includes(i.id)} onChange={(e) => setPick(e.target.checked ? [...pick, i.id] : pick.filter((x) => x !== i.id))} style={{ width: 20, height: 20 }} />
                {i.qty} × {i.title} · {fmtKes(i.line)}
              </label>
            ))}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                style={primary}
                disabled={!pick.length || a.refundItems.isPending}
                onClick={() => a.refundItems.mutate(pick, { onSuccess: () => flash("Refund sent to the customer.", "#57D69E"), onError: fail })}
              >
                The parts are back: refund them
              </button>
              <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={() => setDisputing(!disputing)}>
                I disagree
              </button>
            </div>
            {disputing && (
              <div style={{ display: "grid", gap: 8 }}>
                <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={2000} placeholder="Why the part is right, or what happened. CRAL reads this." style={{ ...P.textarea, width: "100%", boxSizing: "border-box" }} />
                <div>
                  <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} disabled={note.trim().length < 5 || a.dispute.isPending} onClick={() => a.dispute.mutate(note.trim(), { onSuccess: () => flash("Sent to CRAL.", "#57D69E"), onError: fail })}>
                    Send to CRAL
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
