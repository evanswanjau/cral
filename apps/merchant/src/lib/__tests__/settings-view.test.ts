import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { AccountDocs } from "../../components/settings/AccountDocs.js";
import { PayoutMethod } from "../../components/settings/PayoutMethod.js";
import { PhoneVerify } from "../../components/settings/PhoneVerify.js";
import { ProfileFields } from "../../components/settings/ProfileFields.js";
import { SaveBarV2 } from "../../components/settings/SaveBarV2.js";
import { SettingsHead } from "../../components/settings/SettingsHead.js";
import { Statements } from "../../components/settings/Statements.js";
import type { MerchantProfile, ProfileDocument } from "../settings-api.js";
import {
  PROFILE_FIELDS,
  SETTINGS_LEDE,
  STATEMENTS_EMPTY,
  SUSPENDED_WORDS,
  accountName,
  accountWords,
  bankGaps,
  bankOptions,
  canEditProfile,
  canVerifyPhone,
  changeFieldsWords,
  codeSentWords,
  docAction,
  docLine,
  docState,
  docsFoot,
  methodReason,
  mpesaGap,
  payoutBody,
  payoutDirty,
  payoutDraft,
  profileDraft,
  profileMode,
  profilePatch,
  scheduleWords,
  settingsTab,
  statusBanner,
  tabLabel,
  type PayoutDraft,
} from "../settings-view.js";

/**
 * Phase 7 M9a, Settings' frame, Business / My profile and Payouts on v2.
 * Same calls and payloads as v1 (the payout body and the profile patch
 * keys are pinned here), except the phone can be verified on a locked
 * profile. No payout timing, fee or commission claim; "Approved" only
 * from `approved_at`; the code step names only the masked number from
 * the start call.
 */

const doc = (over: Partial<ProfileDocument> = {}): ProfileDocument => ({
  kind: "national_id",
  label: "National ID",
  group: "personal",
  review_state: "ok",
  uploaded_at: "2026-11-02T08:00:00Z",
  document_id: "doc_1",
  review_note: null,
  ...over,
});

const profile = (over: Partial<MerchantProfile> = {}): MerchantProfile => ({
  owner_type: "individual",
  trading_name: null,
  company_name: null,
  company_cert_no: null,
  company_kra: null,
  company_email: null,
  company_address: null,
  first_name: "Wanjiru",
  middle_name: null,
  surname: "Kamau",
  kra_pin: "A012345678Z",
  national_id: "12345678",
  email: "wanjiru@example.com",
  phone: "+254712345678",
  phone_verified: true,
  account_status: "active",
  deletion_scheduled_at: null,
  approved_at: "2026-11-05T09:00:00Z",
  member_since: "2026-10-30T21:30:00Z",
  profile_locked: true,
  pending_change: null,
  merchant_rating: null,
  payout: {
    method: "mpesa",
    schedule: "weekly",
    mpesa_number: "+254712345678",
    mpesa_number_verified: true,
    mpesa_name: "Wanjiru Kamau",
    bank_name: null,
    bank_branch: null,
    bank_account_name: null,
    bank_account_number: null,
  },
  documents: [doc(), doc({ kind: "kra_pin", label: "KRA PIN certificate", document_id: "doc_2" })],
  ...over,
});

const COMPANY = profile({
  owner_type: "company",
  company_name: "Kamau Motors Ltd",
  payout: { ...profile().payout, method: "bank", schedule: "monthly", bank_name: "Equity Bank", bank_account_number: "0110234567890" },
});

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

/** Merchant copy: no rate, deposit, commission terms, timing promise, tick glyph, en/em dash or ellipsis. */
const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /working days?/i,
  /paid (on|every)/i,
  /same day/i,
  /on completion/i,
  /hirers never see/i,
  /\u2713/,
  /[\u2013\u2014\u2026]/,
];
const expectClean = (html: string) => {
  const words = text(html);
  for (const re of BANNED) expect(words).not.toMatch(re);
};
const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));

describe("the frame", () => {
  it("reads ?tab= by key, anything else is the first tab", () => {
    expect(settingsTab("payouts")).toBe("payouts");
    expect(settingsTab("security")).toBe("security");
    expect(settingsTab("notifications")).toBe("notifications");
    expect(settingsTab("people")).toBe("business");
    expect(settingsTab(null)).toBe("business");
  });

  it("calls the first tab My profile for a person, Business for a company", () => {
    expect(tabLabel("business", "individual")).toBe("My profile");
    expect(tabLabel("business", undefined)).toBe("My profile");
    expect(tabLabel("business", "company")).toBe("Business");
    expect(tabLabel("payouts", "company")).toBe("Payouts");
  });

  it("says Approved only from approved_at, and signed up from member_since", () => {
    expect(accountWords(profile())).toEqual({ tone: "verified", label: "Approved by CRAL", since: "Signed up 31 October 2026" });
    expect(accountWords(profile({ approved_at: null })).label).toBe("In review");
    expect(accountWords(profile({ approved_at: null, profile_locked: false })).label).toBe("Not sent for review");
    const html = render(createElement(SettingsHead, { profile: profile({ approved_at: null }) }));
    expect(text(html)).not.toMatch(/approved|verified/i);
    expectClean(html);
  });

  it("names the account by company or person", () => {
    expect(accountName(COMPANY)).toBe("Kamau Motors Ltd");
    expect(accountName(profile())).toBe("Wanjiru Kamau");
    expect(accountName(profile({ first_name: null, surname: null }))).toBe("Your account");
  });

  it("uses the API's own sentence for a suspension", () => {
    expect(statusBanner(profile({ account_status: "suspended" }))).toEqual({ title: SUSPENDED_WORDS, body: null, link: false });
    expect(SUSPENDED_WORDS).toBe("This account is suspended. Contact CRAL support.");
    expect(statusBanner(profile())).toBeNull();
  });

  it("says what closing removes, and that payouts stop, never that everything goes", () => {
    const b = statusBanner(profile({ account_status: "pending_deletion", deletion_scheduled_at: "2027-01-08T10:00:00Z" }))!;
    expect(b.body).toBe("Your sign-in, email and phone number are removed on 8 January 2027 unless you keep the account. No new payout runs are scheduled while it is closing.");
    expect(b.body).not.toMatch(/everything/i);
    const html = render(createElement(SettingsHead, { profile: profile({ account_status: "pending_deletion", deletion_scheduled_at: null }) }));
    expect(text(html)).toMatch(/30 days after you asked/);
    expect(html).toContain('href="/settings?tab=security"');
    expectClean(html);
  });

  it("keeps the lede plain", () => {
    for (const re of BANNED) expect(SETTINGS_LEDE).not.toMatch(re);
  });
});

describe("Business / My profile", () => {
  it("pins the eleven patch fields", () => {
    expect([...PROFILE_FIELDS]).toEqual([
      "first_name",
      "middle_name",
      "surname",
      "national_id",
      "kra_pin",
      "phone",
      "company_name",
      "company_cert_no",
      "company_kra",
      "company_email",
      "company_address",
    ]);
  });

  it("sends only the changed fields", () => {
    const base = profileDraft(profile());
    expect(profilePatch(base, base)).toEqual({});
    expect(profilePatch(base, { ...base, phone: "+254700000001", kra_pin: "A099999999Z" })).toEqual({ phone: "+254700000001", kra_pin: "A099999999Z" });
    expect(profileDraft(profile({ middle_name: null })).middle_name).toBe("");
  });

  it("locks after submission: requests go to review, a pending one waits", () => {
    expect(profileMode(profile({ profile_locked: false }), false)).toBe("open");
    expect(profileMode(profile(), false)).toBe("locked");
    expect(profileMode(profile(), true)).toBe("requesting");
    const pending = { id: "pcr_1", status: "pending" as const, changes: { phone: "+254700000001", kra_pin: "A1" }, reviewer_note: null, submitted_at: "2026-12-01T08:00:00Z", decided_at: null };
    expect(profileMode(profile({ pending_change: pending }), false)).toBe("pending");
    expect(canEditProfile("open")).toBe(true);
    expect(canEditProfile("requesting")).toBe(true);
    expect(canEditProfile("locked")).toBe(false);
    expect(canEditProfile("pending")).toBe(false);
    expect(changeFieldsWords(pending.changes)).toBe("Phone number, KRA PIN");
  });

  it("offers phone verification on a locked profile, never with an unsaved phone edit", () => {
    const locked = profile({ profile_locked: true, phone_verified: false });
    expect(canVerifyPhone(locked, false)).toBe(true);
    expect(canVerifyPhone(locked, true)).toBe(false);
    expect(canVerifyPhone(profile({ phone_verified: true }), false)).toBe(false);
    expect(canVerifyPhone(profile({ phone: null, phone_verified: false }), false)).toBe(false);
  });

  it("names only the masked number from the start call", () => {
    expect(codeSentWords("+2547******78")).toBe("Enter the 6-digit code texted to +2547******78");
    expect(codeSentWords("")).toBe("Enter the 6-digit code texted to your phone");
    const html = render(createElement(PhoneVerify, { flash: () => undefined }));
    expect(text(html)).toMatch(/Text me a code/);
    expect(text(html)).not.toMatch(/\d{6,}/);
    expectClean(html);
  });

  it("shows fields read-only when locked, and the phone badge from phone_verified", () => {
    const p = profile({ phone_verified: false });
    const html = render(createElement(ProfileFields, { profile: p, draft: profileDraft(p), canEdit: false, onChange: () => undefined }));
    expect(html.match(/readOnly=""|readonly=""/gi)?.length).toBe(7);
    expect(text(html)).toMatch(/Not verified/);
    expect(text(html)).not.toMatch(/Hirers never see|Receipts and payout statements/i);
    expectClean(html);
    const company = render(createElement(ProfileFields, { profile: COMPANY, draft: profileDraft(COMPANY), canEdit: true, onChange: () => undefined }));
    expect(text(company)).toMatch(/Company details/);
    expect(text(company)).toMatch(/Contact person/);
    expectClean(company);
  });

  it("reads a never-uploaded document as needed, and Ops's reason when sent back", () => {
    expect(docState(doc({ document_id: null, review_state: "pending" }))).toBe("missing");
    expect(docState(doc({ review_state: "pending" }))).toBe("pending");
    expect(docLine(doc({ review_state: "rejected", review_note: "Blurry \u2014 retake" }))).toBe("Sent back: Blurry - retake");
    expect(docLine(doc({ review_state: "rejected" }))).toBe("Sent back by the reviewer");
    expect(docLine(doc())).toBe("Uploaded 2 November 2026");
    expect(docLine(doc({ document_id: null, uploaded_at: null }))).toBe("Not uploaded yet");
  });

  it("lets a rejected or expiring document be replaced on a locked account", () => {
    expect(docAction(doc({ review_state: "rejected" }), false)).toBe("Upload a new one");
    expect(docAction(doc({ review_state: "expiring" }), false)).toBe("Upload a new one");
    expect(docAction(doc(), false)).toBeNull();
    expect(docAction(doc(), true)).toBe("Replace");
    expect(docAction(doc({ document_id: null }), true)).toBe("Upload");
    const html = render(
      createElement(AccountDocs, {
        documents: [doc({ review_state: "rejected", review_note: "Expired" }), doc({ kind: "kra_pin", label: "KRA PIN" })],
        isCompany: false,
        canEdit: false,
        online: true,
        uploading: null,
        opening: null,
        onUpload: () => undefined,
        onView: () => undefined,
      }),
    );
    expect(text(html)).toMatch(/Upload a new one/);
    expect(text(html)).toMatch(/Sent back: Expired/);
    expect(text(html)).not.toMatch(/\bReplace\b/);
    expect(text(html)).toMatch(/A new file goes to a CRAL reviewer/);
    expect(docsFoot(false, false)).toBe("To replace a document, request a change above.");
    expect(docsFoot(false, true)).toBe("To replace a document, request a change.");
    expect(docsFoot(true, true)).toBe("A new file goes to a CRAL reviewer.");
    expectClean(html);
  });
});

describe("Payouts", () => {
  const draft = (over: Partial<PayoutDraft> = {}): PayoutDraft => ({ ...payoutDraft(profile()), ...over });

  it("sends v1's body exactly: bank is always monthly, M-Pesa sends only its name", () => {
    expect(payoutBody(draft())).toEqual({ method: "mpesa", schedule: "weekly", mpesa_name: "Wanjiru Kamau" });
    expect(Object.keys(payoutBody(draft({ method: "bank", schedule: "weekly", bank_name: "Equity Bank" })))).toEqual([
      "method",
      "schedule",
      "bank_name",
      "bank_branch",
      "bank_account_name",
      "bank_account_number",
    ]);
    expect(payoutBody(draft({ method: "bank", schedule: "weekly" })).schedule).toBe("monthly");
    expect(payoutDirty(draft(), draft())).toBe(false);
    expect(payoutDirty(draft(), draft({ schedule: "monthly" }))).toBe(true);
  });

  it("says when money is added to a run, never a paid day", () => {
    expect(scheduleWords("mpesa", "weekly")).toBe("Money ready for you is added to a payout run on Mondays.");
    expect(scheduleWords("mpesa", "monthly")).toBe("Money ready for you is added to a payout run on the 1st of each month.");
    expect(scheduleWords("bank", "weekly")).toBe("Money ready for you is added to a payout run on the 1st of each month.");
    for (const s of [scheduleWords("mpesa", "weekly"), scheduleWords("bank", "monthly")]) expect(s).not.toMatch(/paid (on|every)/i);
  });

  it("hints what a bank payout still needs, from the saved details too", () => {
    expect(bankGaps(draft())).toBeNull();
    expect(bankGaps(draft({ method: "bank" }))).toBe("Add the bank and the account number. A bank payout can't be sent without them.");
    expect(bankGaps(draft({ method: "bank", bank_name: "Equity Bank" }))).toBe("Add the account number. A bank payout can't be sent without it.");
    expect(bankGaps(payoutDraft(COMPANY))).toBeNull();
    const savedGap = profile({ payout: { ...profile().payout, method: "bank", bank_name: "Equity Bank" } });
    expect(bankGaps(payoutDraft(savedGap))).toMatch(/account number/);
    expect(mpesaGap(draft(), profile({ phone_verified: false }))).toMatch(/Verify your phone number/);
    expect(mpesaGap(draft(), profile())).toBeNull();
    expect(mpesaGap(draft({ method: "bank" }), profile({ phone_verified: false }))).toBeNull();
  });

  it("keeps the blank bank first and a saved bank not on the list", () => {
    expect(bankOptions(["Equity Bank"], "")[0]).toEqual({ value: "", label: "Select a bank" });
    expect(bankOptions(["Equity Bank"], "Old Bank").map((o) => o.value)).toEqual(["", "Old Bank", "Equity Bank"]);
  });

  it("gives companies the API's bank-only reason", () => {
    expect(methodReason("company")).toBe("Registered companies are paid by bank transfer only.");
  });

  /** Each picker: a labelled group, exactly one chip pressed, its reason line tied by aria-describedby. */
  const groups = (html: string) => html.split('role="group"').slice(1);
  const pressed = (g: string) => (g.match(/aria-pressed="true"/g) ?? []).length;

  it("renders M-Pesa with two pickers, one chip pressed in each", () => {
    const p = profile();
    const html = render(createElement(PayoutMethod, { profile: p, draft: payoutDraft(p), onChange: () => undefined }));
    const gs = groups(html);
    expect(gs).toHaveLength(2);
    for (const g of gs) {
      expect(pressed(g)).toBe(1);
      const desc = /aria-describedby="([^"]+)"/.exec(g)![1]!;
      expect(g).toContain(`id="${desc}"`);
    }
    expect(text(html)).toMatch(/Payout method/);
    expect(text(html)).toMatch(/on Mondays/);
    expectClean(html);
  });

  it("renders a company on bank: M-Pesa off, the 1st, no gap", () => {
    const html = render(createElement(PayoutMethod, { profile: COMPANY, draft: payoutDraft(COMPANY), onChange: () => undefined }));
    const gs = groups(html);
    expect(gs).toHaveLength(1);
    expect(pressed(gs[0]!)).toBe(1);
    expect(gs[0]).toMatch(/aria-pressed="false"[^>]*disabled=""/);
    expect(text(html)).toMatch(/1st of each month/);
    expect(text(html)).toMatch(/in the name of Kamau Motors Ltd/);
    expect(html).toMatch(/<option value=""[ >]/);
    expectClean(html);
  });

  it("shows the bank gap beside the details when nothing is unsaved", () => {
    const p = profile({ payout: { ...profile().payout, method: "bank" } });
    const html = render(createElement(PayoutMethod, { profile: p, draft: payoutDraft(p), onChange: () => undefined }));
    expect(text(html)).toMatch(/A bank payout can't be sent without them/);
    const bar = render(createElement(SaveBarV2, { message: "Unsaved changes on this page", hint: bankGaps(payoutDraft(p)), saving: false, online: true, onSave: () => undefined, onDiscard: () => undefined }));
    expect(text(bar)).toMatch(/A bank payout can't be sent without them/);
    expectClean(bar);
  });

  it("lists statements with cents and a CSV tag, and an empty state", () => {
    const html = render(
      createElement(Statements, {
        months: [{ month: "2026-11", label: "November 2026", net: { amount: 1080045, currency: "KES" } }],
        loading: false,
        failed: false,
        online: true,
        downloading: null,
        onRetry: () => undefined,
        onDownload: () => undefined,
      }),
    );
    expect(text(html)).toMatch(/10,800\.45/);
    expect(text(html)).toMatch(/\bCSV\b/);
    expectClean(html);
    const empty = render(createElement(Statements, { months: [], loading: false, failed: false, online: true, downloading: null, onRetry: () => undefined, onDownload: () => undefined }));
    expect(text(empty)).toMatch(new RegExp(STATEMENTS_EMPTY.title));
    expectClean(empty);
  });
});
