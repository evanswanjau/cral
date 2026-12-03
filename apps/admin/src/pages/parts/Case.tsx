import { useEffect, useState, type CSSProperties } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChecklistRow } from "../../components/console/review/ChecklistRow.js";
import { ReasonModal } from "../../components/console/review/modals.js";
import type { CheckResult } from "../../lib/vehicles-api.js";
import {
  CONDITION_LABELS,
  assignPartsCase,
  decidePartsCase,
  fetchPartsCase,
  kes,
  partsPhotoObjectUrl,
  pauseSellerParts,
  resumeSellerParts,
  setPartsCheck,
  takeDownProduct,
  type PartsCase,
} from "../../lib/parts-api.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { PRODUCT_STATUS } from "./Queue.js";

/**
 * One parts product case (Phase 5 PT5 - docs/decisions/parts.md).
 * Checklist-first on the shared review engine: the reviewer looks at the
 * photos against the listing and answers every check. Also takes a product
 * down, and pauses or lifts the pause on the seller's parts. Shows the
 * commission (Ops only). Not from a canvas; built in the console's idiom
 * (sales/Case.tsx) with the shared ChecklistRow.
 */

const DECIDABLE = ["pending", "review"];
const REMOVABLE = ["pending", "review", "action", "rejected", "live", "paused"];

type Prompt = null | "changes" | "reject" | "take_down" | "pause";

export function Case(): JSX.Element {
  const { productId } = useParams<{ productId: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const key = ["admin", "parts", productId];
  const { data: p, isLoading, error } = useQuery({ queryKey: key, queryFn: () => fetchPartsCase(productId!), enabled: !!productId });
  usePageTitle(p ? p.title : "Parts product");

  const [modal, setModal] = useState<Prompt>(null);
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const onDone = (updated: PartsCase) => {
    qc.setQueryData(key, updated);
    void qc.invalidateQueries({ queryKey: ["admin", "parts", "list"] });
    setErr(null);
  };
  const onFail = (e: unknown) => setErr(e instanceof Error ? e.message : "That didn't go through. Try again.");
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["admin", "parts"] });
    setModal(null);
    setNote("");
    setErr(null);
  };

  const checkMut = useMutation({ mutationFn: (v: Parameters<typeof setPartsCheck>[1]) => setPartsCheck(productId!, v), onSuccess: onDone, onError: onFail });
  const assignMut = useMutation({ mutationFn: () => assignPartsCase(productId!), onSuccess: onDone, onError: onFail });
  const decideMut = useMutation({
    mutationFn: (v: { action: "approve" | "request_changes" | "reject"; note?: string }) => decidePartsCase(productId!, v.action, v.note),
    onSuccess: (u) => {
      onDone(u);
      setModal(null);
    },
    onError: onFail,
  });
  const takeDownMut = useMutation({
    mutationFn: (text: string) => takeDownProduct(productId!, text),
    onSuccess: (u) => {
      onDone(u);
      setModal(null);
      setNote("");
    },
    onError: onFail,
  });
  const pauseMut = useMutation({ mutationFn: (text: string) => pauseSellerParts(p!.merchant.id, text), onSuccess: refresh, onError: onFail });
  const resumeMut = useMutation({ mutationFn: () => resumeSellerParts(p!.merchant.id), onSuccess: refresh, onError: onFail });

  if (isLoading) return <div style={S.empty}>Loading…</div>;
  if (error || !p) return <div style={S.empty}>Couldn't load that product.</div>;

  const s = PRODUCT_STATUS[p.status];
  const open = DECIDABLE.includes(p.status);
  const cl = p.checklist;
  const blockers = [
    !cl.complete && `${cl.outstanding} ${cl.outstanding === 1 ? "check" : "checks"} to answer`,
    cl.flagged > 0 && `${cl.flagged} flagged`,
    !p.merchant.approved && "account not approved",
    p.merchant.parts_paused && "seller's parts are paused",
    p.photos.length < 1 && "no photo",
  ].filter((x): x is string => !!x);
  const canApprove = open && blockers.length === 0;
  const groups = [...new Set(cl.items.map((i) => i.group))];
  const onSet = (itemId: string, result: CheckResult, n?: string) => checkMut.mutate({ item_id: itemId, result, note: n ?? null });
  const fits = p.universal_fit
    ? "Any car (universal)"
    : p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`).join("; ") || "None listed";

  return (
    <div>
      <button type="button" onClick={() => navigate("/parts")} style={S.backBtn}>← All products</button>

      <div style={S.headRow}>
        <div>
          <h1 style={S.h1}>{p.title}</h1>
          <p style={S.lede}>
            {p.category ? [p.category.parent_name, p.category.name].filter(Boolean).join(" › ") : "No category"}
            {p.brand ? ` · ${p.brand}` : ""}
          </p>
        </div>
        <span style={{ ...S.badge, background: s.bg, borderColor: s.border, color: s.fg }}>
          {s.label}
          {p.ops_paused ? " BY CRAL" : ""}
        </span>
      </div>

      <div style={S.facts}>
        <Fact label="SELLER" value={p.merchant.name} link={`/merchants/${p.merchant.id}`} />
        <Fact label="SHIP FROM" value={p.outlet ? `${p.outlet.name}, ${p.outlet.county}` : "None"} />
        <Fact label="CONDITION (SELLER SAYS)" value={CONDITION_LABELS[p.condition] ?? p.condition} />
        <Fact label="PRICE" value={kes(p.price)} />
        <Fact label="COMMISSION (OPS ONLY)" value={kes(p.commission)} />
        <Fact label="STOCK" value={`${p.stock.available} available of ${p.stock.on_hand}`} />
        <Fact label="REVIEWER" value={p.assignee?.name ?? "Unassigned"} />
      </div>
      <div style={S.facts}>
        <Fact label="APPROVED SO FAR" value={`${p.merchant.parts_approved_products} of 20`} />
        <Fact label="TAKEN DOWN BEFORE" value={String(p.merchant.parts_taken_down)} />
        <Fact label="SKU" value={p.sku ?? "None"} />
        <Fact label="OEM NUMBERS" value={p.oem_numbers.join(", ") || "None"} />
      </div>
      <p style={{ ...S.lede, marginBottom: 18 }}>
        <strong>Fits (seller says):</strong> {fits}
        <br />
        <strong>Description:</strong> {p.description}
      </p>

      {!p.merchant.approved && (
        <div style={S.warn}>
          The seller's account isn't approved yet.{" "}
          <Link to={`/merchants/${p.merchant.id}`} style={{ color: "#0F23A8", fontWeight: 600 }}>Review the account</Link>
        </div>
      )}
      {p.merchant.parts_paused && (
        <div style={{ ...S.warn, background: "#FDE7EA", borderColor: "#F7BDC5", color: "#A50E22" }}>
          This seller's parts are paused{p.merchant.parts_paused.by ? ` by ${p.merchant.parts_paused.by}` : ""}
          {p.merchant.parts_paused.note ? `: ${p.merchant.parts_paused.note}` : "."}
        </div>
      )}
      {p.open_reports > 0 && (
        <div style={{ ...S.warn, background: "#FDE7EA", borderColor: "#F7BDC5", color: "#A50E22" }}>
          {p.open_reports} open {p.open_reports === 1 ? "report" : "reports"} from customers.{" "}
          <Link to="/parts/reports" style={{ color: "#0F23A8", fontWeight: 600 }}>Open reports</Link>
        </div>
      )}
      {p.reviewer_note && !open && <div style={S.warn}>Last note to the seller: {p.reviewer_note}</div>}

      <div style={S.panel}>
        <div style={S.panelHead}>
          <span style={S.panelTitle}>Photos</span>
          <span style={S.mono}>{p.photos.length} UPLOADED</span>
        </div>
        <div style={{ padding: 18, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(140px,1fr))", gap: 10 }}>
          {p.photos.map((ph) => <PhotoView key={ph.id} productId={p.id} photoId={ph.id} name={ph.original_name} />)}
        </div>
      </div>

      <div style={{ ...S.panel, marginTop: 16 }}>
        <div style={S.panelHead}>
          <span style={S.panelTitle}>Checklist</span>
          <span style={S.mono}>
            {cl.checked}/{cl.total} ANSWERED{cl.flagged ? ` · ${cl.flagged} FLAGGED` : ""}
          </span>
        </div>
        {groups.map((g) => (
          <div key={g}>
            <div style={S.groupHead}>{g.toUpperCase()}</div>
            {cl.items
              .filter((i) => i.group === g)
              .map((item, idx) => (
                <ChecklistRow key={item.id} item={item} index={idx} saving={checkMut.isPending || !open} onSet={onSet} />
              ))}
          </div>
        ))}
      </div>

      {err && <div style={{ ...S.warn, marginTop: 16, background: "#FDE7EA", borderColor: "#F7BDC5", color: "#A50E22" }}>{err}</div>}

      <div style={{ ...S.panel, padding: 18, marginTop: 16, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        {open && (
          <>
            <button
              type="button"
              disabled={!canApprove || decideMut.isPending}
              style={{ ...S.btn, background: canApprove ? "#0B8A5B" : "#F1F3F6", borderColor: canApprove ? "#0B8A5B" : "#E4E7EC", color: canApprove ? "#FFFFFF" : "#9AA2B0" }}
              onClick={() => decideMut.mutate({ action: "approve" })}
            >
              Approve and put on sale
            </button>
            <button type="button" disabled={!cl.complete} style={{ ...S.btn, opacity: cl.complete ? 1 : 0.5 }} onClick={() => setModal("changes")}>
              Request changes
            </button>
            <button
              type="button"
              disabled={!cl.complete}
              style={{ ...S.btn, color: "#D81E32", borderColor: "#F7BDC5", opacity: cl.complete ? 1 : 0.5 }}
              onClick={() => setModal("reject")}
            >
              Reject
            </button>
            <button type="button" style={S.btn} disabled={assignMut.isPending} onClick={() => assignMut.mutate()}>
              Assign to me
            </button>
          </>
        )}
        {REMOVABLE.includes(p.status) && (
          <button type="button" style={{ ...S.btn, color: "#D81E32", borderColor: "#F7BDC5" }} onClick={() => setModal("take_down")}>
            Take down
          </button>
        )}
        {p.merchant.parts_paused ? (
          <button type="button" style={S.btn} disabled={resumeMut.isPending} onClick={() => resumeMut.mutate()}>
            Lift the pause on this seller's parts
          </button>
        ) : (
          <button type="button" style={S.btn} onClick={() => setModal("pause")}>
            Pause this seller's parts
          </button>
        )}
        {open && blockers.length > 0 && <span style={S.hint}>Approve needs: {blockers.join(", ")}.</span>}
      </div>

      {(modal === "changes" || modal === "reject") && (
        <ReasonModal
          mode={modal}
          subject={p.title}
          suggestedNote={modal === "reject" ? cl.suggested_note.reject : cl.suggested_note.changes}
          hint="The seller reads this as written."
          busy={decideMut.isPending}
          onConfirm={(n) => decideMut.mutate({ action: modal === "reject" ? "reject" : "request_changes", note: n })}
          onClose={() => setModal(null)}
        />
      )}

      {(modal === "take_down" || modal === "pause") && (
        <div style={S.overlay} onClick={() => setModal(null)}>
          <div style={S.modal} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ margin: "0 0 8px", font: "600 18px/1.3 Archivo,sans-serif", color: "#1A1F2B" }}>
              {modal === "take_down" ? `Take down ${p.title}?` : `Pause all of ${p.merchant.name}'s parts?`}
            </h2>
            <p style={{ ...S.lede, fontSize: 13, marginBottom: 12 }}>
              {modal === "take_down"
                ? "It comes off the store for good and the seller can't relist it. Open reports on it close."
                : "Every product on sale is paused and the seller can't put any back until you lift it."}{" "}
              The seller reads your note.
            </p>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={4} style={S.textarea} aria-label="Note to the seller" />
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 14 }}>
              <button type="button" style={S.btn} onClick={() => setModal(null)}>Cancel</button>
              <button
                type="button"
                style={{ ...S.btn, color: "#D81E32", borderColor: "#F7BDC5" }}
                disabled={!note.trim() || takeDownMut.isPending || pauseMut.isPending}
                onClick={() => (modal === "take_down" ? takeDownMut.mutate(note.trim()) : pauseMut.mutate(note.trim()))}
              >
                {modal === "take_down" ? "Take down" : "Pause parts"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PhotoView({ productId, photoId, name }: { productId: string; photoId: string; name: string }): JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    partsPhotoObjectUrl(productId, photoId)
      .then((u) => {
        made = u;
        if (live) setUrl(u);
      })
      .catch(() => {});
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [productId, photoId]);
  const box: CSSProperties = { width: "100%", aspectRatio: "1 / 1", objectFit: "cover", borderRadius: 8, background: "#F1F3F6", display: "block" };
  if (!url) return <div style={{ ...box, display: "flex", alignItems: "center", justifyContent: "center", ...S.help }}>Not loaded</div>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt={name} style={box} />
    </a>
  );
}

function Fact({ label: l, value, link }: { label: string; value: string; link?: string }): JSX.Element {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={S.mono}>{l}</span>
      {link ? (
        <Link to={link} style={{ ...S.factValue, color: "#0F23A8", textDecoration: "none" }}>{value}</Link>
      ) : (
        <span style={{ ...S.factValue, color: "#1A1F2B" }}>{value}</span>
      )}
    </div>
  );
}

const S = {
  backBtn: { height: 34, padding: "0 4px", background: "none", border: "none", font: "600 13px/1 'Instrument Sans',sans-serif", color: "#5A6373", cursor: "pointer", marginBottom: 10 },
  headRow: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 18 },
  h1: { margin: "0 0 4px", font: "600 clamp(23px,3vw,28px)/1.15 Archivo,sans-serif", fontVariationSettings: "'wdth' 106", letterSpacing: "-.02em", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.5 'Instrument Sans',sans-serif", color: "#5A6373" },
  badge: { display: "inline-flex", alignItems: "center", padding: "5px 11px", border: "1px solid", borderRadius: 999, font: "600 11px/1.4 'IBM Plex Mono',monospace", letterSpacing: ".05em", flex: "none" },
  facts: { display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,150px),1fr))", gap: 16, marginBottom: 18 },
  factValue: { font: "600 14px/1.3 'Instrument Sans',sans-serif", overflow: "hidden", textOverflow: "ellipsis" },
  mono: { font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#9AA2B0" },
  warn: { padding: "12px 14px", marginBottom: 16, background: "#FFF3DB", border: "1px solid #F5D9A3", borderRadius: "var(--r)", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#8A5200" },
  panel: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: "var(--r-lg)", overflow: "hidden" },
  panelHead: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "15px 18px", borderBottom: "1px solid #F1F3F6" },
  panelTitle: { font: "600 14px/1.3 'Instrument Sans',sans-serif", color: "#1A1F2B" },
  groupHead: { padding: "12px 18px 6px", font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#9AA2B0" },
  help: { font: "400 12px/1.45 'Instrument Sans',sans-serif", color: "#838C9B", marginTop: 2 },
  hint: { font: "400 12px/1.45 'Instrument Sans',sans-serif", color: "#8A5200" },
  btn: { height: 32, padding: "0 12px", background: "#FFFFFF", color: "#0F23A8", border: "1px solid #E4E7EC", borderRadius: "var(--r-sm)", font: "600 12px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
  empty: { padding: "28px 18px", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#838C9B" },
  overlay: { position: "fixed", inset: 0, background: "rgba(11,15,26,.44)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16, zIndex: 80 },
  modal: { width: "100%", maxWidth: 460, background: "#FFFFFF", borderRadius: "var(--r-lg)", padding: 22, boxShadow: "0 24px 60px -18px rgba(11,15,26,.35)" },
  textarea: { width: "100%", boxSizing: "border-box", padding: 10, border: "1.5px solid #E4E7EC", borderRadius: "var(--r-sm)", font: "400 13px/1.45 'Instrument Sans',sans-serif", color: "#1A1F2B", resize: "vertical" },
} satisfies Record<string, CSSProperties>;
