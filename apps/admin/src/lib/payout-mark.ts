import { payReducer, restorePay, type PayEvent, type PayState, type UnclearPress } from "./payout-pay.js";
import { PAY_TIMEOUT_MS } from "./payouts-view.js";

/**
 * Phase 7 O4: what outlives the page. A press that may have gone is
 * marked in `localStorage`, per run, before the request leaves, so a
 * reload, a second tab or a sign-out can't make it look unpressed. The
 * mark is a time, a flag and which attempt was last then (an id and a
 * count): no amount, name, account or phone. It goes once the press is
 * settled, or after a day. Storage that is missing, full or holds
 * nonsense is ignored: the page then works from memory alone.
 */

export interface MarkStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const markKey = (id: string): string => `cral_ops_pay_${id}`;
export const MARK_TTL_MS = 24 * 60 * 60 * 1000;
/** A mark from further ahead than this isn't one this machine made. */
const AHEAD_MS = 10 * 60 * 1000;

export function browserStorage(): MarkStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

interface Mark {
  at: number;
  /** The press was still on its way. */
  sending: boolean;
  attempts: number;
  lastAttemptId: string | null;
}

function markOf(s: PayState): Mark | null {
  const press = s.sending ?? s.unclear;
  return press && { at: press.at, sending: s.sending !== null, attempts: press.base.attempts, lastAttemptId: press.base.lastAttemptId };
}

/** The marked press, or null. One on its way may yet leave until its own timeout, so its minute starts there. */
export function readMark(id: string, now: number, storage: MarkStorage | null): UnclearPress | null {
  try {
    const m = JSON.parse(storage?.getItem(markKey(id)) ?? "null") as Partial<Mark> | null;
    if (!m || !Number.isFinite(m.at) || !Number.isInteger(m.attempts)) return null;
    if (m.lastAttemptId !== null && typeof m.lastAttemptId !== "string") return null;
    const at = m.at!;
    if (now - at > MARK_TTL_MS || at - now > AHEAD_MS) return null;
    return { base: { attempts: m.attempts!, lastAttemptId: m.lastAttemptId }, at: m.sending === true ? at + PAY_TIMEOUT_MS : at };
  } catch {
    return null;
  }
}

function writeMark(id: string, mark: Mark | null, storage: MarkStorage | null): void {
  try {
    if (mark) storage?.setItem(markKey(id), JSON.stringify(mark));
    else storage?.removeItem(markKey(id));
  } catch {
    // Full or blocked: memory still holds it.
  }
}

/**
 * One event on a run's pay state: first whatever another tab, or this one
 * before a reload, has marked; then the event; then the mark, if the
 * event changed what is in doubt. So a send meets another tab's press.
 */
export function payStep(id: string, state: PayState, event: PayEvent, storage: MarkStorage | null = browserStorage(), now: number = Date.now()): PayState {
  const before = restorePay(state, readMark(id, now, storage));
  const next = payReducer(before, event);
  const mark = markOf(next);
  if (JSON.stringify(mark) !== JSON.stringify(markOf(before))) writeMark(id, mark, storage);
  return next;
}

/** Send: the state (and its mark) first, then the request, and only for the press the rules let through. */
export function pressPay(payNow: () => PayState, dispatch: (e: PayEvent) => PayState, go: (press: NonNullable<PayState["sending"]>) => void): void {
  const before = payNow().sending;
  const { sending } = dispatch({ type: "send", at: Date.now() });
  if (sending && sending !== before) go(sending);
}
