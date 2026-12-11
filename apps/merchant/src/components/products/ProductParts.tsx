import { Button, StatusBadge } from "@cral/ui/v2";
import { CONDITION_LABELS, PARTS_TRUST_THRESHOLD, type Product } from "../../lib/parts-products-api.js";
import { fitsWords, priceWords, productActions, productSendBlockers, productStatus } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

/**
 * The product page's parts on v2 (Phase 7 M7a), props only: the mast with
 * its actions, CRAL's notes and the part's facts. Same gates as the API
 * (`lib/product-view.ts`). Not from a canvas file: v2 tokens.
 */

export function ProductMast({
  p,
  online,
  sending,
  pausing,
  error,
  onSend,
  onEdit,
  onStock,
  onPause,
  onDelete,
}: {
  p: Product;
  /** Offline: nothing that moves the product can be sent. */
  online: boolean;
  sending: boolean;
  pausing: boolean;
  /** The last failed move, in the API's words. */
  error: string | null;
  onSend: () => void;
  onEdit: () => void;
  onStock: () => void;
  onPause: () => void;
  onDelete: () => void;
}): JSX.Element {
  const s = productStatus(p.status);
  const a = productActions(p);
  const blockers = productSendBlockers(p);
  const busy = sending || pausing;
  return (
    <header className="m-vh-mast">
      <div className="m-vh-mast__top">
        <StatusBadge tone={s.tone} label={s.label} />
        <span className="m-vh-mast__ref">{p.units_sold} sold</span>
      </div>
      <h1 className="cr-title m-vh__h">{p.title}</h1>
      <p className="m-vh__muted">{priceWords(p)}, after CRAL's service fee.</p>
      <div className="m-vh-mast__acts">
        {a.send && (
          <Button loading={sending} disabled={blockers.length > 0 || !online || busy} onClick={onSend}>
            {a.send}
          </Button>
        )}
        {a.edit && (
          <Button variant="secondary" size="sm" onClick={onEdit}>
            Edit details
          </Button>
        )}
        {a.stock && (
          <Button variant="secondary" size="sm" onClick={onStock}>
            Change stock
          </Button>
        )}
        {(a.pause || a.resume) && (
          <Button variant="secondary" size="sm" loading={pausing} disabled={!online || busy} onClick={onPause}>
            {a.pause ? "Pause" : "Put back on sale"}
          </Button>
        )}
        {a.remove && (
          <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={onDelete}>
            Delete draft
          </Button>
        )}
      </div>
      <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
      {blockers.length > 0 && (
        <ul className="m-vh__muted" aria-label="Before you can send">
          {blockers.map((b) => (
            <li key={b}>{b}</li>
          ))}
        </ul>
      )}
      {a.send && blockers.length === 0 && (
        // `submitProduct`'s own notice: a new seller's products go to CRAL first.
        <p className="m-vh__muted">CRAL checks a new seller's first {PARTS_TRUST_THRESHOLD} products before they go on sale.</p>
      )}
      {p.status === "paused" && !p.paused_by_cral && <p className="m-vh__muted">Paused. Customers can't see it.</p>}
    </header>
  );
}

/** CRAL paused the seller's parts (PT5), and the reviewer's note while it still says something. */
export function ProductNotes({ p }: { p: Product }): JSX.Element | null {
  const note = p.reviewer_note && ["action", "rejected", "removed"].includes(p.status) ? p.reviewer_note : null;
  if (!p.paused_by_cral && !note) return null;
  return (
    <>
      {p.paused_by_cral && (
        <section className="m-vh-note" aria-label="Paused by CRAL">
          <span className="m-vh-card__label">Paused by CRAL</span>
          {/* The pause notice's body is CRAL's note to the seller. */}
          <p>CRAL has paused your parts listings. Your notifications say why. Only CRAL can put them back on sale.</p>
        </section>
      )}
      {note && (
        <section className="m-vh-note" aria-label="Note from CRAL">
          <span className="m-vh-card__label">Note from CRAL</span>
          <p>{note}</p>
        </section>
      )}
    </>
  );
}

export function ProductFacts({ p }: { p: Product }): JSX.Element {
  const facts: [string, string][] = [
    ["Category", p.category ? [p.category.parent_name, p.category.name].filter(Boolean).join(" - ") : "Not set"],
    ["Condition", CONDITION_LABELS[p.condition]],
    ["Brand", p.brand ?? "Not given"],
    ["Your SKU", p.sku ?? "Not given"],
    ["OEM part numbers", p.oem_numbers.length ? p.oem_numbers.join(", ") : "Not given"],
    ["Ships from", p.outlet ? `${p.outlet.name}, ${p.outlet.county}` : "Not set"],
  ];
  return (
    <section className="m-vh-card">
      <h2 className="m-vh-card__title">The part</h2>
      <dl className="m-vh-spec">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <dl className="m-vh-spec m-vh-spec--rows">
        <div>
          <dt>Fits</dt>
          <dd>{fitsWords(p)}</dd>
        </div>
      </dl>
      <p className="m-vh-card__strip">{p.description}</p>
    </section>
  );
}
