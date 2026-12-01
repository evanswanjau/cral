import { useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { P } from "../components/portal/styles.js";
import { O } from "../components/onboarding/styles.js";
import { PRODUCT_STATUS } from "../components/portal/status.js";
import { Modal } from "../components/portal/Modal.js";
import { useToast } from "../components/portal/Toast.js";
import { FormField, TextInput } from "../components/onboarding/primitives.js";
import { ProductFields, fromProduct, productFormErrors, toInput, type ProductFormValue } from "../components/parts/ProductFields.js";
import { ProductPhotos } from "../components/parts/ProductPhotos.js";
import {
  CONDITION_LABELS,
  fmtKes,
  useAdjustStock,
  useDeleteProduct,
  useMovements,
  usePartCategories,
  useProduct,
  useProductAction,
  useUpdateProduct,
  type Movement,
} from "../lib/parts-products-api.js";
import { useOutletList } from "../lib/outlets-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * One product (Phase 5 PT4, docs/decisions/parts.md, "The merchant's
 * products dashboard"): the listing, its stock with a history and an
 * adjust form, units sold, photos, and the actions its status allows.
 * Not from a canvas; built from tokens.ts and the portal's detail idiom
 * (SaleDetail).
 */

type Confirm = null | "edit" | "delete" | "stock";

const EDITABLE = ["draft", "action", "rejected", "live", "paused"];
const SUBMITTABLE = ["draft", "action", "rejected"];

const MOVE_WORDS: Record<Movement["kind"], string> = {
  adjust: "Stock changed",
  reserve: "Held for a customer paying",
  release: "Hold released",
  sale: "Sold",
  return: "Returned",
};

export function ProductDetail(): JSX.Element {
  const { productId } = useParams();
  const navigate = useNavigate();
  const flash = useToast();
  const { data: p, isPending, error } = useProduct(productId);
  const { data: moves } = useMovements(productId);
  const { data: cats } = usePartCategories();
  const { data: outletData } = useOutletList();
  usePageTitle(p ? p.title : "Product");

  const id = productId ?? "";
  const update = useUpdateProduct(id);
  const submit = useProductAction(id, "submit");
  const pause = useProductAction(id, "pause");
  const resume = useProductAction(id, "resume");
  const remove = useDeleteProduct(id);
  const adjust = useAdjustStock(id);

  const [modal, setModal] = useState<Confirm>(null);
  const [form, setForm] = useState<ProductFormValue | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [change, setChange] = useState("");
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [reason, setReason] = useState("");

  if (isPending) return <div style={{ color: "#838C9B" }}>Loading…</div>;
  if (error || !p) {
    return (
      <div>
        <button type="button" style={P.backLink} onClick={() => navigate("/products")}>← Products</button>
        <p style={P.lede}>That product isn't on your account.</p>
      </div>
    );
  }

  const meta = PRODUCT_STATUS[p.status];
  const editable = EDITABLE.includes(p.status);
  const shops = (outletData?.data ?? []).filter((o) => o.kind === "parts");
  const fail = (err: unknown) => flash(err instanceof Error ? err.message : "Something went wrong. Try again.", "#FF8A8A");

  function openEdit() {
    const top = cats?.data.find((c) => c.children.some((ch) => ch.id === p!.category?.id));
    setForm(fromProduct(p!, top?.id ?? ""));
    setShowErrors(false);
    setModal("edit");
  }

  function saveEdit() {
    if (!form) return;
    if (Object.keys(productFormErrors(form, false)).length > 0) {
      setShowErrors(true);
      return;
    }
    update.mutate(toInput(form, false), {
      onSuccess: (next) => {
        setModal(null);
        flash(next.status === "pending" && p!.status !== "pending" ? "Saved. CRAL checks the change before it's back on sale." : "Product saved.", "#57D69E");
      },
      onError: fail,
    });
  }

  function saveStock() {
    const n = Number(change.replace(/[^\d]/g, ""));
    if (!n || reason.trim().length < 2) return;
    adjust.mutate(
      { change: direction === "add" ? n : -n, reason: reason.trim() },
      {
        onSuccess: () => {
          setModal(null);
          setChange("");
          setReason("");
          flash("Stock updated.", "#57D69E");
        },
        onError: fail,
      },
    );
  }

  const facts: [string, string][] = [
    ["Category", p.category ? [p.category.parent_name, p.category.name].filter(Boolean).join(" › ") : "Not set"],
    ["Condition", CONDITION_LABELS[p.condition]],
    ["Brand", p.brand ?? "Not given"],
    ["Your SKU", p.sku ?? "Not given"],
    ["OEM part numbers", p.oem_numbers.length ? p.oem_numbers.join(", ") : "Not given"],
    ["Ships from", p.outlet ? `${p.outlet.name}, ${p.outlet.county}` : "Not set"],
  ];

  return (
    <div>
      <button type="button" style={P.backLink} onClick={() => navigate("/products")}>← Products</button>

      <div style={P.mastCard}>
        <div style={P.mastTop}>
          <div>
            <div style={P.mastTagRow}>
              <span style={{ ...P.mastStatus, background: meta.tint, border: `1px solid ${meta.border}`, color: meta.text }}>
                <span style={{ ...P.mastStatusDot, background: meta.core }} />
                {meta.label}
              </span>
            </div>
            <h1 style={P.mastH1}>{p.title}</h1>
            <div style={P.mastSub}>
              {fmtKes(p.price)} each · you keep {fmtKes(p.take_home)}
            </div>
          </div>
          <div style={{ textAlign: "right" }}>
            <div style={P.mastRefLabel}>SOLD</div>
            <div style={P.mastRef}>{p.units_sold}</div>
          </div>
        </div>
        <div style={P.mastActions}>
          {SUBMITTABLE.includes(p.status) && (
            <button
              type="button"
              style={{ ...P.actionBtn, minHeight: 44, background: "#0F23A8", color: "#FFFFFF", borderColor: "#0F23A8" }}
              disabled={submit.isPending}
              onClick={() =>
                submit.mutate(undefined, {
                  onSuccess: (next) =>
                    flash(next.status === "live" ? "On sale now." : "Sent. CRAL checks it before it goes on sale.", "#57D69E"),
                  onError: fail,
                })
              }
            >
              {submit.isPending ? "Sending…" : p.status === "draft" ? "Put on sale" : "Send again"}
            </button>
          )}
          {editable && (
            <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={openEdit}>
              Edit details
            </button>
          )}
          {p.status !== "removed" && (
            <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={() => setModal("stock")}>
              Change stock
            </button>
          )}
          {p.status === "live" && (
            <button
              type="button"
              style={{ ...P.actionBtn, minHeight: 44 }}
              disabled={pause.isPending}
              onClick={() => pause.mutate(undefined, { onSuccess: () => flash("Paused. Customers can't see it.", "#8C97A8"), onError: fail })}
            >
              Pause
            </button>
          )}
          {p.status === "paused" && !p.paused_by_cral && (
            <button
              type="button"
              style={{ ...P.actionBtn, minHeight: 44 }}
              disabled={resume.isPending}
              onClick={() => resume.mutate(undefined, { onSuccess: () => flash("On sale again.", "#57D69E"), onError: fail })}
            >
              Put back on sale
            </button>
          )}
          {p.status === "draft" && (
            <button type="button" style={{ ...P.deleteBtn, minHeight: 44 }} onClick={() => setModal("delete")}>
              Delete draft
            </button>
          )}
        </div>
      </div>

      {p.paused_by_cral && (
        <div style={{ ...P.noteCard, marginTop: 16 }}>
          <div style={{ ...P.noteBar, background: "#D81E32" }} />
          <div style={P.noteBody}>
            <div style={P.noteKickerRow}>
              <span style={{ ...P.noteRule, background: "#D81E32" }} />
              <span style={P.noteKicker}>PAUSED BY CRAL</span>
            </div>
            <p style={P.noteText}>CRAL has paused your parts listings. Your notifications say why; contact CRAL support to sort it out.</p>
          </div>
        </div>
      )}

      {p.reviewer_note && ["action", "rejected", "removed"].includes(p.status) && (
        <div style={{ ...P.noteCard, marginTop: 16 }}>
          <div style={{ ...P.noteBar, background: meta.core }} />
          <div style={P.noteBody}>
            <div style={P.noteKickerRow}>
              <span style={{ ...P.noteRule, background: "#D81E32" }} />
              <span style={P.noteKicker}>NOTE FROM CRAL</span>
            </div>
            <p style={P.noteText}>{p.reviewer_note}</p>
          </div>
        </div>
      )}

      <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
        <div style={P.cardHead}>
          <span style={P.cardTitle}>Stock</span>
          <span
            style={{
              ...P.cardHeadTag,
              color: p.stock.state === "out" ? "#A50E22" : p.stock.state === "low" ? "#8A5200" : "#5A6373",
            }}
          >
            {p.stock.state === "out" ? "OUT OF STOCK" : p.stock.state === "low" ? "LOW" : "IN STOCK"}
          </span>
        </div>
        <dl style={{ margin: 0, padding: 18, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(160px,1fr))", gap: "12px 20px" }}>
          {(
            [
              ["ON HAND", String(p.stock.on_hand)],
              ["HELD FOR CUSTOMERS PAYING", String(p.stock.reserved)],
              ["AVAILABLE TO SELL", String(p.stock.available)],
              ["FLAG AT OR BELOW", String(p.stock.low_stock_threshold)],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt style={O.panelGroupLabel}>{k}</dt>
              <dd style={{ margin: "4px 0 0", font: "600 18px/1.3 'IBM Plex Mono',monospace", color: "#0B0F1A" }}>{v}</dd>
            </div>
          ))}
        </dl>
        {moves && moves.data.length > 0 && (
          <div style={{ borderTop: "1px solid #E4E7EC" }}>
            {moves.data.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "10px 18px", borderBottom: "1px solid #F1F3F6", flexWrap: "wrap" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ font: "600 13px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
                    {MOVE_WORDS[m.kind]}
                    {m.reason ? `: ${m.reason}` : ""}
                  </div>
                  <div style={{ font: "400 12px/1.4 'IBM Plex Mono',monospace", color: "#838C9B" }}>
                    {new Date(m.created_at).toLocaleString("en-KE", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })} · by{" "}
                    {m.by === "you" ? "you" : m.by === "cral" ? "CRAL" : "the system"}
                  </div>
                </div>
                <div style={{ font: "600 13px/1.4 'IBM Plex Mono',monospace", color: m.on_hand_change < 0 ? "#A50E22" : "#076945" }}>
                  {m.on_hand_change !== 0
                    ? `${m.on_hand_change > 0 ? "+" : ""}${m.on_hand_change} → ${m.on_hand_after}`
                    : `${m.reserved_change > 0 ? "+" : ""}${m.reserved_change} held`}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div style={{ ...P.card, marginTop: 16, maxWidth: 820 }}>
        <div style={P.cardHead}>
          <span style={P.cardTitle}>The part</span>
        </div>
        <dl style={{ margin: 0, padding: 18, display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(220px,1fr))", gap: "12px 20px" }}>
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt style={O.panelGroupLabel}>{k.toUpperCase()}</dt>
              <dd style={{ margin: "4px 0 0", font: "400 14px/1.4 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>{v}</dd>
            </div>
          ))}
          <div style={{ gridColumn: "1 / -1" }}>
            <dt style={O.panelGroupLabel}>FITS</dt>
            <dd style={{ margin: "4px 0 0", font: "400 14px/1.5 'Instrument Sans',sans-serif", color: "#0B0F1A" }}>
              {p.universal_fit
                ? "Any car"
                : p.fitments.length
                  ? p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`).join("; ")
                  : "No cars added yet"}
            </dd>
          </div>
        </dl>
        <div style={P.cardFoot}>{p.description}</div>
      </div>

      <ProductPhotos p={p} editable={editable} flash={flash} />

      {modal === "edit" && form && (
        <Modal
          title="Product details"
          {...(p.status === "live" || p.status === "paused"
            ? { sub: "Price, stock and words change at once. While CRAL is still checking your first products, a new category, condition or fit goes back to CRAL first." }
            : {})}
          width={760}
          onClose={() => setModal(null)}
          onConfirm={saveEdit}
          ctaLabel={update.isPending ? "Saving…" : "Save"}
          ctaDisabled={update.isPending}
        >
          <ProductFields value={form} onChange={setForm} showErrors={showErrors} outlets={shops} isNew={false} />
          {showErrors && <div style={{ ...O.fieldError, marginTop: 10 }}>Check the highlighted fields.</div>}
        </Modal>
      )}

      {modal === "stock" && (
        <Modal
          title="Change stock"
          sub={`${p.stock.on_hand} on hand now${p.stock.reserved ? `, ${p.stock.reserved} held for customers paying` : ""}.`}
          onClose={() => setModal(null)}
          onConfirm={saveStock}
          ctaLabel={adjust.isPending ? "Saving…" : "Save"}
          ctaDisabled={adjust.isPending || !Number(change.replace(/[^\d]/g, "")) || reason.trim().length < 2}
        >
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", gap: 8 }}>
              {(["add", "remove"] as const).map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirection(d)}
                  style={{
                    ...P.filterPill,
                    background: direction === d ? "#0F23A8" : "#FFFFFF",
                    color: direction === d ? "#FFFFFF" : "#333B4A",
                    borderColor: direction === d ? "#0F23A8" : "#E4E7EC",
                  }}
                >
                  {d === "add" ? "Add stock" : "Take away"}
                </button>
              ))}
            </div>
            <FormField label="How many" required>
              <TextInput value={change} onChange={(e) => setChange(e.target.value)} inputMode="numeric" placeholder="5" />
            </FormField>
            <FormField label="Why" required helper="Shown in this product's stock history.">
              <TextInput
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={direction === "add" ? "Delivery from supplier" : "Damaged in the store"}
                maxLength={200}
              />
            </FormField>
          </div>
        </Modal>
      )}

      {modal === "delete" && (
        <Modal
          title="Delete this draft?"
          sub="Its photos are deleted too."
          onClose={() => setModal(null)}
          onConfirm={() =>
            remove.mutate(undefined, {
              onSuccess: () => {
                flash("Draft deleted.", "#8C97A8");
                navigate("/products");
              },
              onError: (err) => {
                setModal(null);
                fail(err);
              },
            })
          }
          ctaLabel={remove.isPending ? "Deleting…" : "Delete draft"}
          ctaBg="#D81E32"
          ctaDisabled={remove.isPending}
        >
          <p style={{ ...P.lede, margin: 0 }}>This can't be undone.</p>
        </Modal>
      )}
    </div>
  );
}
