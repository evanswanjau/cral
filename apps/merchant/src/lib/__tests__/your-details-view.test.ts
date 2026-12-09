import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { OnboardingDraft } from "../onboarding-draft.js";
import { stubBrowser } from "./browser-stubs.js";

/**
 * Phase 7 M10b2: onboarding "Your details" on v2. `detailsBlockers` is
 * empty exactly when v1's `requiredFilled` was truthy (a copy of it is
 * below, assist cases included), the owner-type flip, the payout words
 * (M9a's timing, never a "paid on" day), the phone-code buttons offline,
 * and the markup: no payout inputs and no Send under assist, labels
 * linked, no rate, deposit, long dash or unbacked claim.
 */

const stores = stubBrowser();

const { emptyDraft } = await import("../onboarding-draft.js");
const view = await import("../onboarding-view.js");
const { YourDetails } = await import("../../components/onboarding/steps/YourDetails.js");

type Draft = OnboardingDraft;

beforeEach(() => {
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

/** v1's `requiredFilled` (steps/YourDetails.tsx before M10b2), copied as it was. */
function v1RequiredFilled(draft: Draft, assist: boolean): boolean {
  const isCompany = draft.ownerType === "company";
  const payByBank = isCompany || draft.payoutMethod === "bank";
  const bankFilled =
    draft.bankName.trim() && draft.bankBranch.trim() && draft.bankAccountName.trim() && draft.bankAccountNumber.trim();
  const payoutFilled = payByBank ? bankFilled : (draft.payoutSame ? draft.phone : draft.payoutDetail).trim();
  return Boolean(
    draft.firstName.trim() &&
      draft.surname.trim() &&
      draft.nationalId.trim() &&
      draft.kraPin.trim() &&
      draft.phone.trim() &&
      draft.phoneVerified &&
      (assist || payoutFilled) &&
      (!isCompany ||
        (draft.companyName.trim() &&
          draft.certNo.trim() &&
          draft.companyKra.trim() &&
          draft.companyEmail.trim() &&
          draft.companyAddress.trim())),
  );
}

const FULL: Partial<Draft> = {
  firstName: "John",
  surname: "Amani",
  nationalId: "12345678",
  kraPin: "A012345678Z",
  phone: "712345678",
  phoneVerified: true,
  email: "john@example.com",
  companyName: "Barabara Fleet Ltd",
  certNo: "CPR/2020/123456",
  companyKra: "P051234567X",
  companyEmail: "accounts@example.com",
  companyAddress: "Enterprise Road, Nairobi",
  payoutDetail: "722000111",
  bankName: "KCB",
  bankBranch: "Westlands",
  bankAccountName: "John Amani",
  bankAccountNumber: "1234567890",
};
const draftWith = (p: Partial<Draft>): Draft => ({ ...emptyDraft(), ...FULL, ...p });

const BLANKABLE = [
  "firstName",
  "surname",
  "nationalId",
  "kraPin",
  "phone",
  "companyName",
  "certNo",
  "companyKra",
  "companyEmail",
  "companyAddress",
  "payoutDetail",
  "bankName",
  "bankBranch",
  "bankAccountName",
  "bankAccountNumber",
  "middleName",
] as const;

/** Every owner type, payout method, same-number choice, verified state and assist, each with one field blank (or spaces) or none. */
function fixtures(): Array<{ draft: Draft; assist: boolean }> {
  const out: Array<{ draft: Draft; assist: boolean }> = [];
  for (const ownerType of ["individual", "company"] as const)
    for (const payoutMethod of ["mpesa", "bank"] as const)
      for (const payoutSame of [true, false])
        for (const phoneVerified of [true, false])
          for (const assist of [false, true])
            for (const blank of [null, ...BLANKABLE])
              for (const empty of ["", "   "]) {
                const base: Partial<Draft> = { ownerType, payoutMethod, payoutSame, phoneVerified };
                out.push({ draft: draftWith(blank ? { ...base, [blank]: empty } : base), assist });
              }
  return out;
}

describe("detailsBlockers: v1 requiredFilled parity", () => {
  it("is empty exactly when v1's requiredFilled was truthy, over every fixture", () => {
    const all = fixtures();
    expect(all.length).toBeGreaterThan(500);
    for (const { draft, assist } of all) {
      expect(view.detailsBlockers(draft, assist).length === 0, JSON.stringify({ assist, draft })).toBe(
        v1RequiredFilled(draft, assist),
      );
    }
  });

  it("individual, M-Pesa, same number: nothing missing; an empty phone blocks both the phone and the payout", () => {
    expect(view.detailsBlockers(draftWith({}), false)).toEqual([]);
    expect(view.detailsBlockers(draftWith({ phone: "" }), false).map((b) => b.field)).toEqual(["phone", "payout"]);
  });

  it("M-Pesa to another number needs that number", () => {
    const d = draftWith({ payoutSame: false, payoutDetail: " " });
    expect(view.detailsBlockers(d, false).map((b) => b.field)).toEqual(["payout"]);
  });

  it("bank needs all four bank fields; a company is checked on the bank path even with mpesa in the draft", () => {
    expect(view.detailsBlockers(draftWith({ payoutMethod: "bank", bankBranch: "" }), false).map((b) => b.field)).toEqual(["payout"]);
    const company = draftWith({ ownerType: "company", payoutMethod: "mpesa", bankAccountNumber: "" });
    expect(view.detailsBlockers(company, false).map((b) => b.field)).toEqual(["payout"]);
  });

  it("a company needs its five fields, in the API's order", () => {
    const d = draftWith({
      ownerType: "company",
      companyName: "",
      certNo: "",
      companyKra: "",
      companyEmail: "",
      companyAddress: "",
    });
    expect(view.detailsBlockers(d, false).map((b) => b.field)).toEqual([
      "companyName",
      "certNo",
      "companyKra",
      "companyEmail",
      "companyAddress",
    ]);
  });

  it("follows assertCompleteForSubmission's order: names, ID, KRA, phone, verified, company, payout", () => {
    const d: Draft = { ...emptyDraft(), ownerType: "company" };
    expect(view.detailsBlockers(d, false).map((b) => b.field)).toEqual([
      "firstName",
      "surname",
      "nationalId",
      "kraPin",
      "phone",
      "phoneVerified",
      "companyName",
      "certNo",
      "companyKra",
      "companyEmail",
      "companyAddress",
      "payout",
    ]);
  });

  it("under assist: no payout asked, the phone must still be verified, in words that say only the owner can", () => {
    const noPayout = draftWith({ payoutMethod: "bank", bankName: "", bankBranch: "" });
    expect(view.detailsBlockers(noPayout, true)).toEqual([]);
    const unverified = view.detailsBlockers(draftWith({ phoneVerified: false }), true);
    expect(unverified.map((b) => b.field)).toEqual(["phoneVerified"]);
    expect(unverified[0]!.words).toBe("The owner's phone number isn't verified yet. Only they can verify it.");
    expect(view.detailsBlockers(draftWith({ phoneVerified: false }), false)[0]!.words).toBe("Verify your phone number.");
  });
});

describe("Your details rules", () => {
  it("ownerTypePatch: a company flips to bank (so runs fall on the 1st), an individual back to M-Pesa", () => {
    expect(view.ownerTypePatch("company")).toEqual({ ownerType: "company", payoutMethod: "bank" });
    expect(view.ownerTypePatch("individual")).toEqual({ ownerType: "individual", payoutMethod: "mpesa" });
    const after = { ...draftWith({ payoutMethod: "mpesa" }), ...view.ownerTypePatch("company") };
    expect(view.paysByBank(after)).toBe(true);
    expect(view.payoutWords(after.ownerType, after.payoutMethod).helper).toContain("on the 1st of each month");
    const back = { ...after, ...view.ownerTypePatch("individual") };
    expect(view.paysByBank(back)).toBe(false);
    expect(view.payoutWords(back.ownerType, back.payoutMethod).helper).toContain("on Mondays");
  });

  it("companyPayoutFix: a company left on M-Pesa (set under assist) gets bank sent once the owner opens the step", () => {
    expect(view.companyPayoutFix({ ownerType: "company", payoutMethod: "mpesa" }, false)).toEqual({ payoutMethod: "bank" });
    expect(view.companyPayoutFix({ ownerType: "company", payoutMethod: "mpesa" }, true)).toBeNull();
    expect(view.companyPayoutFix({ ownerType: "company", payoutMethod: "bank" }, false)).toBeNull();
    expect(view.companyPayoutFix({ ownerType: "individual", payoutMethod: "mpesa" }, false)).toBeNull();
  });

  it("paysByBank: a company always, an individual only when bank is picked", () => {
    expect(view.paysByBank({ ownerType: "company", payoutMethod: "mpesa" })).toBe(true);
    expect(view.paysByBank({ ownerType: "individual", payoutMethod: "bank" })).toBe(true);
    expect(view.paysByBank({ ownerType: "individual", payoutMethod: "mpesa" })).toBe(false);
  });

  it("payoutWords: M9a's timing, never a paid-on day or a same-day or working-days claim", () => {
    const mpesa = view.payoutWords("individual", "mpesa");
    const bank = view.payoutWords("individual", "bank");
    const company = view.payoutWords("company", "bank");
    expect(mpesa.helper).toBe("Money ready for you is added to a payout run on Mondays.");
    expect(bank.helper).toBe("Money ready for you is added to a payout run on the 1st of each month.");
    expect(company.helper).toBe(
      "Registered companies are paid by bank transfer only. Money ready for you is added to a payout run on the 1st of each month.",
    );
    expect(company.mpesa).toBe("Not available for companies");
    expect(bank.bankRule("ignored")).toBe("The account must be in your own name.");
    expect(company.bankRule("  Barabara Fleet Ltd ")).toBe("The account must be in the name of Barabara Fleet Ltd.");
    expect(company.bankRule(" ")).toBe("The account must be in the name of your company.");
    for (const w of [mpesa, bank, company]) {
      const all = [w.mpesa, w.bank, w.helper, w.bankRule("X")].join(" ");
      expect(all).not.toMatch(/same.day|working day|paid (on|within|in|the)|arrives|lands|instant/i);
    }
  });

  it("idCheckedAgainstLogbook: only fleets with vehicles", () => {
    expect(view.idCheckedAgainstLogbook("vehicles")).toBe(true);
    expect(view.idCheckedAgainstLogbook("trucks")).toBe(true);
    expect(view.idCheckedAgainstLogbook("machinery")).toBe(true);
    expect(view.idCheckedAgainstLogbook("drivers")).toBe(false);
    expect(view.idCheckedAgainstLogbook("premises")).toBe(false);
    expect(view.idCheckedAgainstLogbook("sales")).toBe(false);
  });

  it("phoneCodeControls: Send, Confirm and Resend are off offline", () => {
    const ready = { phone: "712345678", code: "123456", online: true, busy: false };
    expect(view.phoneCodeControls(ready)).toEqual({ send: false, confirm: false, resend: false });
    expect(view.phoneCodeControls({ ...ready, online: false })).toEqual({ send: true, confirm: true, resend: true });
    expect(view.phoneCodeControls({ ...ready, phone: "71234567" }).send).toBe(true);
    expect(view.phoneCodeControls({ ...ready, code: "12345" }).confirm).toBe(true);
    expect(view.phoneCodeControls({ ...ready, busy: true }).resend).toBe(true);
  });
});

// --- markup -----------------------------------------------------------------

const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /[\u2013\u2014\u2026\u00b7]/,
  /same.day/i,
  /working days?/i,
  /paid (on|within|the same)/i,
  /most common reason/i,
  /receipts/i,
  /where your earnings are sent/i,
  /someone else/i,
  /third.party/i,
  /verified badge/i,
];
const words = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
const expectClean = (html: string) => {
  const w = words(html);
  for (const re of BANNED) expect(w).not.toMatch(re);
};
const noop = () => {};

function render(draft: Draft, o: { assist?: boolean; online?: boolean; fleet?: "vehicles" | "drivers" } = {}): string {
  return renderToStaticMarkup(
    createElement(YourDetails, {
      draft,
      fleet: o.fleet ?? "vehicles",
      assist: o.assist ?? false,
      online: o.online ?? true,
      onChange: noop,
      onBack: noop,
      onContinue: noop,
    }),
  );
}
/** The opening tag of the button whose text includes `label`. */
const buttonTag = (html: string, label: string): string | undefined =>
  html
    .split("<button")
    .slice(1)
    .find((chunk) => chunk.split("</button>")[0]!.includes(label))
    ?.split(">")[0];
/** The tag of the element with this id, whatever the attribute order. */
const tagWithId = (html: string, id: string): string | undefined =>
  html.match(new RegExp(`<[a-z]+\\b[^>]*\\sid="${id}"[^>]*>`))?.[0];
/** The radio inside the choice card titled `title`. */
const choiceInput = (html: string, title: string): string | undefined =>
  html
    .split('<label class="m-ob__choice"')
    .slice(1)
    .find((chunk) => chunk.includes(`>${title}</span>`))
    ?.match(/<input[^>]*>/)?.[0];

describe("Your details markup", () => {
  const unverified = draftWith({ phoneVerified: false });

  it("individual, M-Pesa: labels linked, Send code on, Mondays, no bank inputs", () => {
    const html = render(unverified);
    expectClean(html);
    for (const id of ["ob-first", "ob-surname", "ob-national-id", "ob-kra", "ob-phone", "ob-payout-number"]) {
      expect(html).toContain(`for="${id}"`);
      expect(tagWithId(html, id)).toBeDefined();
    }
    expect(tagWithId(html, "ob-phone")).toMatch(/aria-describedby="ob-phone-msg"/);
    expect(tagWithId(html, "ob-phone")).toMatch(/aria-required="true"/);
    expect(html).toContain('id="ob-phone-msg"');
    expect(tagWithId(html, "ob-first")).toMatch(/aria-required="true"/);
    expect(buttonTag(html, "Send code")).not.toMatch(/\sdisabled=""/);
    expect(words(html)).toContain("added to a payout run on Mondays");
    expect(words(html)).toContain("These must match your National ID and logbook exactly.");
    expect(words(html)).toContain("Continue to vehicles");
    expect(tagWithId(html, "ob-bank")).toBeUndefined();
    expect(tagWithId(html, "ob-payout-number")).toMatch(/autoComplete="off"|autocomplete="off"/);
    expect(tagWithId(html, "ob-payout-number")).toMatch(/\sdisabled=""/);
    expect(words(html)).toContain("M-Pesa payouts go to your phone number above.");
    expect(words(html)).toContain("Who's listing?");
    expect(html).not.toContain('role="alert"');
    expect(choiceInput(html, "M-Pesa")).toMatch(/checked=""/);
    expect(choiceInput(html, "M-Pesa")).not.toMatch(/disabled=""/);
  });

  it("offline: Send code is off and says why; Back and Continue are not", () => {
    const html = render(unverified, { online: false });
    expectClean(html);
    expect(buttonTag(html, "Send code")).toMatch(/\sdisabled=""/);
    expect(words(html)).toContain("Sending or checking a code needs a connection.");
    expect(buttonTag(html, "Back")).not.toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Continue to")).not.toMatch(/\sdisabled=""/);
  });

  it("company: the company section, M-Pesa off with its reason, bank fields, the 1st of each month", () => {
    const html = render(draftWith({ ownerType: "company", payoutMethod: "bank", phoneVerified: true }));
    expectClean(html);
    expect(words(html)).toContain("Company details");
    expect(words(html)).toContain("Contact person");
    expect(choiceInput(html, "M-Pesa")).toMatch(/disabled=""/);
    expect(choiceInput(html, "Bank account")).toMatch(/checked=""/);
    expect(words(html)).toContain("Not available for companies");
    expect(words(html)).toContain("Registered companies are paid by bank transfer only.");
    expect(words(html)).toContain("added to a payout run on the 1st of each month");
    expect(words(html)).toContain("The account must be in the name of Barabara Fleet Ltd.");
    for (const id of ["ob-company-name", "ob-cert", "ob-company-kra", "ob-company-email", "ob-company-address", "ob-bank", "ob-branch", "ob-account-name", "ob-account-number"]) {
      expect(html).toContain(`for="${id}"`);
    }
    expect(tagWithId(html, "ob-payout-number")).toBeUndefined();
    expect(words(html)).toContain("Phone number verified");
  });

  it("under assist: phone read-only, no Send code, no payout inputs, no call to make", () => {
    const html = render(unverified, { assist: true });
    expectClean(html);
    expect(tagWithId(html, "ob-phone")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Send code")).toBeUndefined();
    expect(buttonTag(html, "Confirm")).toBeUndefined();
    for (const id of ["ob-bank", "ob-branch", "ob-account-name", "ob-account-number", "ob-payout-number", "ob-payout-same"]) {
      expect(tagWithId(html, id)).toBeUndefined();
    }
    expect(html).not.toContain('name="ob-payout"');
    expect(words(html)).toContain("Where the money goes is the owner's call, so an agent can't set it.");
    expect(words(html)).toContain("The owner's own number. Only they can change it.");
  });

  it("no vehicles to list: the logbook isn't named, Continue names the step", () => {
    const html = render(unverified, { fleet: "drivers" });
    expectClean(html);
    expect(words(html)).not.toMatch(/logbook/i);
    expect(words(html)).toContain("Continue to drivers");
  });
});
