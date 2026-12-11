import { Link } from "react-router-dom";
import type { NotificationCategory, NotificationPreferenceRow } from "../../lib/notifications-api.js";
import { clean } from "../../lib/payout-view.js";
import {
  ALERTS_LEDE,
  CHANNELS,
  SMS_UNVERIFIED_WORDS,
  lockedWords,
  switchName,
  type ChannelKey,
  type PrefsDraft,
} from "../../lib/notifications-view.js";
import { Switch } from "./Switch.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * The alerts matrix (Phase 7 M9b), props only: a row per category from
 * `GET /merchant/notification-preferences` (labels from the API), an SMS
 * and an email switch each with its own name. A locked channel (payout
 * and reviewer rows, `locked: ["sms"]`) is a disabled switch described by
 * why: "Always sent by SMS" only with a verified phone
 * (`deliverNotification` texts only `phone_verified` numbers); without
 * one it reads off, and every unlocked SMS switch is described by the
 * verify hint. `prefsBody` still sends locked channels on. Not from
 * a canvas file: v2 tokens.
 */
export function AlertMatrix({
  rows,
  draft,
  phoneVerified,
  profileTab,
  online,
  onFlip,
}: {
  rows: NotificationPreferenceRow[];
  draft: PrefsDraft;
  phoneVerified: boolean;
  /** "My profile" or "Business": where the phone is verified. */
  profileTab: string;
  online: boolean;
  onFlip: (category: NotificationCategory, channel: ChannelKey, next: boolean) => void;
}): JSX.Element {
  return (
    <section className="m-vh-card" aria-labelledby="m-set-alerts">
      <h2 className="m-vh-card__title" id="m-set-alerts">
        Alerts
      </h2>
      <p className="m-vh__muted">{ALERTS_LEDE}</p>
      {!phoneVerified && (
        <p className="m-set-hint" id="m-set-alerts-sms-hint">
          {SMS_UNVERIFIED_WORDS}{" "}
          <Link className="m-set-link" to="/settings?tab=business">
            Verify it on the {profileTab} tab
          </Link>
        </p>
      )}
      <ul className="m-set-alerts">
        {rows.map((row) => {
          const d = draft[row.category] ?? { sms: row.sms, email: row.email };
          return (
            <li key={row.category} className="m-set-alert">
              <div className="m-set-line__main">
                <p className="m-set-line__title">{clean(row.label).trim()}</p>
                <p className="m-set-line__sub">{clean(row.body).trim()}</p>
              </div>
              <div className="m-set-alert__chans">
                {CHANNELS.map((ch) => {
                  const locked = row.locked.includes(ch.key);
                  const wordsId = `m-set-alert-${row.category}-${ch.key}-why`;
                  // A locked SMS row reads on only when it is really texted
                  // (a verified phone); the saved body still sends it on.
                  const checked = locked ? (ch.key === "sms" ? phoneVerified : true) : d[ch.key];
                  const describedBy = locked
                    ? wordsId
                    : ch.key === "sms" && !phoneVerified
                      ? "m-set-alerts-sms-hint"
                      : undefined;
                  return (
                    <div key={ch.key} className="m-set-alert__chan">
                      <span className="m-set-alert__chan-label" aria-hidden="true">
                        {ch.label}
                      </span>
                      <Switch
                        checked={checked}
                        label={switchName(row.label, ch.key)}
                        disabled={locked || !online}
                        describedBy={describedBy}
                        onChange={(next) => onFlip(row.category, ch.key, next)}
                      />
                      {locked && (
                        <span className="m-set-alert__why" id={wordsId}>
                          {ch.key === "sms" ? lockedWords(phoneVerified) : "Always sent by email"}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
