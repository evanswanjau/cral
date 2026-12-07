import { useRef, useState } from "react";
import { CodeInput } from "@cral/ui";
import { Button, StatusBadge } from "@cral/ui/v2";
import { ApiClientError } from "../../lib/api.js";
import { enterDriverCode, ownerName, type BookingDetail } from "../../lib/bookings-api.js";
import { firstName } from "./TripBlocks.js";
import "./trip.css";

/**
 * A driver-only job starts from the hirer's side (DR4), on v2 in Phase 7
 * C6. Once it is paid the driver is texted a 4-digit code; when they meet,
 * the driver reads it out and the hirer types it here. The code never
 * reaches this page, only whether one is waiting. v1 `CodeInput` stays:
 * v2 has no code field.
 */
export function DriverCode({ booking, onChanged }: { booking: BookingDetail; onChanged: () => Promise<void> }): JSX.Element | null {
  const [code, setCode] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(false);

  const pickup = booking.handovers.find((h) => h.kind === "pickup");
  if (!pickup || pickup.code_holder !== "driver") return null;
  if (pickup.state !== "otp_sent" && pickup.state !== "failed") return null;
  const driver = firstName(booking.driver?.display_name ?? "", "your driver");

  if (pickup.state === "failed") {
    return (
      <section className="cral-trip__card cral-trip__card--warn" aria-labelledby="trip-code">
        <div>
          <StatusBadge tone="rejected" label="Code locked" />
        </div>
        <h2 id="trip-code" className="cral-trip__card-h">
          Too many wrong codes
        </h2>
        <p className="cral-trip__text">
          The code no longer works. Ask {ownerName(booking)} to start the handover again; you'll get a new code by email.
        </p>
      </section>
    );
  }

  const send = async (value: string) => {
    if (inFlight.current) return;
    setError(null);
    if (!/^\d{4}$/.test(value)) {
      setError(`Enter the 4-digit code ${driver} reads out.`);
      return;
    }
    inFlight.current = true;
    setSending(true);
    try {
      await enterDriverCode(booking.id, value);
      await onChanged();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Couldn't check that code. Try again.");
      setCode("");
      // A wrong code may have spent the last try: show where it stands.
      await onChanged();
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return (
    <section className="cral-trip__card" aria-labelledby="trip-code">
      <div>
        <StatusBadge tone="pending" label="Start the job" />
      </div>
      <h2 id="trip-code" className="cral-trip__card-h">
        Meet {driver}, then enter their code
      </h2>
      <p className="cral-trip__text">We texted {driver} a 4-digit code. Ask them to read it out, and type it here.</p>
      <label htmlFor="driver-code" className="cral-trip__label">
        {driver}'s code
      </label>
      <CodeInput
        id="driver-code"
        label={`${driver}'s code`}
        length={4}
        value={code}
        onChange={setCode}
        onComplete={(value) => void send(value)}
        disabled={sending}
        invalid={!!error}
      />
      {error && (
        <p className="cral-trip__error" role="alert">
          {error}
        </p>
      )}
      <Button size="lg" block loading={sending} disabled={sending} onClick={() => void send(code)}>
        Start the job
      </Button>
    </section>
  );
}
