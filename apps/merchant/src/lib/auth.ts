import { useSyncExternalStore } from "react";
import { queryClient } from "./query-client.js";

/**
 * The merchant portal's session state. Since the one-login change
 * (2026-12-05 design, `docs/decisions/identity-auth.md` "One login, two
 * portals") the session is an HttpOnly cookie on the API, shared with the
 * customer site: no token is stored or readable here, and a customer who
 * is signed in there arrives here signed in.
 *
 * This module keeps whether we're signed in (`unknown` until
 * `bootstrapSession()` has asked `GET /me`, then `in` or `out`) and who,
 * for the per-user onboarding draft. "Keep me signed in" is sent with the
 * sign-in and decides the refresh cookie's lifetime on the API.
 *
 * The one exception is an assist session (an agent helping a merchant,
 * PR AG3): its one-hour token arrives in the URL fragment and is kept for
 * this tab only, sent as a Bearer header. It never refreshes.
 */

type State = "unknown" | "in" | "out";

const HINT_KEY = "cral_merchant_signed_in";
const ASSIST_KEY = "cral_merchant_assist_token";
// Tokens from before the cookie change: removed on load (sign in once more).
const LEGACY_KEYS = ["cral_merchant_access_token", "cral_merchant_refresh_token", "cral_merchant_remember_me"];

let state: State = "unknown";
let userId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** The assist token for this tab, if an agent's assist session is running. */
export function getAssistToken(): string | null {
  return safe(() => window.sessionStorage.getItem(ASSIST_KEY), null);
}

export function setAssistToken(token: string | null): void {
  safe(() => (token ? window.sessionStorage.setItem(ASSIST_KEY, token) : window.sessionStorage.removeItem(ASSIST_KEY)), undefined);
  queryClient.clear();
  state = token ? "in" : state;
  emit();
}

function signedInSnapshot(): string | null {
  if (getAssistToken()) return "assist";
  return state === "in" || (state === "unknown" && safe(() => window.localStorage.getItem(HINT_KEY) === "1", false)) ? "cookie" : null;
}

export function useSessionState(): State {
  return useSyncExternalStore(subscribe, () => (getAssistToken() ? "in" : state), () => "unknown" as State);
}

/** A signed-in marker, never a token (kept for the screens that ask). */
export function useAccessToken(): string | null {
  return useSyncExternalStore(subscribe, signedInSnapshot, () => null);
}

export function useIsAuthenticated(): boolean {
  return useAccessToken() !== null;
}

export function getAccessToken(): string | null {
  return signedInSnapshot();
}

export function getCurrentUserId(): string | null {
  return userId;
}

/**
 * Record a sign-in (pass the sign-in or 2FA response, or `true`) or a
 * sign-out (null). The API has already set or cleared the cookie. Every
 * change empties the query cache, so one account's data never shows in
 * the next.
 */
export function setSession(result: unknown): void {
  const signedIn =
    result === true || (typeof result === "object" && result !== null && (result as { signed_in?: boolean }).signed_in === true);
  queryClient.clear();
  state = signedIn ? "in" : "out";
  const id = (result as { user?: { id?: string } } | null)?.user?.id;
  userId = signedIn ? (id ?? userId) : null;
  if (!signedIn) safe(() => window.sessionStorage.removeItem(ASSIST_KEY), undefined);
  safe(() => (signedIn ? window.localStorage.setItem(HINT_KEY, "1") : window.localStorage.removeItem(HINT_KEY)), undefined);
  emit();
}

let bootstrapped: Promise<void> | null = null;

/** Ask the API once whether this browser is signed in (and as whom). */
export function bootstrapSession(probe: () => Promise<{ id: string }>): Promise<void> {
  bootstrapped ??= (async () => {
    safe(() => LEGACY_KEYS.forEach((k) => window.localStorage.removeItem(k)), undefined);
    try {
      const me = await probe();
      userId = me.id;
      state = "in";
      safe(() => window.localStorage.setItem(HINT_KEY, "1"), undefined);
    } catch {
      state = "out";
      userId = null;
      safe(() => window.localStorage.removeItem(HINT_KEY), undefined);
    }
    emit();
  })();
  return bootstrapped;
}
