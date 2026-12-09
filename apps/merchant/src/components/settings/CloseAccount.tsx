import { Button, Field } from "@cral/ui/v2";
import type { MerchantProfile } from "../../lib/settings-api.js";
import { closeAccountWords } from "../../lib/security-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * The close-account card (Phase 7 M9b), props only. Closing is
 * `POST /auth/account/deletion` (asked first, in a Sheet the page owns,
 * with `CloseAccountConfirm` inside); keeping it is
 * `DELETE /auth/account/deletion`. Only what the API does is said: other
 * devices are signed out, 30 days to keep it, then the sign-in, email and
 * phone are removed; no new payout runs while it is closing
 * (`cutDuePayoutRuns`). No listing or payout promise. Not from a canvas
 * file: v2 tokens.
 */
export function CloseAccount({
  status,
  scheduledAt,
  online,
  keeping,
  onClose,
  onKeep,
}: {
  status: MerchantProfile["account_status"];
  scheduledAt: string | null;
  online: boolean;
  keeping: boolean;
  onClose: () => void;
  onKeep: () => void;
}): JSX.Element {
  const pending = status === "pending_deletion";
  const words = closeAccountWords(status, scheduledAt);
  return (
    <section className="m-vh-card m-set-close" aria-labelledby="m-set-close">
      <h2 className="m-vh-card__title" id="m-set-close">
        {words.title}
      </h2>
      {words.lines.map((l) => (
        <p key={l} className="m-set-close__text">
          {l}
        </p>
      ))}
      <div>
        {pending ? (
          <Button variant="secondary" loading={keeping} disabled={!online} onClick={onKeep}>
            Keep my account
          </Button>
        ) : (
          <Button variant="danger" disabled={!online} onClick={onClose}>
            Close account
          </Button>
        )}
      </div>
      {!online && <p className="m-vh__muted">You're offline. You can do this when you're back.</p>}
    </section>
  );
}

/** The confirm's body: the same words, and the name typed in a labelled field when there is one (v1 parity). */
export function CloseAccountConfirm({
  name,
  typed,
  onTyped,
}: {
  name: string;
  typed: string;
  onTyped: (v: string) => void;
}): JSX.Element {
  const words = closeAccountWords("active", null);
  return (
    <div className="m-vh-sheet">
      {words.lines.map((l) => (
        <p key={l}>{l}</p>
      ))}
      {name && (
        <Field
          label={`Type ${name} to confirm`}
          value={typed}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => onTyped(e.target.value)}
        />
      )}
    </div>
  );
}
