import { useState } from "react";
import { Button, Sheet, formatKes, useOnline } from "@cral/ui/v2";
import type { ShopOrder } from "../../lib/parts-products-api.js";
import { notReceivedOnly, refundNotes } from "../../lib/parts-orders-view.js";
import "../vehicles/vehicles.css";
import "./parts-orders.css";

/**
 * The store order's sheets on v2 (Phase 7 M7b): confirm a refund and tell
 * CRAL why not. Each stays open while its call runs (close is blocked),
 * shows its error inside, and the confirm is off offline. The refund's
 * picks are fixed here; the page holds its Idempotency-Key. Not from a
 * canvas file: v2 tokens.
 */

function Foot({ pending, onClose, children }: { pending: boolean; onClose: () => void; children: JSX.Element }): JSX.Element {
  return (
    <div className="m-vh-sheet__foot">
      <Button variant="secondary" disabled={pending} onClick={onClose} data-autofocus>
        Back
      </Button>
      {children}
    </div>
  );
}

const Err = ({ error }: { error: string | null }) => <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>;

export function RefundSheet({
  o,
  ids,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  o: ShopOrder;
  /** The picked items, fixed for this sheet. */
  ids: string[];
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  const close = () => {
    if (!pending) onClose();
  };
  // Only parts still in problem show (a re-read may have settled some); the body keeps the attempt's ids.
  const lines = o.items.filter((i) => ids.includes(i.id) && i.status === "problem");
  return (
    <Sheet
      open
      onClose={close}
      title={lines.length > 1 ? `Refund ${lines.length} parts?` : "Refund this part?"}
      description={
        notReceivedOnly(lines)
          ? "The money goes back to the M-Pesa number the customer paid from."
          : "Do this once the parts are back with you. The money goes back to the M-Pesa number the customer paid from."
      }
      footer={
        <Foot pending={pending} onClose={close}>
          <Button loading={pending} disabled={!online} onClick={onConfirm}>
            Refund the customer
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <dl className="m-vh-sheet__pay">
          {lines.map((i) => (
            <div key={i.id}>
              <dt>
                {i.qty} x {i.title}
              </dt>
              <dd>{formatKes(i.line.amount)}</dd>
            </div>
          ))}
        </dl>
        {refundNotes(o, ids).map((n) => (
          <p key={n} className="m-vh-sheet__note">
            {n}
          </p>
        ))}
        <Err error={error} />
        {!online && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
      </div>
    </Sheet>
  );
}

export function DisputeSheet({
  pending,
  error,
  onSend,
  onClose,
}: {
  pending: boolean;
  error: string | null;
  onSend: (note: string) => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  // The API's `DisputeSchema`: 5 to 2,000 characters after trimming.
  const short = note.trim().length < 5;
  const close = () => {
    if (!pending) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Tell CRAL why not"
      description="CRAL support reads this and decides. You'll get a notification."
      footer={
        <Foot pending={pending} onClose={close}>
          <Button
            loading={pending}
            disabled={!online}
            onClick={() => {
              setTried(true);
              if (!short) onSend(note.trim());
            }}
          >
            Send to CRAL
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <label className="m-vh-sheet__text m-po-dispute">
          Why the part is right, or what happened
          <textarea value={note} maxLength={2000} rows={4} onChange={(e) => setNote(e.target.value)} aria-invalid={tried && short ? true : undefined} />
        </label>
        {tried && short && <p className="m-vh__error">Say why you disagree, in a few words.</p>}
        <Err error={error} />
        {!online && <p className="m-vh__muted">You're offline. You can send this when you're back.</p>}
      </div>
    </Sheet>
  );
}
