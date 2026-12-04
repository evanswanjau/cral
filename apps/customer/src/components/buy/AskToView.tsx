import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { Eye } from "@phosphor-icons/react/dist/ssr/Eye";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { color, font } from "@cral/ui";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { SLOT_LABELS, requestSaleViewing, type ViewingSlot } from "../../lib/sales-api.js";
import { PhoneVerify } from "../subsite/PhoneVerify.js";
import { fieldInput, fieldLabel } from "../subsite/field-styles.js";

/**
 * "Ask to view this car" on `/buy/:id` (Phase 6 CS3c,
 * docs/decisions/car-sales.md "Viewings"). Signed out, it sends the buyer
 * to sign in and back. Signed in, a short form: a day in the next 14, a
 * part of the day and an optional note. The server needs a verified phone;
 * when it says so the SMS step runs in place and the request goes once the
 * code is accepted (the driver request's pattern).
 *
 * Nothing is reserved and nothing is paid: several buyers may ask for the
 * same car. The seller answers with a time and place, and only then do
 * the two get each other's number.
 * Not from a canvas; built from tokens.ts.
 */

const DAYS_SHOWN = 14;
const NAIROBI = "Africa/Nairobi";

/** The next 14 Nairobi days as `YYYY-MM-DD` keys with a short label. */
function nextDays(): Array<{ key: string; label: string }> {
  const out: Array<{ key: string; label: string }> = [];
  for (let i = 0; i < DAYS_SHOWN; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
    const key = d.toLocaleDateString("en-CA", { timeZone: NAIROBI });
    const label = d.toLocaleDateString("en-KE", { timeZone: NAIROBI, weekday: "short", day: "numeric", month: "short" });
    out.push({ key, label: i === 0 ? `Today, ${label}` : i === 1 ? `Tomorrow, ${label}` : label });
  }
  return out;
}

const primary = {
  width: "100%",
  minHeight: 48,
  border: "none",
  borderRadius: 8,
  background: color.ink,
  color: "#FFFFFF",
  font: `600 15px/1 ${font.sans}`,
  cursor: "pointer",
} as const;

const note = { margin: 0, font: `400 13.5px/1.55 ${font.sans}`, color: color.neutral[700] } as const;

export function AskToView({ listingId, sellerName }: { listingId: string; sellerName: string }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const days = nextDays();
  const [open, setOpen] = useState(false);
  const [day, setDay] = useState(days[1]!.key);
  const [slot, setSlot] = useState<ViewingSlot>("morning");
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [phoneStep, setPhoneStep] = useState<"add" | "verify" | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [sent, setSent] = useState(false);

  async function send(): Promise<void> {
    setSending(true);
    setError(null);
    try {
      await requestSaleViewing(listingId, { preferred_day: day, preferred_slot: slot, message: message.trim() || null });
      setSent(true);
    } catch (err) {
      if (err instanceof ApiClientError && (err.code === "phone_required" || err.code === "phone_verification_required")) {
        setPhoneStep(err.code === "phone_required" ? "add" : "verify");
        return;
      }
      setError(
        err instanceof ApiClientError
          ? { code: err.code ?? "", message: err.message }
          : { code: "", message: "Couldn't send that. Try again." },
      );
    } finally {
      setSending(false);
    }
  }

  function onSubmit(e: FormEvent): void {
    e.preventDefault();
    if (!sending) void send();
  }

  const how = (
    <div style={{ display: "flex", gap: 10 }}>
      <Eye size={20} aria-hidden="true" color={color.neutral[600]} style={{ flex: "none", marginTop: 1 }} />
      <p style={note}>
        Ask to see the car. {sellerName} picks a time and place; only then do you both get each other's number. Nothing is
        paid and nothing is held: other buyers can ask too.
      </p>
    </div>
  );

  if (!signedIn) {
    return (
      <div style={{ display: "grid", gap: 12 }}>
        {how}
        <Link
          to={`/sign-in?next=${encodeURIComponent(`/buy/${listingId}`)}`}
          style={{ ...primary, display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}
        >
          Sign in to ask to view
        </Link>
      </div>
    );
  }

  if (sent) {
    return (
      <div role="status" style={{ display: "grid", gap: 10 }}>
        <div style={{ display: "flex", gap: 10 }}>
          <CheckCircle size={20} aria-hidden="true" color="#1B8A5A" style={{ flex: "none", marginTop: 1 }} />
          <p style={note}>
            Request sent. {sellerName} has 7 days to answer. We'll email you, and text you once a time is confirmed.
          </p>
        </div>
        <Link to="/viewings" style={{ font: `600 13.5px/1.3 ${font.sans}`, color: color.ink }}>
          See my viewings
        </Link>
      </div>
    );
  }

  if (!open) {
    return (
      <div style={{ display: "grid", gap: 12 }}>
        {how}
        <button type="button" onClick={() => setOpen(true)} style={primary}>
          Ask to view this car
        </button>
      </div>
    );
  }

  const already = error?.code === "viewing_already_requested";
  return (
    <form onSubmit={onSubmit} style={{ display: "grid", gap: 14 }}>
      {how}
      <label style={{ display: "block" }}>
        <span style={fieldLabel}>DAY</span>
        <select value={day} onChange={(e) => setDay(e.target.value)} style={fieldInput}>
          {days.map((d) => (
            <option key={d.key} value={d.key}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <fieldset style={{ border: "none", margin: 0, padding: 0 }}>
        <legend style={fieldLabel}>TIME OF DAY</legend>
        <div style={{ display: "grid", gap: 6 }}>
          {(Object.keys(SLOT_LABELS) as ViewingSlot[]).map((s) => (
            <label key={s} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, font: `400 14px/1.3 ${font.sans}`, color: color.ink }}>
              <input type="radio" name="slot" value={s} checked={slot === s} onChange={() => setSlot(s)} style={{ width: 18, height: 18 }} />
              {SLOT_LABELS[s]}
            </label>
          ))}
        </div>
      </fieldset>
      <label style={{ display: "block" }}>
        <span style={fieldLabel}>NOTE FOR THE SELLER (OPTIONAL)</span>
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          maxLength={500}
          rows={3}
          placeholder="For example: can I bring a mechanic?"
          style={{ ...fieldInput, height: "auto", padding: "10px 12px", lineHeight: 1.5, resize: "vertical" }}
        />
      </label>

      {error && (
        <div role="alert" style={{ padding: "12px 14px", background: "#FDE7EA", border: "1px solid #F7BDC5", borderRadius: 8, font: `500 13.5px/1.5 ${font.sans}`, color: "#8A1020" }}>
          {already ? (
            <>
              You've already asked to view this car. <Link to="/viewings" style={{ color: "inherit" }}>See my viewings</Link>
            </>
          ) : (
            error.message
          )}
        </div>
      )}

      {phoneStep ? (
        <div>
          <p style={{ ...note, marginBottom: 12 }}>
            {phoneStep === "add"
              ? "Add your phone number first. The seller gets it only once they confirm a viewing."
              : "Confirm your phone number first. The seller gets it only once they confirm a viewing."}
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
        <button type="submit" disabled={sending} style={{ ...primary, opacity: sending ? 0.7 : 1 }}>
          {sending ? "Sending..." : "Send request"}
        </button>
      )}
    </form>
  );
}
