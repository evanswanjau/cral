import { useSyncExternalStore } from "react";

/**
 * The customer site's session state. Since the one-login change
 * (2026-12-05 design, `docs/decisions/identity-auth.md` "One login, two
 * portals") the session itself is an HttpOnly cookie on the API: no token
 * is ever stored or readable here, and one sign-in covers this site and
 * the merchant portal.
 *
 * What this module keeps is only whether we're signed in: `unknown` until
 * `bootstrapSession()` has asked the API (`GET /me`), then `in` or `out`.
 * A non-secret hint in localStorage lets a returning visitor see the
 * signed-in header straight away; the API's answer always wins.
 */

type State = "unknown" | "in" | "out";

const HINT_KEY = "cral_customer_signed_in";
// Tokens from before the cookie change: removed on load (sign in once more).
const LEGACY_KEYS = ["cral_customer_access_token", "cral_customer_refresh_token"];

export const TERMS_VERSION = "2026-08-24";

export function deviceId(): string {
  const KEY = "cral_customer_device_id";
  let id = window.localStorage.getItem(KEY);
  if (!id) {
    id = `dev_${crypto.randomUUID()}`;
    window.localStorage.setItem(KEY, id);
  }
  return id;
}

let state: State = "unknown";
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

function subscribe(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

function hinted(): boolean {
  try {
    return window.localStorage.getItem(HINT_KEY) === "1";
  } catch {
    return false;
  }
}

/** "in" when signed in, "out" when not, "unknown" until the API has said. */
export function useSessionState(): State {
  return useSyncExternalStore(subscribe, () => state, () => "unknown" as State);
}

function signedInSnapshot(): string | null {
  return state === "in" || (state === "unknown" && hinted()) ? "cookie" : null;
}

/**
 * Kept for the many screens that ask "is someone signed in?". Returns a
 * marker, never a token: there is no token on this side any more.
 */
export function useAccessToken(): string | null {
  return useSyncExternalStore(subscribe, signedInSnapshot, () => null);
}

export function getAccessToken(): string | null {
  return signedInSnapshot();
}

export function useIsAuthenticated(): boolean {
  return useAccessToken() !== null;
}

/**
 * Record a sign-in (pass the login or 2FA response) or a sign-out (null).
 * The API has already set or cleared the cookie.
 */
export function setSession(result: unknown): void {
  // A 2FA challenge is an object without `signed_in`: not signed in yet.
  const signedIn = result === true || (typeof result === "object" && result !== null && (result as { signed_in?: boolean }).signed_in === true);
  state = signedIn ? "in" : "out";
  try {
    if (signedIn) window.localStorage.setItem(HINT_KEY, "1");
    else window.localStorage.removeItem(HINT_KEY);
  } catch {
    /* private mode: the hint is only a hint */
  }
  emit();
}

let bootstrapped: Promise<void> | null = null;

/** Ask the API once whether this browser is signed in. */
export function bootstrapSession(probe: () => Promise<unknown>): Promise<void> {
  bootstrapped ??= (async () => {
    try {
      for (const k of LEGACY_KEYS) window.localStorage.removeItem(k);
    } catch {
      /* ignore */
    }
    try {
      await probe();
      setSession(true);
    } catch {
      setSession(null);
    }
  })();
  return bootstrapped;
}
