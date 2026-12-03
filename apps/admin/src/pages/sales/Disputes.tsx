import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { decideSaleRecord, fetchSaleRecords, type AdminSaleRecord, type SaleRecordFilter } from "../../lib/sales-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { S as Q, SALE_STATUS } from "./Queue.js";

/**
 * Sales and disputes (Phase 6 CS3d, docs/decisions/car-sales.md "Sales").
 * A sale is recorded by either side's yes or the seller's "Mark sold".
 * When buyer and seller disagree the listing is held and the sale waits
 * here: Ops calls both (the phones show only on a disputed sale), then
 * records it or dismisses it with a note both sides read. Not from a
 * canvas; built in the console's list idiom (Reports.tsx).
 */

const FILTERS: Array<{ key: SaleRecordFilter; label: string }> = [
  { key: "disputed", label: "Disputed" },
  { key: "recorded", label: "Recorded" },
  { key: "dismissed", label: "Dismissed" },
  { key: "all", label: "All" },
];

const SOURCE: Record<AdminSaleRecord["source"], string> = {
  seller_marked: "seller marked it sold",
  seller_answered: "seller said sold to this buyer",
  buyer_answered: "buyer said they bought it",
};
const ANSWER: Record<string, string> = { bought: "bought it", deciding: "still deciding", not_bought: "didn't buy it", sold: "sold to them", available: "still available" };
const kes = (m: { amount: number }) => `KES ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short" });

export function Disputes(): JSX.Element {
  usePageTitle("Sales and disputes");
  const [filter, setFilter] = useState<SaleRecordFilter>("disputed");
  const { data, isLoading, error } = useQuery({ queryKey: ["admin", "sales", "records", filter], queryFn: () => fetchSaleRecords(filter) });

  return (
    <div>
      <Link to="/sales" style={{ ...Q.link, display: "inline-block", marginBottom: 14 }}>← Car sales</Link>
      <div style={{ marginBottom: 20 }}>
        <h1 style={Q.h1}>Sales and disputes</h1>
        <p style={Q.lede}>
          Cars sold through CRAL. When the buyer and seller answer differently the listing is held and the sale waits
          here. Call both, then record the sale or dismiss it. Both sides read your note.
        </p>
        {data && <p style={{ ...Q.sub, marginTop: 8 }}>{data.counts.disputed} DISPUTED · {data.counts.recorded} RECORDED</p>}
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
        {isLoading && <div style={Q.empty}>Loading sales…</div>}
        {error && <div style={Q.empty}>Couldn't load sales. Try again.</div>}
        {data && data.data.length === 0 && <div style={Q.empty}>Nothing in this filter.</div>}
        {data?.data.map((r) => <Row key={r.id} r={r} />)}
        {data && <div style={Q.foot}>{data.data.length} {data.data.length === 1 ? "SALE" : "SALES"} · NEWEST FIRST</div>}
      </div>
    </div>
  );
}

function Row({ r }: { r: AdminSaleRecord }): JSX.Element {
  const qc = useQueryClient();
  const [action, setAction] = useState<"record" | "dismiss" | null>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: () => decideSaleRecord(r.id, action!, note.trim()),
    onSuccess: () => {
      setAction(null);
      void qc.invalidateQueries({ queryKey: ["admin", "sales"] });
    },
    onError: (e: unknown) => setErr(e instanceof Error ? e.message : "That didn't go through. Try again."),
  });
  const s = SALE_STATUS[r.listing.status];
  const who = (label: string, p: { name: string; phone: string | null } | null) =>
    p ? `${label} ${p.name}${p.phone ? ` (${p.phone})` : ""}` : `${label}: someone else`;

  return (
    <div style={{ padding: "15px 18px", borderBottom: "1px solid #F1F3F6" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <Link to={`/sales/${r.listing.id}`} style={{ font: "600 15px/1.25 Archivo,sans-serif", color: "#1A1F2B", textDecoration: "none" }}>
            {r.listing.title}
          </Link>
          <div style={Q.sub}>
            {r.listing.ref} · {kes(r.asking_price)} asking · {SOURCE[r.source]} {day(r.created_at)}
          </div>
        </div>
        <span>
          <span style={{ ...Q.badge, background: s.bg, borderColor: s.border, color: s.fg }}>{s.label}</span>
        </span>
      </div>
      <div style={{ ...Q.lede, fontSize: 13, marginTop: 6 }}>
        {who("Seller", r.seller)} · {who("Buyer", r.buyer)}
      </div>
      {r.viewing && (r.viewing.buyer_answer || r.viewing.seller_answer) && (
        <div style={{ ...Q.lede, fontSize: 13, marginTop: 2 }}>
          Buyer: {r.viewing.buyer_answer ? ANSWER[r.viewing.buyer_answer] : "no answer"} · Seller:{" "}
          {r.viewing.seller_answer ? ANSWER[r.viewing.seller_answer] : "no answer"}
        </div>
      )}

      {r.status !== "disputed" ? (
        r.decision_note && (
          <div style={{ ...Q.sub, marginTop: 8, whiteSpace: "normal" }}>
            {r.status === "dismissed" ? "Dismissed" : "Recorded"} {r.decided_at ? day(r.decided_at) : ""}: {r.decision_note}
          </div>
        )
      ) : action ? (
        <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
          <textarea
            value={note}
            onChange={(e) => setNote(e.target.value)}
            rows={3}
            placeholder="What you found. Both sides read this (required)"
            style={B.textarea}
            aria-label="Note"
          />
          {err && <div style={{ font: "500 13px/1.4 'Instrument Sans',sans-serif", color: "#A50E22" }}>{err}</div>}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" disabled={mut.isPending || note.trim().length < 2} style={B.btn} onClick={() => mut.mutate()}>
              Confirm: {action === "record" ? "Record the sale" : "No sale"}
            </button>
            <button type="button" style={B.btn} onClick={() => setAction(null)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>
          <button type="button" style={B.btn} onClick={() => { setErr(null); setAction("record"); }}>Record the sale</button>
          <button type="button" style={B.btn} onClick={() => { setErr(null); setAction("dismiss"); }}>No sale</button>
        </div>
      )}
    </div>
  );
}

const B: Record<string, CSSProperties> = {
  btn: { minHeight: 40, padding: "0 14px", background: "#FFFFFF", color: "#1A1F2B", border: "1px solid #CDD2DA", borderRadius: 8, font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
  textarea: { width: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid #CDD2DA", borderRadius: 8, font: "400 14px/1.5 'Instrument Sans',sans-serif", resize: "vertical" },
};
