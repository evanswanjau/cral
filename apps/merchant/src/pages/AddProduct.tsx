import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { BackButton, PrimaryButton } from "../components/onboarding/primitives.js";
import { P } from "../components/portal/styles.js";
import { useToast } from "../components/portal/Toast.js";
import { ProductFields, emptyProduct, productFormErrors, toInput, type ProductFormValue } from "../components/parts/ProductFields.js";
import { createProduct } from "../lib/parts-products-api.js";
import { useOutletList } from "../lib/outlets-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * Add a product (Phase 5 PT4). Saves a draft; photos and "Put on sale"
 * happen on the product screen next. Not from a canvas; built from
 * tokens.ts and the portal's form primitives (AddSaleListing).
 */
export function AddProduct(): JSX.Element {
  usePageTitle("Add a product");
  const navigate = useNavigate();
  const flash = useToast();
  const { data: outletData } = useOutletList();
  const shops = (outletData?.data ?? []).filter((o) => o.kind === "parts");
  const [value, setValue] = useState<ProductFormValue | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pre-pick the shop once the list is in, when there's only one.
  const form = value ?? (outletData ? emptyProduct(shops.length === 1 ? shops[0]!.id : "") : null);
  const invalid = form ? Object.keys(productFormErrors(form, true)).length > 0 : true;

  async function save() {
    if (!form) return;
    if (invalid) {
      setShowErrors(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const created = await createProduct(toInput(form, true));
      flash("Saved. Add a photo, then put it on sale.", "#6FC8F0");
      navigate(`/products/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save this product. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <BackButton onClick={() => navigate("/products")}>← Products</BackButton>
      <h1 style={P.h1}>Add a product</h1>
      <p style={{ ...P.lede, marginBottom: 20 }}>
        The part as customers will see it. After you save, add at least one photo and put it on sale.
      </p>

      {error && (
        <div style={{ marginBottom: 16, padding: "12px 14px", background: "#FDE7EA", border: "1px solid #F7BDC5", borderRadius: 8, color: "#A50E22", font: "600 13px/1.4 'Instrument Sans',sans-serif" }}>
          {error}
        </div>
      )}

      {!form ? (
        <div style={{ color: "#838C9B" }}>Loading…</div>
      ) : shops.length === 0 ? (
        <div style={{ ...P.card, padding: 20, maxWidth: 820 }}>
          <p style={{ ...P.lede, margin: 0 }}>
            Products ship from your parts shop. Add it under Premises first; CRAL visits it before you can sell.
          </p>
          <button type="button" style={{ ...P.addButton, marginTop: 14 }} onClick={() => navigate("/premises/new?kind=parts")}>
            Add your shop
          </button>
        </div>
      ) : (
        <>
          <div style={{ ...P.card, padding: 20, maxWidth: 820 }}>
            <ProductFields value={form} onChange={setValue} showErrors={showErrors} outlets={shops} isNew />
          </div>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginTop: 16, maxWidth: 820 }}>
            <BackButton onClick={() => navigate("/products")}>Cancel</BackButton>
            <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
              {showErrors && invalid && (
                <span style={{ font: "600 13px/1 'Instrument Sans',sans-serif", color: "#D81E32" }}>Check the highlighted fields.</span>
              )}
              <PrimaryButton onClick={() => void save()} disabled={saving}>
                {saving ? "Saving…" : "Save product"}
              </PrimaryButton>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
