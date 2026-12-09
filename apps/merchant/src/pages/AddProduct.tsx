import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { Button, EmptyState, ErrorState, Icon, OfflineState, Skeleton, useOnline } from "@cral/ui/v2";
import { useToast } from "../components/portal/Toast.js";
import { ProductFields } from "../components/parts/ProductFields.js";
import { ApiClientError } from "../lib/api.js";
import { useOutletList } from "../lib/outlets-api.js";
import { createProduct } from "../lib/parts-products-api.js";
import { emptyProduct, productFormErrors, toCreateInput, type ProductFormValue } from "../lib/product-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import "../components/vehicles/vehicles.css";

function ButtonLink({ to, children }: { to: string; children: string }): JSX.Element {
  return (
    <Link to={to} className="cr-btn cr-btn--primary cr-btn--md">
      <span className="cr-btn__face">
        <span className="cr-btn__label">{children}</span>
      </span>
    </Link>
  );
}

/**
 * Add a product (Phase 5 PT4). Saves a draft; photos and "Send" happen on
 * the product page next. The frame is on v2 (Phase 7 M7a); the fields stay
 * the shared `ProductFields` (v1 look) until the Onboarding PR, with their
 * rules in `lib/product-view.ts` (a price keeps its cents). Not from a
 * canvas file.
 */
export function AddProduct(): JSX.Element {
  usePageTitle("Add a product");
  const navigate = useNavigate();
  const flash = useToast();
  const online = useOnline();
  const qc = useQueryClient();
  const outlets = useOutletList();
  const shops = (outlets.data?.data ?? []).filter((o) => o.kind === "parts");
  const [value, setValue] = useState<ProductFormValue | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Pre-pick the shop once the list is in, when there's only one.
  const form = value ?? (outlets.data ? emptyProduct(shops.length === 1 ? shops[0]!.id : "") : null);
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
      const created = await createProduct(toCreateInput(form));
      // The nav, Today and the list read the products: refresh them.
      void qc.invalidateQueries({ queryKey: ["parts-products"] });
      void qc.invalidateQueries({ queryKey: ["parts-overview"] });
      flash("Saved. Add a photo, then send it.", "#6FC8F0");
      navigate(`/products/${created.id}`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Couldn't save this product. Try again.");
    } finally {
      setSaving(false);
    }
  }

  let body: JSX.Element;
  if (!form) {
    body = !online ? (
      <OfflineState onRetry={() => void outlets.refetch()} />
    ) : outlets.isError ? (
      <ErrorState onRetry={() => void outlets.refetch()} />
    ) : (
      <>
        <Skeleton h={48} r={8} />
        <Skeleton h={48} r={8} />
        <Skeleton h={160} r={12} />
      </>
    );
  } else if (shops.length === 0) {
    body = (
      <EmptyState title="Add your shop first" action={<ButtonLink to="/premises/new?kind=parts">Add your shop</ButtonLink>}>
        Products ship from your parts shop. Add it under Premises; someone from CRAL visits it before you can sell.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <section className="m-vh-card">
          <ProductFields value={form} onChange={setValue} showErrors={showErrors} outlets={shops} isNew />
        </section>
        <div className="m-vh__foot">
          <Link to="/products" className="cr-btn cr-btn--ghost cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">Cancel</span>
            </span>
          </Link>
          <Button loading={saving} disabled={!online} onClick={() => void save()}>
            Save product
          </Button>
        </div>
        {showErrors && invalid && (
          <p className="m-vh__error" role="status">
            Check the highlighted fields.
          </p>
        )}
        {!online && <p className="m-vh__muted">You're offline. You can save when you're back.</p>}
      </>
    );
  }

  return (
    <div className="m-vh">
      <Link to="/products" className="m-vh__back">
        <Icon name="chevron-left" size={18} /> All products
      </Link>
      <header>
        <h1 className="cr-title m-vh__h">Add a product</h1>
        <p className="m-vh__muted">The part as customers will see it. After you save, add at least one photo and send it.</p>
      </header>
      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
      {body}
    </div>
  );
}
