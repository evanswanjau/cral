import { describe, expect, it } from "vitest";
import idempotency from "../../../../api/src/middleware/idempotency.ts?raw";
import { ApiClientError } from "../api.js";
import type { PayoutAttempt, PayoutRunDetail } from "../payouts-api.js";
import {
  ATTEMPT_FAILED_WORDS,
  ATTEMPT_WORDS,
  CHECK_FAILED_WORDS,
  MOVED_ON_WORDS,
  PAY_IDLE,
  UNCLEAR_LOCK_MS,
  UNCLEAR_WORDS,
  payLocked,
  payReducer,
  readNote,
  waitWords,
  type PayEvent,
  type PayState,
} from "../payout-pay.js";
import { PAID_WORDS, SHEET_CHANGED_WORDS, SHEET_CHECK_FAILED_WORDS, payBase, payRefusal } from "../payouts-view.js";

/**
 * Phase 7 O4: what locks Pay on a payout run, and when it opens again.
 * Each test is a sequence a person (or a slow bank) can really make.
 */

const kes = (amount: number) => ({ amount, currency: "KES" });
const attempt = (id: string, status: PayoutAttempt["status"] = "failed") => ({ id, status }) as PayoutAttempt;
type R = Pick<PayoutRunDetail, "status" | "attempts" | "last_attempt" | "can_pay" | "sendable">;
const run = (over: Partial<R> = {}): R => ({ status: "scheduled", attempts: [], last_attempt: null, can_pay: true, sendable: kes(1_234_500), ...over });
const failed = (...ids: string[]): R => run({ status: "failed", attempts: ids.map((i) => attempt(i)), last_attempt: attempt(ids[0]!) });
const sending = (id: string): R => run({ status: "processing", can_pay: false, attempts: [attempt(id, "pending")], last_attempt: attempt(id, "pending") });
const paid = run({ status: "paid", can_pay: false, attempts: [attempt("d1", "success")], last_attempt: attempt("d1", "success") });

const T = 1_800_000_000_000;
const play = (...events: PayEvent[]): PayState => events.reduce(payReducer, PAY_IDLE);
const from = (s: PayState, ...events: PayEvent[]): PayState => events.reduce(payReducer, s);

const open = (r: R | null = run(), key = "k1"): PayEvent[] => [
  { type: "open", key },
  { type: "opened", key, run: r },
];
const send: PayEvent = { type: "send", at: T };
const answered = (r: R, base: R = run()): PayEvent => ({ type: "answered", base: payBase(base), run: r, at: T });
const tick: PayEvent = { type: "tick", on: true };
const lost = (r: R = run(), refusal = payRefusal(new TypeError("Failed to fetch"))): PayEvent => ({ type: "failed", base: payBase(r), refusal, at: T });
const refused = (code: string, status = 422, r: R = run()): PayEvent => lost(r, payRefusal(new ApiClientError(status, code, "x")));
const read = (r: R | null, after: number): PayEvent => ({ type: "read", run: r, askedAt: T + after });
const EARLY = UNCLEAR_LOCK_MS - 1;

/** A first press that timed out, read again after its minute with nothing new: Pay is open again. */
const reopened = () => play(...open(), send, lost(), read(run(), 0), read(run(), UNCLEAR_LOCK_MS));

describe("the sheet", () => {
  it("sends only once its own read has landed, with the key it opened with", () => {
    expect(play({ type: "open", key: "k1" }, send).sending).toBeNull();
    expect(play(...open(), send).sending).toMatchObject({ key: "k1", base: payBase(run()) });
  });

  it("a double click sends one press; a press can't be doubled by a new sheet either", () => {
    const one = play(...open(), send);
    expect(from(one, send)).toBe(one);
    expect(from(one, { type: "open", key: "k2" })).toBe(one);
    expect(from(one, { type: "close" })).toBe(one);
  });

  it("each sheet has its own key", () => {
    expect(play(...open(), { type: "close" }, ...open(run(), "k2"), send).sending?.key).toBe("k2");
  });

  it("a read that lands after its sheet closed, or for an older sheet, is dropped", () => {
    expect(play({ type: "open", key: "k1" }, { type: "close" }, { type: "opened", key: "k1", run: run() }).sheet).toBeNull();
    const newer = play({ type: "open", key: "k1" }, { type: "close" }, { type: "open", key: "k2" }, { type: "opened", key: "k1", run: run() });
    expect(newer.sheet).toMatchObject({ key: "k2", base: null });
  });

  it("closes when its read fails, or finds nothing to pay", () => {
    expect(play(...open(null))).toMatchObject({ sheet: null, alert: SHEET_CHECK_FAILED_WORDS });
    for (const r of [sending("d1"), paid, run({ can_pay: false }), run({ sendable: kes(0) })]) expect(play(...open(r))).toMatchObject({ sheet: null, alert: SHEET_CHANGED_WORDS });
  });

  it("closes when a later read finds the run moved on, never under a press on its way", () => {
    const s = play(...open(failed("d1")));
    expect(from(s, { type: "seen", run: failed("d1") })).toBe(s);
    for (const r of [failed("d2", "d1"), sending("d2"), paid]) expect(from(s, { type: "seen", run: r })).toMatchObject({ sheet: null, alert: SHEET_CHANGED_WORDS });
    const going = from(s, tick, send);
    expect(from(going, { type: "seen", run: sending("d2") })).toBe(going);
  });

  it("a retry needs the tick, and a new sheet starts unticked", () => {
    const s = play(...open(failed("d1")));
    expect(from(s, send)).toBe(s);
    expect(from(s, tick, send).sending).not.toBeNull();
    expect(from(s, tick, { type: "tick", on: false }, send).sending).toBeNull();
    expect(from(s, tick, { type: "close" }, ...open(failed("d1"), "k2")).sheet?.ticked).toBe(false);
  });
});

describe("an unclear press", () => {
  it("locks Pay at once, and a sheet can't be opened", () => {
    const s = play(...open(), send, lost());
    expect(payLocked(s)).toBe(true);
    expect(s.sheet).toBeNull();
    expect(from(s, { type: "open", key: "k2" })).toBe(s);
  });

  it("no early unlock: a read asked for inside the minute leaves it locked, and says until when", () => {
    const s = play(...open(), send, lost(), read(run(), 0), read(run(), EARLY));
    expect(payLocked(s)).toBe(true);
    expect(s.alert).toBe(waitWords(T, null));
    expect(s.alert).toMatch(/Pay stays off until \d\d:\d\d:\d\d\. Press Check again after that\./);
  });

  it("time alone never unlocks, nor does a background read; a fresh read after the minute does", () => {
    const s = play(...open(), send, lost(), read(run(), 0));
    expect(payLocked(from(s, { type: "seen", run: run() }))).toBe(true);
    expect(payLocked(from(s, read(null, UNCLEAR_LOCK_MS * 10)))).toBe(true);
    expect(payLocked(from(s, read(run(), UNCLEAR_LOCK_MS)))).toBe(false);
  });

  it("then reopen: the next sheet warns and needs the tick, though no attempt shows", () => {
    const s = reopened();
    expect(payLocked(s)).toBe(false);
    expect(s).toMatchObject({ alert: UNCLEAR_WORDS, unclear: { at: T } });
    const sheet = from(s, ...open(run(), "k2"));
    expect(sheet.sheet?.retry).toBe(true);
    expect(from(sheet, send).sending).toBeNull();
    expect(from(sheet, tick, send).sending?.key).toBe("k2");
  });

  it("opening and closing the sheet doesn't wear the warning off", () => {
    const s = from(reopened(), ...open(run(), "k2"), { type: "close" });
    expect(s).toMatchObject({ alert: UNCLEAR_WORDS, unclear: { at: T } });
    expect(from(s, ...open(run(), "k3")).sheet?.retry).toBe(true);
  });

  it("leave and return: the lock, then the warning and the tick, all stay", () => {
    const locked = from(play(...open(), send, lost(), read(run(), 0)), { type: "arrive" });
    expect(payLocked(locked)).toBe(true);
    expect(locked.alert).toBe(waitWords(T, null));
    const s = from(reopened(), { type: "arrive" });
    expect(s.alert).toBe(UNCLEAR_WORDS);
    expect(from(s, ...open(run(), "k2")).sheet?.retry).toBe(true);
    // An ordinary alert is old news.
    expect(from(play(...open(null)), { type: "arrive" })).toEqual(PAY_IDLE);
  });

  it("leaving mid press: still on its way on return, and its failure still locks", () => {
    const s = from(play(...open(), send), { type: "arrive" });
    expect(payLocked(s)).toBe(true);
    expect(payLocked(from(s, lost(), read(null, 0)))).toBe(true);
  });

  it("a hung first press that lands late: the next sheet's read finds its attempt and won't pay over it", () => {
    expect(from(reopened(), ...open(sending("d1"), "k2"))).toMatchObject({ sheet: null, alert: SHEET_CHANGED_WORDS });
    // Landed and failed: payable again, as a retry.
    const again = from(reopened(), ...open(failed("d1"), "k2"));
    expect(again).toMatchObject({ unclear: null, alert: null });
    expect(again.sheet?.retry).toBe(true);
    // Landed while the sheet was open.
    expect(from(reopened(), ...open(run(), "k2"), tick, { type: "seen", run: sending("d1") })).toMatchObject({ sheet: null, alert: SHEET_CHANGED_WORDS });
  });

  it("a hung press with no answer at all keeps Pay locked", () => {
    const s = play(...open(), send);
    for (const e of [read(run(), UNCLEAR_LOCK_MS * 10), { type: "seen", run: run() }, { type: "open", key: "k2" }] as PayEvent[]) expect(payLocked(from(s, e))).toBe(true);
  });

  it("ticked and sent again: the old doubt goes with it, and a second lost press starts its own minute", () => {
    const sent = from(reopened(), ...open(run(), "k2"), tick, send);
    expect(from(sent, answered(sending("d1")))).toEqual(PAY_IDLE);
    const again = from(sent, { type: "failed", base: payBase(run()), refusal: null, at: T + 100_000 });
    expect(payLocked(from(again, read(run(), UNCLEAR_LOCK_MS + 1)))).toBe(true);
    expect(payLocked(from(again, read(run(), 100_000 + UNCLEAR_LOCK_MS)))).toBe(false);
  });

  it("ticked, sent again and refused: that press started nothing, so the first doubt stands", () => {
    const s = from(reopened(), ...open(run(), "k2"), tick, send, refused("bank_code_unknown"), read(run(), UNCLEAR_LOCK_MS * 2));
    expect(payLocked(s)).toBe(false);
    expect(s.unclear).toMatchObject({ at: T });
  });
});

describe("the API is still working on it (idempotency_in_progress)", () => {
  it("holds for a minute, then a fresh read clears it: never for good", () => {
    const s = play(...open(), send, refused("idempotency_in_progress", 409), read(run(), EARLY));
    expect(payLocked(s)).toBe(true);
    expect(s.alert).toContain("still being worked on");
    const clear = from(s, read(run(), UNCLEAR_LOCK_MS));
    expect(payLocked(clear)).toBe(false);
    expect(from(clear, ...open(run(), "k2")).sheet?.retry).toBe(true);
  });

  it("the minute is the API's own lease on a key", () => {
    expect(idempotency).toMatch(/IN_FLIGHT_LEASE_SECONDS = 60;/);
    expect(UNCLEAR_LOCK_MS).toBe(60_000);
  });
});

describe("the read after a failed press", () => {
  it("fails closed, whatever the refusal", () => {
    for (const e of [lost(), refused("bank_details_missing"), refused("idempotency_in_progress", 409)]) {
      const s = play(...open(), send, e, read(null, UNCLEAR_LOCK_MS * 10));
      expect(payLocked(s)).toBe(true);
      expect(s.alert).toContain(CHECK_FAILED_WORDS);
    }
  });

  it("a refusal unlocks at once with its own words, and asks for no tick", () => {
    const s = play(...open(), send, refused("bank_code_unknown"), read(run(), 0));
    expect(s).toMatchObject({ lock: null, unclear: null });
    expect(s.alert).toContain("no bank code");
    expect(from(s, ...open(run(), "k2")).sheet?.retry).toBe(false);
  });

  it("a retry that failed again reads failed both times: the attempt tells it, inside the minute too", () => {
    const pressed = play(...open(failed("d1")), tick, send, lost(failed("d1")));
    expect(from(pressed, read(failed("d2", "d1"), 0))).toMatchObject({ lock: null, unclear: null, alert: ATTEMPT_FAILED_WORDS });
    expect(payLocked(from(pressed, read(failed("d1"), 0)))).toBe(true);
    expect(from(pressed, read(failed("d1"), UNCLEAR_LOCK_MS)).alert).toBe(UNCLEAR_WORDS);
  });

  it("an attempt outranks the refusal", () => {
    const s = play(...open(), send, refused("payout_run_not_payable", 409), read(sending("d1"), 0));
    expect(s).toMatchObject({ lock: null, alert: ATTEMPT_WORDS });
  });

  it("a run that moved on with no new attempt says so", () => {
    expect(play(...open(), send, lost(), read(run({ status: "processing" }), 0)).alert).toBe(MOVED_ON_WORDS);
  });

  it("paid clears everything, and is said only when the run reads paid", () => {
    expect(play(...open(), send, lost(), read(paid, 0))).toEqual(PAY_IDLE);
    expect(readNote(paid)).toBe(PAID_WORDS);
    for (const r of [run(), failed("d1"), sending("d1"), null]) expect(readNote(r)).toBeNull();
  });
});

describe("an answer", () => {
  it("that leaves the run waiting with no new attempt proves nothing: unclear, locked, then the tick", () => {
    for (const r of [run(), failed("d1")]) {
      const pressed = r.status === "failed" ? play(...open(r), tick, send) : play(...open(r), send);
      const s = from(pressed, answered(r, r));
      expect(s).toMatchObject({ sheet: null, sending: null, unclear: { at: T } });
      expect(payLocked(from(s, read(r, EARLY)))).toBe(true);
      const after = from(s, read(r, UNCLEAR_LOCK_MS));
      expect(payLocked(after)).toBe(false);
      expect(from(after, ...open(r, "k2")).sheet?.retry).toBe(true);
    }
  });

  it("a retry that failed with a new attempt is an answer", () => {
    const s = from(play(...open(failed("d1")), tick, send), answered(failed("d2", "d1"), failed("d1")));
    expect(s).toMatchObject({ lock: null, unclear: null });
  });

  it("closes the sheet; only a failed one leaves an alert", () => {
    const s = play(...open(), send);
    expect(from(s, answered(sending("d1")))).toEqual(PAY_IDLE);
    const no = from(s, answered(failed("d1")));
    expect(no).toMatchObject({ sheet: null, sending: null, lock: null });
    expect(no.alert).toContain("The payment failed. It may still have gone.");
    // Read and checked again: the page says the rest.
    expect(from(no, read(failed("d1"), 5)).alert).toBeNull();
  });
});
