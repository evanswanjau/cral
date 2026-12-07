import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Field, Icon, useOnline } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { SUPPORT_PHONE_DISPLAY, SUPPORT_PHONE_E164 } from "../../lib/support.js";
import { clearSessionDraft, readSessionDraft, writeSessionDraft } from "../../lib/session-draft.js";
import { REASON_LABEL, requestTow, type TowReason, type TowRequestInput } from "../../lib/towing-api.js";
import { TextArea } from "../garage/TextArea.js";
import "../account/account.css";
import "../garage/garage.css";
import "./tow.css";

/**
 * The tow request (UI3), on v2 in Phase 7 C7c. Public: anyone can fill it
 * in. `POST /services/towing` still needs an account, so a signed-out
 * visitor's form is kept in `sessionStorage`, they go through sign-in
 * (`?next=/towing`), and it is sent the moment they land back here,
 * signed in, with the same details. CRAL's phone number sits under the
 * form for the urgent case. Same rules and draft key as before. Not from
 * a canvas file.
 */

const DRAFT_KEY = "cral.tow-request";

export function TowRequestForm(): JSX.Element {
  const isAuthenticated = useIsAuthenticated();
  const online = useOnline();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [draft] = useState(() => readSessionDraft<TowRequestInput>(DRAFT_KEY));

  const [reason, setReason] = useState<TowReason>(draft?.reason ?? "mechanical_breakdown");
  const [pickup, setPickup] = useState(draft?.pickup_location ?? "");
  const [destination, setDestination] = useState(draft?.destination_location ?? "");
  const [phone, setPhone] = useState(draft?.contact_phone ?? "");
  const [description, setDescription] = useState(draft?.description ?? "");
  const [tried, setTried] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phoneApiError, setPhoneApiError] = useState<string | null>(null);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const resumed = useRef(false);
  const inFlight = useRef(false);

  async function send(input: TowRequestInput) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    setSentTo(null);
    setSubmitting(true);
    try {
      await requestTow(input);
      clearSessionDraft(DRAFT_KEY);
      setSentTo(input.contact_phone);
      setTried(false);
      setPickup("");
      setDestination("");
      setDescription("");
      await queryClient.invalidateQueries({ queryKey: ["service-requests", "mine"] });
    } catch (err) {
      clearSessionDraft(DRAFT_KEY);
      if (err instanceof ApiClientError && err.field === "contact_phone") {
        setPhoneApiError(err.message);
        document.getElementById("tow-phone")?.focus();
      } else {
        setError(err instanceof ApiClientError ? err.message : "Couldn't send that. Check your requests below before trying again.");
      }
      // A lost answer may have landed: show the list as it is (no wait, the form stays usable).
      void queryClient.invalidateQueries({ queryKey: ["service-requests", "mine"] });
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  }

  // Back from sign-in with a kept form: send it, once.
  useEffect(() => {
    if (!isAuthenticated || !draft || resumed.current) return;
    resumed.current = true;
    void send(draft);
  }, [isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickupError = tried && !pickup.trim() ? "Say where the vehicle is." : undefined;
  const phoneError = tried && !phone.trim() ? "Give a number we can reach you on." : (phoneApiError ?? undefined);

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setPhoneApiError(null);
    setTried(true);
    if (!pickup.trim() || !phone.trim()) {
      document.getElementById(!pickup.trim() ? "tow-pickup" : "tow-phone")?.focus();
      return;
    }
    const input: TowRequestInput = {
      reason,
      pickup_location: pickup.trim(),
      destination_location: destination.trim() || null,
      contact_phone: phone.trim(),
      description: description.trim() || null,
    };
    if (!isAuthenticated) {
      writeSessionDraft(DRAFT_KEY, input);
      navigate(`/sign-in?next=${encodeURIComponent("/towing")}`);
      return;
    }
    void send(input);
  }

  return (
    <div className="cral-tow">
      <form onSubmit={onSubmit} className="cral-gar-form" noValidate>
        <h2 className="cral-gar-form__h">Request a tow</h2>
        <fieldset className="cral-tow__choice" disabled={submitting}>
          <legend className="cr-field__label">What happened?</legend>
          {(["mechanical_breakdown", "accident"] as const).map((r) => (
            <label key={r} className={reason === r ? "cral-tow__opt is-on" : "cral-tow__opt"}>
              <input type="radio" name="tow-reason" checked={reason === r} onChange={() => setReason(r)} />
              <span>{REASON_LABEL[r]}</span>
            </label>
          ))}
        </fieldset>
        <Field
          id="tow-pickup"
          label="Where is the vehicle?"
          icon="pin"
          value={pickup}
          onChange={(e) => setPickup(e.target.value)}
          placeholder="e.g. Mombasa Road, near Bunyala roundabout"
          error={pickupError}
          disabled={submitting}
          maxLength={300}
        />
        <Field
          label="Where should it go? (optional)"
          value={destination}
          onChange={(e) => setDestination(e.target.value)}
          placeholder="A garage, your home, or leave blank"
          disabled={submitting}
          maxLength={300}
        />
        <Field
          id="tow-phone"
          label="Best number to reach you on"
          icon="phone"
          type="tel"
          autoComplete="tel"
          inputMode="tel"
          value={phone}
          onChange={(e) => {
            setPhone(e.target.value);
            setPhoneApiError(null);
          }}
          maxLength={20}
          placeholder="0722 000 000"
          error={phoneError}
          disabled={submitting}
        />
        <TextArea
          label="Anything else we should know? (optional)"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={2}
          maxLength={1000}
          disabled={submitting}
        />
        {error && (
          <p className="cral-acct__error" role="alert">
            {error}
          </p>
        )}
        <p className="cral-tow__sent" role="status">
          {sentTo && !error ? `Request sent. CRAL will call you on ${sentTo} with a price.` : ""}
        </p>
        <Button type="submit" size="lg" block loading={submitting} disabled={submitting || (isAuthenticated && !online)}>
          {isAuthenticated ? "Request a tow" : "Sign in to request a tow"}
        </Button>
        {isAuthenticated && !online && <p className="cral-gar-form__foot">You're offline. Send it once you're back, or call CRAL.</p>}
        <p className="cral-gar-form__foot">Asking is free. No tow is sent until you accept a price.</p>
      </form>

      <a className="cral-tow__call" href={`tel:${SUPPORT_PHONE_E164}`}>
        <Icon name="phone" size={18} />
        <span>
          Blocking a road or not safe? Call CRAL on <strong className="cr-money">{SUPPORT_PHONE_DISPLAY}</strong>
        </span>
      </a>
    </div>
  );
}
