import { useEffect, useState, type CSSProperties } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ApiClientError } from "../../lib/api.js";
import { getAdminClaims } from "../../lib/auth.js";
import {
  fetchBoostPackages,
  fetchFeeBands,
  fetchListingFee,
  saveBoostPackages,
  saveFeeBands,
  saveListingFee,
  type FeeBands,
} from "../../lib/sale-fees-api.js";

/**
 * Settings -> Invoicing (Phase 6 CS3e, docs/decisions/car-sales.md
 * "Success fee"). The car sale fee: a fixed shilling amount by asking-price
 * band. The bands ship as placeholders, not agreed; while "agreed" is off
 * no invoice is raised and no merchant sees a fee. Only `admin_super`
 * edits; everyone else reads.
 *
 * Not from a canvas (the Settings canvas's Invoicing tab isn't reachable):
 * built from tokens.ts and the Parts catalogue tab's idiom.
 */

interface Draft {
  upTo: string; // whole shillings; "" on the last band
  fee: string;
}

const toDraft = (b: FeeBands): Draft[] =>
  b.bands.map((x) => ({ upTo: x.up_to ? String(Math.round(x.up_to.amount / 100)) : "", fee: String(Math.round(x.fee.amount / 100)) }));
const digits = (s: string) => s.replace(/[^0-9]/g, "");
const shillings = (n: number) => `KES ${n.toLocaleString("en-KE")}`;

export function InvoicingTab(): JSX.Element {
  const qc = useQueryClient();
  const isOwner = getAdminClaims()?.role === "admin_super";
  const q = useQuery({ queryKey: ["admin", "sale-fee-bands"], queryFn: fetchFeeBands });
  const [rows, setRows] = useState<Draft[]>([]);
  const [agreed, setAgreed] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  useEffect(() => {
    if (q.data) {
      setRows(toDraft(q.data));
      setAgreed(q.data.agreed);
    }
  }, [q.data]);

  const save = useMutation({
    mutationFn: () =>
      saveFeeBands({
        agreed,
        bands: rows.map((r, i) => ({
          up_to_amount: i === rows.length - 1 ? null : Number(digits(r.upTo)) * 100,
          fee_amount: Number(digits(r.fee)) * 100,
        })),
      }),
    onSuccess: () => {
      setMsg({ text: "Saved.", ok: true });
      void qc.invalidateQueries({ queryKey: ["admin", "sale-fee-bands"] });
    },
    onError: (e) => setMsg({ text: e instanceof ApiClientError ? e.message : "Couldn't save. Try again.", ok: false }),
  });

  const set = (i: number, k: keyof Draft, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: digits(v) } : r)));
  const lowerBound = (i: number) => (i === 0 ? 0 : Number(rows[i - 1]?.upTo || 0) + 1);

  if (q.isLoading) return <div style={S.card}>Loading…</div>;
  if (q.error || !q.data) return <div style={S.card}>Couldn't load the fee bands. Try again.</div>;

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <div style={S.card}>
        <h2 style={S.h2}>Car sale fee</h2>
        <p style={S.lede}>
          When a car listed on CRAL is recorded as sold, the seller owes a fixed fee by its asking price, due in 7 days.
          The buyer pays nothing. Merchants only ever see the shilling amount. Invoices already raised keep their amount
          when you change these.{" "}
          <Link to="/sales/money" style={S.link}>Sales money ›</Link>
        </p>

        {!q.data.agreed && (
          <div style={S.warn}>
            These are placeholder amounts, not agreed with the client. No fee is charged or shown while "agreed" is off.
          </div>
        )}

        <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
          <div style={{ ...S.grid, ...S.head }}>
            <span>ASKING PRICE</span>
            <span>FEE (KES)</span>
            <span />
          </div>
          {rows.map((r, i) => {
            const last = i === rows.length - 1;
            return (
              <div key={i} style={S.grid}>
                <span style={S.range}>
                  {last ? (
                    `Over ${shillings(lowerBound(i) - 1)}`
                  ) : (
                    <>
                      {shillings(lowerBound(i))} to{" "}
                      <input aria-label={`Band ${i + 1} up to`} style={S.input} value={r.upTo} disabled={!isOwner} onChange={(e) => set(i, "upTo", e.target.value)} />
                    </>
                  )}
                </span>
                <input aria-label={`Band ${i + 1} fee`} style={S.input} value={r.fee} disabled={!isOwner} onChange={(e) => set(i, "fee", e.target.value)} />
                {isOwner && rows.length > 1 && !last ? (
                  <button type="button" style={S.textBtn} onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
                    Remove
                  </button>
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>

        {isOwner ? (
          <>
            <button
              type="button"
              style={{ ...S.textBtn, marginTop: 8 }}
              onClick={() => setRows((rs) => [...rs.slice(0, -1), { upTo: "", fee: "" }, ...rs.slice(-1)])}
              disabled={rows.length >= 12}
            >
              + Add a band
            </button>
            <label style={S.check}>
              <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              These amounts are agreed with the client. Charge them on every new sale.
            </label>
            <div style={{ display: "flex", gap: 12, alignItems: "center", marginTop: 14 }}>
              <button type="button" style={S.primaryBtn} disabled={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}>
                {save.isPending ? "Saving…" : "Save"}
              </button>
              {msg && <span style={{ ...S.lede, color: msg.ok ? "#076945" : "#A50E22" }}>{msg.text}</span>}
            </div>
          </>
        ) : (
          <p style={{ ...S.lede, marginTop: 12 }}>Only the owner account can change the fee.</p>
        )}
      </div>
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
  link: { color: "#0F23A8", fontWeight: 600, textDecoration: "none" },
  warn: { marginTop: 12, padding: "10px 12px", background: "#FFF6E5", border: "1px solid #F2D49B", borderRadius: 8, font: "500 13px/1.45 'Instrument Sans',sans-serif", color: "#8A5200" },
  grid: { display: "grid", gridTemplateColumns: "minmax(0,1.6fr) 140px 80px", gap: 10, alignItems: "center" },
  head: { font: "500 10px/1.3 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#838C9B" },
  range: { font: "400 14px/1.4 'Instrument Sans',sans-serif", color: "#1A1F2B", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
  input: { width: 130, height: 38, padding: "0 10px", border: "1px solid #CDD2DA", borderRadius: 8, font: "500 14px/1 'IBM Plex Mono',monospace", color: "#1A1F2B" },
  textBtn: { background: "none", border: 0, padding: 0, color: "#0F23A8", font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer", justifySelf: "start" },
  check: { display: "flex", gap: 8, alignItems: "flex-start", marginTop: 14, font: "500 14px/1.45 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  primaryBtn: { height: 44, padding: "0 18px", background: "#0F23A8", color: "#FFFFFF", border: "none", borderRadius: 8, font: "600 14px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
};
