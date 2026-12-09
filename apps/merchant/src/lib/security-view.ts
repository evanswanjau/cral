import { clean, nairobiDate, nairobiDayKey, runDate } from "./payout-view.js";
import type { SessionRow, TwoFactorState } from "./auth-api.js";
import type { MerchantProfile } from "./settings-api.js";

/**
 * The words and rules of Settings -> Security (Phase 7 M9b), kept pure so
 * they are tested. Same calls and bodies as v1; each sentence is backed
 * by `apps/api/src/modules/auth/service.ts`: `login` (a code at every
 * password sign-in while 2FA is on), `getTwoFactorState`, `enable2fa`,
 * `disable2fa` (password only), `changePassword`, `listSessions`,
 * `revokeAllOtherSessions`, `requestAccountDeletion` and
 * `runAccountDeletionSweep`; `modules/payouts/schedule.ts`
 * (`cutDuePayoutRuns`, active users only). Merchant copy is "-" only.
 */

// ---------------------------------------------------------------------
// Password
// ---------------------------------------------------------------------

/** `ChangePasswordSchema` (modules/auth/schemas.ts): `new_password: z.string().min(10)`. */
export const PASSWORD_MIN = 10;

/** The update is offered once the current password is typed and the new one meets the API's minimum. */
export function passwordReady(current: string, next: string): boolean {
  return current.length >= 1 && next.length >= PASSWORD_MIN;
}

export const PASSWORD_HINT = `At least ${PASSWORD_MIN} characters, one you don't use anywhere else.`;

/** After `POST /auth/password/change`: every other session is signed out (`sessions_revoked`). */
export function passwordDoneWords(sessionsRevoked: number): string {
  if (sessionsRevoked <= 0) return "Password changed.";
  return `Password changed. ${sessionsRevoked} other ${sessionsRevoked === 1 ? "device was" : "devices were"} signed out.`;
}

// ---------------------------------------------------------------------
// SMS code at sign-in
// ---------------------------------------------------------------------

/**
 * The line under the 2FA switch. On: the masked number from
 * `GET /auth/2fa` (`two_factor_phone`), never the profile's phone, which
 * an approved phone change can move without moving the second factor.
 * `login` asks for a code at every password sign-in while it is on.
 * Off: an offer, or verify first (`enable2fa` is 422
 * `phone_not_verified` without a verified phone).
 */
export function twoFactorWords(
  state: Pick<TwoFactorState, "enabled" | "masked_destination">,
  phoneVerified: boolean,
): { line: string; verifyFirst: boolean } {
  if (state.enabled) {
    const masked = clean(state.masked_destination).trim();
    return { line: `A code is texted to ${masked || "your phone"} every time you sign in.`, verifyFirst: false };
  }
  if (phoneVerified) return { line: "Add a texted code to your password every time you sign in.", verifyFirst: false };
  return { line: "Verify your phone number first. The code is texted to it.", verifyFirst: true };
}

/** The switch can turn 2FA on only with a verified phone; when on, it opens the password step. */
export function canToggleTwoFactor(enabled: boolean, phoneVerified: boolean): boolean {
  return enabled || phoneVerified;
}

// ---------------------------------------------------------------------
// Where you are signed in
// ---------------------------------------------------------------------

/** A readable browser name from the raw user agent the API returns. */
export function deviceWords(ua: string | null): string {
  if (!ua) return "Browser";
  const tablet = /iPad|Tablet/i.test(ua);
  const mobile = !tablet && /Mobi|Android|iPhone/i.test(ua);
  const name = /Edg/i.test(ua)
    ? "Edge"
    : /OPR|Opera/i.test(ua)
      ? "Opera"
      : /Firefox/i.test(ua)
        ? "Firefox"
        : /Chrome|CriOS/i.test(ua)
          ? "Chrome"
          : /Safari/i.test(ua)
            ? "Safari"
            : "Browser";
  return tablet ? `${name} on a tablet` : mobile ? `${name} on a phone` : name;
}

/** "Active now" within five minutes, else the Nairobi day and time it was last seen; "" for a bad date. */
export function seenWords(iso: string, now: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  if (now.getTime() - t < 5 * 60 * 1000) return "Active now";
  const hhmm = new Date(t + 3 * 60 * 60 * 1000).toISOString().slice(11, 16);
  return `Last seen ${runDate(nairobiDayKey(iso))}, ${hhmm}`;
}

/** This device and how many others are signed in (`listSessions`, `is_current`). */
export function sessionWords(rows: SessionRow[]): { current: SessionRow | null; others: number; line: string } {
  const current = rows.find((s) => s.is_current) ?? null;
  const others = rows.filter((s) => !s.is_current).length;
  const line =
    others === 0
      ? "This is the only device signed in."
      : `Also signed in on ${others} other ${others === 1 ? "device" : "devices"}.`;
  return { current, others, line };
}

/** After `POST /auth/sessions/revoke-all` (`revoked`). */
export function revokedWords(revoked: number): string {
  if (revoked <= 0) return "No other devices were signed in.";
  return `Signed out on ${revoked} other ${revoked === 1 ? "device" : "devices"}.`;
}

// ---------------------------------------------------------------------
// Close account
// ---------------------------------------------------------------------

/** The name typed to confirm: the company's, else the person's (v1 parity; empty when unknown). */
export function confirmName(p: Pick<MerchantProfile, "owner_type" | "company_name" | "first_name" | "surname">): string {
  if (p.owner_type === "company") return clean(p.company_name).trim();
  return [p.first_name, p.surname].map((s) => clean(s).trim()).filter(Boolean).join(" ");
}

/** v1 parity: no name to type confirms at once; otherwise trimmed and case-insensitive. */
export function canConfirm(typed: string, name: string): boolean {
  const target = name.trim();
  return target.length === 0 || typed.trim().toLowerCase() === target.toLowerCase();
}

/** Matches M9a's closing banner: `cutDuePayoutRuns` cuts runs for active users only. */
export const CLOSING_PAYOUT_WORDS = "No new payout runs are scheduled while your account is closing.";

/**
 * The close-account card and its confirm. Backed by
 * `requestAccountDeletion` (other sessions revoked, 30 days to keep it)
 * and `runAccountDeletionSweep` (the sign-in, email and phone on the user
 * row are removed; the merchant, listings and bookings are kept, so no
 * listing, payout or "everything is removed" claim).
 */
export function closeAccountWords(
  status: MerchantProfile["account_status"],
  scheduledAt: string | null,
): { title: string; lines: string[] } {
  if (status === "pending_deletion") {
    const when = scheduledAt ? `on ${nairobiDate(scheduledAt)}` : "30 days after you asked";
    return {
      title: "This account is closing",
      lines: [`Your sign-in, email and phone number are removed ${when}. Keep the account before then to stop it.`, CLOSING_PAYOUT_WORDS],
    };
  }
  return {
    title: "Close this account",
    lines: [
      "Other devices are signed out at once. You have 30 days to sign in and keep the account; after that your sign-in, email and phone number are removed.",
      `${CLOSING_PAYOUT_WORDS} Close it after your last payout.`,
    ],
  };
}
