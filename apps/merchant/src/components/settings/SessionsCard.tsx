import { Button, ErrorState, Skeleton } from "@cral/ui/v2";
import type { SessionRow } from "../../lib/auth-api.js";
import { deviceWords, seenWords, sessionWords } from "../../lib/security-view.js";
import { clean } from "../../lib/payout-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * "Where you are signed in" (Phase 7 M9b), props only: this device and a
 * count of the others (`GET /auth/sessions`), and "Sign out everywhere
 * else" (`POST /auth/sessions/revoke-all`, every session but this one).
 * Own skeleton and error. Not from a canvas file: v2 tokens.
 */
export function SessionsCard({
  rows,
  loading,
  failed,
  online,
  revoking,
  now,
  onRetry,
  onRevokeAll,
}: {
  rows: SessionRow[] | undefined;
  loading: boolean;
  failed: boolean;
  online: boolean;
  revoking: boolean;
  now?: Date | undefined;
  onRetry: () => void;
  onRevokeAll: () => void;
}): JSX.Element {
  let body: JSX.Element;
  let others = 0;
  if (!rows) {
    if (failed && online) body = <ErrorState title="Your devices didn't load" onRetry={onRetry} />;
    else if (loading) body = <Skeleton h={56} r={10} />;
    else body = <p className="m-vh__muted">You're offline. Your devices load when you're back.</p>;
  } else {
    const s = sessionWords(rows);
    others = s.others;
    body = (
      <>
        {s.current && (
          <div className="m-set-line">
            <div className="m-set-line__main">
              <p className="m-set-line__title">{clean(s.current.device).trim() || "This device"}</p>
              <p className="m-set-line__sub">
                {[deviceWords(s.current.user_agent), seenWords(s.current.last_seen_at, now)].filter(Boolean).join(", ")}
              </p>
            </div>
            <span className="m-set-tag">This device</span>
          </div>
        )}
        <p className="m-vh__muted">{s.line}</p>
      </>
    );
  }
  return (
    <section className="m-vh-card" aria-labelledby="m-set-sessions" aria-busy={loading || undefined}>
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title" id="m-set-sessions">
          Where you are signed in
        </h2>
        {rows && others > 0 && (
          <Button variant="secondary" size="sm" loading={revoking} disabled={!online} onClick={onRevokeAll}>
            Sign out everywhere else
          </Button>
        )}
      </div>
      {body}
    </section>
  );
}
