import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import authService from "../../../../api/src/modules/admin-auth/service.ts?raw";
import pageSrc from "../../pages/SignIn.tsx?raw";
import viewsSrc from "../../components/sign-in/SignInViews.tsx?raw";
import menuSrc from "../../components/console/ProfileMenu.tsx?raw";
import viewSrc from "../sign-in-view.ts?raw";
import signedOutSrc from "../signed-out.ts?raw";
import { CodeStep, PasswordStep, type CodeStepProps, type PasswordStepProps } from "../../components/sign-in/SignInViews.js";
import { SignIn } from "../../pages/SignIn.js";
import { ApiClientError } from "../api.js";
import { adminLogin, adminLogout, adminVerifyTwoFactor, getAdminMe } from "../auth-api.js";
import {
  EXPIRED_WORDS,
  OFFLINE_WORDS,
  SERVER_WORDS,
  TOO_MANY_WORDS,
  UNREACHED_WORDS,
  codeOutcome,
  codeSentWords,
  createAttempts,
  passwordErrorWords,
  runAttempt,
} from "../sign-in-view.js";
import { clearSignedOut, getSignedOut, markSigningOut, noteSignedOut, signedOutWords } from "../signed-out.js";

/**
 * Phase 7 O4b: Ops sign-in on v2. Pins v1's two calls and bodies, the
 * words for every failure, what ends an attempt, and each state's markup.
 */

// eslint-disable-next-line no-control-regex -- the test bans control bytes on purpose
const BANNED = /[^\x09\x0a\x0d\x20-\x7e]/;
const IDLE = "You were signed out after 20 minutes idle. Sign in again.";
const html = (el: ReactElement) =>
  renderToStaticMarkup(createElement(MemoryRouter, null, el) as ReactElement).replace(/&#x27;/g, "'");
const err = (status: number, code: string, message = "api words") => new ApiClientError(status, code, message);
const noop = () => undefined;

const password = (over: Partial<PasswordStepProps> = {}) =>
  html(
    createElement(PasswordStep, {
      email: "a@b.co",
      password: "pw",
      reveal: false,
      busy: false,
      online: true,
      error: null,
      note: null,
      returned: false,
      onEmail: noop,
      onPassword: noop,
      onReveal: noop,
      onSubmit: noop,
      ...over,
    }),
  );
const codeStep = (over: Partial<CodeStepProps> = {}) =>
  html(
    createElement(CodeStep, {
      masked: "+254***8903",
      code: "123456",
      wrongCode: false,
      busy: false,
      online: true,
      error: null,
      onCode: noop,
      onSubmit: noop,
      onStartOver: noop,
      ...over,
    }),
  );
const submitTag = (markup: string) => /<button type="submit"[^>]*>/.exec(markup)![0];
const inputTag = (markup: string, id: string) => new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(markup)![0];

afterEach(() => {
  vi.unstubAllGlobals();
  clearSignedOut();
});

describe("what a failed password says", () => {
  it("never says which of the two was wrong", () => {
    expect(passwordErrorWords(err(401, "invalid_admin_credentials"))).toBe("That email and password do not match.");
  });
  it("shows the API's words for a disabled account and a bad request", () => {
    const disabled = "This admin account is not active. Contact an owner.";
    expect(passwordErrorWords(err(403, "admin_account_disabled", disabled))).toBe(disabled);
    expect(passwordErrorWords(err(422, "invalid_request", "Invalid email"))).toBe("Invalid email");
  });
  it("has words for a rate limit, no connection and a server error, never raw server text", () => {
    expect(passwordErrorWords(err(429, "rate_limited"))).toBe(TOO_MANY_WORDS);
    expect(TOO_MANY_WORDS).toContain("up to 15 minutes");
    expect(passwordErrorWords(new TypeError("Failed to fetch"))).toBe(UNREACHED_WORDS);
    expect(passwordErrorWords(err(500, "internal_error"))).toBe(SERVER_WORDS);
    expect(passwordErrorWords(err(404, "unknown_error", "Request to /x failed"))).toBe(SERVER_WORDS);
  });
});

describe("what a failed code does", () => {
  it("stays on the code when it is wrong", () => {
    expect(codeOutcome(err(401, "admin_two_factor_invalid", "That code isn't right."))).toEqual({
      words: "That code isn't right.",
      startAgain: false,
      wrongCode: true,
    });
  });
  it("goes back to the password when it expired or had too many tries: the API has one code for both", () => {
    expect(codeOutcome(err(400, "admin_challenge_expired"))).toEqual({ words: EXPIRED_WORDS, startAgain: true, wrongCode: false });
    expect(authService).toMatch(/attempts >= CHALLENGE_MAX_ATTEMPTS\s*\)\s*\{\s*throw challengeGone/);
  });
  it("keeps the attempt through a rate limit, a drop and a server error, without calling the code wrong", () => {
    for (const [e, words] of [
      [err(429, "rate_limited"), TOO_MANY_WORDS],
      [new TypeError("x"), UNREACHED_WORDS],
      [err(503, "x"), SERVER_WORDS],
    ] as const) {
      expect(codeOutcome(e)).toEqual({ words, startAgain: false, wrongCode: false });
    }
  });
  it("says 10 minutes because the API does", () => {
    expect(codeSentWords("+254***8903")).toBe("We texted a 6-digit code to +254***8903. It expires in 10 minutes.");
    expect(authService).toContain("CHALLENGE_TTL_MINUTES = 10");
  });
});

describe("the calls", () => {
  const stub = (status: number, body: unknown) => {
    const fetchMock = vi.fn(async (_url: string, _init: { method: string; headers: unknown; body: string }) => new Response(JSON.stringify(body), { status }));
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  };
  const sent = (fetchMock: ReturnType<typeof stub>) => {
    const [url, init] = fetchMock.mock.calls[0]!;
    return { path: new URL(url).pathname, method: init.method, headers: init.headers, body: JSON.parse(init.body) as unknown };
  };

  it("sends v1's two bodies, with no token", async () => {
    let f = stub(200, {});
    await adminLogin("a@b.co", " pw ", "adm_1");
    expect(sent(f)).toEqual({
      path: "/admin/auth/login",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: { email: "a@b.co", password: " pw ", device_id: "adm_1" },
    });
    f = stub(200, {});
    await adminVerifyTwoFactor("tok", "123456");
    expect(sent(f)).toEqual({
      path: "/admin/auth/2fa",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: { challenge_token: "tok", code: "123456" },
    });
  });

  it("a wrong password never tries a refresh", async () => {
    const f = stub(401, { error: { code: "invalid_admin_credentials", message: "x" } });
    await expect(adminLogin("a@b.co", "pw", "adm_1")).rejects.toMatchObject({ code: "invalid_admin_credentials" });
    expect(f).toHaveBeenCalledTimes(1);
  });

  const signedIn = (refresh: () => Promise<unknown>) => {
    const store = new Map([
      ["cral_admin_access_token", "a"],
      ["cral_admin_refresh_token", "r"],
    ]);
    const sessionStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    };
    vi.stubGlobal("window", Object.assign(new EventTarget(), { sessionStorage }));
    vi.stubGlobal("StorageEvent", class extends Event {});
    const f = vi.fn(async (url: string) =>
      url.endsWith("/admin/auth/refresh")
        ? { ok: false, status: 401, json: refresh }
        : new Response(JSON.stringify({ error: { code: "invalid_admin_token", message: "x" } }), { status: 401 }),
    );
    vi.stubGlobal("fetch", f);
    return { store, f };
  };

  it("an idle refresh clears the session and leaves the words for the sign-in page", async () => {
    const { store, f } = signedIn(async () => ({ error: { code: "idle_timeout_2fa_required", message: "x" } }));
    await expect(getAdminMe()).rejects.toMatchObject({ status: 401, code: "invalid_admin_token" });
    expect(store.size).toBe(0);
    expect(f).toHaveBeenCalledTimes(2);
    await vi.waitFor(() => expect(getSignedOut()).toBe(IDLE));
  });

  it("the sign-out never waits for those words", async () => {
    const { store } = signedIn(() => new Promise(() => undefined));
    await expect(getAdminMe()).rejects.toMatchObject({ status: 401 });
    expect(store.size).toBe(0);
  });

  it("a sign-out on purpose after an idle spell leaves no words", async () => {
    const { store, f } = signedIn(async () => ({ error: { code: "idle_timeout_2fa_required" } }));
    markSigningOut();
    await expect(adminLogout()).rejects.toMatchObject({ status: 401 });
    await new Promise((r) => setTimeout(r, 0));
    expect(f).toHaveBeenCalledTimes(2);
    expect(store.size).toBe(0);
    expect(getSignedOut()).toBeNull();
    expect(menuSrc).toMatch(/markSigningOut\(\);[\s\S]*await adminLogout\(\)/);
    // The next session's end is news again.
    clearSignedOut();
    await noteSignedOut({ json: async () => ({ error: { code: "idle_timeout_2fa_required" } }) });
    expect(getSignedOut()).toBe(IDLE);
  });

  it("the page keeps v1's session and landing, with no stored password, code or return path", () => {
    expect(pageSrc).toMatch(/adminLogin\(\s*email\.trim\(\),\s*password,\s*deviceId\(\)\s*\)/);
    expect(pageSrc).toMatch(/adminVerifyTwoFactor\(\s*challenge\.token,\s*code\.trim\(\)\s*\)/);
    expect(pageSrc).toMatch(/setSession\(pair\);\s*navigate\("\/", \{ replace: true \}\)/);
    expect(pageSrc.match(/navigate\(/g)).toHaveLength(1);
    expect(pageSrc + viewsSrc + viewSrc + signedOutSrc).not.toMatch(/localStorage|sessionStorage|console\.|useSearchParams/);
  });
});

describe("why the last session ended", () => {
  it("has words for the refresh codes about the session, and none for anything else", () => {
    expect(signedOutWords("idle_timeout_2fa_required")).toBe(IDLE);
    for (const code of ["admin_session_expired", "invalid_refresh_token"]) {
      expect(signedOutWords(code)).toBe("Your session has ended. Sign in again.");
      expect(authService).toContain(`"${code}"`);
    }
    for (const code of ["internal_error", "toString", undefined, null, 1]) expect(signedOutWords(code)).toBeNull();
  });
  it("drops an answer read after a new sign-in or a sign-out", async () => {
    for (const move of [clearSignedOut, markSigningOut]) {
      clearSignedOut();
      let answer: (body: unknown) => void = noop;
      const noted = noteSignedOut({ json: () => new Promise((resolve) => (answer = resolve)) });
      move();
      answer({ error: { code: "idle_timeout_2fa_required" } });
      await noted;
      expect(getSignedOut()).toBeNull();
    }
  });
  it("survives an answer that isn't JSON", async () => {
    await noteSignedOut({ json: () => Promise.reject(new Error("no")) });
    expect(getSignedOut()).toBeNull();
  });
});

describe("an abandoned attempt", () => {
  const run = (attempts: ReturnType<typeof createAttempts>) => {
    let answer: (v: string) => void = noop;
    let fail: (e: unknown) => void = noop;
    const on = { done: vi.fn(), failed: vi.fn(), settled: vi.fn() };
    const ended = runAttempt(attempts, () => new Promise<string>((res, rej) => ([answer, fail] = [res, rej])), on);
    return { on, ended, answer: () => answer("pair"), fail: (e: unknown) => fail(e) };
  };
  it("one that isn't abandoned answers once and settles", async () => {
    const ok = run(createAttempts());
    ok.answer();
    await ok.ended;
    expect(ok.on.done.mock.calls).toEqual([["pair"]]);
    expect(ok.on.settled).toHaveBeenCalledOnce();
    const bad = run(createAttempts());
    bad.fail("no");
    await bad.ended;
    expect(bad.on.failed.mock.calls).toEqual([["no"]]);
    expect(bad.on.settled).toHaveBeenCalledOnce();
  });
  it("a late yes or no does nothing after Start over, even with a new one running", async () => {
    for (const late of ["answer", "fail"] as const) {
      const attempts = createAttempts();
      const old = run(attempts);
      attempts.abandon();
      const next = run(attempts);
      old[late]("x");
      await old.ended;
      for (const f of Object.values(old.on)) expect(f).not.toHaveBeenCalled();
      next.answer();
      await next.ended;
      expect(next.on.done).toHaveBeenCalledOnce();
    }
  });
  it("Start over abandons and frees the page", () => {
    expect(pageSrc).toMatch(/function startAgain[^}]*attempts\.abandon\(\);\s*setBusy\(false\)/);
    expect(pageSrc.match(/runAttempt\(attempts,/g)).toHaveLength(2);
  });
});

describe("the password step", () => {
  it("is one h1 and two labelled, autofillable fields", () => {
    const m = password();
    expect(m.match(/<h1/g)).toHaveLength(1);
    expect(m).toContain('for="ops-email"');
    expect(m).toContain('for="ops-password"');
    expect(inputTag(m, "ops-email")).toMatch(/autocomplete="username"/i);
    expect(inputTag(m, "ops-password")).toMatch(/autocomplete="current-password"/i);
    expect(inputTag(m, "ops-password")).toContain('type="password"');
    expect(inputTag(password({ reveal: true }), "ops-password")).toContain('type="text"');
    expect(m).not.toContain('role="alert"');
  });
  it("Continue is off until both are filled; offline only adds a line", () => {
    expect(submitTag(password())).not.toContain("disabled");
    expect(submitTag(password({ email: "" }))).toContain("disabled");
    expect(submitTag(password({ password: "" }))).toContain("disabled");
    expect(submitTag(password({ online: false }))).not.toContain("disabled");
    expect(password({ online: false })).toContain(OFFLINE_WORDS);
    expect(submitTag(password({ busy: true }))).toContain('aria-busy="true"');
  });
  it("shows one focusable alert, in place of the idle note", () => {
    expect(password({ note: IDLE })).toContain(IDLE);
    const m = password({ note: IDLE, error: EXPIRED_WORDS });
    expect(m.match(/role="alert"/g)).toHaveLength(1);
    expect(m).toMatch(/role="alert" tabindex="-1"/i);
    expect(m).toContain(EXPIRED_WORDS);
    expect(m).not.toContain(IDLE);
  });
});

describe("the code step", () => {
  it("is one h1 and a labelled one-time code, focused, with no resend call offered", () => {
    const m = codeStep();
    expect(m.match(/<h1/g)).toHaveLength(1);
    expect(m).toContain('for="ops-code"');
    expect(inputTag(m, "ops-code")).toMatch(/autocomplete="one-time-code"/i);
    expect(inputTag(m, "ops-code")).toMatch(/autofocus/i);
    expect(m).toContain("Start over");
    expect(m).not.toMatch(/resend/i);
  });
  it("Sign in needs six digits; Start over works while a code is checked", () => {
    expect(submitTag(codeStep())).not.toContain("disabled");
    expect(submitTag(codeStep({ code: "12345" }))).toContain("disabled");
    expect(submitTag(codeStep({ online: false }))).not.toContain("disabled");
    expect(codeStep({ busy: true })).not.toMatch(/<button type="button"[^>]*disabled/);
  });
  it("marks the boxes only for a wrong code", () => {
    expect(codeStep({ wrongCode: true, error: "That code isn't right." })).toContain('aria-invalid="true"');
    expect(codeStep({ error: SERVER_WORDS })).not.toContain("aria-invalid");
  });
});

describe("the page", () => {
  // Node's own navigator has no onLine.
  beforeEach(() => void vi.stubGlobal("navigator", { onLine: true }));
  it("opens on the password with both fields empty", () => {
    const m = html(createElement(SignIn));
    expect(m).toContain(">Sign in</h1>");
    expect(inputTag(m, "ops-email")).toContain('value=""');
    expect(submitTag(m)).toContain("disabled");
    expect(m).not.toContain(OFFLINE_WORDS);
  });
  it("carries the idle words", async () => {
    await noteSignedOut({ json: async () => ({ error: { code: "idle_timeout_2fa_required" } }) });
    expect(html(createElement(SignIn))).toContain(IDLE);
  });
  it("is plain ASCII with no claim of being secure or verified", () => {
    for (const src of [pageSrc, viewsSrc, viewSrc, signedOutSrc]) expect(src).not.toMatch(BANNED);
    expect(password() + codeStep()).not.toMatch(/secure|encrypt|verified|trusted/i);
  });
});
