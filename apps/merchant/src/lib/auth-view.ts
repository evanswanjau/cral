import { ApiClientError } from "./api.js";

/**
 * Pure rules for the merchant auth pages on v2 (Phase 7 M10d): sign-in
 * and its 2FA step, create account, forgot and reset password, and the
 * assist landing. No call, no state: the pages hold those, and the
 * components in `components/auth/` take props only.
 */

/** The API's own words only for an explained 4xx (an API envelope); else the friendly line. */
export function explainedWords(err: unknown, fallback: string): string {
  return err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error" ? err.message : fallback;
}

/** Shown under the form while offline; the network buttons are off. */
export const OFFLINE_WORDS = "You're offline. Connect to the internet to go on.";

/**
 * A failed password sign-in. Two codes have the merchant's own words
 * (a lock lasts `LOCKOUT_MINUTES`, 15, in the API's auth service):
 * the API's `invalid_credentials` message says "phone or email" (it is
 * shared with the customer site), and the merchant form is email only.
 */
export function signInErrorWords(err: unknown): string {
  if (err instanceof ApiClientError && err.code === "account_locked") {
    return "Too many failed attempts. Try again in 15 minutes, or reset your password.";
  }
  if (err instanceof ApiClientError && err.code === "invalid_credentials") {
    return "That email and password don't match.";
  }
  return explainedWords(err, "Something went wrong. Please try again.");
}

export interface Challenge {
  id: string;
  masked: string;
  channel: "sms" | "email";
}

/** The 2FA step's heading and line: where the code went. The challenge lasts 10 minutes (`TWO_FACTOR_TTL_MINUTES`). */
export function twoFactorWords(challenge: Pick<Challenge, "masked" | "channel">): { heading: string; subheading: string } {
  const how = challenge.channel === "email" ? "emailed" : "texted";
  return {
    heading: "Enter your code",
    subheading: `We ${how} a 6-digit code to ${challenge.masked}. It expires in 10 minutes.`,
  };
}

/** After a resend: the new challenge replaces the old one, and this says where it went. */
export function resentWords(channel: "sms" | "email", masked: string): string {
  return channel === "email" ? `Sent a code to ${masked}.` : `Texted a new code to ${masked}.`;
}

/**
 * A failed 2FA code. `two_factor_challenge_expired` ends the attempt:
 * the challenge is cleared and the password form comes back.
 */
export function twoFactorErrorOutcome(err: unknown): { words: string; clearChallenge: boolean } {
  if (err instanceof ApiClientError && err.code === "two_factor_challenge_expired") {
    return { words: "That sign-in attempt expired. Enter your password again.", clearChallenge: true };
  }
  return { words: explainedWords(err, "That code didn't work. Try again."), clearChallenge: false };
}

/** A failed sign-up step. `account_exists` is one login for buying and selling, so it says sign in. */
export function createAccountErrorWords(err: unknown, fallback: string): string {
  if (err instanceof ApiClientError && err.code === "account_exists") {
    return "You already have a CRAL account with this email. Sign in with it: the same account works for buying and selling.";
  }
  return explainedWords(err, fallback);
}

export type ResetView = "checking" | "retry" | "form" | "expired" | "done";
/**
 * `/auth/password/reset/check`'s answer: not back yet, refused (an
 * explained 4xx: the link is dead), unreachable (no network or a 5xx: the
 * link may be fine), or its `valid`.
 */
export type ResetCheck = { valid: boolean } | "refused" | "unreachable" | undefined;

/** A failed check: only an API 4xx says the link is dead; a network failure or 5xx says nothing about it. */
export function resetCheckFailure(err: unknown): "refused" | "unreachable" {
  return err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error" ? "refused" : "unreachable";
}

/**
 * Where the reset page stands before a submit. Only a `?token=` link can
 * reset: no token is an expired link. The check runs first, so a dead
 * link says so before anyone types a password. A check that couldn't
 * reach CRAL, or hasn't run because the device is offline, is "retry",
 * never "expired".
 */
export function resetLinkState(token: string | null, check: ResetCheck, online = true): ResetView {
  if (!token) return "expired";
  if (check === undefined) return online ? "checking" : "retry";
  if (check === "unreachable") return "retry";
  if (check === "refused") return "expired";
  return check.valid ? "form" : "expired";
}

/**
 * Forgot password always says "sent" once the API answered, whatever it
 * answered (it never says whether the account exists). Only a call that
 * never reached it (no `ApiClientError`) stays on the form to try again.
 */
export function forgotOutcome(err: unknown): "sent" | "retry" {
  return err instanceof ApiClientError ? "sent" : "retry";
}
export const FORGOT_RETRY_WORDS = "Couldn't reach CRAL. Check your connection and try again.";

/** A failed reset submit: an expired token goes to the expired view, else words. */
export function resetErrorOutcome(err: unknown): { expired: true } | { expired: false; words: string } {
  if (err instanceof ApiClientError && err.code === "reset_token_expired") return { expired: true };
  return { expired: false, words: explainedWords(err, "Something went wrong. Please try again.") };
}

/** The done view's note: how many other sessions the reset ended. */
export function revokedWords(revoked: number): string {
  return revoked > 0 ? `Signed out of ${revoked} other ${revoked === 1 ? "device" : "devices"}` : "Signed out everywhere else";
}

/**
 * The assist landing when it can't go on. The token is a 1-hour bearer
 * token (`ASSIST_TTL_SECONDS`) with no single-use check, so the words say
 * one hour, not "once".
 */
export function assistWords(ended: boolean): { heading: string; subheading: string } {
  return ended
    ? {
        heading: "You've stopped filling this in",
        subheading:
          "Everything you added is saved for the owner. They add their payout details, accept the terms and send it for review from their own account.",
      }
    : {
        heading: "That link didn't work",
        subheading:
          "An assist link works for one hour. Go back to My merchants in CRAL Ops and start again with a new code.",
      };
}
