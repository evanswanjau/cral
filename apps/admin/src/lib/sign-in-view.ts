import { ApiClientError } from "./api.js";
import { explainedWords } from "./review-view.js";

/**
 * Pure rules for Portal sign-in (Phase 7 O4b): what a failed sign-in
 * says. The page holds the state and the call.
 */

export const OFFLINE_WORDS = "You're offline. Connect to the internet to go on.";
export const UNREACHED_WORDS = "Couldn't reach CRAL. Check your connection and try again.";
export const SERVER_WORDS = "Something went wrong. Try again.";
/** 10 tries in a 15 minute window, for any email, known or not. */
export const TOO_MANY_WORDS = "Too many tries. Wait up to 15 minutes, then try again.";

function failedWords(err: unknown): string {
  if (!(err instanceof ApiClientError)) return UNREACHED_WORDS;
  if (err.code === "rate_limited") return TOO_MANY_WORDS;
  return explainedWords(err, SERVER_WORDS);
}

/** One line for a wrong email or a wrong password: it never says which. */
export function passwordErrorWords(err: unknown): string {
  if (err instanceof ApiClientError && err.code === "invalid_admin_credentials") {
    return "That email and password do not match.";
  }
  return failedWords(err);
}
