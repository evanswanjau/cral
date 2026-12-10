import type { PayoutRunDetail } from "./payouts-api.js";
import {
  PAID_WORDS,
  SHEET_CHANGED_WORDS,
  SHEET_CHECK_FAILED_WORDS,
  attemptAdded,
  isOpenRun,
  isRetry,
  payAnswer,
  payBase,
  payable,
  type PayBase,
  type PayRefusal,
} from "./payouts-view.js";

/**
 * Paying one payout run, Phase 7 O4: the open / send / error / lock rules
 * as one pure reducer, so the sequences are tested. `pages/payouts/Run.tsx`
 * keeps the state in the query client, per run, so leaving the page and
 * coming back keeps it; `payout-mark.ts` carries a press in doubt across
 * a reload, a sign-out and other tabs.
 *
 * Two things can stand in the way of Pay. `lock`: a press failed and the
 * run hasn't been read since, so Pay is off. `unclear`: a press ended with
 * no usable answer, so it may have gone; Pay stays locked for at least
 * `UNCLEAR_LOCK_MS`, then opens only on a plain read asked for after that,
 * and the next sheet asks for the statement tick.
 */

type ReadRun = Pick<PayoutRunDetail, "status" | "attempts" | "last_attempt" | "can_pay" | "sendable">;

export interface PaySheetState {
  /** The sheet's one `Idempotency-Key`. */
  key: string;
  /** The run as read when the sheet opened; null while that read is on its way. */
  base: PayBase | null;
  /** Send needs the statement tick. */
  retry: boolean;
  ticked: boolean;
}

/** Which attempt was the run's last, and how many it had. */
export type AttemptBase = Pick<PayBase, "attempts" | "lastAttemptId">;

export interface UnclearPress {
  base: AttemptBase;
  /** When it ended, in ms. */
  at: number;
}

export interface PayState {
  sheet: PaySheetState | null;
  /** A press on its way. */
  sending: { key: string; base: PayBase; at: number; unclear: UnclearPress | null } | null;
  /** A failed press, not yet followed by a read that settles it. */
  lock: { base: AttemptBase; refusal: PayRefusal | null } | null;
  /** The last press that proved nothing, until a new attempt shows or Finance ticks and sends again. */
  unclear: UnclearPress | null;
  /** The page's one alert. */
  alert: string | null;
}

export const PAY_IDLE: PayState = { sheet: null, sending: null, lock: null, unclear: null, alert: null };

export type PayEvent =
  /** The page opened. */
  | { type: "arrive" }
  | { type: "open"; key: string }
  /** The read behind the sheet landed, or failed (null). */
  | { type: "opened"; key: string; run: ReadRun | null }
  /** Any later read of the run, the background ones included. */
  | { type: "seen"; run: ReadRun }
  | { type: "tick"; on: boolean }
  | { type: "close" }
  /** Another tab may have pressed (`payout-mark.ts` looks before every event). */
  | { type: "sync" }
  | { type: "send"; at: number }
  | { type: "answered"; base: PayBase; run: ReadRun; at: number }
  | { type: "failed"; base: PayBase; refusal: PayRefusal | null; at: number }
  /** A plain read after a failure or Check again: what it found, and when it was asked for. */
  | { type: "read"; run: ReadRun | null; askedAt: number };

/** As long as the API holds a claimed key (`IN_FLIGHT_LEASE_SECONDS`), and twice the client's own timeout. */
export const UNCLEAR_LOCK_MS = 60_000;

export const CHECKING_WORDS = "We couldn't confirm that. Checking where this run stands.";
export const CHECK_FAILED_WORDS = "We couldn't check where this run stands. Pay is off until we can.";
export const UNCLEAR_WORDS = "We couldn't confirm that payment. It may have gone. No new attempt shows on this run so far: check CRAL's bank statement before you pay.";
export const RESTORED_WORDS = "A press on this run was never confirmed. It may have gone. Press Check again before you pay.";
export const ATTEMPT_WORDS = "A payment attempt was started on this run. Read it below before you do anything else.";
export const ATTEMPT_FAILED_WORDS = "A payment attempt was started on this run and failed. It may still have gone. Read it below before you do anything else.";
export const MOVED_ON_WORDS = "This run isn't waiting to be paid any more. Read where it stands before you do anything else.";

const CLOCK = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", hour: "2-digit", minute: "2-digit", second: "2-digit" });

/** While an unclear press is still inside its minute. */
export function waitWords(at: number, refusal: PayRefusal | null): string {
  return `${refusal?.words ?? "We couldn't confirm that payment. It may have gone."} Pay stays off until ${CLOCK.format(at + UNCLEAR_LOCK_MS)}. Press Check again after that.`;
}

/** Pay is off. */
export const payLocked = (s: PayState): boolean => s.sending !== null || s.lock !== null;

/** A press marked by another tab, or by this one before a reload: in doubt here too, and locked until this page reads the run. */
export function restorePay(s: PayState, press: UnclearPress | null): PayState {
  if (!press || s.sending || (s.unclear && press.at <= s.unclear.at)) return s;
  return { ...s, sheet: null, unclear: press, lock: { base: press.base, refusal: null }, alert: RESTORED_WORDS };
}

export function payReducer(s: PayState, e: PayEvent): PayState {
  switch (e.type) {
    case "arrive":
      // Old news goes; a press on its way, a lock and an unclear press stay.
      return { ...s, sheet: null, alert: s.lock || s.unclear ? s.alert : null };
    case "open":
      return payLocked(s) || s.sheet ? s : { ...s, sheet: { key: e.key, base: null, retry: false, ticked: false }, alert: s.unclear ? s.alert : null };
    case "opened": {
      // A read that lands after its sheet closed.
      if (s.sheet?.key !== e.key || s.sending) return s;
      if (!e.run) return { ...s, sheet: null, alert: SHEET_CHECK_FAILED_WORDS };
      if (!payable(e.run)) return { ...s, sheet: null, alert: SHEET_CHANGED_WORDS };
      const unclear = s.unclear && attemptAdded(s.unclear.base, e.run) ? null : s.unclear;
      return { ...s, unclear, alert: unclear ? s.alert : null, sheet: { ...s.sheet, base: payBase(e.run), retry: unclear !== null || isRetry(e.run) } };
    }
    case "seen": {
      const base = s.sheet?.base;
      if (!base || s.sending) return s;
      if (payable(e.run) && e.run.status === base.status && !attemptAdded(base, e.run)) return s;
      return { ...s, sheet: null, alert: SHEET_CHANGED_WORDS };
    }
    case "tick":
      return s.sheet?.base && !s.sending ? { ...s, sheet: { ...s.sheet, ticked: e.on } } : s;
    case "close":
      return s.sheet && !s.sending ? { ...s, sheet: null } : s;
    case "send":
      if (!s.sheet?.base || payLocked(s) || (s.sheet.retry && !s.sheet.ticked)) return s;
      return { ...s, sending: { key: s.sheet.key, base: s.sheet.base, at: e.at, unclear: s.unclear }, unclear: null, alert: null };
    case "sync":
      return s;
    case "answered": {
      // Still waiting to be paid, with no new attempt: that answer proves nothing.
      if (isOpenRun(e.run.status) && !attemptAdded(e.base, e.run)) return payReducer(s, { type: "failed", base: e.base, refusal: null, at: e.at });
      const answer = payAnswer(e.run.status);
      return { ...PAY_IDLE, alert: answer.note ? null : answer.words };
    }
    case "failed": {
      // A refusal proves this press started nothing, so an earlier unclear one still stands.
      const proven = e.refusal !== null && !e.refusal.hold;
      const unclear = proven ? (s.sending?.unclear ?? s.unclear) : { base: e.base, at: e.at };
      return { sheet: null, sending: null, unclear, lock: { base: e.base, refusal: e.refusal }, alert: CHECKING_WORDS };
    }
    case "read":
      return s.sending ? s : afterRead(s, e.run, e.askedAt);
  }
}

function afterRead(s: PayState, run: ReadRun | null, askedAt: number): PayState {
  const refusal = s.lock?.refusal ?? null;
  if (!run) {
    if (!s.lock) return { ...s, alert: SHEET_CHECK_FAILED_WORDS };
    return { ...s, alert: refusal ? `${refusal.words} ${CHECK_FAILED_WORDS}` : CHECK_FAILED_WORDS };
  }
  // Told by the attempts, never the status alone: a retry that failed again also reads failed.
  const base = s.lock?.base ?? s.unclear?.base;
  const settled = (alert: string | null): PayState => ({ ...s, lock: null, unclear: null, alert });
  if (run.status === "paid") return settled(null);
  if (base && attemptAdded(base, run)) return settled(run.status === "failed" ? ATTEMPT_FAILED_WORDS : ATTEMPT_WORDS);
  if (!isOpenRun(run.status)) return settled(base ? MOVED_ON_WORDS : null);
  if (s.unclear && askedAt < s.unclear.at + UNCLEAR_LOCK_MS) {
    return { ...s, lock: s.lock ?? { base: s.unclear.base, refusal: null }, alert: waitWords(s.unclear.at, refusal) };
  }
  if (refusal && !refusal.hold) return { ...s, lock: null, alert: refusal.words };
  return { ...s, lock: null, alert: s.unclear ? UNCLEAR_WORDS : null };
}

/** The words for a plain toast after a read, or null: only a paid run. */
export const readNote = (run: Pick<ReadRun, "status"> | null): string | null => (run?.status === "paid" ? PAID_WORDS : null);
