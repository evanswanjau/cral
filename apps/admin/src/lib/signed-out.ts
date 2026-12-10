import { useSyncExternalStore } from "react";

/**
 * Why the last session ended, as words for the sign-in page (Phase 7
 * O4b). Memory only: nothing is stored, and a reload drops it.
 * `lib/api.ts` records it when the API refuses a refresh, after the
 * session is already cleared, so nothing waits on it.
 */

const ENDED = "Your session has ended. Sign in again.";
const WORDS: Record<string, string> = {
  idle_timeout_2fa_required: "You were signed out after 20 minutes idle. Sign in again.",
  admin_session_expired: ENDED,
  invalid_refresh_token: ENDED,
};

/** The words for a refused refresh's code; null for a code that says nothing about the session. */
export function signedOutWords(code: unknown): string | null {
  return typeof code === "string" && Object.hasOwn(WORDS, code) ? WORDS[code]! : null;
}

let words: string | null = null;
/** The person pressed Sign out: nothing is noted until the next sign-in. */
let onPurpose = false;
/** Moves on with every clear, so an answer read late is dropped. */
let generation = 0;
const listeners = new Set<() => void>();

function set(next: string | null): void {
  if (next === words) return;
  words = next;
  for (const l of listeners) l();
}

/** Reads a refused refresh's error code. Never throws. */
export async function noteSignedOut(res: Pick<Response, "json">): Promise<void> {
  if (onPurpose) return;
  const mine = generation;
  const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  if (mine === generation) set(signedOutWords(body?.error?.code));
}

/** A new sign-in: forget why the last session ended. */
export function clearSignedOut(): void {
  onPurpose = false;
  generation += 1;
  set(null);
}

/** Call before signing out on purpose: its own refused refresh is no news. */
export function markSigningOut(): void {
  clearSignedOut();
  onPurpose = true;
}

export function getSignedOut(): string | null {
  return words;
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function useSignedOut(): string | null {
  return useSyncExternalStore(subscribe, getSignedOut, getSignedOut);
}
