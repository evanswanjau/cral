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
import { PasswordStep, type PasswordStepProps } from "../../components/sign-in/SignInViews.js";
import { SignIn } from "../../pages/SignIn.js";
import { ApiClientError } from "../api.js";
import { adminLogin, adminLogout, getAdminMe } from "../auth-api.js";
import {
  OFFLINE_WORDS,
  SERVER_WORDS,
  TOO_MANY_WORDS,
  UNREACHED_WORDS,
  passwordErrorWords,
} from "../sign-in-view.js";
import { clearSignedOut, getSignedOut, markSigningOut, noteSignedOut, signedOutWords } from "../signed-out.js";

/**
 * Phase 7 O4b: Portal sign-in on v2. Pins the one call and its body, the
 * words for every failure, and each state's markup.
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
      onEmail: noop,
      onPassword: noop,
      onReveal: noop,
      onSubmit: noop,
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

  it("sends the email, password and device, with no token", async () => {
    const f = stub(200, {});
    await adminLogin("a@b.co", " pw ", "adm_1");
    expect(sent(f)).toEqual({
      path: "/admin/auth/login",
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: { email: "a@b.co", password: " pw ", device_id: "adm_1" },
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

  it("the page keeps v1's session and landing, with no stored password or return path", () => {
    expect(pageSrc).toMatch(/adminLogin\(\s*email\.trim\(\),\s*password,\s*deviceId\(\)\s*\)/);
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
  it("Sign in is off until both are filled; offline only adds a line", () => {
    expect(submitTag(password())).not.toContain("disabled");
    expect(submitTag(password({ email: "" }))).toContain("disabled");
    expect(submitTag(password({ password: "" }))).toContain("disabled");
    expect(submitTag(password({ online: false }))).not.toContain("disabled");
    expect(password({ online: false })).toContain(OFFLINE_WORDS);
    expect(submitTag(password({ busy: true }))).toContain('aria-busy="true"');
  });
  it("shows one focusable alert, in place of the idle note", () => {
    expect(password({ note: IDLE })).toContain(IDLE);
    const m = password({ note: IDLE, error: SERVER_WORDS });
    expect(m.match(/role="alert"/g)).toHaveLength(1);
    expect(m).toMatch(/role="alert" tabindex="-1"/i);
    expect(m).toContain(SERVER_WORDS);
    expect(m).not.toContain(IDLE);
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
    expect(password()).not.toMatch(/secure|encrypt|verified|trusted/i);
  });
  it("asks for no code: a right password is the session", () => {
    expect(password()).not.toMatch(/\bcode\b|text(ed)? to/i);
    expect(pageSrc + viewsSrc).not.toMatch(/CodeInput|challenge/);
    expect(authService).not.toMatch(/smsAdapter|challenge/);
  });
});
