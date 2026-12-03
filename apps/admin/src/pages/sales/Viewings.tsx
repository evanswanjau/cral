import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { fetchSaleViewings, type AdminSaleViewing, type ViewingFilter, type ViewingStatus } from "../../lib/sales-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { S as Q } from "./Queue.js";

/**
 * Viewing requests on cars for sale (Phase 6 CS3c,
 * docs/decisions/car-sales.md "Viewings"). Read-only: buyers ask, sellers
 * answer, and Ops watches for sellers who leave buyers waiting. Names
 * only; the API never sends Ops either phone number. Not from a canvas;
 * built in the console's list idiom (Reports.tsx).
 */

const NAIROBI = "Africa/Nairobi";

const FILTERS: Array<{ key: ViewingFilter; label: string }> = [
  { key: "waiting_24h", label: "Waiting over a day" },
  { key: "requested", label: "Waiting" },
  { key: "confirmed", label: "Confirmed" },
  { key: "all", label: "All" },
];

const STATUS: Record<ViewingStatus, { label: string; bg: string; border: string; fg: string }> = {
  requested: { label: "Waiting", bg: "#FFF3DB", border: "#F5D9A3", fg: "#8A5200" },
  confirmed: { label: "Confirmed", bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
  declined: { label: "Declined", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  cancelled: { label: "Cancelled", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  lapsed: { label: "Lapsed", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  done: { label: "Done", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
};

const short = (iso: string): string =>
  new Date(iso).toLocaleString("en-GB", { timeZone: NAIROBI, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function age(iso: string): string {
  const h = Math.floor((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d ${h % 24}h`;
}

export function Viewings(): JSX.Element {
  usePageTitle("Viewing requests");
  const [filter, setFilter] = useState<ViewingFilter>("waiting_24h");
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin", "sales", "viewings", filter],
    queryFn: () => fetchSaleViewings(filter),
  });

  return (
    <div>
      <Link to="/sales" style={{ ...Q.link, display: "inline-block", marginBottom: 14 }}>← Car sales</Link>
      <div style={{ marginBottom: 20 }}>
        <h1 style={Q.h1}>Viewing requests</h1>
        <p style={Q.lede}>
          Buyers asking to see a car, and how sellers answer. Read-only: a request nobody answers closes after 7 days.
          Phone numbers are shared only between the buyer and seller once a viewing is confirmed, never here.
        </p>
        {data && (
          <p style={{ ...Q.sub, marginTop: 8 }}>
            {data.counts.requested} WAITING · {data.counts.waiting_over_24h} OVER A DAY · {data.counts.confirmed} CONFIRMED
          </p>
        )}
      </div>

      <div style={{ display: "flex", gap: 7, marginBottom: 16, flexWrap: "wrap" }}>
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            onClick={() => setFilter(f.key)}
            style={{
              ...Q.filterBtn,
              background: filter === f.key ? "#1A1F2B" : "#FFFFFF",
              color: filter === f.key ? "#FFFFFF" : "#333B4A",
              borderColor: filter === f.key ? "#1A1F2B" : "#E4E7EC",
            }}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div style={Q.tableWrap}>
        {isLoading && <div style={Q.empty}>Loading requests…</div>}
        {error && <div style={Q.empty}>Couldn't load requests. Try again.</div>}
        {data && data.data.length === 0 && <div style={Q.empty}>Nothing in this filter.</div>}
        {data?.data.map((v) => <Row key={v.id} v={v} />)}
        {data && (
          <div style={Q.foot}>
            {data.data.length} {data.data.length === 1 ? "REQUEST" : "REQUESTS"}
            {data.has_more ? " · FIRST 100" : ""}
          </div>
        )}
      </div>
    </div>
  );
}

function Row({ v }: { v: AdminSaleViewing }): JSX.Element {
  const s = STATUS[v.status];
  const outcome =
    v.status === "confirmed" && v.scheduled_at
      ? `Meeting ${short(v.scheduled_at)}${v.place ? ` at ${v.place}` : ""}`
      : v.status === "declined"
        ? `Declined${v.decline_reason ? `: ${v.decline_reason}` : ""}`
        : v.status === "cancelled"
          ? `Cancelled by ${v.cancelled_by ?? "someone"}${v.cancel_reason ? ` (${v.cancel_reason.replace(/_/g, " ")})` : ""}`
          : v.status === "requested"
            ? `Waiting ${age(v.created_at)} for the seller`
            : null;
  return (
    <div style={{ padding: "15px 18px", borderBottom: "1px solid #F1F3F6" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <Link to={`/sales/${v.listing.id}`} style={{ font: "600 15px/1.25 Archivo,sans-serif", color: "#1A1F2B", textDecoration: "none" }}>
            {v.listing.title}
          </Link>
          <div style={Q.sub}>
            {v.listing.ref} · seller {v.seller.name} · buyer {v.buyer.name} · asked {short(v.created_at)} for {v.preferred_day} {v.preferred_slot}
          </div>
        </div>
        <span>
          <span style={{ ...Q.badge, background: s.bg, borderColor: s.border, color: s.fg }}>{s.label}</span>
        </span>
      </div>
      {outcome && <div style={{ ...Q.lede, fontSize: 13, marginTop: 6 }}>{outcome}</div>}
    </div>
  );
}
