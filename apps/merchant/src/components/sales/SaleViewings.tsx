import { useState } from "react";
import { Button, Field, Sheet, Skeleton, StatusBadge, useOnline } from "@cral/ui/v2";
import {
  buyerAnswerWords,
  confirmDefault,
  nairobiNowLocal,
  pastLine,
  saleRecordWords,
  sellerAnswerWords,
  viewingBody,
  viewingDate,
  viewingDay,
  viewingGroups,
  viewingWhen,
} from "../../lib/sale-view.js";
import { SLOT_LABELS, useAnswerViewing, useListingSale, useSaleViewings, useSellerAnswer, type ListingSale, type SaleViewing } from "../../lib/sales-api.js";
import "../vehicles/vehicles.css";

/**
 * Viewing requests on one car for sale, on v2 (Phase 7 M5b; CS3c and CS3d,
 * docs/decisions/car-sales.md "Viewings"). Same calls and rules: a buyer
 * asks for a day and a part of it; the seller confirms a time and place
 * or declines with a reason. Numbers are shared only once confirmed. Once
 * the day has passed CRAL asks "Did you sell it to them?", and the sale
 * CRAL has recorded shows at the top. Not from a canvas file: v2 tokens.
 */

type Kind = "confirm" | "decline" | "cancel";
type Dialog = null | { kind: Kind; v: SaleViewing };
const errText = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong. Try again.");

/** The sale CRAL has recorded on the listing. Props only. */
export function SaleRecordNote({ sale }: { sale: ListingSale }): JSX.Element {
  const w = saleRecordWords(sale);
  return (
    <div className={w.held ? "m-vh-note m-vh-note--held" : "m-vh-note is-done"} role={w.held ? "status" : undefined}>
      <span className="m-vh-card__strong">{w.title}</span>
      <p className="m-vh__muted">{w.body}</p>
    </div>
  );
}

/** A waiting or confirmed request. Props only. */
export function ViewingRow({ v, canAnswer, onOpen }: { v: SaleViewing; canAnswer: boolean; onOpen: (kind: Kind) => void }): JSX.Element {
  const confirmed = v.status === "confirmed";
  return (
    <li className="m-fee">
      <div className="m-vh-card__head">
        <span className="m-vh-card__strong">{v.buyer.name}</span>
        <StatusBadge tone={confirmed ? "verified" : "pending"} label={confirmed ? "Confirmed" : "Waiting for you"} />
      </div>
      {confirmed && v.scheduled_at ? (
        <>
          <p className="m-vh-card__strong">
            {viewingWhen(v.scheduled_at)} - {v.place}
          </p>
          {v.buyer.phone && (
            <a className="m-fee__ref m-vh-tel" href={`tel:${v.buyer.phone}`}>
              {v.buyer.phone}
            </a>
          )}
        </>
      ) : (
        <p className="m-vh__muted">
          Asks for {viewingDay(v.preferred_day)}, {SLOT_LABELS[v.preferred_slot]}.{v.lapses_at && ` Closes ${viewingDate(v.lapses_at)} if not answered.`}
        </p>
      )}
      {v.message && <p className="m-vh-card__strip">"{v.message}"</p>}
      <div className="m-vh-mast__acts">
        {v.status === "requested" ? (
          <>
            {canAnswer && (
              <Button size="sm" onClick={() => onOpen("confirm")}>
                Confirm a time
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => onOpen("decline")}>
              Decline
            </Button>
          </>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => onOpen("cancel")}>
            Cancel viewing
          </Button>
        )}
      </div>
    </li>
  );
}

export function SaleViewings({
  listingId,
  viewingArea,
  canAnswer,
  sellable,
  flash,
}: {
  listingId: string;
  viewingArea: string;
  /** Only a live listing takes new confirmations. */
  canAnswer: boolean;
  /** Live, paused or withdrawn: a sale can still be recorded (CS3d). */
  sellable: boolean;
  flash: (message: string, dot?: string) => void;
}): JSX.Element {
  const online = useOnline();
  const q = useSaleViewings(listingId);
  const answer = useAnswerViewing(listingId);
  const { data: saleData } = useListingSale(listingId);
  const sellerAnswer = useSellerAnswer(listingId);
  const sale = saleData?.sale ?? null;
  const [dialog, setDialog] = useState<Dialog>(null);
  const [at, setAt] = useState("");
  const [place, setPlace] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  const rows = q.data?.data ?? [];
  const { waiting, confirmed, toAnswer, past } = viewingGroups(rows, sellable);

  function say(v: SaleViewing, a: "sold" | "available"): void {
    sellerAnswer.mutate(
      { id: v.id, answer: a },
      {
        onSuccess: () => flash(sellerAnswerWords(a, v, canAnswer), a === "sold" ? "#57D69E" : "#8C97A8"),
        onError: (err) => flash(errText(err), "#FF8A8A"),
      },
    );
  }

  function open(kind: Kind, v: SaleViewing): void {
    setError(null);
    setReason("");
    setPlace(viewingArea);
    setAt(confirmDefault(v));
    setDialog({ kind, v });
  }

  function go(): void {
    if (!dialog) return;
    const { kind } = dialog;
    const out = viewingBody(kind, dialog.v.id, { at, place, reason });
    if ("error" in out) return setError(out.error);
    answer.mutate(out.body, {
      onSuccess: () => {
        setDialog(null);
        flash(
          kind === "confirm" ? "Viewing confirmed. The buyer has your number now." : kind === "decline" ? "Request declined." : "Viewing cancelled. The buyer is told.",
          kind === "confirm" ? "#57D69E" : "#8C97A8",
        );
      },
      onError: (err) => setError(errText(err)),
    });
  }

  let body: JSX.Element;
  if (!q.data) {
    // Offline with nothing cached, the query pauses: say so rather than load forever.
    body = !online ? (
      <p className="m-vh__offline" role="status">
        You're offline. The viewing requests load once you're back.{" "}
        <Button variant="ghost" size="sm" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </p>
    ) : q.isError ? (
      <p className="m-vh__error" role="alert">
        Couldn't load the viewing requests.{" "}
        <Button variant="ghost" size="sm" onClick={() => void q.refetch()}>
          Try again
        </Button>
      </p>
    ) : (
      <Skeleton h={72} r={12} />
    );
  } else if (rows.length === 0) {
    body = <p className="m-vh__muted">No requests yet. When a buyer asks to see the car, you pick a time and place here. Your number is shared only once you confirm.</p>;
  } else {
    body = (
      <>
        <ul className="m-vh__rows">
          {[...waiting, ...confirmed].map((v) => (
            <ViewingRow key={v.id} v={v} canAnswer={canAnswer} onOpen={(kind) => open(kind, v)} />
          ))}
          {toAnswer.map((v) => (
            <li key={v.id} className="m-fee">
              <span className="m-vh-card__strong">Did you sell it to {v.buyer.name}?</span>
              <p className="m-vh__muted">{[v.scheduled_at ? `The viewing was set for ${viewingWhen(v.scheduled_at)}.` : "", buyerAnswerWords(v)].filter(Boolean).join(" ")}</p>
              <div className="m-vh-mast__acts">
                <Button size="sm" disabled={sellerAnswer.isPending} onClick={() => say(v, "sold")}>
                  Yes, sold to them
                </Button>
                <Button size="sm" variant="secondary" disabled={sellerAnswer.isPending} onClick={() => say(v, "available")}>
                  Still available
                </Button>
              </div>
            </li>
          ))}
        </ul>
        {past.length > 0 && (
          <details>
            <summary className="m-vh__muted">Earlier requests ({past.length})</summary>
            <ul className="m-vh__rows">
              {past.map((v) => (
                <li key={v.id} className="m-fee">
                  <p className="m-vh__muted">
                    <strong>{v.buyer.name}</strong> - {pastLine(v)}
                  </p>
                </li>
              ))}
            </ul>
          </details>
        )}
      </>
    );
  }

  const d = dialog;
  return (
    <section className="m-vh-card">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Viewing requests</h2>
        {waiting.length > 0 && <StatusBadge tone="pending" label={`${waiting.length} waiting for you`} />}
      </div>
      {sale && <SaleRecordNote sale={sale} />}
      {body}
      <p className="m-vh__muted">Never take a deposit or payment to hold the car for a viewing.</p>

      {d && (
        <Sheet
          open
          onClose={() => setDialog(null)}
          title={
            d.kind === "confirm"
              ? `Confirm a viewing with ${d.v.buyer.name}`
              : d.kind === "decline"
                ? `Decline ${d.v.buyer.name}'s request?`
                : `Cancel the viewing with ${d.v.buyer.name}?`
          }
          description={
            d.kind === "confirm"
              ? `They asked for ${viewingDay(d.v.preferred_day)}, ${SLOT_LABELS[d.v.preferred_slot]}. Once you confirm, you each get the other's phone number.`
              : d.kind === "decline"
                ? "The buyer reads your reason and can ask again."
                : "The buyer is told, and the phone numbers stop showing."
          }
          footer={
            <div className="m-vh-sheet__foot">
              <Button variant="secondary" onClick={() => setDialog(null)}>
                Back
              </Button>
              <Button variant={d.kind === "confirm" ? "primary" : "danger"} loading={answer.isPending} onClick={go}>
                {d.kind === "confirm" ? "Confirm viewing" : d.kind === "decline" ? "Decline" : "Cancel viewing"}
              </Button>
            </div>
          }
        >
          <div className="m-vh-sheet">
            {d.kind === "confirm" ? (
              <>
                <Field label="Date and time (Nairobi)" type="datetime-local" min={nairobiNowLocal()} value={at} onChange={(e) => setAt(e.target.value)} />
                <Field label="Where to meet" value={place} maxLength={160} onChange={(e) => setPlace(e.target.value)} placeholder="For example: Yaya Centre car park" />
              </>
            ) : (
              <Field
                label={d.kind === "decline" ? "Reason" : "Reason (optional)"}
                value={reason}
                maxLength={300}
                onChange={(e) => setReason(e.target.value)}
                placeholder={d.kind === "decline" ? "For example: that day doesn't work, try the weekend" : ""}
              />
            )}
            <div role="alert">{error && <p className="m-vh__error">{error}</p>}</div>
          </div>
        </Sheet>
      )}
    </section>
  );
}
