import { useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { useInfiniteQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { getAdminClaims } from "../../lib/auth.js";
import { fetchInvoices, waiveInvoice, type AdminInvoice, type InvoiceFilter, type InvoiceStatus, type Money } from "../../lib/sale-fees-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { S as Q } from "./Queue.js";

/**
 * Sales money (Phase 6 CS3e, docs/decisions/car-sales.md "Success fee").
 * Every car sale fee: open, overdue, paid, waived, with totals. The owner
 * account waives with a reason the merchant reads. Not from a canvas;
 * built in the console's list idiom (Disputes.tsx).
 */

const FILTERS: Array<{ key: InvoiceFilter; label: string }> = [
  { key: "overdue", label: "Overdue" },
  { key: "open", label: "Open" },
  { key: "paid", label: "Paid" },
  { key: "waived", label: "Waived" },
  { key: "all", label: "All" },
];

const STATUS: Record<InvoiceStatus, { label: string; bg: string; border: string; fg: string }> = {
  open: { label: "Open", bg: "#FFF6E5", border: "#F2D49B", fg: "#8A5200" },
  overdue: { label: "Overdue", bg: "#FDECEE", border: "#F4B9C0", fg: "#A50E22" },
  paid: { label: "Paid", bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
  waived: { label: "Waived", bg: "#F3F4F6", border: "#E4E7EC", fg: "#5A6373" },
};

const kes = (m: Money) => `KES ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

export function SalesMoney(): JSX.Element {
  usePageTitle("Sales money");
  const [filter, setFilter] = useState<InvoiceFilter>("overdue");
  const q = useInfiniteQuery({
    queryKey: ["admin", "sales", "invoices", filter],
    queryFn: ({ pageParam }) => fetchInvoices(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  const summary = q.data?.pages[0]?.summary;

  return (
    <div>
      <Link to="/sales" style={{ ...Q.link, display: "inline-block", marginBottom: 14 }}>← Car sales</Link>
      <div style={{ marginBottom: 20 }}>
        <h1 style={Q.h1}>Sales money</h1>
        <p style={Q.lede}>
          CRAL's fee on each car sold, owed by the seller within 7 days. An overdue seller can't list another car for sale
          and their cars for sale are hidden. Fee amounts are set under{" "}
          <Link to="/settings?tab=invoicing" style={Q.link}>Settings → Invoicing</Link>.
        </p>
      </div>

      {summary && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 10, marginBottom: 16 }}>
          {(["overdue", "open", "paid", "waived"] as const).map((k) => (
            <div key={k} style={M.tile}>
              <div style={M.tileLabel}>{STATUS[k].label.toUpperCase()} · {summary[k].count}</div>
              <div style={M.tileValue}>{kes(summary[k].total)}</div>
            </div>
          ))}
        </div>
      )}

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
        {q.isLoading && <div style={Q.empty}>Loading fees…</div>}
        {q.error && <div style={Q.empty}>Couldn't load fees. Try again.</div>}
        {q.data && rows.length === 0 && <div style={Q.empty}>Nothing in this filter.</div>}
        {rows.map((r) => <Row key={r.id} r={r} />)}
        {q.hasNextPage && (
          <div style={{ padding: 14 }}>
            <button type="button" style={M.btn} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>
              {q.isFetchingNextPage ? "Loading…" : "Load more"}
            </button>
          </div>
        )}
        {q.data && <div style={Q.foot}>{rows.length} {rows.length === 1 ? "FEE" : "FEES"} · NEWEST FIRST</div>}
      </div>
    </div>
  );
}

function Row({ r }: { r: AdminInvoice }): JSX.Element {
  const qc = useQueryClient();
  const isOwner = getAdminClaims()?.role === "admin_super";
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const mut = useMutation({
    mutationFn: () => waiveInvoice(r.id, reason.trim()),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ["admin", "sales", "invoices"] });
    },
    onError: (e) => setErr(e instanceof ApiClientError ? e.message : "That didn't go through. Try again."),
  });
  const s = STATUS[r.status];
  const payable = r.status === "open" || r.status === "overdue";

  return (
    <div style={{ padding: "15px 18px", borderBottom: "1px solid #F1F3F6" }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ font: "600 15px/1.25 Archivo,sans-serif", color: "#1A1F2B" }}>
            {kes(r.amount)} · {r.merchant.name}
          </div>
          <div style={Q.sub}>
            {r.sale_listing_id ? <Link to={`/sales/${r.sale_listing_id}`} style={Q.link}>{r.ref}</Link> : r.ref} · {r.description}
          </div>
          <div style={Q.sub}>
            {r.status === "paid" && r.paid_at
              ? `Paid ${day(r.paid_at)}`
              : r.status === "waived"
                ? `Waived ${r.waived_at ? day(r.waived_at) : ""}${r.waive_reason ? `: ${r.waive_reason}` : ""}`
                : `Due ${day(r.due_at)}`}{" "}
            · raised {day(r.created_at)}
          </div>
        </div>
        <span>
          <span style={{ ...Q.badge, background: s.bg, borderColor: s.border, color: s.fg }}>{s.label}</span>
        </span>
      </div>

      {payable && isOwner && (
        open ? (
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            <textarea
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              rows={2}
              placeholder="Why it's waived. The merchant reads this (required)"
              style={M.textarea}
              aria-label="Reason"
            />
            {err && <div style={{ font: "500 13px/1.4 'Instrument Sans',sans-serif", color: "#A50E22" }}>{err}</div>}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" style={M.btn} disabled={mut.isPending || reason.trim().length < 3} onClick={() => mut.mutate()}>
                Confirm: waive {kes(r.amount)}
              </button>
              <button type="button" style={M.btn} onClick={() => setOpen(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <div style={{ marginTop: 10 }}>
            <button type="button" style={M.btn} onClick={() => { setErr(null); setOpen(true); }}>Waive</button>
          </div>
        )
      )}
    </div>
  );
}

const M: Record<string, CSSProperties> = {
  tile: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, padding: "14px 16px" },
  tileLabel: { font: "500 10px/1.3 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#838C9B" },
  tileValue: { marginTop: 6, font: "600 20px/1.2 Archivo,sans-serif", color: "#1A1F2B" },
  btn: { minHeight: 40, padding: "0 14px", background: "#FFFFFF", color: "#1A1F2B", border: "1px solid #CDD2DA", borderRadius: 8, font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
  textarea: { width: "100%", boxSizing: "border-box", padding: "10px 12px", border: "1px solid #CDD2DA", borderRadius: 8, font: "400 14px/1.5 'Instrument Sans',sans-serif", resize: "vertical" },
};
