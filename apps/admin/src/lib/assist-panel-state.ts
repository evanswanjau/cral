import { LINK_MS, LINK_OVER_WORDS, type AssistFailure } from "./agent-forms-view.js";

/**
 * The "Fill in onboarding" panel's state (Phase 7 O5c), a pure reducer.
 * It holds the owner's code and the assist link, so it lives in the open
 * panel only: never in React Query, storage or a log. Closing empties it,
 * and an answer to anything but the latest press is dropped.
 */
export interface AssistState {
  open: boolean;
  /** Counts presses and closes; an answer carries the one it belongs to. */
  attempt: number;
  busy: "send" | "confirm" | null;
  challenge: { id: string; to: string; resent: boolean } | null;
  code: string;
  wrongCode: boolean;
  link: { url: string; expiresAt: string } | null;
  /** `id` is new for each failure, so the same words twice are announced twice. */
  alert: { id: number; words: string; takeFocus: boolean } | null;
}

export const ASSIST_IDLE: AssistState = {
  open: true,
  attempt: 0,
  busy: null,
  challenge: null,
  code: "",
  wrongCode: false,
  link: null,
  alert: null,
};

export type AssistEvent =
  /** The panel opened, or it is now another owner's. */
  | { type: "open" }
  | { type: "close" }
  | { type: "code"; value: string }
  | { type: "send" }
  | { type: "confirm" }
  | { type: "sent"; attempt: number; id: string; to: string }
  | { type: "accepted"; attempt: number; url: string; expiresAt: string }
  | { type: "failed"; attempt: number; failure: AssistFailure }
  /** The link's session has ended. */
  | { type: "over" };

/** A refused press or a late answer returns the same object, so the caller can tell. */
export function assistStep(s: AssistState, e: AssistEvent): AssistState {
  if (e.type === "open") return { ...ASSIST_IDLE, attempt: s.attempt + 1 };
  if (e.type === "close") return { ...ASSIST_IDLE, open: false, attempt: s.attempt + 1 };
  if (!s.open) return s;
  switch (e.type) {
    case "code":
      return { ...s, code: e.value, wrongCode: false };
    case "send":
    case "confirm":
      if (s.busy) return s;
      if (e.type === "confirm" && (!s.challenge || s.code.length !== 6)) return s;
      return { ...s, busy: e.type, attempt: s.attempt + 1, alert: null, wrongCode: false };
    case "over":
      if (!s.link) return s;
      return { ...s, link: null, alert: { id: s.attempt, words: LINK_OVER_WORDS, takeFocus: false } };
    case "sent":
      if (e.attempt !== s.attempt) return s;
      return { ...s, busy: null, code: "", challenge: { id: e.id, to: e.to, resent: s.challenge !== null } };
    case "accepted":
      if (e.attempt !== s.attempt) return s;
      return { ...s, busy: null, code: "", challenge: null, link: { url: e.url, expiresAt: e.expiresAt } };
    case "failed": {
      if (e.attempt !== s.attempt) return s;
      const { words, startOver, wrongCode, clearCode } = e.failure;
      return {
        ...s,
        busy: null,
        challenge: startOver ? null : s.challenge,
        code: startOver || clearCode ? "" : s.code,
        wrongCode,
        // A wrong code puts focus back in the boxes instead.
        alert: { id: s.attempt, words, takeFocus: !wrongCode },
      };
    }
  }
}

/** How long to keep the link: until the API's `expires_at`, an hour at most. A time already past means this clock is wrong. */
export function linkLifeMs(expiresAt: string, now: number): number {
  const left = Date.parse(expiresAt) - now;
  return left > 0 ? Math.min(left, LINK_MS) : LINK_MS;
}
