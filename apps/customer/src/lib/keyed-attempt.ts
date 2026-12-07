import { ApiClientError } from "./api.js";

/**
 * One keyed POST, however many times it is tapped (Phase 7 C3).
 *
 * - A tap while a request is in flight gets that same request back: one
 *   request, one `Idempotency-Key`.
 * - The key outlives a failure that may have reached the server (network,
 *   5xx, 429, 409 `idempotency_in_progress`), so the next tap is the same
 *   attempt, not a new one. `POST /bookings` stores its 201 and replays it,
 *   so a lost response never becomes a second booking.
 * - It is dropped on any other 4xx (the server refused it) and on
 *   `reset()`, which the pay panel calls once a prompt has timed out,
 *   failed or been cancelled, so "Try again" is a new attempt.
 *
 * Note: `POST /bookings/{id}/pay` does not store its response, so a
 * finished pay key is not replayed; a second prompt is stopped by the
 * server's in-flight rule instead (`openapi/payments.yaml`).
 */
export interface KeyedAttempt<T> {
  run(): Promise<T>;
  reset(): void;
  currentKey(): string | null;
}

function randomKey(): string {
  return typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** True when the server may have acted on the request, so its key must be kept. */
export function keepsKey(e: unknown): boolean {
  if (!(e instanceof ApiClientError)) return true;
  if (e.code === "idempotency_in_progress") return true;
  return e.status === 0 || e.status === 429 || e.status >= 500;
}

export function createKeyedAttempt<T>(send: (key: string) => Promise<T>, newKey: () => string = randomKey): KeyedAttempt<T> {
  let key: string | null = null;
  let inflight: Promise<T> | null = null;
  return {
    run() {
      if (inflight) return inflight;
      if (!key) key = newKey();
      const p = send(key).then(
        (v) => {
          inflight = null;
          return v;
        },
        (e: unknown) => {
          inflight = null;
          if (!keepsKey(e)) key = null;
          throw e;
        },
      );
      inflight = p;
      return p;
    },
    reset() {
      key = null;
    },
    currentKey() {
      return key;
    },
  };
}
