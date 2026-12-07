import type { Session } from "../../lib/auth-api.js";
import "./account.css";

/**
 * Where the account is signed in (`GET /auth/sessions`), props only so it
 * is tested as markup (Phase 7 C6). The device in use has no "Sign out"
 * of its own: signing out here is the account menu's, or "Sign out
 * everywhere". "This device" is plain text, not a trust badge.
 */

const when = (iso: string): string =>
  new Date(iso).toLocaleString("en-KE", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function SessionList({
  sessions,
  revoking,
  onRevoke,
}: {
  sessions: Session[];
  /** The session being signed out, if any. */
  revoking: string | null;
  onRevoke: (id: string) => void;
}): JSX.Element {
  return (
    <ul className="cral-acct__list">
      {sessions.map((s) => (
        <li key={s.id} className="cral-row">
          <div className="cral-row__top">
            <div className="cral-row__main">
              <h3 className="cral-row__title">{s.device}</h3>
              <p className="cral-row__meta">
                {s.is_current ? "This device" : `Last active ${when(s.last_seen_at)}`}
                {s.approximate_location ? ` · ${s.approximate_location}` : ""}
              </p>
            </div>
            {!s.is_current && (
              <button type="button" className="cral-textbtn" disabled={revoking !== null} onClick={() => onRevoke(s.id)}>
                {revoking === s.id ? "Signing out..." : "Sign out"}
              </button>
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
