import { useState } from "react";
import { Button, Sheet, Skeleton, formatKes } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { SOMEONE_ELSE, SoldPicker } from "./SoldPicker.js";
import { SaleFields, fromListing, saleFormErrors, toInput, type SaleFormValue } from "../sale/SaleFields.js";
import { ApiClientError } from "../../lib/api.js";
import { saleEditBody } from "../../lib/sale-view.js";
import { FULLY_EDITABLE, OPEN_EDITABLE, feeForAsking, useDeleteSaleListing, useSaleFees, useSaleViewings, useSetSaleStatus, useUpdateSaleListing, type SaleListing } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * The sale listing's sheets on v2 (Phase 7 M5a): edit, mark sold,
 * withdraw, delete a draft. Same calls and rules as before. Not from a
 * canvas file: v2 tokens.
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);

function Foot({ onClose, children }: { onClose: () => void; children: JSX.Element }): JSX.Element {
  return (
    <div className="m-vh-sheet__foot">
      <Button variant="secondary" onClick={onClose}>
        Back
      </Button>
      {children}
    </div>
  );
}

function Err({ error }: { error: string | null }): JSX.Element {
  return <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>;
}

export function EditSaleSheet({ l, onClose }: { l: SaleListing; onClose: () => void }): JSX.Element {
  const flash = useToast();
  const update = useUpdateSaleListing(l.id);
  const full = FULLY_EDITABLE.includes(l.status);
  const [form, setForm] = useState<SaleFormValue>(() => fromListing(l));
  const [showErrors, setShowErrors] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const invalid = Object.keys(saleFormErrors(form)).length > 0;

  function save() {
    if (invalid) {
      setShowErrors(true);
      return;
    }
    setError(null);
    // Live or paused: only what CRAL didn't check goes up.
    update.mutate(saleEditBody(toInput(form), l.status), {
      onSuccess: () => {
        onClose();
        flash("Listing saved.", "#57D69E");
      },
      onError: (err) => setError(errText(err, "Couldn't save. Try again.")),
    });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={full ? "Listing details" : "Price and description"}
      description={full ? undefined : "CRAL checked the rest against the logbook, so it stays as approved."}
      footer={
        <Foot onClose={onClose}>
          <Button loading={update.isPending} onClick={save}>
            Save
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        {showErrors && invalid && <p className="m-vh__error">Check the highlighted fields.</p>}
        {/* The shared sale fields (v2 since M10a); a live edit still sends only `saleEditBody`. */}
        <SaleFields value={form} onChange={setForm} showErrors={showErrors} checkedLocked={!full} />
      </div>
    </Sheet>
  );
}

type Move = "sold" | "withdrawn";

export function MoveSheet({ l, to, onClose }: { l: SaleListing; to: Move; onClose: () => void }): JSX.Element {
  const flash = useToast();
  const setStatus = useSetSaleStatus(l.id);
  const [soldTo, setSoldTo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const sold = to === "sold";
  // The picker lists the buyers who viewed it; wait for them so "Someone else" isn't picked by default.
  const viewers = useSaleViewings(l.id);
  const fees = useSaleFees();
  const fee = sold ? feeForAsking(fees.data?.fee_bands, l.asking_price.amount) : null;
  const open = OPEN_EDITABLE.includes(l.status);

  function go() {
    setError(null);
    const body = sold ? { to: "sold" as const, buyer_viewing_id: soldTo === SOMEONE_ELSE ? null : soldTo } : ("withdrawn" as const);
    setStatus.mutate(body, {
      onSuccess: () => {
        onClose();
        flash(sold ? "Marked sold. Congratulations." : "Listing withdrawn.", "#8C97A8");
      },
      onError: (err) => setError(errText(err, "Something went wrong. Try again.")),
    });
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={sold ? "Mark this car sold?" : "Withdraw this listing?"}
      description={sold ? "It comes off CRAL for good. This can't be undone." : "It comes off CRAL for good. To sell the car later, list it again."}
      footer={
        <Foot onClose={onClose}>
          <Button variant={sold ? "primary" : "danger"} loading={setStatus.isPending} disabled={sold && (!soldTo || viewers.isPending || viewers.isError)} onClick={go}>
            {sold ? "Mark sold" : "Withdraw"}
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        {sold ? (
          <>
            <p className="m-vh-sheet__note">
              Only do this once the buyer has paid you and the logbook transfer has started. Open viewing requests close and each buyer is told.
              Whoever you name is told too, and can say it wasn't them.
            </p>
            {fee && <p className="m-vh-sheet__note">CRAL's fee for this sale is {formatKes(fee.amount)}, paid by M-Pesa within 7 days.</p>}
            {viewers.isError && (
              <p className="m-vh__error">
                Couldn't load who viewed it.{" "}
                <Button variant="ghost" size="sm" onClick={() => void viewers.refetch()}>
                  Try again
                </Button>
              </p>
            )}
            {viewers.isPending && <Skeleton h={48} />}
            {viewers.data && <SoldPicker rows={viewers.data.data} value={soldTo} onChange={setSoldTo} />}
          </>
        ) : (
          <p className="m-vh-sheet__note">
            {open
              ? "Open viewing requests close and each buyer is told. To stop buyers seeing it for a while instead, pause it."
              : l.status === "pending" || l.status === "review"
                ? "CRAL stops checking it."
                : "It won't go back to CRAL."}
          </p>
        )}
      </div>
    </Sheet>
  );
}

export function DeleteDraftSheet({ l, onClose, onDeleted }: { l: SaleListing; onClose: () => void; onDeleted: () => void }): JSX.Element {
  const flash = useToast();
  const remove = useDeleteSaleListing(l.id);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Delete this draft?"
      description="Its photos and logbook are deleted too."
      footer={
        <Foot onClose={onClose}>
          <Button
            variant="danger"
            loading={remove.isPending}
            onClick={() =>
              remove.mutate(undefined, {
                onSuccess: () => {
                  flash("Draft deleted.", "#8C97A8");
                  onDeleted();
                },
                onError: (err) => setError(errText(err, "Couldn't delete. Try again.")),
              })
            }
          >
            Delete draft
          </Button>
        </Foot>
      }
    >
      <div className="m-vh-sheet">
        <Err error={error} />
        <p className="m-vh-sheet__note m-vh-sheet__note--warn">This can't be undone.</p>
      </div>
    </Sheet>
  );
}
