import { useId, useState } from "react";
import { Button, Sheet, useOnline } from "@cral/ui/v2";
import "../vehicles/vehicles.css";
import "./payouts.css";

/**
 * "Query this payout" on v2 (Phase 7 M8): the merchant's words to CRAL
 * support (`POST /merchant/payouts/{id}/queries`, audited, support emailed
 * after commit). Mounted only while open; stays open while sending
 * (close is blocked), shows its error inside, the send is off offline.
 * The page holds the words and the Idempotency-Key (`queryAttempt`), so
 * both survive the sheet closing. Offline the send is paused, so the
 * sheet can close. Not from a canvas file: v2 tokens.
 */
export function QuerySheet({
  payoutRef,
  message,
  onMessage,
  pending,
  error,
  onSend,
  onClose,
}: {
  payoutRef: string;
  message: string;
  onMessage: (message: string) => void;
  pending: boolean;
  error: string | null;
  onSend: (message: string) => void;
  onClose: () => void;
}): JSX.Element {
  const online = useOnline();
  const [tried, setTried] = useState(false);
  const errorId = useId();
  // The API's `CreatePayoutQuerySchema`: 1 to 2,000 characters after trimming.
  const empty = message.trim().length === 0;
  const close = () => {
    // A send paused offline never settles until back online: let the sheet close.
    if (!pending || !online) onClose();
  };
  return (
    <Sheet
      open
      onClose={close}
      title="Query this payout"
      description={`Tell CRAL support what looks wrong with ${payoutRef}. They get your message by email.`}
      footer={
        <div className="m-vh-sheet__foot">
          <Button variant="secondary" disabled={pending && online} onClick={close}>
            Back
          </Button>
          <Button
            loading={pending}
            disabled={!online}
            onClick={() => {
              setTried(true);
              if (!empty) onSend(message.trim());
            }}
          >
            Send to CRAL
          </Button>
        </div>
      }
    >
      <div className="m-vh-sheet">
        <label className="m-vh-sheet__text">
          What looks wrong?
          <textarea
            value={message}
            maxLength={2000}
            rows={4}
            data-autofocus
            disabled={pending}
            onChange={(e) => onMessage(e.target.value)}
            aria-invalid={tried && empty ? true : undefined}
            aria-describedby={(tried && empty) || error ? errorId : undefined}
          />
        </label>
        <div role="alert">
          {tried && empty ? (
            <p id={errorId} className="m-vh__error">
              Tell us what looks wrong.
            </p>
          ) : (
            error && (
              <p id={errorId} className="m-vh__error">
                {error}
              </p>
            )
          )}
        </div>
        {!online && <p className="m-vh__muted">You're offline. You can send this when you're back.</p>}
      </div>
    </Sheet>
  );
}
