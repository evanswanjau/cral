import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { CloseAccount, CloseAccountConfirm } from "../../components/settings/CloseAccount.js";
import { SessionsCard } from "../../components/settings/SessionsCard.js";
import { SigningIn, TwoFactorOffForm, type PasswordForm } from "../../components/settings/SigningIn.js";
import { Switch } from "../../components/settings/Switch.js";
import type { SessionRow, TwoFactorState } from "../auth-api.js";
import {
  CLOSING_PAYOUT_WORDS,
  PASSWORD_MIN,
  canConfirm,
  canToggleTwoFactor,
  closeAccountWords,
  confirmName,
  deviceWords,
  passwordDoneWords,
  passwordReady,
  revokedWords,
  seenWords,
  sessionWords,
  twoFactorWords,
} from "../security-view.js";

/**
 * Phase 7 M9b, Settings -> Security on v2. Same calls and bodies as v1
 * (2FA off is the password only); the 2FA line names only `GET /auth/2fa`'s
 * masked number and claims a code at every sign-in, never "on a new
 * device"; closing the account promises nothing the API doesn't do.
 */

/** Markup as words: tags stripped and entities decoded, so the bans below read what a person sees. */
const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** Merchant copy: no rate, deposit, commission terms, unbacked promise, en/em dash or ellipsis. */
const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /new device/i,
  /listings come down/i,
  /still pay out/i,
  /everything is removed/i,
  /permanently deleted/i,
  /working days?/i,
  /hirers never see/i,
  /[\u2013\u2014\u2026]/,
];
const expectClean = (html: string) => {
  const words = text(html);
  for (const re of BANNED) expect(words).not.toMatch(re);
};
const render = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

const ON: TwoFactorState = { enabled: true, method: "sms", masked_destination: "+2547****678", enrolled_at: "2026-11-01T08:00:00Z" };
const OFF: TwoFactorState = { enabled: false, method: null, masked_destination: null, enrolled_at: null };

const session = (over: Partial<SessionRow> = {}): SessionRow => ({
  id: "ses_1",
  device: "Wanjiru's laptop",
  approximate_location: null,
  user_agent: "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/120.0 Safari/537.36",
  last_seen_at: "2026-12-09T07:00:00Z",
  is_current: true,
  ...over,
});

const CLOSED: PasswordForm = { open: false, current: "", next: "", error: null, saving: false };
const noop = () => undefined;

const signingIn = (over: Partial<Parameters<typeof SigningIn>[0]> = {}) =>
  render(
    createElement(SigningIn, {
      password: CLOSED,
      twoFactor: ON,
      twoFactorLoading: false,
      twoFactorFailed: false,
      twoFactorBusy: false,
      phoneVerified: true,
      profileTab: "My profile",
      online: true,
      onPasswordOpen: noop,
      onPasswordCancel: noop,
      onCurrent: noop,
      onNext: noop,
      onPasswordSubmit: noop,
      onTwoFactorToggle: noop,
      onTwoFactorRetry: noop,
      ...over,
    }),
  );

describe("password", () => {
  it("needs the current password and a new one of the API's minimum (ChangePasswordSchema)", () => {
    expect(PASSWORD_MIN).toBe(10);
    expect(passwordReady("", "a-long-password")).toBe(false);
    expect(passwordReady("x", "123456789")).toBe(false);
    expect(passwordReady("x", "1234567890")).toBe(true);
  });

  it("says how many other devices were signed out, from sessions_revoked", () => {
    expect(passwordDoneWords(0)).toBe("Password changed.");
    expect(passwordDoneWords(1)).toBe("Password changed. 1 other device was signed out.");
    expect(passwordDoneWords(3)).toBe("Password changed. 3 other devices were signed out.");
  });

  it("asks for both passwords with their autocomplete hints and the API's words on the named field", () => {
    const html = signingIn({
      password: { open: true, current: "", next: "short", error: { field: "current", message: "Your current password is incorrect." }, saving: false },
    });
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect(html).toMatch(/autocomplete="new-password"/i);
    expect(text(html)).toContain("Current password");
    expect(text(html)).toContain("New password");
    expect(text(html)).toContain("Your current password is incorrect.");
    expectClean(html);
  });
});

describe("SMS code at sign-in", () => {
  it("on: the masked number from GET /auth/2fa, at every sign-in", () => {
    const w = twoFactorWords(ON, true);
    expect(w.line).toBe("A code is texted to +2547****678 every time you sign in.");
    expect(w.verifyFirst).toBe(false);
    expect(twoFactorWords({ enabled: true, masked_destination: null }, true).line).toContain("your phone");
  });

  it("off: an offer with a verified phone, else verify first", () => {
    expect(twoFactorWords(OFF, true).verifyFirst).toBe(false);
    expect(twoFactorWords(OFF, false).verifyFirst).toBe(true);
    expect(canToggleTwoFactor(false, false)).toBe(false);
    expect(canToggleTwoFactor(false, true)).toBe(true);
    expect(canToggleTwoFactor(true, false)).toBe(true);
  });

  it("never names the profile phone or a new device", () => {
    const html = signingIn();
    expect(text(html)).toContain("+2547****678");
    expect(html).not.toContain("+254712345678");
    expectClean(html);
  });

  it("links to the profile tab to verify first, and the switch is off then", () => {
    const html = signingIn({ twoFactor: OFF, phoneVerified: false });
    expect(html).toContain('href="/settings?tab=business"');
    expect(text(html)).toContain("Verify it on the My profile tab");
    expect(html).toMatch(/role="switch"[^>]*disabled=""/);
    expectClean(html);
  });

  it("names the switch and ties it to its words", () => {
    const html = signingIn();
    expect(html).toContain('aria-label="SMS code at sign-in"');
    expect(html).toContain('aria-describedby="m-set-2fa-words"');
    expect(html).toContain('id="m-set-2fa-words"');
  });

  it("has its own error and offline states", () => {
    expect(text(signingIn({ twoFactor: undefined, twoFactorFailed: true }))).toContain("Try again");
    expect(text(signingIn({ twoFactor: undefined, online: false }))).toContain("You're offline");
  });

  it("asks for the password only to turn it off, with the API's words in the field", () => {
    const html = render(createElement(TwoFactorOffForm, { password: "", error: "That password isn't right.", canSubmit: false, onPassword: noop, onSubmit: noop }));
    expect(text(html)).toContain("Password");
    expect(text(html)).toContain("That password isn't right.");
    expect(html).toMatch(/autocomplete="current-password"/i);
    expect((html.match(/<input/g) ?? []).length).toBe(1);
    expectClean(html);
  });
});

describe("the switch", () => {
  it("is a native checkbox with role switch, its own name, and a description when locked", () => {
    const html = render(createElement(Switch, { checked: true, label: "Payout sent, SMS", disabled: true, describedBy: "why", onChange: noop }));
    expect(html).toContain('type="checkbox"');
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Payout sent, SMS"');
    expect(html).toContain('aria-describedby="why"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('checked=""');
  });
});

describe("sessions", () => {
  it("this device and a count of the others", () => {
    const rows = [session(), session({ id: "ses_2", is_current: false }), session({ id: "ses_3", is_current: false })];
    const s = sessionWords(rows);
    expect(s.current?.id).toBe("ses_1");
    expect(s.others).toBe(2);
    expect(s.line).toBe("Also signed in on 2 other devices.");
    expect(sessionWords([session()]).line).toBe("This is the only device signed in.");
  });

  it("reads the browser and when it was seen, in Nairobi", () => {
    expect(deviceWords(null)).toBe("Browser");
    expect(deviceWords("Mozilla/5.0 (Linux; Android 14) Chrome/120 Mobile Safari/537.36")).toBe("Chrome on a phone");
    expect(deviceWords("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) Version/17.0 Mobile/15E148 Safari/604.1")).toBe("Safari on a tablet");
    expect(seenWords("2026-12-09T07:00:00Z", new Date("2026-12-09T07:02:00Z"))).toBe("Active now");
    expect(seenWords("not a date")).toBe("");
    expect(seenWords("2026-12-08T22:30:00Z", new Date("2026-12-09T07:00:00Z"))).toBe("Last seen 9 December 2026, 01:30");
  });

  it("revoke-all words from `revoked`", () => {
    expect(revokedWords(0)).toBe("No other devices were signed in.");
    expect(revokedWords(1)).toBe("Signed out on 1 other device.");
  });

  it("offers sign out everywhere else only with others signed in, off offline", () => {
    const one = render(createElement(SessionsCard, { rows: [session()], loading: false, failed: false, online: true, revoking: false, onRetry: noop, onRevokeAll: noop }));
    expect(text(one)).not.toContain("Sign out everywhere else");
    const two = render(
      createElement(SessionsCard, {
        rows: [session(), session({ id: "ses_2", is_current: false })],
        loading: false,
        failed: false,
        online: false,
        revoking: false,
        onRetry: noop,
        onRevokeAll: noop,
      }),
    );
    expect(text(two)).toContain("Sign out everywhere else");
    expect(two).toMatch(/<button[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Sign out everywhere else/);
    expectClean(two);
    const failed = render(createElement(SessionsCard, { rows: undefined, loading: false, failed: true, online: true, revoking: false, onRetry: noop, onRevokeAll: noop }));
    expect(text(failed)).toContain("Try again");
  });
});

describe("close account", () => {
  it("types the company's name, else the person's (v1 parity)", () => {
    expect(confirmName({ owner_type: "company", company_name: "Kamau Motors Ltd", first_name: "Wanjiru", surname: "Kamau" })).toBe("Kamau Motors Ltd");
    expect(confirmName({ owner_type: "individual", company_name: null, first_name: "Wanjiru", surname: "Kamau" })).toBe("Wanjiru Kamau");
    expect(confirmName({ owner_type: "individual", company_name: null, first_name: null, surname: null })).toBe("");
  });

  it("confirms on an empty name, else trimmed and case-insensitive (v1 parity)", () => {
    expect(canConfirm("", "")).toBe(true);
    expect(canConfirm("", "Wanjiru Kamau")).toBe(false);
    expect(canConfirm("  wanjiru kamau ", "Wanjiru Kamau")).toBe(true);
    expect(canConfirm("Wanjiru", "Wanjiru Kamau")).toBe(false);
  });

  it("says what the API does and no more; the payout line matches M9a's", () => {
    const open = closeAccountWords("active", null);
    expect(open.lines.join(" ")).toContain("Other devices are signed out at once.");
    expect(open.lines.join(" ")).toContain("30 days");
    expect(open.lines.join(" ")).toContain(`${CLOSING_PAYOUT_WORDS} Close it after your last payout.`);
    const closing = closeAccountWords("pending_deletion", "2027-01-08T06:00:00Z");
    expect(closing.title).toBe("This account is closing");
    expect(closing.lines[0]).toContain("on 8 January 2027");
    expect(closing.lines).toContain(CLOSING_PAYOUT_WORDS);
  });

  it("card and confirm carry no listing or payout promise; the name field has a visible label", () => {
    const card = render(createElement(CloseAccount, { status: "active", scheduledAt: null, online: true, keeping: false, onClose: noop, onKeep: noop }));
    expect(text(card)).toContain("Close account");
    expectClean(card);
    const pending = render(createElement(CloseAccount, { status: "pending_deletion", scheduledAt: "2027-01-08T06:00:00Z", online: false, keeping: false, onClose: noop, onKeep: noop }));
    expect(text(pending)).toContain("Keep my account");
    expect(pending).toMatch(/<button[^>]*disabled=""/);
    expectClean(pending);
    const confirm = render(createElement(CloseAccountConfirm, { name: "Wanjiru Kamau", typed: "", onTyped: noop }));
    expect(confirm).toMatch(/<label[^>]*>Type Wanjiru Kamau to confirm<\/label>/);
    expectClean(confirm);
    const noName = render(createElement(CloseAccountConfirm, { name: "", typed: "", onTyped: noop }));
    expect(noName).not.toContain("<input");
  });
});
