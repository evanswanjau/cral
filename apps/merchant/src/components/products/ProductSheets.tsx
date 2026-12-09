import { useState } from "react";
import { Button, Chip, Field, Sheet, Skeleton, useOnline } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { ProductFields } from "../parts/ProductFields.js";
import { ApiClientError } from "../../lib/api.js";
import { useOutletList } from "../../lib/outlets-api.js";
import { useAdjustStock, useDeleteProduct, usePartCategories, useUpdateProduct, type PartCategory, type Product } from "../../lib/parts-products-api.js";
import { backToCralWarning, digits, fromProduct, productEditBody, productFormErrors, savedWords, stockChange, type ProductFormValue } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

/**
 * The product page's sheets on v2 (Phase 7 M7a): edit, change stock and
 * delete a draft. Each stays open while its call runs, shows its error
 * inside, and re-reads the product after a failure (a lost response may
 * have landed). Offline, the confirm is off. Not from a canvas file: v2
 * tokens.
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function Foot({ pending, onClose, children }: { pending: boolean; onClose: () => void; children: JSX.Element }): JSX.Element {
  return (
    <div className="m-vh-sheet__foot">
      <Button variant="secondary" disabled={pending} onClick={onClose}>
        Back
      </Button>
      {children}
    </div>
  );
}

const Err = ({ error }: { error: string | null }) => <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>;

function EditForm({ p, cats, onClose, onRefresh }: { p: Product; cats: PartCategory[]; onClose: () => void; onRefresh: () => void }): JSX.Element {
  const flash = useToast();
  const online = useOnline();
  const update = useUpdateProduct(p.id);
  const outlets = useOutletList();
  const shops = (outlets.data?.data ?? []).filter((o) => o.kind === "parts");
  const [form, setForm] = useState<ProductFormValue>(() => {
    const top = cats.find((c) => c.children.some((ch) => ch.id === p.category?.id));
    return fromProduct(p, top?.id ?? "");
  });
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = Object.keys(productFormErrors(form, false)).length > 0;
  const body = productEditBody(form, p);
  const warn = backToCralWarning(body, p.status);
  const close = () => {
    if (!update.isPending) onClose();
  };

  function save() {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    // Only what changed goes up: a resent fitment list alone would send a live product back to CRAL.
    if (Object.keys(body).length === 0) {
      onClose();
      flash("Nothing changed.", "#8C97A8");
      return;
    }
    setError(null);
    update.mutate(body, {
      onSuccess: (next) => {
        onClose();
        flash(savedWords(p.status, next), "#57D69E");
      },
      onError: (err) => {
        setError(errText(err, "Couldn't save. Try again."));
        onRefresh();
      },
    });
  }

  return (
    <Sheet
      open
      onClose={close}
      title="Product details"
      description={p.status === "live" ? "A new price and new words show at once." : "Saves at once."}
      footer={
        <Foot pending={update.isPending} onClose={close}>
          <Button loading={update.isPending} disabled={!online} onClick={save}>
            Save
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        {showErrors && invalid && <p className="m-vh__error">Check the highlighted fields.</p>}
        {/* The shared product fields (v1 look) until the Onboarding PR moves the form primitives. */}
        <ProductFields value={form} onChange={setForm} showErrors={showErrors} outlets={shops} isNew={false} />
        {warn && (
          // `updateProduct`: only a seller still under CRAL's checks goes back; the app can't tell which.
          <p className="m-vh-sheet__note m-vh-sheet__note--warn" role="status">
            You changed the category, condition or the cars it fits. While CRAL is still checking your first products, that goes back to CRAL first, and it's off sale until checked.
          </p>
        )}
        {!online && <p className="m-vh__muted">You're offline. You can save when you're back.</p>}
      </div>
    </Sheet>
  );
}

export function EditProductSheet({ p, onClose, onRefresh }: { p: Product; onClose: () => void; onRefresh: () => void }): JSX.Element {
  const cats = usePartCategories();
  if (cats.data) return <EditForm p={p} cats={cats.data.data} onClose={onClose} onRefresh={onRefresh} />;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Product details"
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" onClick={onClose}>
            Back
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        {cats.isError ? (
          <div className="m-vh__foot">
            <p className="m-vh__muted">Couldn't load CRAL's categories.</p>
            <Button variant="secondary" size="sm" onClick={() => void cats.refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <>
            <Skeleton h={48} r={8} />
            <Skeleton h={48} r={8} />
            <Skeleton h={120} r={8} />
          </>
        )}
      </div>
    </Sheet>
  );
}

export function StockSheet({ p, onClose, onRefresh }: { p: Product; onClose: () => void; onRefresh: () => void }): JSX.Element {
  const flash = useToast();
  const online = useOnline();
  const adjust = useAdjustStock(p.id);
  const [direction, setDirection] = useState<"add" | "remove">("add");
  const [count, setCount] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const input = stockChange(count, direction, reason);
  const close = () => {
    if (!adjust.isPending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Change stock"
      description={`${p.stock.on_hand} on hand now${p.stock.reserved ? `, ${p.stock.reserved} held for customers paying` : ""}.`}
      footer={
        <Foot pending={adjust.isPending} onClose={close}>
          <Button
            loading={adjust.isPending}
            disabled={!online || !input}
            onClick={() => {
              if (!input) return;
              setError(null);
              adjust.mutate(input, {
                onSuccess: () => {
                  onClose();
                  flash("Stock updated.", "#57D69E");
                },
                onError: (err) => {
                  setError(errText(err, "Couldn't change the stock. Try again."));
                  onRefresh();
                },
              });
            }}
          >
            Save
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        <div className="m-pd-dir" role="group" aria-label="Add or take away">
          <Chip selected={direction === "add"} onClick={() => setDirection("add")} data-autofocus>
            Add stock
          </Chip>
          <Chip selected={direction === "remove"} onClick={() => setDirection("remove")}>
            Take away
          </Chip>
        </div>
        <Field label="How many" inputMode="numeric" value={count} onChange={(e) => setCount(digits(e.target.value))} placeholder="5" />
        <Field
          label="Why"
          hint="Shown in this product's stock history."
          value={reason}
          maxLength={200}
          onChange={(e) => setReason(e.target.value)}
          placeholder={direction === "add" ? "Delivery from supplier" : "Damaged in the store"}
        />
        {!online && <p className="m-vh__muted">You're offline. You can save when you're back.</p>}
      </div>
    </Sheet>
  );
}

export function DeleteProductSheet({ p, onClose, onDeleted, onRefresh }: { p: Product; onClose: () => void; onDeleted: () => void; onRefresh: () => void }): JSX.Element {
  const flash = useToast();
  const online = useOnline();
  const remove = useDeleteProduct(p.id);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    if (!remove.isPending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Delete this draft?"
      description="Its photos are deleted too."
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={remove.isPending} onClick={close} data-autofocus>
            Back
          </Button>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={!online}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  flash("Draft deleted.", "#8C97A8");
                  onDeleted();
                },
                onError: (err) => {
                  setError(errText(err, "Couldn't delete it. Try again."));
                  onRefresh();
                },
              })
            }
          >
            Delete draft
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        <p className="m-vh-sheet__note m-vh-sheet__note--warn">This can't be undone.</p>
      </div>
    </Sheet>
  );
}
