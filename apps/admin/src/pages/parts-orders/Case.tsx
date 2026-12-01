import { useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchStoreOrder, kes, resolveStoreOrder } from "../../lib/parts-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { STORE_ORDER_STATUS } from "./Queue.js";

/**
 * One parts store order (Phase 5 PT8). On a problem Ops ticks the items to
 * refund and writes a note both sides read; unticked problem items are
 * released. A refund covers the item's line; the delivery fee goes back only
 * when every item does. The commission is shown here only. Not from a
 * canvas; built in the console's idiom (parts/Case.tsx).
 */

const REASON: Record<string, string> = {
  wrong_part: "Wrong part",
  damaged: "Damaged",
  not_as_described: "Not as described",
  not_received: "Not received",
};

export function Case(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const key = ["admin", "parts-order", id];
  const { data: o, isLoading, error } = useQuery({ queryKey: key, queryFn: () => fetchStoreOrder(id!), enabled: !!id });
  usePageTitle(o ? `Parts order ${o.ref}` : "Parts order");
  const [pick, setPick] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const resolve = useMutation({
    mutationFn: () => resolveStoreOrder(id!, pick, note.trim()),
    onSuccess: (u) => {
      qc.setQueryData(key, u);
      void qc.invalidateQueries({ queryKey: ["admin", "parts-orders"] });
      setErr(null);
    },
    onError: (e: unknown) => setErr(e instanceof Error ? e.message : "That didn't go through. Try again."),
  });

  if (isLoading) return <div style={S.empty}>Loading…</div>;
  if (error || !o) return <div style={S.empty}>Couldn't load that order.</div>;
  const s = STORE_ORDER_STATUS[o.status];
  const open = o.items.filter((i) => i.status === "problem");
  const refundTotal = o.items.filter((i) => pick.includes(i.id)).reduce((n, i) => n + i.line.amount, 0) + (pick.length === o.items.length ? o.delivery_fee.amount : 0);

  return (
    <div>
      <button type="button" onClick={() => navigate("/parts-orders")} style={S.backBtn}>← Parts orders</button>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
        <div>
          <h1 style={S.h1}>{o.ref}</h1>
          <p style={S.lede}>
            {o.shop?.name}, {o.shop?.county} · {o.fulfilment === "delivery" ? `delivery to ${o.delivery_county ?? ""}` : "collected at the shop"}
          </p>
        </div>
        <span style={{ ...S.badge, background: s.bg, borderColor: s.border, color: s.fg }}>{s.label}</span>
      </div>

      <div style={S.facts}>
        <Fact k="CUSTOMER PAID" v={kes(o.total)} />
        <Fact k="DELIVERY FEE" v={kes(o.delivery_fee)} />
        <Fact k="COMMISSION (OPS ONLY)" v={kes(o.commission)} />
        <Fact k="SHOP KEEPS" v={kes(o.take_home)} />
        <Fact k="CUSTOMER" v={[o.customer.name, o.customer.phone].filter(Boolean).join(" · ") || "Not on file"} />
        {o.shop && <Fact k="SELLER" v={o.shop.name} link={`/merchants/${o.shop.merchant_id}`} />}
      </div>

      {o.problem_note && <div style={S.warn}>The customer says: {o.problem_note}</div>}
      {o.seller_dispute_note && <div style={S.warn}>The shop says: {o.seller_dispute_note}</div>}
      {o.waiting_for_shop && o.seller_answer_by && (
        <div style={S.warn}>The shop has until {new Date(o.seller_answer_by).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} to refund or dispute. You can decide sooner.</div>
      )}
      {o.resolution_note && <div style={S.warn}>Settled: {o.resolution_note}</div>}

      <div style={S.panel}>
        {o.items.map((i) => (
          <label key={i.id} style={{ display: "flex", gap: 10, alignItems: "flex-start", padding: "12px 18px", borderBottom: "1px solid #F1F3F6", cursor: i.status === "problem" ? "pointer" : "default" }}>
            {o.status === "problem" && (
              <input type="checkbox" disabled={i.status !== "problem"} checked={pick.includes(i.id)} onChange={(e) => setPick(e.target.checked ? [...pick, i.id] : pick.filter((x) => x !== i.id))} style={{ width: 18, height: 18, marginTop: 2 }} />
            )}
            <span style={{ flex: 1, font: "400 14px/1.45 'Instrument Sans',sans-serif", color: "#1A1F2B" }}>
              <strong>
                {i.qty} × {i.title}
              </strong>{" "}
              · {kes(i.line)} (commission {kes(i.commission)})
              {i.status !== "ok" && (
                <span style={{ display: "block", color: i.status === "refunded" ? "#5A6373" : "#A50E22" }}>
                  {i.status === "refunded" ? "Refunded" : `Problem: ${REASON[i.problem_reason ?? ""] ?? "reported"}`}
                  {i.problem_note && i.status === "problem" ? ` · "${i.problem_note}"` : ""}
                </span>
              )}
            </span>
          </label>
        ))}
      </div>

      {o.status === "problem" && (
        <div style={{ ...S.panel, padding: 18, marginTop: 16, display: "grid", gap: 10 }}>
          <span style={S.lede}>
            Tick the parts to refund; the rest of the reported parts are released to the shop. {open.length} reported. Refund now: {kes({ amount: refundTotal, currency: "KES" })}
            {pick.length === o.items.length ? " (all parts, so the delivery fee too)" : ""}.
          </span>
          <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} placeholder="Your decision, as both sides will read it (required)" style={S.textarea} />
          {err && <div style={{ ...S.warn, background: "#FDE7EA", borderColor: "#F7BDC5", color: "#A50E22" }}>{err}</div>}
          <div>
            <button type="button" style={S.btn} disabled={note.trim().length < 3 || resolve.isPending} onClick={() => resolve.mutate()}>
              {pick.length ? `Refund ${pick.length} and settle` : "Release to the shop and settle"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Fact({ k, v, link }: { k: string; v: string; link?: string }): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={S.mono}>{k}</span>
      {link ? (
        <Link to={link} style={{ ...S.factValue, color: "#0F23A8", textDecoration: "none" }}>
          {v}
        </Link>
      ) : (
        <span style={{ ...S.factValue, color: "#1A1F2B" }}>{v}</span>
      )}
    </div>
  );
}

const S = {
  backBtn: { height: 34, padding: "0 4px", background: "none", border: "none", font: "600 13px/1 'Instrument Sans',sans-serif", color: "#5A6373", cursor: "pointer", marginBottom: 10 },
  h1: { margin: "0 0 4px", font: "600 clamp(23px,3vw,28px)/1.15 Archivo,sans-serif", fontVariationSettings: "'wdth' 106", letterSpacing: "-.02em", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" },
  badge: { display: "inline-flex", alignItems: "center", padding: "5px 11px", border: "1px solid", borderRadius: 999, font: "600 11px/1.4 'IBM Plex Mono',monospace", letterSpacing: ".05em", flex: "none", alignSelf: "flex-start" },
  facts: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,150px),1fr))", gap: 16, marginBottom: 18 },
  factValue: { font: "600 14px/1.3 'Instrument Sans',sans-serif", overflow: "hidden", textOverflow: "ellipsis" },
  mono: { font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#9AA2B0" },
  warn: { padding: "12px 14px", marginBottom: 16, background: "#FFF3DB", border: "1px solid #F5D9A3", borderRadius: "var(--r)", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#8A5200" },
  panel: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: "var(--r-lg)", overflow: "hidden" },
  btn: { height: 36, padding: "0 14px", background: "#FFFFFF", color: "#0F23A8", border: "1px solid #E4E7EC", borderRadius: "var(--r-sm)", font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
  textarea: { width: "100%", boxSizing: "border-box", padding: 10, border: "1.5px solid #E4E7EC", borderRadius: "var(--r-sm)", font: "400 13px/1.45 'Instrument Sans',sans-serif", color: "#1A1F2B", resize: "vertical" },
  empty: { padding: "28px 18px", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#838C9B" },
} satisfies Record<string, CSSProperties>;
