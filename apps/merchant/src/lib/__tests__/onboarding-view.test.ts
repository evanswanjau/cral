import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { OnboardingDraft } from "../onboarding-draft.js";
import type { Offer } from "../onboarding-offer.js";
import { stubBrowser } from "./browser-stubs.js";

/**
 * Phase 7 M10b1: the onboarding frame, step 1 and the short step-3
 * screens on v2. The pure rules (lib/onboarding-view.ts), the offer rules
 * that had no tests (lib/onboarding-offer.ts), leaving an assist
 * (lib/assist-exit.ts), v2 Stepper's `reached`, and the markup: no rate,
 * deposit, dash or unbacked claim, Log out and Exit never disabled, the
 * support email and WhatsApp from lib/support.ts.
 */

const stores = stubBrowser();
// readRememberedOffer reads the bare global.
vi.stubGlobal("sessionStorage", stores.sessionStorage);

const { ApiClientError } = await import("../api.js");
const { emptyDraft, emptyVehicle, saveDraft } = await import("../onboarding-draft.js");
const offer = await import("../onboarding-offer.js");
const view = await import("../onboarding-view.js");
const { leaveAssist } = await import("../assist-exit.js");
const { takeAssistTokenFromFragment } = await import("../assist.js");
const { getAssistToken, setAssistToken, setSession } = await import("../auth.js");
const { rememberOffer } = await import("../supplier-types.js");
const { Stepper } = await import("@cral/ui/v2");
const { OnboardingFrame } = await import("../../components/onboarding/OnboardingFrame.js");
const { AssistBannerView } = await import("../../components/onboarding/AssistBanner.js");
const { WhatYouOffer } = await import("../../components/onboarding/steps/WhatYouOffer.js");
const { Drivers } = await import("../../components/onboarding/steps/Drivers.js");
const { Premises } = await import("../../components/onboarding/steps/Premises.js");
const { Selling } = await import("../../components/onboarding/steps/Selling.js");

type Draft = OnboardingDraft;

const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /[\u2013\u2014\u2026\u00b7]/,
  /same.day/i,
  /working days/i,
  /free to list/i,
  /listing is free/i,
  /no cut/i,
  /nothing is charged/i,
  /it's free/i,
  /10 minutes/i,
  /few minutes/i,
  /a month/i,
  /verified badge/i,
  /hello@cral/i,
  /376061/,
];
/** Words only: tags stripped, entities decoded. */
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
const render = (el: ReactElement) => renderToStaticMarkup(el);
const buttons = (html: string) => html.match(/<button[^>]*>/g) ?? [];

const draftWith = (p: Partial<Draft>): Draft => ({ ...emptyDraft(), ...p });
const vehicle = (id: string, type: Draft["vehicles"][number]["type"]) => ({ ...emptyVehicle(id), type });
const noop = () => {};

beforeEach(() => {
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

describe("onboarding-offer (no tests before M10b1)", () => {
  it("derives offers from the draft: vehicle categories, then the no-fleet flags", () => {
    expect(offer.derivedOffers(draftWith({ vehicles: [vehicle("a", "truck"), vehicle("b", "suv")] }))).toEqual(["cars", "trucks"]);
    expect(offer.derivedOffers(draftWith({ driversOnly: true, garageOnly: true, sellsOnly: true }))).toEqual(["drivers", "garage", "selling"]);
  });

  it("initialOffers: a pick on this device joins the draft's, unless a vehicle makes a Driving-only pick stale", () => {
    offer.rememberPickedOffers(["drivers"]);
    expect(offer.initialOffers(draftWith({}))).toEqual(["drivers"]);
    expect(offer.initialOffers(draftWith({ vehicles: [vehicle("a", "sedan")] }))).toEqual(["cars"]);
    offer.rememberPickedOffers(["selling"]);
    expect(offer.initialOffers(draftWith({ vehicles: [vehicle("a", "machinery")] }))).toEqual(["machinery", "selling"]);
  });

  it("initialOffers: a parts pick beats garage_only, which also means parts only", () => {
    offer.rememberPickedOffers(["parts"]);
    expect(offer.initialOffers(draftWith({ garageOnly: true }))).toEqual(["parts"]);
  });

  it("initialOffers: ?offer= pre-selects only on a first visit, and never a closed offer", () => {
    rememberOffer("garage");
    expect(offer.initialOffers(draftWith({}))).toEqual(["garage"]);
    expect(offer.initialOffers(draftWith({}), new Set<Offer>(["garage"]))).toEqual([]);
    expect(offer.initialOffers(draftWith({ driversOnly: true }))).toEqual(["drivers"]);
  });

  it("names the no-fleet choices", () => {
    expect(offer.isDriversOnlyChoice(["drivers"])).toBe(true);
    expect(offer.isDriversOnlyChoice(["drivers", "cars"])).toBe(false);
    expect(offer.isGarageOnlyChoice(["garage", "selling"])).toBe(true);
    expect(offer.isGarageOnlyChoice(["parts"])).toBe(true);
    expect(offer.isGarageOnlyChoice(["selling"])).toBe(false);
    expect(offer.isGarageOnlyChoice([])).toBe(false);
    expect(offer.isSellsOnlyChoice(["selling", "parts"])).toBe(true);
    expect(offer.isSellsOnlyChoice(["selling", "cars"])).toBe(false);
    expect(offer.isSellsOnlyChoice([])).toBe(false);
  });

  it("fleetKind follows the vehicles once there are any, else the choice", () => {
    expect(offer.fleetKind(draftWith({ vehicles: [vehicle("a", "truck")] }), ["cars"])).toBe("trucks");
    expect(offer.fleetKind(draftWith({ vehicles: [vehicle("a", "machinery")] }), [])).toBe("machinery");
    expect(offer.fleetKind(draftWith({ vehicles: [vehicle("a", "truck"), vehicle("b", "van")] }), [])).toBe("vehicles");
    expect(offer.fleetKind(draftWith({ driversOnly: true }), [])).toBe("drivers");
    expect(offer.fleetKind(draftWith({}), ["garage"])).toBe("premises");
    expect(offer.fleetKind(draftWith({}), ["selling"])).toBe("sales");
    expect(offer.fleetKind(draftWith({}), ["selling", "cars"])).toBe("vehicles");
    expect(offer.fleetKind(draftWith({}), ["trucks", "drivers"])).toBe("trucks");
    expect(offer.fleetKind(draftWith({}), ["machinery"])).toBe("machinery");
  });

  it("locks the offers a vehicle is already added for", () => {
    expect([...offer.lockedOffers(draftWith({ vehicles: [vehicle("a", "suv"), vehicle("b", "machinery")] }))].sort()).toEqual([
      "cars",
      "machinery",
    ]);
    expect(offer.lockedOffers(draftWith({})).size).toBe(0);
  });

  it("opens a new vehicle form on cars, then truck, then machinery", () => {
    expect(offer.defaultCategory(["machinery", "trucks"])).toBe("truck");
    expect(offer.defaultCategory(["machinery"])).toBe("machinery");
    expect(offer.defaultCategory(["drivers", "cars"])).toBe("sedan");
    expect(offer.defaultCategory(["drivers"])).toBe("sedan");
  });
});

describe("onboarding-view rules", () => {
  it("names step 3 by the fleet, and the page title by the step", () => {
    expect(view.stepsFor("premises")).toEqual(["What you offer", "Your details", "Premises", "Documents", "Review"]);
    expect(view.stepTitle(null, "vehicles")).toBe("Onboarding");
    expect(view.stepTitle({ step: 3 }, "sales")).toBe("Onboarding - Cars for sale");
    expect(view.stepTitle({ step: 2 }, "vehicles")).toBe("Onboarding - Your details");
  });

  it("says Saved only after a commit resolved, and nothing on a fresh resume", () => {
    expect(view.saveWords("idle")).toBeNull();
    expect(view.saveWords("saving")).toBe("Saving");
    expect(view.saveWords("saved")).toBe("Saved");
    expect(view.saveWords("failed")).toBe("Not saved yet");
    expect(view.afterTyping("saved")).toBe("idle");
    expect(view.afterTyping("saving")).toBe("idle");
    expect(view.afterTyping("failed")).toBe("failed");
    expect(view.afterTyping("idle")).toBe("idle");
  });

  it("lets a reached step be jumped to, not the current one or one never reached", () => {
    const d = { step: 2, maxStepReached: 4 };
    expect(view.canJumpTo(1, d)).toBe(true);
    expect(view.canJumpTo(4, d)).toBe(true);
    expect(view.canJumpTo(2, d)).toBe(false);
    expect(view.canJumpTo(5, d)).toBe(false);
    expect(view.canJumpTo(0, d)).toBe(false);
  });

  it("hides a launch-closed offer unless it is ticked, and keeps locked ones ticked", () => {
    const closed = new Set<Offer>(["garage", "parts"]);
    const shown = view.offerCards(["parts"], closed, new Set<Offer>(["cars"]));
    expect(shown.map((c) => c.offer)).toEqual(["cars", "trucks", "machinery", "drivers", "parts", "selling"]);
    expect(shown.find((c) => c.offer === "parts")?.on).toBe(true);
    expect(shown.find((c) => c.offer === "cars")?.locked).toBe(true);
    expect(view.offerCards([], new Set(), new Set()).map((c) => c.offer)).toEqual(offer.OFFER_ORDER);
    expect(view.OFFER_COPY.selling.body).toBe("List cars you are selling");
  });

  it("ends the assist on a 401 or a 409 onboarding_submitted under assist, and retries anything else", () => {
    expect(view.loadFailure(new ApiClientError(401, "token_expired", "x"), true)).toBe("assist-ended");
    expect(view.loadFailure(new ApiClientError(409, "onboarding_submitted", "x"), true)).toBe("assist-ended");
    expect(view.loadFailure(new ApiClientError(409, "conflict", "x"), true)).toBe("retry");
    expect(view.loadFailure(new ApiClientError(500, "server_error", "x"), true)).toBe("retry");
    expect(view.loadFailure(new ApiClientError(401, "token_expired", "x"), false)).toBe("retry");
    expect(view.loadFailure(new Error("network"), true)).toBe("retry");
  });

  it("names the owner, else the company", () => {
    expect(view.ownerName({ firstName: "Jane", surname: "Wanjiru", companyName: "Co" })).toBe("Jane Wanjiru");
    expect(view.ownerName({ firstName: "", surname: "", companyName: "Barabara Ltd" })).toBe("Barabara Ltd");
  });
});

/** Fills this device's buffers through their own modules, plus another user's keys. */
function fillBuffers() {
  saveDraft(draftWith({ firstName: "Jane" }));
  offer.rememberPickedOffers(["cars"]);
  stores.localStorage.setItem("cral-merchant-onboarding-v3:usr_other", "{}");
  stores.localStorage.setItem("cral-merchant-offers-v1:usr_other", "[]");
  stores.localStorage.setItem("cral-launch-v1", "{}");
  expect(stores.localStorage.getItem("cral-merchant-onboarding-v3")).not.toBeNull();
  expect(stores.localStorage.getItem("cral-merchant-offers-v1")).not.toBeNull();
}
const buffersGone = () => {
  for (const k of ["cral-merchant-onboarding-v3", "cral-merchant-offers-v1", "cral-merchant-onboarding-v3:usr_other", "cral-merchant-offers-v1:usr_other"]) {
    expect(stores.localStorage.getItem(k)).toBeNull();
  }
  // Nothing else is touched.
  expect(stores.localStorage.getItem("cral-launch-v1")).toBe("{}");
};

describe("leaveAssist", () => {
  it("ends the session, drops this device's draft, picked offers and the tab's assist token, even when the end call fails", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    setAssistToken("assist-t");
    fillBuffers();
    await leaveAssist({ end: true });
    buffersGone();
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(String(vi.mocked(fetch).mock.calls[0]?.[0])).toMatch(/\/merchant\/onboarding\/assist\/end$/);
    expect(stores.localStorage.getItem("cral-merchant-onboarding-v3")).toBeNull();
    expect(getAssistToken()).toBeNull();
  });

  it("makes no call when the session is already over (the load failed with 401 or 409)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("unused"))));
    setAssistToken("assist-t");
    fillBuffers();
    await leaveAssist({ end: false });
    buffersGone();
    expect(fetch).not.toHaveBeenCalled();
    expect(stores.localStorage.getItem("cral-merchant-onboarding-v3")).toBeNull();
    expect(getAssistToken()).toBeNull();
    setSession(null);
  });

  it("a new assist token clears an earlier owner's draft and picks before it signs the tab in", () => {
    fillBuffers();
    const token = `h.${btoa(JSON.stringify({ sub: "usr_b", asb: "asb_1" }))}.s`;
    Object.assign(window, { location: { hash: `#token=${token}`, pathname: "/assist" }, history: { replaceState: vi.fn() } });
    expect(takeAssistTokenFromFragment()).toBe(true);
    buffersGone();
    expect(getAssistToken()).toBe(token);
    setSession(null);
  });

  it("a fragment with no assist token clears nothing", () => {
    fillBuffers();
    Object.assign(window, { location: { hash: "#token=bad", pathname: "/assist" }, history: { replaceState: vi.fn() } });
    expect(takeAssistTokenFromFragment()).toBe(false);
    expect(stores.localStorage.getItem("cral-merchant-onboarding-v3")).not.toBeNull();
  });
});

describe("v2 Stepper reached", () => {
  const steps = ["One", "Two", "Three", "Four", "Five"];

  it("is off by default: only done steps are buttons (customer consumers unchanged)", () => {
    const html = render(createElement(Stepper, { label: "Steps", steps, current: 1, onStep: noop }));
    expect(buttons(html)).toHaveLength(1);
    expect(words(html)).toContain(", done, go back");
    expect(words(html)).not.toContain("started");
    expect(html).not.toContain("is-reached");
  });

  it("makes later steps already reached buttons with their own hidden words", () => {
    const html = render(createElement(Stepper, { label: "Steps", steps, current: 1, reached: 3, onStep: noop }));
    expect(buttons(html)).toHaveLength(3);
    expect(html.match(/is-reached/g)).toHaveLength(2);
    expect(words(html).match(/, started, go to it/g)).toHaveLength(2);
    expect(words(html).match(/, done, go back/g)).toHaveLength(1);
    for (const b of buttons(html)) expect(b).toMatch(/class="cr-stepper__btn"/);
    // Step five was never reached: no button.
    expect(html).toMatch(/is-next/);
  });

  it("makes nothing a button without onStep", () => {
    const html = render(createElement(Stepper, { label: "Steps", steps, current: 1, reached: 3 }));
    expect(buttons(html)).toHaveLength(0);
  });
});

describe("onboarding markup", () => {
  const frame = (p: Partial<Parameters<typeof OnboardingFrame>[0]> = {}) =>
    render(
      createElement(
        OnboardingFrame,
        {
          save: "idle",
          assist: false,
          leaving: false,
          onLeave: noop,
          steps: view.stepsFor("vehicles"),
          current: 1,
          reached: 3,
          onStep: noop,
          children: createElement("p", null, "Body"),
          ...p,
        },
      ),
    );

  it("frame: Log out for the owner, Exit for an agent, never disabled (offline or leaving)", () => {
    const owner = frame();
    expect(words(owner)).toContain("Log out");
    const agent = frame({ assist: true, leaving: true });
    expect(words(agent)).toContain("Exit");
    expect(words(agent)).not.toContain("Log out");
    for (const b of buttons(agent).filter((t) => t.includes("cr-btn"))) expect(b).not.toMatch(/disabled/);
    expectClean(owner);
    expectClean(agent);
  });

  it("frame: honest save words, the stepper, support from lib/support.ts", () => {
    expect(words(frame())).not.toMatch(/Saved|Not saved/);
    expect(words(frame({ save: "saved" }))).toContain("Saved");
    expect(words(frame({ save: "failed" }))).toContain("Not saved yet");
    const html = frame();
    expect(html).toContain('href="mailto:support@cral.co.ke"');
    expect(html).toContain("https://wa.me/254735656066");
    expect(html).toContain('aria-label="Onboarding steps"');
    expect(frame({ steps: null })).not.toContain("cr-stepper");
  });

  it("assist banner: the agent's Exit, the owner's End agent access with an inline error", () => {
    const info = {
      account_email: "jane@example.com",
      assist: { agent_name: "Ann", expires_at: "2026-12-10T09:30:00Z" },
      assists: [{ agent_name: "Ann", started_at: "2026-12-10T08:30:00Z", ended_at: null, active: true }],
    };
    const base = { info, ownerName: "Jane Wanjiru", busy: false, failed: false, onExit: noop, onEnd: noop };
    const agent = render(createElement(AssistBannerView, { ...base, assist: true }));
    expect(words(agent)).toContain("You are filling this in for Jane Wanjiru");
    expect(words(agent)).toContain("Your access ends at 12:30.");
    expect(words(agent)).toContain("Exit");
    expect(words(agent)).not.toContain("End agent access");
    const owner = render(createElement(AssistBannerView, { ...base, assist: false }));
    expect(words(owner)).toContain("End agent access");
    expect(owner).not.toContain('role="alert"');
    const failed = render(createElement(AssistBannerView, { ...base, assist: false, failed: true }));
    expect(failed).toMatch(/<p[^>]*role="alert"[^>]*>Couldn/);
    expect(words(failed)).toContain("End agent access");
    const past = render(
      createElement(AssistBannerView, {
        ...base,
        assist: false,
        info: { ...info, assist: null, assists: [{ ...info.assists[0]!, active: false, ended_at: "2026-12-10T09:00:00Z" }] },
      }),
    );
    expect(words(past)).toContain("Ann from CRAL helped fill this in on 10 Dec.");
    for (const h of [agent, owner, failed, past]) expectClean(h);
  });

  const offerPage = (offers: Offer[], closed: Offer[] = [], locked: Offer[] = []) =>
    render(
      createElement(WhatYouOffer, {
        offers,
        locked: new Set(locked),
        closed: new Set(closed),
        resuming: false,
        onChange: noop,
        onContinue: noop,
      }),
    );

  it("step 1: toggle cards, closed offers hidden unless ticked, locked ones say so, no unbacked claim", () => {
    const html = offerPage(["cars", "garage", "selling"], ["parts"], ["cars"]);
    expect(html.match(/aria-pressed="true"/g)).toHaveLength(3);
    expect(words(html)).not.toContain("Spare parts");
    expect(words(html)).toContain("Added in step 3");
    expect(words(html)).toContain("How garage jobs and parts orders work");
    expect(words(html)).toContain("How selling a car works");
    expect(words(html)).toContain("We review every document before you go live.");
    expect(words(html)).not.toMatch(/can earn|KES/);
    expectClean(html);
    expect(words(offerPage([], [], []))).toContain("Spare parts");
    expect(words(offerPage(["parts"], ["parts"]))).toContain("Spare parts");
    expectClean(offerPage([]));
    expectClean(offerPage(["drivers"]));
  });

  it("the three short step-3 screens: backed copy only, Back and Continue", () => {
    for (const C of [Drivers, Premises, Selling]) {
      const html = render(createElement(C, { onBack: noop, onContinue: noop }));
      expect(words(html)).toContain("Continue to documents");
      expect(words(html)).toContain("Back");
      expect(words(html)).toContain("Step 3 of 5");
      expectClean(html);
    }
    const drivers = words(render(createElement(Drivers, { onBack: noop, onContinue: noop })));
    expect(drivers).toContain("never the ID, KRA PIN, licence number or phone");
    const selling = words(render(createElement(Selling, { onBack: noop, onContinue: noop })));
    expect(selling).toContain("4 or more photos");
    expect(selling).toContain("pay each other directly");
    const premises = words(render(createElement(Premises, { onBack: noop, onContinue: noop })));
    expect(premises).toContain("2 or more photos");
  });
});
