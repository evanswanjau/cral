import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Button, Chip, ChipRow, Icon, Select, Stepper, useOnline } from "@cral/ui/v2";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { SLOT_LABELS, requestSaleViewing, type SaleListingDetail, type ViewingSlot } from "../../lib/sales-api.js";
import {
  VIEWING_QUESTIONS,
  buyDraftKey,
  noteMax,
  readBuyDraft,
  sendableDay,
  viewingDays,
  viewingError,
  viewingMessage,
  type BuyDraft,
} from "../../lib/buy-steps.js";
import { clearSessionDraft, readSessionDraft, writeSessionDraft } from "../../lib/session-draft.js";
import { PhoneVerify } from "../subsite/PhoneVerify.js";
import { sellerLine } from "./SaleBlocks.js";
import "../booking/booking.css";
import "./buy.css";

const STEPS = ["Look it over", "Ask", "Book a viewing"];
const SLOTS = Object.keys(SLOT_LABELS) as ViewingSlot[];

/**
 * The buying steps on `/buy/:id` (Phase 7 C5), the approved preview's
 * Carvana-style "Look it over, Ask, Book a viewing" - ending at a viewing
 * request, never a checkout. It posts the existing
 * `POST /sale-listings/{id}/viewings` (CS3c): a day in the next 14, a part
 * of the day, and the picked questions with the buyer's note as the
 * message. Nothing is reserved or paid; other buyers can ask too.
 *
 * Signed out, the last step signs in and comes back here; the choices ride
 * a per-car session draft (written on every change), as they do through
 * the phone check, which runs in place and then sends.
 */
export function BuySteps({ car }: { car: SaleListingDetail }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const online = useOnline();
  const days = useMemo(() => viewingDays(), []);
  const key = buyDraftKey(car.id);
  const [draft] = useState(() => readBuyDraft(readSessionDraft<unknown>(key), days));
  const [step, setStep] = useState(draft.step ?? 0);
  const [questions, setQuestions] = useState<string[]>(draft.questions ?? []);
  const [note, setNote] = useState(draft.note ?? "");
  const [day, setDay] = useState(draft.day ?? days[1]!.key);
  const [slot, setSlot] = useState<ViewingSlot>(draft.slot ?? "morning");
  const [sending, setSending] = useState(false);
  const [phoneStep, setPhoneStep] = useState<"add" | "verify" | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [sent, setSent] = useState(false);
  // A ref, not state: two submits in one tick must not both send.
  const inFlight = useRef(false);

  // Already asked: the draft is gone and stays gone.
  const done = error?.code === "viewing_already_requested";
  // Every change is kept, so sign-in or a reload loses nothing.
  useEffect(() => {
    if (!sent && !done) writeSessionDraft(key, { step, questions, note, day, slot } satisfies BuyDraft);
  }, [key, sent, done, step, questions, note, day, slot]);

  // Each step's panel is new: focus its heading, not the page top.
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step, sent]);

  const max = noteMax(questions);
  const toggle = (q: string) => setQuestions((a) => (a.includes(q) ? a.filter((x) => x !== q) : [...a, q]));

  async function send(): Promise<void> {
    if (inFlight.current) return;
    inFlight.current = true;
    setSending(true);
    setError(null);
    try {
      await requestSaleViewing(car.id, {
        preferred_day: sendableDay(day, days),
        preferred_slot: slot,
        message: viewingMessage(questions, note.slice(0, max)),
      });
      clearSessionDraft(key);
      setSent(true);
    } catch (e) {
      if (e instanceof ApiClientError && (e.code === "phone_required" || e.code === "phone_verification_required")) {
        setPhoneStep(e.code === "phone_required" ? "add" : "verify");
        return;
      }
      const err = viewingError(e);
      if (err.code === "viewing_already_requested") clearSessionDraft(key);
      setError(err);
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  }

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    // Enter in the phone field must not send: PhoneVerify sends once the number is confirmed.
    if (phoneStep) return;
    void send();
  }

  if (sent) {
    return (
      <section className="cral-steps">
        <div className="cral-steps__done">
          <Icon name="check" size={28} />
          <h2 ref={heading} tabIndex={-1} className="cral-steps__h">
            Viewing requested, not yet confirmed
          </h2>
          <p className="cral-steps__text">
            {car.seller.name} has 7 days to answer. We'll email you, and text you once a time is confirmed.
          </p>
          <Link to="/viewings" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">See my viewings</span>
            </span>
          </Link>
        </div>
      </section>
    );
  }

  return (
    <section className="cral-steps">
      <Stepper label="Buying steps" steps={STEPS} current={step} onStep={setStep} />
      <div className="cral-steps__panel" key={step}>
        {step === 0 && (
          <>
            <h2 ref={heading} tabIndex={-1} className="cral-steps__h">
              Look it over
            </h2>
            <p className="cral-steps__text">
              {sellerLine(car)}. You can see it in {car.viewing_area}, {car.county}. Read what the seller declared, then ask to see it.
            </p>
            <Button size="lg" block trailingIcon="arrow-right" onClick={() => setStep(1)}>
              Next: ask the seller
            </Button>
          </>
        )}

        {step === 1 && (
          <>
            <h2 ref={heading} tabIndex={-1} className="cral-steps__h">
              Ask before you go
            </h2>
            <ChipRow label="Common questions">
              {VIEWING_QUESTIONS.map((q) => (
                <Chip key={q} selected={questions.includes(q)} onClick={() => toggle(q)}>
                  {q}
                </Chip>
              ))}
            </ChipRow>
            <div>
              <label className="cral-bk__label" htmlFor={`buy-note-${car.id}`}>
                Anything else (optional)
              </label>
              <textarea
                id={`buy-note-${car.id}`}
                className="cral-bk__textarea"
                rows={3}
                maxLength={max}
                value={note.slice(0, max)}
                placeholder="Your question"
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
            <Button size="lg" block trailingIcon="arrow-right" onClick={() => setStep(2)}>
              Next: pick a time
            </Button>
          </>
        )}

        {step === 2 && (
          <form className="cral-steps__form" onSubmit={onSubmit} noValidate>
            <h2 ref={heading} tabIndex={-1} className="cral-steps__h">
              When can you come?
            </h2>
            <p className="cral-steps__text">
              {car.seller.name} picks a time and place. Only then do you get each other's number. Nothing is paid or held: other
              buyers can ask too.
            </p>
            <Select
              label="Day"
              icon="calendar"
              value={sendableDay(day, days)}
              onChange={(e) => setDay(e.target.value)}
              options={days.map((d) => ({ value: d.key, label: d.label }))}
            />
            <ChipRow label="Time of day">
              {SLOTS.map((s) => (
                <Chip key={s} icon="clock" selected={slot === s} onClick={() => setSlot(s)}>
                  {SLOT_LABELS[s]}
                </Chip>
              ))}
            </ChipRow>

            {error && (
              <p className="cral-book__note cral-book__note--warn" role="alert">
                {error.message}{" "}
                {error.code === "viewing_already_requested" && <Link to="/viewings">See my viewings</Link>}
                {error.code === "sale_listing_not_found" && <Link to="/buy">See other cars</Link>}
              </p>
            )}

            {!signedIn ? (
              <Link to={`/sign-in?next=${encodeURIComponent(`/buy/${car.id}`)}`} className="cr-btn cr-btn--primary cr-btn--lg cr-btn--block">
                <span className="cr-btn__face">
                  <Icon name="calendar" size={18} />
                  <span className="cr-btn__label">Sign in to book a viewing</span>
                </span>
              </Link>
            ) : phoneStep ? (
              <div>
                <p className="cral-steps__text" style={{ marginBottom: 12 }}>
                  {phoneStep === "add" ? "Add your phone number first." : "Confirm your phone number first."} The seller gets it only once
                  they confirm a viewing.
                </p>
                <PhoneVerify
                  startEditing={phoneStep === "add"}
                  onVerified={() => {
                    setPhoneStep(null);
                    void send();
                  }}
                />
              </div>
            ) : (
              <Button type="submit" size="lg" block icon="calendar" loading={sending} disabled={!online || sending}>
                Book a viewing
              </Button>
            )}
            {!online && <p className="cral-steps__text">You're offline. Book once you're back.</p>}
          </form>
        )}
      </div>
    </section>
  );
}
