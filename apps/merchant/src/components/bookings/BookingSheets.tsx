import { commissionOn } from "@cral/types";
import { useEffect, useRef, useState } from "react";
import { CodeInput } from "@cral/ui";
import { Button, Field, Sheet, formatKes } from "@cral/ui/v2";
import { useToast } from "../portal/Toast.js";
import { ApiClientError } from "../../lib/api.js";
import { SUPPORT_EMAIL } from "../../lib/support.js";
import { formatPayload } from "../../lib/vehicle-categories.js";
import {
  useCancelBooking,
  useCompleteHandover,
  useConfirmBooking,
  useConfirmHandover,
  useCreateHandover,
  useDeclineBooking,
  useHirerHistory,
  useLogHandoverCondition,
  useRateHirer,
  useSendQuote,
  useVerifyHandoverOtp,
  type BookingDetail,
  type DeclineBookingInput,
  type Handover,
} from "../../lib/bookings-api.js";
import { dateSpan, daysWord, handoverStep, hireDays } from "../../lib/booking-view.js";
import "./bookings.css";

/**
 * The booking's action sheets on v2 (Phase 7 M2): accept, send a price,
 * turn down, cancel, the pickup/return handover, rate the hirer, and the
 * hirer's history. Same calls, same order and same money copy as before
 * M2; only the surface moved from the portal modal to the v2 `Sheet`.
 * Shilling amounts only, never a commission percentage, never a deposit.
 */

const errText = (err: unknown, fallback: string) => (err instanceof ApiClientError ? err.message : fallback);
const RED = "#FF8A8A";
const GREY = "#8C97A8";

interface SheetBase {
  b: BookingDetail;
  onClose: () => void;
}

function Foot({ onClose, children, busy = false }: { onClose: () => void; children: JSX.Element; busy?: boolean }): JSX.Element {
  return (
    <div className="m-bk-sheet__foot">
      <Button variant="secondary" onClick={onClose} disabled={busy}>
        Back
      </Button>
      {children}
    </div>
  );
}

function TextBox({ label, value, onChange, placeholder, maxLength }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; maxLength?: number }): JSX.Element {
  return (
    <label className="m-bk-sheet__text">
      {label}
      <textarea value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} maxLength={maxLength} />
    </label>
  );
}

// ---------------------------------------------------------------- accept

export function AcceptSheet({ b, onClose }: SheetBase): JSX.Element {
  const flash = useToast();
  const confirm = useConfirmBooking(b.id);
  const what = b.vehicle_registration ? "vehicle" : "driver";
  return (
    <Sheet
      open
      onClose={onClose}
      title="Accept this booking?"
      description={
        !b.vehicle_registration
          ? "The dates lock on your driver's calendar."
          : b.route
            ? "The dates lock on your calendar."
            : "The dates lock on your calendar. The hirer sees your pickup address once they've paid."
      }
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={confirm.isPending}
            onClick={() =>
              confirm.mutate(undefined, {
                onSuccess: () => {
                  onClose();
                  flash("Booking accepted. We've told the hirer.");
                },
                onError: (err) => flash(errText(err, "Couldn't accept. Try again."), RED),
              })
            }
          >
            Accept booking
          </Button>
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        <dl className="m-bk__kv">
          <div>
            <dt>Hirer</dt>
            <dd>{b.hirer_name}</dd>
          </div>
          <div>
            <dt>{b.vehicle_registration ? "Vehicle" : "Driver"}</dt>
            <dd>{b.subject_label}</dd>
          </div>
          <div>
            <dt>Dates</dt>
            <dd>
              {dateSpan(b.pickup_at, b.dropoff_at)}, {daysWord(hireDays(b.pickup_at, b.dropoff_at))}
            </dd>
          </div>
          <div>
            <dt>You keep</dt>
            <dd className="cr-money">{formatKes(b.merchant_net.amount)}</dd>
          </div>
        </dl>
        {/* The real payment state, never an assumed "already paid" (the hirer pays after you accept). */}
        <p className="m-bk-sheet__note">
          {b.payment_state === "paid"
            ? `The hirer has paid CRAL in full. Accepting locks the ${what} for these dates.`
            : b.payment_state === "pending"
              ? `The hirer's payment is on its way but not settled. Accepting locks the ${what} for these dates.`
              : `Nothing has been charged yet - the hirer pays once you accept. Accepting locks the ${what} for these dates.`}
        </p>
        <p className="m-bk__muted">Your money is released 24 hours after {b.vehicle_registration ? "you receive the vehicle back" : "the job is done"}, then paid on the next run.</p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- quote (PR T3)

export function QuoteSheet({ b, onClose }: SheetBase): JSX.Element {
  const flash = useToast();
  const send = useSendQuote(b.id);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const shillings = parseInt(amount, 10) || 0;
  // Unchanged from before M2: the shilling preview of what you keep. Never the percentage.
  const keep = shillings - commissionOn(shillings);
  return (
    <Sheet
      open
      onClose={onClose}
      title="Send your price"
      description="The hirer sees this figure and accepts it to book. It's held for 48 hours."
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={send.isPending}
            disabled={shillings < 1}
            onClick={() =>
              send.mutate(
                { amount: { amount: shillings * 100, currency: "KES" }, ...(note.trim() ? { note: note.trim() } : {}) },
                {
                  onSuccess: () => {
                    onClose();
                    flash(`Price sent. ${formatKes(shillings * 100)} to ${b.hirer_name}.`);
                  },
                  onError: (err) => flash(errText(err, "Couldn't send the price. Try again."), RED),
                },
              )
            }
          >
            Send price
          </Button>
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        {(b.route || b.cargo) && (
          <dl className="m-bk__kv">
            {b.route && (
              <>
                <div>
                  <dt>From</dt>
                  <dd>
                    {b.route.from}, {b.route.from_county}
                  </dd>
                </div>
                <div>
                  <dt>To</dt>
                  <dd>
                    {b.route.to}, {b.route.to_county}
                  </dd>
                </div>
              </>
            )}
            {b.cargo && (
              <div>
                <dt>Load</dt>
                <dd>{b.cargo.kg ? `${b.cargo.description} - about ${formatPayload(b.cargo.kg)}` : b.cargo.description}</dd>
              </div>
            )}
          </dl>
        )}
        <Field
          label="The hirer pays (KES)"
          inputMode="numeric"
          data-autofocus
          value={amount}
          onChange={(e) => setAmount(e.target.value.replace(/\D/g, ""))}
          hint={shillings ? `You keep ${formatKes(keep * 100)} after CRAL's service fee.` : "Type the full price for this job."}
        />
        <Field label="Note for the hirer, optional" value={note} maxLength={500} placeholder="Price includes fuel and tolls." onChange={(e) => setNote(e.target.value)} />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- decline

const declineReasons = (job: boolean): { value: DeclineBookingInput["reason_code"]; label: string }[] => [
  { value: "not_free", label: job ? "Driver is not free on those dates" : "Vehicle is not free on those dates" },
  { value: "rate_out_of_date", label: "The rate quoted is out of date" },
  { value: "hirer_needs_checking", label: "Hirer details need more checking" },
  { value: "other", label: "Something else" },
];

export function DeclineSheet({ b, onClose }: SheetBase): JSX.Element {
  const flash = useToast();
  const decline = useDeclineBooking(b.id);
  const [reason, setReason] = useState<DeclineBookingInput["reason_code"] | null>(null);
  const [note, setNote] = useState("");
  return (
    <Sheet
      open
      onClose={onClose}
      title="Turn down this request?"
      description="Tell us why, so we stop sending you requests you can't take."
      footer={
        <Foot onClose={onClose}>
          <Button
            variant="danger"
            loading={decline.isPending}
            disabled={!reason}
            onClick={() => {
              if (!reason) return;
              decline.mutate(
                { reason_code: reason, ...(note.trim() ? { note: note.trim() } : {}) },
                {
                  onSuccess: () => {
                    onClose();
                    // A request is unpaid (the hirer pays only after you accept): there is nothing to refund.
                    flash("Request turned down.", GREY);
                  },
                  onError: (err) => flash(errText(err, "Couldn't turn it down. Try again."), RED),
                },
              );
            }}
          >
            Turn it down
          </Button>
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        <fieldset className="m-bk-sheet__choices">
          <legend>Why are you turning it down?</legend>
          {declineReasons(!b.vehicle_registration).map((r) => (
            <label key={r.value} className={reason === r.value ? "m-bk-sheet__choice is-on" : "m-bk-sheet__choice"}>
              <input type="radio" name="decline-reason" checked={reason === r.value} onChange={() => setReason(r.value)} />
              {r.label}
            </label>
          ))}
        </fieldset>
        <TextBox label="Anything the hirer should know, optional" value={note} onChange={setNote} />
        <p className="m-bk-sheet__note">The dates open up again. Nothing has been charged, so there is nothing to refund.</p>
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- cancel

export function CancelSheet({ b, onClose }: SheetBase): JSX.Element {
  const flash = useToast();
  const cancel = useCancelBooking(b.id);
  const [reason, setReason] = useState("");
  const pastPickup = Date.now() >= new Date(b.pickup_at).getTime();
  const isLate = pastPickup && b.late_fee_applies;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Cancel this booking?"
      description={isLate ? "It's at or after pickup time, so the late fee applies." : pastPickup ? "No fee applies to this one." : "Free for the hirer, since it's before pickup time."}
      footer={
        <Foot onClose={onClose}>
          <Button
            variant="danger"
            loading={cancel.isPending}
            disabled={!reason.trim()}
            onClick={() =>
              cancel.mutate(reason.trim(), {
                onSuccess: () => {
                  onClose();
                  flash("Booking cancelled.", GREY);
                },
                onError: (err) => flash(errText(err, "Couldn't cancel. Try again."), RED),
              })
            }
          >
            Cancel booking
          </Button>
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        {/* Unchanged money copy (bookings-payouts.md): the late fee is a share of the booking value, not CRAL's commission. */}
        <p className={isLate ? "m-bk-sheet__note m-bk-sheet__note--warn" : "m-bk-sheet__note"}>
          {isLate
            ? "A 25% cancellation fee is charged on the booking value. CRAL takes its commission from that fee and the rest is yours. The hirer is refunded the balance."
            : b.payment_state === "paid"
              ? "The hirer is refunded in full and nothing is owed either way."
              : "The hirer hasn't paid, so there is nothing to refund and nothing is owed either way."}
        </p>
        <TextBox label="Why are you cancelling?" value={reason} onChange={setReason} />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- handover

const PICKUP_TIPS = [
  "Check the hirer's driving licence matches the name on the booking.",
  "Walk round the vehicle together and point out any marks or damage.",
  "Agree the fuel level and mileage out loud before the keys change hands.",
  "Show them the spare tyre, jack and warning triangle, and where the documents are.",
  "Take your own photos - they're your record if anything comes up later.",
];
const JOB_START_TIPS = [
  "Check the hirer's name matches the booking.",
  "Make sure your driver and the hirer agree where they're going and when.",
];
const JOB_DONE_TIPS = ["Check with your driver that the job is finished."];
const RETURN_TIPS = [
  "Walk round the vehicle and compare it with how it left.",
  "Check the fuel level and mileage.",
  "Make sure the keys, spare tyre, jack and documents are all back.",
  "Take your own photos before the hirer leaves.",
];

/**
 * One flow for pickup and return, the same calls in the same order as
 * before M2: create (texts the hirer a code on a pickup), verify the code,
 * log the condition, confirm, complete. A return carries no code. Mount it
 * only when the merchant opens it: mounting starts the session.
 */
export function HandoverSheet({ b, kind, onClose }: SheetBase & { kind: "pickup" | "return" }): JSX.Element {
  const flash = useToast();
  // No vehicle of yours: a driver-only job, or the driver half of a linked booking.
  const job = !b.vehicle_registration;
  const [handover, setHandover] = useState<Handover | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const createHandover = useCreateHandover(b.id);
  const verifyOtp = useVerifyHandoverOtp();
  const logCondition = useLogHandoverCondition();
  const confirmHandover = useConfirmHandover();
  const completeHandover = useCompleteHandover(b.id);

  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    createHandover.mutate(kind, { onSuccess: setHandover, onError: (err) => setError(errText(err, "Couldn't start this handover. Close this and try again.")) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const step = handoverStep(handover);

  function verify() {
    if (!handover || !code.trim()) return;
    setError(null);
    verifyOtp.mutate(
      { handoverId: handover.id, code: code.trim() },
      { onSuccess: setHandover, onError: (err) => setError(errText(err, "That code doesn't match.")) },
    );
  }

  function finish() {
    if (!handover) return;
    setError(null);
    logCondition.mutate(
      { handoverId: handover.id, input: {} },
      {
        onSuccess: () => {
          confirmHandover.mutate(handover.id, {
            onSuccess: (confirmed) => {
              completeHandover.mutate(confirmed.id, {
                onSuccess: () => {
                  onClose();
                  flash(
                    kind === "pickup"
                      ? job
                        ? "Job started."
                        : "Handed over. The hire is now active."
                      : `${job ? "Job done" : "Return confirmed"}. Your payout clears 24 hours from now.`,
                  );
                },
                onError: (err) => setError(errText(err, "Couldn't complete the handover.")),
              });
            },
            onError: (err) => setError(errText(err, "Couldn't confirm the handover.")),
          });
        },
        onError: (err) => setError(errText(err, "Couldn't log the condition.")),
      },
    );
  }

  const finishing = logCondition.isPending || confirmHandover.isPending || completeHandover.isPending;
  const description =
    step === "opening"
      ? error
        ? undefined
        : "Opening the handover."
      : step === "code"
        ? handover?.masked_destination
          ? `Ask the hirer for the code sent to ${handover.masked_destination}.`
          : "Ask the hirer for the code sent to them."
        : job
          ? "Check with your driver, then finish."
          : "Check the vehicle over, then finish.";

  return (
    <Sheet
      open
      // Closing mid-finish would drop the remaining calls; reopening would start a new handover and resend a code.
      onClose={finishing ? () => undefined : onClose}
      title={kind === "pickup" ? (job ? "Start the job" : "Start the hire") : job ? "Mark the job done" : "Confirm the return"}
      description={description}
      footer={
        <Foot onClose={onClose} busy={finishing}>
          {step === "code" ? (
            <Button loading={verifyOtp.isPending} disabled={!code.trim()} onClick={verify} icon="key">
              Check code
            </Button>
          ) : (
            <Button loading={finishing} disabled={step === "opening"} onClick={finish}>
              {kind === "pickup" ? (job ? "Start the job" : "Confirm handover") : job ? "Mark done" : "Confirm returned"}
            </Button>
          )}
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        <div role="alert">{error && <p className="m-bk-sheet__error">{error}</p>}</div>
        {job && kind === "pickup" && (
          <p className="m-bk-sheet__note">Your driver has the renter's code by SMS and normally starts the job with it. Use this only if that doesn't work: it emails the renter a new code.</p>
        )}
        {step === "opening" ? (
          !error && <p className="m-bk__muted">Opening the handover.</p>
        ) : step === "code" ? (
          <>
            <div style={{ maxWidth: 260 }}>
              <CodeInput length={4} label="Code from the hirer" value={code} onChange={setCode} autoFocus />
            </div>
            <p className="m-bk__muted">There is no chat on CRAL. If the hirer can't find their code, call CRAL support.</p>
          </>
        ) : (
          <>
            <p className="m-bk-sheet__text">{job ? "Before you finish" : kind === "pickup" ? "Before you hand over the keys" : "Before you confirm the return"}</p>
            <ul className="m-bk-sheet__tips">
              {(job ? (kind === "pickup" ? JOB_START_TIPS : JOB_DONE_TIPS) : kind === "pickup" ? PICKUP_TIPS : RETURN_TIPS).map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
            <p className="m-bk__muted">
              Something not right? Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
            </p>
          </>
        )}
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- rate

export function RateSheet({ b, onClose }: SheetBase): JSX.Element {
  const flash = useToast();
  const rate = useRateHirer(b.id);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  return (
    <Sheet
      open
      onClose={onClose}
      title="Rate this hirer"
      description="The hirer sees this on their profile."
      footer={
        <Foot onClose={onClose}>
          <Button
            loading={rate.isPending}
            disabled={stars === 0}
            onClick={() =>
              rate.mutate(
                { stars, ...(comment.trim() ? { comment: comment.trim() } : {}) },
                {
                  onSuccess: () => {
                    onClose();
                    flash("Rating sent.");
                  },
                  onError: (err) => flash(errText(err, "Couldn't send. Try again."), RED),
                },
              )
            }
          >
            Send rating
          </Button>
        </Foot>
      }
    >
      <div className="m-bk-sheet">
        <fieldset className="m-bk-sheet__choices">
          <legend>How did it go?</legend>
          <div className="m-bk-sheet__stars">
            {[1, 2, 3, 4, 5].map((n) => (
              <button key={n} type="button" aria-pressed={n <= stars} aria-label={`${n} ${n === 1 ? "star" : "stars"}`} className={n <= stars ? "m-bk-sheet__star is-on" : "m-bk-sheet__star"} onClick={() => setStars(n)}>
                ★
              </button>
            ))}
          </div>
        </fieldset>
        <TextBox label="Comment, optional" value={comment} onChange={setComment} placeholder="Brought it back on time, tank full, no new scratches." />
      </div>
    </Sheet>
  );
}

// ---------------------------------------------------------------- hirer history

export function HirerHistorySheet({ bookingId, onClose }: { bookingId: string; onClose: () => void }): JSX.Element {
  const { data, isPending, isError, refetch } = useHirerHistory(bookingId);
  return (
    <Sheet open onClose={onClose} title="Hirer history">
      <div className="m-bk-sheet">
        {isPending ? (
          <p className="m-bk__muted">Loading.</p>
        ) : isError || !data ? (
          <div className="m-bk-sheet">
            <p className="m-bk__muted">That didn't load.</p>
            <Button variant="secondary" icon="refresh" onClick={() => void refetch()}>
              Try again
            </Button>
          </div>
        ) : (
          <dl className="m-bk__kv">
            <div>
              <dt>Name</dt>
              <dd>{data.name}</dd>
            </div>
            <div>
              <dt>On CRAL since</dt>
              <dd>{new Date(data.member_since).toLocaleDateString("en-GB", { month: "short", year: "numeric" })}</dd>
            </div>
            <div>
              <dt>Trips on CRAL</dt>
              <dd>{data.trip_count}</dd>
            </div>
            <div>
              <dt>Completed</dt>
              <dd>{data.completed_count}</dd>
            </div>
            <div>
              <dt>Cancelled</dt>
              <dd>{data.cancellation_count}</dd>
            </div>
            <div>
              <dt>Average rating</dt>
              <dd>{data.average_rating ? `${data.average_rating.toFixed(1)} from ${data.rating_count} ${data.rating_count === 1 ? "rating" : "ratings"}` : "Not rated yet"}</dd>
            </div>
          </dl>
        )}
      </div>
    </Sheet>
  );
}
