import { describe, expect, it } from "vitest";
import type { PayoutAttempt, PayoutRunDetail } from "../payouts-api.js";
import { MARK_TTL_MS, browserStorage, markKey, payStep, pressPay, readMark, type MarkStorage } from "../payout-mark.js";
import { PAY_IDLE, RESTORED_WORDS, UNCLEAR_LOCK_MS, payLocked, type PayEvent, type PayState } from "../payout-pay.js";
import { PAY_TIMEOUT_MS, payBase } from "../payouts-view.js";

/**
 * Phase 7 O4: a press that may have gone survives a reload, a second tab
 * and a sign-out, through a mark in localStorage.
 */

type R = Pick<PayoutRunDetail, "status" | "attempts" | "last_attempt" | "can_pay" | "sendable">;
const run = (over: Partial<R> = {}): R => ({ status: "scheduled", attempts: [], last_attempt: null, can_pay: true, sendable: { amount: 1_234_500, currency: "KES" }, ...over });
const d1 = { id: "dsb_1", status: "pending" } as PayoutAttempt;
const going = run({ status: "processing", can_pay: false, attempts: [d1], last_attempt: d1 });

const T = 1_800_000_000_000;
const ID = "por_1";

function memory(): MarkStorage & { log: string[]; map: Map<string, string> } {
  const map = new Map<string, string>();
  const log: string[] = [];
  return {
    map,
    log,
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      log.push("set");
      map.set(k, v);
    },
    removeItem: (k) => {
      log.push("remove");
      map.delete(k);
    },
  };
}

/** A browser tab on the run's page. */
function tab(storage: MarkStorage | null) {
  let state = PAY_IDLE;
  const t = {
    now: T,
    get state(): PayState {
      return state;
    },
    /** Sign-out, or a reload. */
    clear: () => {
      state = PAY_IDLE;
    },
    do: (...events: PayEvent[]): PayState => {
      for (const e of events) state = payStep(ID, state, e, storage, t.now);
      return state;
    },
  };
  return t;
}

const open: PayEvent[] = [
  { type: "open", key: "k1" },
  { type: "opened", key: "k1", run: run() },
];
const send: PayEvent = { type: "send", at: T };
const tick: PayEvent = { type: "tick", on: true };
const lost: PayEvent = { type: "failed", base: payBase(run()), refusal: null, at: T + 10_000 };
const read = (r: R | null, after: number): PayEvent => ({ type: "read", run: r, askedAt: T + after });
const LATER = PAY_TIMEOUT_MS + UNCLEAR_LOCK_MS;

describe("the mark", () => {
  it("is written before the request goes out, and a double click sends one", () => {
    const s = memory();
    const t = tab(s);
    t.do(...open);
    const dispatch = (e: PayEvent) => t.do(e);
    const go = () => void s.log.push("request");
    pressPay(() => t.state, dispatch, go);
    pressPay(() => t.state, dispatch, go);
    expect(s.log).toEqual(["set", "request"]);
  });

  it("holds a time, a flag and the last attempt: no amount and nothing about a person", () => {
    const s = memory();
    tab(s).do(...open, send);
    expect([...s.map.keys()]).toEqual([markKey(ID)]);
    expect(JSON.parse(s.map.get(markKey(ID))!)).toEqual({ at: T, sending: true, attempts: 0, lastAttemptId: null });
  });

  it("nothing is written by looking, opening or closing", () => {
    const s = memory();
    tab(s).do({ type: "arrive" }, ...open, { type: "close" }, { type: "sync" });
    expect(s.log).toEqual([]);
  });

  it("goes when the press is answered, or a read shows its attempt", () => {
    const s = memory();
    tab(s).do(...open, send, { type: "answered", base: payBase(run()), run: going, at: T });
    expect(s.map.size).toBe(0);
    const t = tab(s);
    t.do(...open, send, lost);
    expect(s.map.size).toBe(1);
    t.do(read(run(), LATER));
    expect(s.map.size).toBe(1);
    t.do(read(going, LATER));
    expect(s.map.size).toBe(0);
  });

  it("is forgotten after a day", () => {
    const s = memory();
    tab(s).do(...open, send, lost);
    expect(readMark(ID, T + 10_000 + MARK_TTL_MS, s)).not.toBeNull();
    expect(readMark(ID, T + 10_001 + MARK_TTL_MS, s)).toBeNull();
  });
});

describe("reload and sign-out", () => {
  it("after an unclear press: locked on return, then the tick", () => {
    const s = memory();
    const t = tab(s);
    t.do(...open, send, lost);
    t.clear();
    t.do({ type: "arrive" });
    expect(payLocked(t.state)).toBe(true);
    expect(t.state.alert).toBe(RESTORED_WORDS);
    t.do(read(run(), 10_000 + UNCLEAR_LOCK_MS - 1));
    expect(payLocked(t.state)).toBe(true);
    t.do(read(run(), 10_000 + UNCLEAR_LOCK_MS));
    expect(payLocked(t.state)).toBe(false);
    t.do(...open, { ...send, at: T + LATER });
    expect(t.state.sending).toBeNull();
    t.do(tick, { ...send, at: T + LATER });
    expect(t.state.sending).not.toBeNull();
  });

  it("mid press: it comes back as unclear, its minute from when it must have ended", () => {
    const s = memory();
    tab(s).do(...open, send);
    const t = tab(s);
    t.do({ type: "arrive" });
    expect(t.state).toMatchObject({ sending: null, unclear: { at: T + PAY_TIMEOUT_MS } });
    t.do(read(run(), LATER - 1));
    expect(payLocked(t.state)).toBe(true);
    t.do(read(run(), LATER));
    expect(payLocked(t.state)).toBe(false);
    expect(t.state.unclear).not.toBeNull();
  });

  it("a sign-out mid press: its failure still locks", () => {
    const s = memory();
    const t = tab(s);
    t.do(...open, send);
    t.clear();
    t.do(lost);
    expect(payLocked(t.state)).toBe(true);
    expect(s.map.size).toBe(1);
  });
});

describe("a second tab", () => {
  it("with its sheet already open can't send over the first tab's press", () => {
    const s = memory();
    const a = tab(s);
    const b = tab(s);
    a.do(...open);
    b.do(...open);
    a.do(send);
    let requests = 0;
    pressPay(
      () => b.state,
      (e) => b.do(e),
      () => (requests += 1),
    );
    expect(requests).toBe(0);
    expect(b.state).toMatchObject({ sheet: null, sending: null, alert: RESTORED_WORDS });
    expect(payLocked(b.state)).toBe(true);
    // And left the first tab's mark alone.
    expect(JSON.parse(s.map.get(markKey(ID))!)).toMatchObject({ sending: true });
  });

  it("picks it up on focus or a storage event, and its own look clears it once the attempt shows", () => {
    const s = memory();
    const a = tab(s);
    const b = tab(s);
    a.do(...open, send);
    b.do({ type: "sync" });
    expect(payLocked(b.state)).toBe(true);
    b.do(read(going, 5));
    expect(b.state).toMatchObject({ lock: null, unclear: null });
    // The first tab is still on its way, and still locked.
    expect(payLocked(a.state)).toBe(true);
  });

  it("the mark going doesn't unlock it: only its own read does", () => {
    const s = memory();
    const a = tab(s);
    const b = tab(s);
    a.do(...open, send);
    b.do({ type: "sync" });
    a.do({ type: "answered", base: payBase(run()), run: going, at: T });
    b.do({ type: "sync" });
    expect(payLocked(b.state)).toBe(true);
    expect(s.map.size).toBe(0);
  });

  it("the same mark seen twice doesn't lock again", () => {
    const s = memory();
    const t = tab(s);
    t.do(...open, send, lost, read(run(), 10_000 + UNCLEAR_LOCK_MS));
    expect(payLocked(t.do({ type: "sync" }))).toBe(false);
  });
});

describe("storage that can't be trusted", () => {
  it.each(["", "{", "[]", "7", "null", '"x"', "{}", '{"at":"soon","attempts":0,"lastAttemptId":null}', '{"at":1800000000000,"attempts":0,"lastAttemptId":5}', '{"at":1800000000000,"attempts":"0","lastAttemptId":null}', '{"at":9900000000000,"attempts":0,"lastAttemptId":null}'])(
    "%s is no mark, and the page still works",
    (value) => {
      const s = memory();
      s.map.set(markKey(ID), value);
      expect(readMark(ID, T, s)).toBeNull();
      expect(tab(s).do({ type: "arrive" }, ...open, send).sending).not.toBeNull();
    },
  );

  it("missing or throwing storage leaves the lock in memory", () => {
    const boom = () => {
      throw new Error("blocked");
    };
    for (const s of [null, { getItem: boom, setItem: boom, removeItem: boom }]) {
      expect(payLocked(tab(s).do(...open, send, lost))).toBe(true);
    }
    // No `window` here at all.
    expect(browserStorage()).toBeNull();
  });
});
