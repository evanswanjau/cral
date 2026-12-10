import { useEffect, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ApiClientError } from "../../lib/api.js";
import { getAdminClaims } from "../../lib/auth.js";
import {
  fetchBoostPackages,
  fetchListingFee,
  saveBoostPackages,
  saveListingFee,
} from "../../lib/sale-fees-api.js";

/**
 * Settings -> Invoicing: what a seller pays CRAL to list and boost a car
 * (Phase 6 CS4, docs/decisions/car-sales.md "Listing fees and boosts").
 * Only `admin_super` edits; everyone else reads. The fee on a sold car and
 * its bands are gone (owner, 2026-12-10).
 *
 * Not from a canvas (the Settings canvas's Invoicing tab isn't reachable):
 * built from tokens.ts and the Parts catalogue tab's idiom.
 */

const digits = (s: string) => s.replace(/[^0-9]/g, "");
const shillings = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

export function InvoicingTab(): JSX.Element {
  const isOwner = getAdminClaims()?.role === "admin_super";
  return (
    <div style={{ display: "grid", gap: 16 }}>
      <BoostCard isOwner={isOwner} />
      <ListingFeeCard isOwner={isOwner} />
    </div>
  );
}

/** CS4: boost packages, days and price. Off until agreed. */
function BoostCard({ isOwner }: { isOwner: boolean }): JSX.Element {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "sale-boost-packages"], queryFn: fetchBoostPackages });
  const [rows, setRows] = useState<Array<{ days: string; price: string }>>([]);
  const [agreed, setAgreed] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (q.data) {
      setRows(q.data.packages.map((p) => ({ days: String(p.days), price: String(Math.round(p.price.amount / 100)) })));
      setAgreed(q.data.agreed);
    }
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => saveBoostPackages({ agreed, packages: rows.map((r) => ({ days: Number(digits(r.days)), price_amount: Number(digits(r.price)) * 100 })) }),
    onSuccess: () => {
      setMsg({ text: "Saved.", ok: true });
      void qc.invalidateQueries({ queryKey: ["admin", "sale-boost-packages"] });
    },
    onError: (e) => setMsg({ text: e instanceof ApiClientError ? e.message : "Couldn't save. Try again.", ok: false }),
  });
  const set = (i: number, k: "days" | "price", v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: digits(v) } : r)));
  if (!q.data) return <div style={S.card}>{q.error ? "Couldn't load the boost prices." : "Loading…"}</div>;

  return (
    <div style={S.card}>
      <h2 style={S.h2}>Boosts</h2>
      <p style={S.lede}>
        A seller pays to show a live car first on the cars for sale page, marked as boosted, for a number of days. The
        boost starts only once the M-Pesa payment lands.
      </p>
      {!q.data.agreed && <div style={S.warn}>These are placeholder prices, not agreed with the client. No boost is offered while "agreed" is off.</div>}
      <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
        <div style={{ ...S.grid, ...S.head }}>
          <span>DAYS</span>
          <span>PRICE (KES)</span>
          <span />
        </div>
        {rows.map((r, i) => (
          <div key={i} style={S.grid}>
            <input aria-label={`Package ${i + 1} days`} style={S.input} value={r.days} disabled={!isOwner} onChange={(e) => set(i, "days", e.target.value)} />
            <input aria-label={`Package ${i + 1} price`} style={S.input} value={r.price} disabled={!isOwner} onChange={(e) => set(i, "price", e.target.value)} />
            {isOwner && rows.length > 1 ? (
              <button type="button" style={S.textBtn} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>Remove</button>
            ) : (
              <span />
            )}
          </div>
        ))}
      </div>
      {isOwner && (
        <>
          <button type="button" style={{ ...S.textBtn, marginTop: 8 }} disabled={rows.length >= 6} onClick={() => setRows((rs) => [...rs, { days: "", price: "" }])}>
            + Add a package
          </button>
          <label style={S.check}>
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
            These prices are agreed with the client. Offer boosts to sellers.
          </label>
          <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14 }}>
            <button type="button" style={S.primaryBtn} disabled={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}>
              {save.isPending ? "Saving…" : "Save"}
            </button>
            {msg && <span style={{ ...S.lede, color: msg.ok ? "#076945" : "#A50E22" }}>{msg.text}</span>}
          </div>
        </>
      )}
    </div>
  );
}

/** CS4: the fee to list a car for sale. 0 = off, the launch setting. */
function ListingFeeCard({ isOwner }: { isOwner: boolean }): JSX.Element {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["admin", "sale-listing-fee"], queryFn: fetchListingFee });
  const [value, setValue] = useState("");
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  useEffect(() => {
    if (q.data) setValue(String(Math.round(q.data.amount.amount / 100)));
  }, [q.data]);
  const save = useMutation({
    mutationFn: () => saveListingFee(Number(digits(value) || "0") * 100),
    onSuccess: () => {
      setMsg({ text: "Saved.", ok: true });
      void qc.invalidateQueries({ queryKey: ["admin", "sale-listing-fee"] });
    },
    onError: (e) => setMsg({ text: e instanceof ApiClientError ? e.message : "Couldn't save. Try again.", ok: false }),
  });
  if (!q.data) return <div style={S.card}>{q.error ? "Couldn't load the listing fee." : "Loading…"}</div>;
  const off = q.data.amount.amount === 0;

  return (
    <div style={S.card}>
      <h2 style={S.h2}>Listing fee</h2>
      <p style={S.lede}>
        What a seller pays to send a car for sale to CRAL, once per listing. {off ? "Off: listing is free." : `Now ${shillings(q.data.amount.amount / 100)}.`} 0 turns it off.
      </p>
      <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14, flexWrap: "wrap" }}>
        <span style={S.range}>KES</span>
        <input aria-label="Listing fee" style={S.input} value={value} disabled={!isOwner} onChange={(e) => setValue(digits(e.target.value))} />
        {isOwner && (
          <button type="button" style={S.primaryBtn} disabled={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}>
            {save.isPending ? "Saving…" : "Save"}
          </button>
        )}
        {msg && <span style={{ ...S.lede, color: msg.ok ? "#076945" : "#A50E22" }}>{msg.text}</span>}
      </div>
    </div>
  );
}

const S: Record<string, CSSProperties> = {
  card: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: 12, padding: "20px 22px" },
  h2: { margin: "0 0 6px", font: "600 18px/1.25 Archivo,sans-serif", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373", maxWidth: 680 },
  warn: { marginTop: 12, padding: "10px 12px", background: "#FFF6E5", border: "1px solid #F2D49B", borderRadius: 8, font: "500 13px/1.45 'Instrument Sans',sans-serif", color: "#8A5200" },
  grid: { display: "grid", gridTemplateColumns: "minmax(0,1.6fr) 140px 80px", gap: 10, alignItems: "center" },
  head: { font: "500 10px/1.3 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#838C9B" },
  range: { font: "400 14px/1.4 'Instrument Sans',sans-serif", color: "#1A1F2B", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
  input: { width: 130, height: 38, padding: "0 10px", border: "1px solid #CDD2DA", borderRadius: 8, font: "500 14px/1 'IBM Plex Mono',monospace", color: "#1A1F2B" },
  textBtn: { background: "none", border: 0, padding: 0, color: "#0F23A8", font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer", justifySelf: "start" },
  check: { display: "flex", gap: 8, alignItems: "flex-start", marginTop: 14, font: "500 14px/1.45 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  primaryBtn: { height: 44, padding: "0 18px", background: "#0F23A8", color: "#FFFFFF", border: "none", borderRadius: 8, font: "600 14px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
};
