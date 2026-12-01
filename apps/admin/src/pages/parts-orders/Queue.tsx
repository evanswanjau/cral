import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { fetchStoreOrders, kes, type AdminStoreOrder, type StoreOrderStatus } from "../../lib/parts-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { S } from "../parts/Queue.js";

/**
 * Parts store orders (Phase 5 PT8, docs/decisions/parts.md, "Problems,
 * refunds and Ops"): problems first. A problem waits for the shop for 48 h
 * unless it disputes; Ops can still decide sooner. Not from a canvas;
 * built in the console's list idiom (parts/Queue.tsx).
 */

export const STORE_ORDER_STATUS: Record<StoreOrderStatus, { label: string; bg: string; border: string; fg: string }> = {
  paid: { label: "PAID", bg: "#FFF3DB", border: "#F5D9A3", fg: "#8A5200" },
  in_progress: { label: "SENT", bg: "#E1F1FA", border: "#A9D6EE", fg: "#075D93" },
  ready: { label: "HANDED OVER", bg: "#E1F1FA", border: "#A9D6EE", fg: "#075D93" },
  completed: { label: "COMPLETED", bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
  problem: { label: "PROBLEM", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  cancelled: { label: "CANCELLED", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  refunded: { label: "REFUNDED", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
};

const FILTERS = [
  { key: "problem", label: "Problems" },
  { key: "paid", label: "Paid" },
  { key: "ready", label: "Handed over" },
  { key: "completed", label: "Completed" },
  { key: "refunded", label: "Refunded" },
  { key: "all", label: "All" },
] as const;

export function Queue(): JSX.Element {
  usePageTitle("Parts orders");
  const navigate = useNavigate();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>("problem");
  const { data, isLoading, error } = useQuery({ queryKey: ["admin", "parts-orders", filter], queryFn: () => fetchStoreOrders(filter) });
  return (
    <div>
      <div style={{ marginBottom: 20 }}>
        <h1 style={S.h1}>Parts orders</h1>
        <p style={S.lede}>
          Orders from the parts store. A reported problem gives the shop 48 hours to refund or dispute; then it's yours.
          CRAL holds the money until it's settled.
        </p>
      </div>
      <div style={{ display: "flex", gap: 7, marginBottom: 16, flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            style={{ ...S.filterBtn, background: filter === f.key ? "#1A1F2B" : "#FFFFFF", color: filter === f.key ? "#FFFFFF" : "#333B4A", borderColor: filter === f.key ? "#1A1F2B" : "#E4E7EC" }}
          >
            {f.label}
          </button>
        ))}
      </div>
      <div style={S.tableWrap}>
        {isLoading && <div style={S.empty}>Loading orders…</div>}
        {error && <div style={S.empty}>Couldn't load orders. Try again.</div>}
        {data && data.data.length === 0 && <div style={S.empty}>Nothing in this filter.</div>}
        {data?.data.map((o) => <Row key={o.id} o={o} onOpen={() => navigate(`/parts-orders/${o.id}`)} />)}
      </div>
    </div>
  );
}

function Row({ o, onOpen }: { o: AdminStoreOrder; onOpen: () => void }): JSX.Element {
  const s = STORE_ORDER_STATUS[o.status];
  return (
    <div onClick={onOpen} style={{ ...S.rowGrid, ...S.row }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ font: "600 15px/1.25 Archivo,sans-serif", color: "#1A1F2B" }}>{o.ref}</div>
        <div style={S.sub}>{o.items.map((i) => `${i.qty} × ${i.title}`).join(", ")}</div>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={S.sub}>{o.shop?.name}</div>
        {o.status === "problem" && (
          <div style={{ ...S.sub, color: o.waiting_for_shop ? "#8A5200" : "#A50E22" }}>{o.seller_disputed ? "Shop disputes" : o.waiting_for_shop ? "Waiting for the shop" : "Shop didn't answer"}</div>
        )}
      </div>
      <span style={{ font: "500 12px/1 'IBM Plex Mono',monospace", color: "#333B4A" }}>{kes(o.total)}</span>
      <span>
        <span style={{ ...S.badge, background: s.bg, borderColor: s.border, color: s.fg }}>{s.label}</span>
      </span>
      <span style={{ font: "400 16px/1 'Instrument Sans',sans-serif", color: "#CDD2DA" }}>›</span>
    </div>
  );
}
