import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ApiClientError } from "../api.js";
import {
  assistWords,
  createAccountErrorWords,
  explainedWords,
  FORGOT_RETRY_WORDS,
  forgotOutcome,
  OFFLINE_WORDS,
  resentWords,
  resetCheckFailure,
  resetErrorOutcome,
  resetLinkState,
  revokedWords,
  signInErrorWords,
  twoFactorErrorOutcome,
  twoFactorWords,
} from "../auth-view.js";
import { AuthShell } from "../../components/auth/AuthShell.js";
import { SignInForm, TwoFactorForm } from "../../components/auth/SignInViews.js";
import { ConfirmEmailForm, CreateAccountForm } from "../../components/auth/CreateAccountViews.js";
import {
  ForgotForm,
  ForgotSent,
  ResetChecking,
  ResetDone,
  ResetExpired,
  ResetForm,
  ResetRetry,
} from "../../components/auth/PasswordViews.js";
import { AssistView } from "../../components/auth/AssistView.js";
import { PhoneInput } from "../../components/auth/PhoneInput.js";

/**
 * Phase 7 M10d: the merchant auth pages and the assist landing on v2.
 * The pure rules (lib/auth-view.ts) and the markup: the 2FA branch words,
 * the expired challenge cleared, the locked and wrong-password words, the
 * autoComplete values and the one-time-code box, offline turning the
 * network buttons off (never the way back), one alert, no Google button,
 * no dash, percent, deposit or unbacked claim.
 */

const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /[\u2013\u2014\u2026\u00b7\u2212]/,
  /google/i,
  /\bOR\b/,
  /no sign-up fee/i,
  /only earn when you do/i,
  /nothing is charged/i,
  /work(s)? once/i,
];

/** Words only: tags stripped, entities decoded. */
const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
const expectClean = (html: string) => {
  const w = text(html);
  for (const re of BANNED) expect(w).not.toMatch(re);
  // Raw markup too (attributes, aria labels).
  expect(html).not.toMatch(/[\u2013\u2014\u2026\u00b7\u2212]/);
  expect(html).not.toMatch(/google/i);
};
const render = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

/** Opening tags of one element, whatever the attribute order. */
const tags = (html: string, name: string) => html.match(new RegExp(`<${name}\\b[^>]*>`, "gi")) ?? [];
const has = (tag: string, attr: string, value?: string) =>
  value === undefined
    ? new RegExp(`\\s${attr}(=|\\s|>|/)`, "i").test(tag)
    : new RegExp(`\\s${attr}="${value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`, "i").test(tag);
/** The `<button>` (or `<a>`) whose words are exactly `label`. */
const control = (html: string, label: string, name = "button") => {
  const re = new RegExp(`(<${name}\\b[^>]*>)([\\s\\S]*?)</${name}>`, "gi");
  for (const m of html.matchAll(re)) if (text(m[2] ?? "") === label) return m[1] ?? "";
  throw new Error(`no ${name} "${label}"`);
};
/** The code boxes sit in the v2 wrapper that restyles them. */
const codeWrapped = (html: string) => /class="m-auth__code"/.test(html);
const alerts = (html: string) => html.match(/role="alert"/g)?.length ?? 0;

const noop = () => {};
const err = (status: number, code: string, message = "The API's words.") => new ApiClientError(status, code, message);

describe("auth-view rules", () => {
  it("explainedWords: the API's words only for an explained 4xx", () => {
    expect(explainedWords(err(422, "validation_error"), "fallback")).toBe("The API's words.");
    expect(explainedWords(err(429, "rate_limited"), "fallback")).toBe("The API's words.");
    expect(explainedWords(err(500, "internal_error"), "fallback")).toBe("fallback");
    expect(explainedWords(err(503, "unavailable"), "fallback")).toBe("fallback");
    expect(explainedWords(err(413, "unknown_error"), "fallback")).toBe("fallback");
    expect(explainedWords(new Error("boom"), "fallback")).toBe("fallback");
    expect(explainedWords(new TypeError("Failed to fetch"), "fallback")).toBe("fallback");
  });

  it("signInErrorWords: account_locked and invalid_credentials words override the API's", () => {
    expect(signInErrorWords(err(423, "account_locked", "Locked."))).toBe(
      "Too many failed attempts. Try again in 15 minutes, or reset your password.",
    );
    expect(signInErrorWords(err(401, "invalid_credentials", "That phone or email and password don't match."))).toBe(
      "That email and password don't match.",
    );
    expect(signInErrorWords(err(403, "account_suspended"))).toBe("The API's words.");
    expect(signInErrorWords(err(500, "internal_error"))).toBe("Something went wrong. Please try again.");
  });

  it("twoFactorWords: where the code went, by channel", () => {
    expect(twoFactorWords({ channel: "sms", masked: "+254 7** *** 678" })).toEqual({
      heading: "Enter your code",
      subheading: "We texted a 6-digit code to +254 7** *** 678. It expires in 10 minutes.",
    });
    expect(twoFactorWords({ channel: "email", masked: "j***@x.co.ke" }).subheading).toBe(
      "We emailed a 6-digit code to j***@x.co.ke. It expires in 10 minutes.",
    );
    expect(resentWords("sms", "+254 7** *** 678")).toBe("Texted a new code to +254 7** *** 678.");
    expect(resentWords("email", "j***@x.co.ke")).toBe("Sent a code to j***@x.co.ke.");
  });

  it("twoFactorErrorOutcome: an expired challenge is cleared; any other error keeps it", () => {
    expect(twoFactorErrorOutcome(err(410, "two_factor_challenge_expired"))).toEqual({
      words: "That sign-in attempt expired. Enter your password again.",
      clearChallenge: true,
    });
    expect(twoFactorErrorOutcome(err(400, "two_factor_invalid_code", "That code isn't right."))).toEqual({
      words: "That code isn't right.",
      clearChallenge: false,
    });
    expect(twoFactorErrorOutcome(new Error("offline"))).toEqual({
      words: "That code didn't work. Try again.",
      clearChallenge: false,
    });
  });

  it("createAccountErrorWords: account_exists says sign in with the same account", () => {
    expect(createAccountErrorWords(err(409, "account_exists"), "fb")).toMatch(/^You already have a CRAL account/);
    expect(createAccountErrorWords(err(422, "password_too_short"), "fb")).toBe("The API's words.");
    expect(createAccountErrorWords(err(502, "bad_gateway"), "fb")).toBe("fb");
  });

  it("resetLinkState: only a ?token= link resets, and only once the check says valid", () => {
    expect(resetLinkState(null, undefined)).toBe("expired");
    expect(resetLinkState(null, { valid: true })).toBe("expired");
    expect(resetLinkState("", { valid: true })).toBe("expired");
    expect(resetLinkState("t", undefined)).toBe("checking");
    expect(resetLinkState("t", "refused")).toBe("expired");
    expect(resetLinkState("t", { valid: false })).toBe("expired");
    expect(resetLinkState("t", { valid: true })).toBe("form");
  });

  it("resetLinkState: a network failure, a 5xx or offline is retry, never expired", () => {
    expect(resetCheckFailure(new TypeError("Failed to fetch"))).toBe("unreachable");
    expect(resetCheckFailure(err(500, "internal_error"))).toBe("unreachable");
    expect(resetCheckFailure(err(503, "unavailable"))).toBe("unreachable");
    expect(resetCheckFailure(err(413, "unknown_error"))).toBe("unreachable");
    expect(resetCheckFailure(err(400, "validation_error"))).toBe("refused");
    expect(resetLinkState("t", "unreachable")).toBe("retry");
    expect(resetLinkState("t", resetCheckFailure(new TypeError("Failed to fetch")))).toBe("retry");
    expect(resetLinkState("t", resetCheckFailure(err(502, "bad_gateway")))).toBe("retry");
    // Offline before the check ran: wait, don't call it dead.
    expect(resetLinkState("t", undefined, false)).toBe("retry");
    expect(resetLinkState("t", undefined, true)).toBe("checking");
    // No token is still expired, offline or not.
    expect(resetLinkState(null, undefined, false)).toBe("expired");
  });

  it("forgotOutcome: any API answer (a 4xx too) is sent; only a call that never reached CRAL retries", () => {
    expect(forgotOutcome(err(404, "not_found"))).toBe("sent");
    expect(forgotOutcome(err(429, "rate_limited"))).toBe("sent");
    expect(forgotOutcome(err(500, "internal_error"))).toBe("sent");
    expect(forgotOutcome(new TypeError("Failed to fetch"))).toBe("retry");
  });

  it("resetErrorOutcome: reset_token_expired goes to the expired view", () => {
    expect(resetErrorOutcome(err(410, "reset_token_expired"))).toEqual({ expired: true });
    expect(resetErrorOutcome(err(422, "password_breached"))).toEqual({ expired: false, words: "The API's words." });
    expect(resetErrorOutcome(err(500, "x"))).toEqual({ expired: false, words: "Something went wrong. Please try again." });
    expect(revokedWords(0)).toBe("Signed out everywhere else");
    expect(revokedWords(1)).toBe("Signed out of 1 other device");
    expect(revokedWords(3)).toBe("Signed out of 3 other devices");
  });

  it("assistWords: the link works for one hour (no single-use claim)", () => {
    const failed = assistWords(false);
    expect(failed.heading).toBe("That link didn't work");
    expect(failed.subheading).toMatch(/works for one hour/);
    expect(failed.subheading).not.toMatch(/once/i);
    expect(assistWords(true).heading).toBe("You've stopped filling this in");
  });
});

const signInProps = {
  email: "a@b.co.ke",
  pw: "secret",
  reveal: false,
  remember: true,
  busy: false,
  online: true,
  error: null,
  onEmail: noop,
  onPw: noop,
  onReveal: noop,
  onRemember: noop,
  onSubmit: noop,
};
const challenge = { id: "chl_1", masked: "+254 7** *** 678", channel: "sms" as const };
const twoFactorProps = {
  challenge,
  code: "",
  busy: false,
  resending: false,
  online: true,
  error: null,
  resentNote: null,
  onCode: noop,
  onSubmit: noop,
  onResend: noop,
  onStartOver: noop,
};

describe("markup", () => {
  it("AuthShell: one alert for an error, none without; no Google button or OR rule", () => {
    const withError = render(createElement(AuthShell, { heading: "H", subheading: "S", error: "Bad." }));
    expect(alerts(withError)).toBe(1);
    expect(text(withError)).toContain("Bad.");
    const without = render(createElement(AuthShell, { heading: "H", subheading: "S", error: null }));
    expect(alerts(without)).toBe(0);
    expectClean(withError);
    expect(text(withError)).toContain("Need a hand? Chat with us on WhatsApp");
  });

  it("AuthShell: the form comes before the brand panel in the DOM; the heading can take focus", () => {
    const html = render(createElement(AuthShell, { heading: "H", subheading: "S" }));
    expect(html.indexOf("<main")).toBeGreaterThanOrEqual(0);
    expect(html.indexOf("<main")).toBeLessThan(html.indexOf("Cruz Ride Auto Limited"));
    const h2 = tags(html, "h2")[0]!;
    expect(has(h2, "tabindex", "-1")).toBe(true);
  });

  it("brand panel: no sign-up-fee or earn-when-you-do claim, no middle dot", () => {
    const html = render(createElement(AuthShell, { heading: "H", subheading: "S", panel: "register" }));
    expect(text(html)).toContain("Free to sign up");
    expect(text(html)).toContain("Creating your account costs nothing.");
    expect(text(html)).toContain("CRAL - CRAL.CO.KE");
    expectClean(html);
  });

  it("SignInForm: labels, autoComplete values, a real checkbox, no Google", () => {
    const html = render(createElement(SignInForm, signInProps));
    expectClean(html);
    const inputs = tags(html, "input");
    const email = inputs.find((t) => has(t, "id", "email"))!;
    expect(has(email, "autocomplete", "email")).toBe(true);
    expect(has(email, "type", "email")).toBe(true);
    const pw = inputs.find((t) => has(t, "id", "pw"))!;
    expect(has(pw, "autocomplete", "current-password")).toBe(true);
    expect(has(pw, "type", "password")).toBe(true);
    expect(tags(html, "label").some((t) => has(t, "for", "email"))).toBe(true);
    expect(tags(html, "label").some((t) => has(t, "for", "pw"))).toBe(true);
    const box = inputs.find((t) => has(t, "type", "checkbox"))!;
    expect(has(box, "checked")).toBe(true);
    expect(text(html)).toContain("Keep me signed in");
    expect(has(control(html, "Sign in"), "type", "submit")).toBe(true);
    expect(has(control(html, "Sign in"), "disabled")).toBe(false);
    expect(alerts(html)).toBe(0);
  });

  it("SignInForm offline: Sign in is off with a neutral line; the links stay", () => {
    const html = render(createElement(SignInForm, { ...signInProps, online: false }));
    expect(has(control(html, "Sign in"), "disabled")).toBe(true);
    expect(text(html)).toContain(OFFLINE_WORDS);
    expect(alerts(html)).toBe(0);
    expect(has(control(html, "Forgot password?", "a"), "href", "/forgot-password")).toBe(true);
    expect(has(control(html, "Register instead", "a"), "href", "/create-account")).toBe(true);
  });

  it("SignInForm with an error shows it once, as the alert", () => {
    const html = render(createElement(SignInForm, { ...signInProps, error: "That email and password don't match." }));
    expect(alerts(html)).toBe(1);
    expect(text(html)).toContain("That email and password don't match.");
  });

  it("TwoFactorForm: the branch words, the one-time-code box, resend by text or email", () => {
    const html = render(createElement(TwoFactorForm, twoFactorProps));
    expectClean(html);
    expect(text(html)).toContain("Enter your code");
    expect(text(html)).toContain("We texted a 6-digit code to +254 7** *** 678. It expires in 10 minutes.");
    const boxes = tags(html, "input");
    expect(boxes).toHaveLength(6);
    expect(boxes.filter((t) => has(t, "autocomplete", "one-time-code"))).toHaveLength(1);
    expect(boxes.every((t) => has(t, "inputmode", "numeric"))).toBe(true);
    expect(tags(html, "label").some((t) => has(t, "for", "code"))).toBe(true);
    expect(has(boxes[0]!, "id", "code")).toBe(true);
    // Six digits needed before Finish.
    expect(has(control(html, "Finish signing in"), "disabled")).toBe(true);
    expect(has(control(html, "Resend text"), "disabled")).toBe(false);
    expect(has(control(html, "Email me the code instead"), "disabled")).toBe(false);
    expect(text(html)).toContain("Chat with CRAL support on WhatsApp");
  });

  it("TwoFactorForm: email channel words; six digits turn Finish on; offline turns the network off, never Start over", () => {
    const email = render(createElement(TwoFactorForm, { ...twoFactorProps, challenge: { ...challenge, channel: "email" as const, masked: "j***@x.co.ke" } }));
    expect(text(email)).toContain("We emailed a 6-digit code to j***@x.co.ke.");
    const ready = render(createElement(TwoFactorForm, { ...twoFactorProps, code: "123456" }));
    expect(has(control(ready, "Finish signing in"), "disabled")).toBe(false);
    const off = render(createElement(TwoFactorForm, { ...twoFactorProps, code: "123456", online: false }));
    expect(has(control(off, "Finish signing in"), "disabled")).toBe(true);
    expect(has(control(off, "Resend text"), "disabled")).toBe(true);
    expect(has(control(off, "Email me the code instead"), "disabled")).toBe(true);
    expect(has(control(off, "Start over"), "disabled")).toBe(false);
    expect(text(off)).toContain(OFFLINE_WORDS);
    const busy = render(createElement(TwoFactorForm, { ...twoFactorProps, code: "123456", busy: true }));
    expect(has(control(busy, "Resend text"), "disabled")).toBe(true);
    expect(has(control(busy, "Email me the code instead"), "disabled")).toBe(true);
    expect(has(control(busy, "Start over"), "disabled")).toBe(false);
    expect(codeWrapped(ready)).toBe(true);
    const resent = render(createElement(TwoFactorForm, { ...twoFactorProps, resentNote: "Sent a code to j***@x.co.ke." }));
    expect(text(resent)).toContain("Sent a code to j***@x.co.ke.");
  });

  it("CreateAccountForm and ConfirmEmailForm: new-password, one-time-code, Change never off", () => {
    const form = render(
      createElement(CreateAccountForm, {
        email: "",
        pw: "",
        reveal: true,
        busy: false,
        online: true,
        error: null,
        onEmail: noop,
        onPw: noop,
        onReveal: noop,
        onSubmit: noop,
      }),
    );
    expectClean(form);
    const pw = tags(form, "input").find((t) => has(t, "id", "reg-pw"))!;
    expect(has(pw, "autocomplete", "new-password")).toBe(true);
    expect(has(pw, "type", "text")).toBe(true);
    expect(text(form)).toContain("Hide");
    expect(tags(form, "input").some((t) => has(t, "autocomplete", "email"))).toBe(true);

    const confirm = render(
      createElement(ConfirmEmailForm, {
        email: "a@b.co.ke",
        code: "",
        busy: false,
        online: false,
        error: null,
        onCode: noop,
        onSubmit: noop,
        onResend: noop,
        onChange: noop,
      }),
    );
    expectClean(confirm);
    expect(text(confirm)).toContain("Code sent to a@b.co.ke");
    expect(tags(confirm, "input").filter((t) => has(t, "autocomplete", "one-time-code"))).toHaveLength(1);
    expect(tags(confirm, "input").every((t) => has(t, "inputmode", "numeric"))).toBe(true);
    expect(has(control(confirm, "Verify and start setup"), "disabled")).toBe(true);
    expect(has(control(confirm, "Resend code"), "disabled")).toBe(true);
    expect(has(control(confirm, "Change"), "disabled")).toBe(false);
  });

  it("Forgot: email autoComplete; sent view names no account as found", () => {
    const form = render(createElement(ForgotForm, { email: "", busy: false, online: true, onEmail: noop, onSubmit: noop }));
    expectClean(form);
    expect(tags(form, "input").some((t) => has(t, "autocomplete", "email"))).toBe(true);
    expect(has(control(form, "Back to sign in", "a"), "href", "/sign-in")).toBe(true);
    const sent = render(createElement(ForgotSent, { email: "a@b.co.ke", onAnother: noop }));
    expectClean(sent);
    expect(text(sent)).toContain("If that account exists");
    expect(text(sent)).toContain("Sent to a@b.co.ke if it has a CRAL account");
    const retry = render(
      createElement(ForgotForm, { email: "a@b.co.ke", busy: false, online: true, error: FORGOT_RETRY_WORDS, onEmail: noop, onSubmit: noop }),
    );
    expect(alerts(retry)).toBe(1);
    expect(text(retry)).toContain(FORGOT_RETRY_WORDS);
    expect(text(retry)).not.toMatch(/Check your email/);
  });

  it("ResetRetry: never says expired; Try again off offline with the line, the way back stays", () => {
    const on = render(createElement(ResetRetry, { online: true, onRetry: noop }));
    expectClean(on);
    expect(text(on)).toContain("Couldn't check this link");
    expect(text(on)).not.toMatch(/expired/i);
    expect(has(control(on, "Try again"), "disabled")).toBe(false);
    const off = render(createElement(ResetRetry, { online: false, onRetry: noop }));
    expect(has(control(off, "Try again"), "disabled")).toBe(true);
    expect(text(off)).toContain(OFFLINE_WORDS);
    expect(has(control(off, "Back to sign in", "a"), "href", "/sign-in")).toBe(true);
  });

  it("Reset views: checking, expired link to forgot, the form, done", () => {
    expectClean(render(createElement(ResetChecking)));
    const expired = render(createElement(ResetExpired));
    expectClean(expired);
    expect(has(control(expired, "Send me a new one", "a"), "href", "/forgot-password")).toBe(true);
    const form = render(
      createElement(ResetForm, {
        invite: false,
        masked: "a***@b.co.ke",
        pw: "",
        reveal: false,
        busy: false,
        online: true,
        error: "Pick a longer one.",
        onPw: noop,
        onReveal: noop,
        onSubmit: noop,
      }),
    );
    expectClean(form);
    expect(alerts(form)).toBe(1);
    expect(has(tags(form, "input").find((t) => has(t, "id", "new-pw"))!, "autocomplete", "new-password")).toBe(true);
    expect(text(form)).toContain("Setting a new password for a***@b.co.ke.");
    const invite = render(
      createElement(ResetForm, {
        invite: true,
        masked: null,
        pw: "",
        reveal: false,
        busy: false,
        online: false,
        error: null,
        onPw: noop,
        onReveal: noop,
        onSubmit: noop,
      }),
    );
    expect(text(invite)).toContain("Set your password");
    expect(has(control(invite, "Set password"), "disabled")).toBe(true);
    expect(has(control(invite, "Sign in", "a"), "href", "/sign-in")).toBe(true);
    const done = render(createElement(ResetDone, { invite: false, revoked: 2, onSignIn: noop }));
    expectClean(done);
    expect(text(done)).toContain("Signed out of 2 other devices");
  });

  it("AssistView: one hour, not once; sign in is for owners", () => {
    const failed = render(createElement(AssistView, { ended: false }));
    expectClean(failed);
    expect(text(failed)).toContain("An assist link works for one hour.");
    const ended = render(createElement(AssistView, { ended: true }));
    expectClean(ended);
    expect(text(ended)).toContain("You've stopped filling this in");
    expect(text(ended)).toContain("is for owners only.");
  });

  it("PhoneInput is kept: +254, tel input, tel-national", () => {
    const html = render(createElement(PhoneInput, { id: "p", value: "", onChange: noop }));
    const input = tags(html, "input")[0]!;
    expect(has(input, "inputmode", "tel")).toBe(true);
    expect(has(input, "autocomplete", "tel-national")).toBe(true);
    expect(text(html)).toContain("+254");
  });
});
