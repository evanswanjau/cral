import { ApiClientError } from "./api.js";
import { explainedWords } from "./review-view.js";

/**
 * Pure rules for Ops sign-in (Phase 7 O4b): what a failed step says, and
 * whether it ends the attempt. The page holds the state and the calls.
 */

/** A password that was right, waiting for its code. Held in page state only. */
export interface Challenge {
  token: string;
  masked: string;
}

export const OFFLINE_WORDS = "You're offline. Connect to the internet to go on.";
export const UNREACHED_WORDS = "Couldn't reach CRAL. Check your connection and try again.";
export const SERVER_WORDS = "Something went wrong. Try again.";
/** Each step allows 10 tries in a 15 minute window, for any email, known or not. */
export const TOO_MANY_WORDS = "Too many tries. Wait up to 15 minutes, then try again.";
export const EXPIRED_WORDS = "That sign-in attempt expired. Enter your password again.";

function failedWords(err: unknown): string {
  if (!(err instanceof ApiClientError)) return UNREACHED_WORDS;
  if (err.code === "rate_limited") return TOO_MANY_WORDS;
  return explainedWords(err, SERVER_WORDS);
}

/** Step 1 failed. One line for a wrong email or a wrong password: it never says which. */
export function passwordErrorWords(err: unknown): string {
  if (err instanceof ApiClientError && err.code === "invalid_admin_credentials") {
    return "That email and password do not match.";
  }
  return failedWords(err);
}

/**
 * Step 2 failed. `admin_challenge_expired` (10 minutes, or five wrong
 * codes: the API gives one code for both) ends the attempt and goes back
 * to the password. Anything else stays on the code.
 */
export function codeOutcome(err: unknown): { words: string; startAgain: boolean; wrongCode: boolean } {
  const code = err instanceof ApiClientError ? err.code : null;
  if (code === "admin_challenge_expired") return { words: EXPIRED_WORDS, startAgain: true, wrongCode: false };
  return { words: failedWords(err), startAgain: false, wrongCode: code === "admin_two_factor_invalid" };
}

/**
 * One sign-in call at a time. Start over abandons the one on its way:
 * whatever it answers then is dropped, a good code included, so it can't
 * sign anyone in or move the step.
 */
export interface Attempts {
  /** A new attempt; the function says whether it is still the one wanted. */
  start: () => () => boolean;
  abandon: () => void;
}

export function createAttempts(): Attempts {
  let latest = 0;
  return {
    start: () => {
      const mine = ++latest;
      return () => mine === latest;
    },
    abandon: () => void (latest += 1),
  };
}

export async function runAttempt<T>(
  attempts: Attempts,
  call: () => Promise<T>,
  on: { done: (result: T) => void; failed: (err: unknown) => void; settled: () => void },
): Promise<void> {
  const wanted = attempts.start();
  try {
    const result = await call();
    if (wanted()) on.done(result);
  } catch (err) {
    if (wanted()) on.failed(err);
  } finally {
    if (wanted()) on.settled();
  }
}

/** Where the code went. It lasts 10 minutes (`CHALLENGE_TTL_MINUTES` in the API). */
export function codeSentWords(masked: string): string {
  return `We texted a 6-digit code to ${masked}. It expires in 10 minutes.`;
}
