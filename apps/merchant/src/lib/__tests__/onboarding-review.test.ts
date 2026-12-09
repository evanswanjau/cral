import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it } from "vitest";
import apiSource from "../../../../api/src/modules/merchant/service.ts?raw";
import type { DraftDocument, DraftVehicle, OnboardingDraft } from "../onboarding-draft.js";
import type { Offer } from "../onboarding-offer.js";
import { stubBrowser } from "./browser-stubs.js";

/**
 * Phase 7 M10c2: onboarding Documents, Review and Done on v2.
 * `submitBlockers` follows `assertCompleteForSubmission` (the API file is
 * read here and its checks' order compared), each rule broken alone and in
 * pairs: the first in API order wins, the terms last. `doneNext` by
 * offering. The markup: no Submit, terms or email card under assist; the
 * dropped review-time and fee lines, and the banned words, nowhere.
 */

const stores = stubBrowser();

const { emptyDraft, emptyVehicle } = await import("../onboarding-draft.js");
const { ApiClientError } = await import("../api.js");
const view = await import("../onboarding-view.js");
const { Documents } = await import("../../components/onboarding/steps/Documents.js");
const { Review } = await import("../../components/onboarding/steps/Review.js");
const { Done } = await import("../../components/onboarding/steps/Done.js");

beforeEach(() => {
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

const TODAY = "2026-12-10";
const file = (id: string): DraftDocument => ({ documentId: id, name: `${id}.pdf`, size: 1024, type: "application/pdf" });
const photos = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, documentId: `p${i}`, name: `p${i}.jpg`, size: 1024, type: "image/jpeg" }));
const vehicle = (p: Partial<DraftVehicle>): DraftVehicle => ({
  ...emptyVehicle("veh_x"),
  make: "Isuzu",
  model: "FRR",
  year: "2020",
  registration: "KBX 100T",
  county: "Nairobi",
  pickupAddress: "Industrial Area",
  dailyRate: "12000",
  photos: photos(3),
  docs: { logbook: file("lb"), comprehensiveInsurance: file("ins"), trackerCertificate: file("trk") },
  insuranceExpiry: "2099-01-01",
  ...p,
});

/** A company whose every check passes: a truck first, then a machine. */
function complete(): OnboardingDraft {
  return {
    ...emptyDraft(),
    step: 5,
    ownerType: "company",
    companyName: "Kamau Haulage Ltd",
    certNo: "PVT-123",
    companyKra: "P051234567Z",
    companyEmail: "ops@kamau.co.ke",
    companyAddress: "Mombasa Road",
    firstName: "Jane",
    surname: "Kamau",
    nationalId: "12345678",
    kraPin: "A012345678B",
    phone: "712345678",
    phoneVerified: true,
    email: "jane@kamau.co.ke",
    emailVerified: true,
    payoutMethod: "bank",
    bankName: "KCB",
    bankBranch: "Moi Avenue",
    bankAccountName: "Kamau Haulage Ltd",
    bankAccountNumber: "1234567890",
    termsAccepted: true,
    ownerDocs: { nationalId: file("id"), kraPin: file("kra"), certificateOfIncorporation: file("coi"), companyKraPin: file("ckra"), cr12: file("cr12") },
    vehicles: [
      vehicle({ id: "T", type: "truck", truckType: "tipper", payloadT: "14" }),
      vehicle({ id: "M", type: "machinery", make: "Caterpillar", model: "320D", registration: "CAT-0091", machineType: "excavator" }),
    ],
  };
}

type Break = (d: OnboardingDraft) => void;
const onVehicle = (id: string, p: Partial<DraftVehicle>): Break => (d) => {
  d.vehicles = d.vehicles.map((v) => (v.id === id ? { ...v, ...p } : v));
};
const docsOf = (d: OnboardingDraft, id: string) => d.vehicles.find((v) => v.id === id)?.docs as DraftVehicle["docs"];

/** Every rule, in the order the draft is checked (vehicle by vehicle), with what breaks it alone. `field` groups breaks that touch the same thing. */
const RULES: { key: string; field?: string; brk: Break }[] = [
  { key: "email", brk: (d) => void (d.emailVerified = false) },
  { key: "firstName", brk: (d) => void (d.firstName = " ") },
  { key: "surname", brk: (d) => void (d.surname = "") },
  { key: "nationalId", brk: (d) => void (d.nationalId = "") },
  { key: "kraPin", brk: (d) => void (d.kraPin = "") },
  { key: "phone", brk: (d) => void (d.phone = "") },
  { key: "phoneVerified", brk: (d) => void (d.phoneVerified = false) },
  { key: "companyName", brk: (d) => void (d.companyName = "") },
  { key: "certNo", brk: (d) => void (d.certNo = "") },
  { key: "companyKra", brk: (d) => void (d.companyKra = "") },
  { key: "companyEmail", brk: (d) => void (d.companyEmail = "") },
  { key: "companyAddress", brk: (d) => void (d.companyAddress = "") },
  { key: "payout", brk: (d) => void (d.bankBranch = "") },
  { key: "vehicles", brk: (d) => void (d.vehicles = []) },
  { key: "T:county", brk: onVehicle("T", { county: "" }) },
  { key: "T:truck", brk: onVehicle("T", { payloadT: "0" }) },
  { key: "T:photos", brk: onVehicle("T", { photos: photos(2) }) },
  { key: "T:logbook", brk: (d) => onVehicle("T", { docs: { ...docsOf(d, "T"), logbook: null } })(d) },
  { key: "T:comprehensive_insurance", brk: (d) => onVehicle("T", { docs: { ...docsOf(d, "T"), comprehensiveInsurance: null } })(d) },
  { key: "T:tracker_certificate", brk: (d) => onVehicle("T", { docs: { ...docsOf(d, "T"), trackerCertificate: null } })(d) },
  { key: "T:insurance-date", field: "expiry", brk: onVehicle("T", { insuranceExpiry: "" }) },
  { key: "T:insurance-past", field: "expiry", brk: onVehicle("T", { insuranceExpiry: "2026-12-09" }) },
  { key: "M:machine", brk: onVehicle("M", { machineType: "" }) },
  { key: "owner:national_id", brk: (d) => void (d.ownerDocs = { ...d.ownerDocs, nationalId: null }) },
  { key: "owner:kra_pin", brk: (d) => void (d.ownerDocs = { ...d.ownerDocs, kraPin: null }) },
  { key: "owner:certificate_of_incorporation", brk: (d) => void (d.ownerDocs = { ...d.ownerDocs, certificateOfIncorporation: null }) },
  { key: "owner:company_kra_pin", brk: (d) => void (d.ownerDocs = { ...d.ownerDocs, companyKraPin: null }) },
  { key: "owner:cr12", brk: (d) => void (d.ownerDocs = { ...d.ownerDocs, cr12: null }) },
  { key: "terms", brk: (d) => void (d.termsAccepted = false) },
];
const blockersOf = (d: OnboardingDraft) => view.submitBlockers(d, TODAY);

describe("submitBlockers: assertCompleteForSubmission's order", () => {
  /** Each kind of check, in the order the client runs it, with the text that marks it in the API function. */
  const KINDS: [string, string][] = [
    ["email", "!user?.email_verified"],
    ["firstName", "merchant.first_name"],
    ["surname", "merchant.surname"],
    ["nationalId", "merchant.national_id"],
    ["kraPin", "merchant.kra_pin"],
    ["phone", "!user?.phone?.trim()"],
    ["phoneVerified", "!user?.phone_verified"],
    ["companyName", "merchant.company_name"],
    ["certNo", "merchant.company_cert_no"],
    ["companyKra", "merchant.company_kra?."],
    ["companyEmail", "merchant.company_email"],
    ["companyAddress", "merchant.company_address"],
    ["payout", "if (!payoutFilled)"],
    ["vehicles", "Add at least one vehicle."],
    ["county", "!v.county?.trim()"],
    ["truck", "!v.truck_type"],
    ["machine", "assertMachineDetails(v)"],
    ["photos", "photoCount < MIN_VEHICLE_PHOTOS"],
    ["papers", "for (const kind of VEHICLE_DOC_KINDS)"],
    ["insurance-date", "insurance expiry date is required"],
    ["insurance-past", "insurance has expired"],
    ["owner", "for (const kind of requiredOwnerDocs)"],
    ["terms", "merchant_terms_accepted_version === null"],
  ];
  const start = apiSource.indexOf("async function assertCompleteForSubmission");
  const end = apiSource.indexOf("export async function submitOnboarding");
  const fn = apiSource.slice(start, end);

  it("the API's checks run in the order the client mirrors", () => {
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    let last = -1;
    for (const [kind, anchor] of KINDS) {
      const at = fn.indexOf(anchor);
      expect(at, `${kind}: "${anchor}" not found in assertCompleteForSubmission`).toBeGreaterThan(-1);
      expect(at, `${kind} is out of order in the API`).toBeGreaterThan(last);
      last = at;
    }
    // Terms are the last check: nothing fails after it.
    const termsAt = fn.indexOf('fail("Terms must be accepted.")');
    expect(termsAt).toBeGreaterThan(-1);
    expect(fn.indexOf("fail(", termsAt + 1)).toBe(-1);
    expect(fn.indexOf("throw", termsAt)).toBe(-1);
  });

  it("the paper kinds are the API's, in its order", () => {
    expect(apiSource).toMatch(/VEHICLE_DOC_KINDS: DocumentKind\[\] = \[\s*"logbook",\s*"comprehensive_insurance",\s*"tracker_certificate",?\s*\]/);
    expect(view.VEHICLE_DOC_KINDS).toEqual(["logbook", "comprehensive_insurance", "tracker_certificate"]);
    expect(apiSource).toContain('const OWNER_DOC_KINDS: DocumentKind[] = ["national_id", "kra_pin"];');
    expect(fn).toContain('[...OWNER_DOC_KINDS, "certificate_of_incorporation", "company_kra_pin", "cr12"]');
    expect(view.ownerDocKinds("company")).toEqual(["national_id", "kra_pin", "certificate_of_incorporation", "company_kra_pin", "cr12"]);
    expect(view.ownerDocKinds("individual")).toEqual(["national_id", "kra_pin"]);
  });

  it("each vehicle's checks follow the API's kind order", () => {
    const kindOrder = KINDS.map(([k]) => k);
    const rank = (key: string) => {
      const kind = key.split(":")[1]!;
      return kindOrder.indexOf(["logbook", "comprehensive_insurance", "tracker_certificate"].includes(kind) ? "papers" : kind);
    };
    const t = RULES.filter((r) => r.key.startsWith("T:")).map((r) => rank(r.key));
    expect(t.every((r) => r > -1)).toBe(true);
    expect([...t].sort((a, b) => a - b)).toEqual(t);
  });

  it("a complete draft has none", () => {
    expect(blockersOf(complete())).toEqual([]);
  });

  it("each rule broken alone is the first (and only) blocker", () => {
    for (const r of RULES) {
      const d = complete();
      r.brk(d);
      const keys = blockersOf(d).map((b) => b.key);
      expect(keys[0], r.key).toBe(r.key);
      expect(keys, r.key).toHaveLength(1);
    }
  });

  it("any two broken: the earlier in API order is first; the terms are always last", () => {
    let n = 0;
    for (let i = 0; i < RULES.length; i++) {
      for (let j = i + 1; j < RULES.length; j++) {
        const a = RULES[i]!;
        const b = RULES[j]!;
        if (a.field && a.field === b.field) continue;
        const d = complete();
        a.brk(d);
        b.brk(d);
        const keys = blockersOf(d).map((x) => x.key);
        expect(keys[0], `${a.key} + ${b.key}`).toBe(a.key);
        if (b.key === "terms") expect(keys[keys.length - 1]).toBe("terms");
        n++;
      }
    }
    expect(n).toBeGreaterThan(350);
  });

  it("each blocker names the step that fixes it", () => {
    const step = Object.fromEntries(blockersOf({ ...complete(), emailVerified: false, termsAccepted: false, firstName: "" }).map((b) => [b.key, b.step]));
    expect(step).toEqual({ email: 5, firstName: 2, terms: 5 });
    const one = (r: string) => {
      const x = complete();
      RULES.find((y) => y.key === r)!.brk(x);
      return blockersOf(x)[0]!.step;
    };
    expect([one("vehicles"), one("T:county"), one("T:photos"), one("M:machine")]).toEqual([3, 3, 3, 3]);
    expect([one("T:logbook"), one("T:insurance-past"), one("owner:cr12")]).toEqual([4, 4, 4]);
  });

  it("no vehicle is fine for a driver, a garage or a seller; an individual needs only two papers", () => {
    for (const flag of ["driversOnly", "garageOnly", "sellsOnly"] as const) {
      const d: OnboardingDraft = { ...complete(), vehicles: [] };
      d[flag] = true;
      expect(blockersOf(d)).toEqual([]);
    }
    const person: OnboardingDraft = {
      ...complete(),
      ownerType: "individual",
      companyName: "",
      payoutMethod: "mpesa",
      payoutSame: true,
      ownerDocs: { ...complete().ownerDocs, certificateOfIncorporation: null, companyKraPin: null, cr12: null },
    };
    expect(blockersOf(person)).toEqual([]);
  });

  it("insurance: a missing date, today, and a past date, in the API's words", () => {
    const at = (insuranceExpiry: string) => blockersOf(onVehicleDraft({ insuranceExpiry }))[0]?.words;
    expect(at("")).toBe("Enter the insurance expiry date for KBX 100T.");
    expect(at(TODAY)).toBe("The insurance for KBX 100T runs out today. Enter the renewed cover's expiry date.");
    expect(at("2026-01-01")).toBe("The insurance for KBX 100T has expired. Attach the current cover and its expiry date.");
    // A server date with a time part still reads as its day.
    expect(at("2027-01-01T00:00:00.000Z")).toBeUndefined();
    expect(blockersOf(onVehicleDraft({ registration: "" }))[0]?.words).toBeUndefined();
    expect(blockersOf(onVehicleDraft({ registration: "", county: "" }))[0]?.words).toBe("A vehicle is missing its county.");
  });
});

function onVehicleDraft(p: Partial<DraftVehicle>): OnboardingDraft {
  const d = complete();
  onVehicle("T", p)(d);
  return d;
}

describe("documents rules", () => {
  it("expiryError: needed with the cover, never before today (assertNotPast: today passes)", () => {
    expect(view.expiryError("", false, TODAY)).toBeNull();
    expect(view.expiryError("", true, TODAY)).toBe("Enter the insurance expiry date.");
    expect(view.expiryError(TODAY, true, TODAY)).toBeNull();
    expect(view.expiryError("2026-12-09", true, TODAY)).toMatch(/already passed/);
  });

  it("docGroups: company, yours, then each vehicle; a past insurance date is not complete", () => {
    const d = complete();
    expect(view.docGroups(d, TODAY).map((g) => g.id)).toEqual(["company", "yours", "T", "M"]);
    expect(view.docGroups(d, TODAY).every((g) => g.complete)).toBe(true);
    expect(view.docGroups({ ...d, ownerType: "individual" }, TODAY).map((g) => g.id)).toEqual(["yours", "T", "M"]);
    const past = onVehicleDraft({ insuranceExpiry: "2026-01-01" });
    expect(view.docGroups(past, TODAY).find((g) => g.id === "T")!.complete).toBe(false);
    expect(view.docGroups(d, TODAY).find((g) => g.id === "T")!.slots.map((s) => s.kind)).toEqual([...view.VEHICLE_DOC_KINDS]);
    const serial = view.docGroups({ ...d, vehicles: [vehicle({ id: "S", type: "machinery", registrationKind: "serial" })] }, TODAY);
    expect(serial[2]!.slots[0]!.body).toMatch(/serial number/);
    expect(view.attachedWords(view.docGroups(emptyDraft(), TODAY)[0]!.slots)).toBe("0 of 2 attached");
    expect(view.attachedWords(view.docGroups(d, TODAY)[0]!.slots)).toBe("All attached");
  });

  it("a failed Remove: 404 is gone outside assist; under assist the draft is rechecked", () => {
    const nf = new ApiClientError(404, "document_not_found", "That document doesn't exist on your draft.");
    expect(view.docDeleteOutcome(nf, false, "fb")).toEqual({ kind: "gone" });
    expect(view.docDeleteOutcome(nf, true, "fb")).toEqual({ kind: "recheck" });
    expect(view.docDeleteOutcome(new ApiClientError(409, "conflict", "In use."), true, "fb")).toEqual({ kind: "error", error: "In use." });
    expect(view.docDeleteOutcome(new ApiClientError(500, "server_error", "boom"), false, "fb")).toEqual({ kind: "error", error: "fb" });
    expect(view.NOT_THIS_SESSION).toMatch(/can't be removed here/);
  });

  it("stillOnDraft finds an owner paper, a vehicle paper and a photo, and nothing else", () => {
    const d = complete();
    expect(view.stillOnDraft(d, "id")).toBe(true);
    expect(view.stillOnDraft(d, "trk")).toBe(true);
    expect(view.stillOnDraft(d, "p2")).toBe(true);
    expect(view.stillOnDraft(d, "gone")).toBe(false);
    expect(view.stillOnDraft({ ...d, ownerDocs: { ...d.ownerDocs, nationalId: null } }, "id")).toBe(false);
  });

  it("a cover that runs out today is not complete: the card, Review and the submit agree", () => {
    const d = onVehicleDraft({ insuranceExpiry: TODAY });
    expect(view.docGroups(d, TODAY).find((g) => g.id === "T")!.complete).toBe(false);
    expect(blockersOf(d).map((b) => b.key)).toEqual(["T:insurance-past"]);
    expect(view.docGroups(onVehicleDraft({ insuranceExpiry: "2026-12-11" }), TODAY).find((g) => g.id === "T")!.complete).toBe(true);
    // The field itself takes today, as the API's assertNotPast does.
    expect(view.expiryError(TODAY, true, TODAY)).toBeNull();
  });
});

describe("doneNext: what happens next, by offering", () => {
  const car = vehicle({ id: "C", type: "sedan" });
  const truck = vehicle({ id: "T", type: "truck" });
  const next = (d: Partial<OnboardingDraft>, offers: Offer[]) =>
    view.doneNext({ ...emptyDraft(), ...d }, offers);
  const keys = (d: Partial<OnboardingDraft>, offers: Offer[]) => next(d, offers).map((s) => s.key);

  it("each offering alone", () => {
    expect(keys({ vehicles: [car] }, ["cars"])).toEqual(["account", "fleet"]);
    expect(next({ vehicles: [car] }, ["cars"])[1]!.title).toBe("We review each vehicle");
    expect(next({ vehicles: [truck] }, ["trucks"])[1]!.title).toBe("We review each truck");
    expect(keys({ driversOnly: true }, ["drivers"])).toEqual(["account", "drivers"]);
    expect(keys({ garageOnly: true }, ["garage"])).toEqual(["account", "premises"]);
    expect(keys({ garageOnly: true }, ["parts"])).toEqual(["account", "premises"]);
    expect(keys({ sellsOnly: true }, ["selling"])).toEqual(["account", "selling"]);
    // After a reload the offers may be gone: the stored flags still say it.
    expect(keys({ driversOnly: true }, [])).toEqual(["account", "drivers"]);
  });

  it("a mix lists each, vehicles first", () => {
    expect(keys({ vehicles: [car] }, ["cars", "drivers", "garage", "selling"])).toEqual(["account", "fleet", "drivers", "premises", "selling"]);
  });

  it("only backed claims: no review time, no fee, no badge", () => {
    const all = next({ vehicles: [car] }, ["cars", "drivers", "garage", "parts", "selling"]);
    for (const s of all) for (const re of BANNED) expect(`${s.title} ${s.body}`).not.toMatch(re);
    expect(view.fleetCountWords([car])).toBe("1 vehicle");
    expect(view.fleetCountWords([truck, truck])).toBe("2 trucks");
    expect(view.fleetNoun([car, truck])).toBe("vehicle");
  });
});

// --- markup -----------------------------------------------------------------

const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /[\u2013\u2014\u2026\u00b7\u2212\u2018\u2019]/,
  /nothing to pay/i,
  /nothing is charged/i,
  /working days/i,
  /free to list/i,
  /no cut/i,
  /same.day/i,
  /verified badge/i,
  /usually within/i,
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
  expect(html).not.toMatch(/Instrument Sans|IBM Plex Mono|Archivo/);
};
/** The opening tag of the button whose text includes `label`. */
const buttonTag = (html: string, label: string): string | undefined =>
  html
    .split("<button")
    .slice(1)
    .find((chunk) => chunk.split("</button>")[0]!.replace(/<!-- -->/g, "").includes(label))
    ?.split(">")[0];
const noop = () => {};

describe("Documents markup", () => {
  const render = (draft: OnboardingDraft, online = true) =>
    renderToStaticMarkup(
      createElement(Documents, { draft, fleet: "vehicles", assist: false, online, onChange: noop, onBack: noop, onContinue: noop }),
    );

  it("company, yours, each vehicle; named buttons; the insurance date; Continue on", () => {
    const html = render(complete());
    expectClean(html);
    const w = words(html);
    for (const t of ["Company documents", "Your documents", "Isuzu FRR", "Caterpillar 320D", "National ID, both sides", "CR12", "Insurance expiry date"]) {
      expect(w).toContain(t);
    }
    expect(html).toContain('aria-label="Replace Logbook for KBX 100T"');
    expect(html).toContain('aria-label="Remove Logbook for CAT-0091"');
    expect(html).toContain('aria-label="Replace National ID, both sides"');
    expect(buttonTag(html, "Continue to review")).not.toMatch(/\sdisabled=""/);
    expect(w).toContain("All attached");
  });

  it("nothing attached: Attach buttons, counts; offline the files are off and Back is not", () => {
    const html = render({ ...emptyDraft(), step: 4, vehicles: [vehicle({ id: "C", docs: { logbook: null, comprehensiveInsurance: null, trackerCertificate: null } })] }, false);
    expectClean(html);
    const w = words(html);
    expect(w).toContain("0 of 2 attached");
    expect(w).toContain("0 of 3 attached");
    expect(buttonTag(html, "Attach")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Back")).not.toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Continue to review")).not.toMatch(/\sdisabled=""/);
    expect(w).toContain("Attaching or removing a file needs a connection.");
    // No date field until the cover is attached.
    expect(w).not.toContain("Insurance expiry date");
  });
});

describe("Review markup", () => {
  const render = (draft: OnboardingDraft, o: { assist?: boolean; online?: boolean; submitError?: string | null } = {}) =>
    renderToStaticMarkup(
      createElement(Review, {
        draft,
        fleet: "vehicles",
        assist: o.assist ?? false,
        online: o.online ?? true,
        submitting: false,
        submitError: o.submitError ?? null,
        onChange: noop,
        onEditStep: noop,
        onBack: noop,
        onSubmit: noop,
      }),
    );

  it("the owner: details, papers, vehicles, the terms box and Submit; no dropped lines", () => {
    const html = render({ ...complete(), termsAccepted: false });
    expectClean(html);
    const w = words(html);
    for (const t of ["Review and submit", "After you submit", "Your details", "Kamau Haulage Ltd", "KCB, 1234567890", "Documents", "Merchant terms and conditions", "Read the merchant terms"]) {
      expect(w).toContain(t);
    }
    expect(html).toMatch(/<input[^>]*id="m-ob-terms-accept"/);
    expect(html).toMatch(/<label[^>]*for="m-ob-terms-accept"/);
    expect(buttonTag(html, "Submit for review")).not.toMatch(/\sdisabled=""/);
    expect(html).toContain('aria-label="Edit your details"');
    expect(w).not.toMatch(/Everything we need is attached/);
    expect(w).not.toContain("Verify your email");
  });

  it("an unverified email shows the card; offline Submit and Send code are off, Back is not", () => {
    const html = render({ ...complete(), emailVerified: false }, { online: false });
    expectClean(html);
    const w = words(html);
    expect(w).toContain("Verify your email");
    expect(buttonTag(html, "Send code")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Submit for review")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Back")).not.toMatch(/\sdisabled=""/);
    expect(w).toContain("Submitting needs a connection.");
  });

  it("under assist: no Submit, no terms box, no email card; the owner finishes", () => {
    const html = render({ ...complete(), emailVerified: false, termsAccepted: false }, { assist: true });
    expectClean(html);
    const w = words(html);
    expect(w).toContain("The owner finishes this part");
    expect(buttonTag(html, "Submit")).toBeUndefined();
    expect(html).not.toContain("m-ob-terms-accept");
    expect(w).not.toContain("Verify your email");
    expect(buttonTag(html, "Back")).toBeDefined();
  });

  it("a failed submit's words show in the one alert", () => {
    const html = render(complete(), { submitError: "Terms must be accepted." });
    expect(html).toMatch(/role="alert"[^>]*>\s*<p class="m-ob__error">Terms must be accepted\.<\/p>/);
  });

  it("an offering with no vehicles says so, with no vehicle list", () => {
    const html = render({ ...complete(), vehicles: [], garageOnly: true });
    expectClean(html);
    expect(words(html)).toContain("CRAL visits each one");
    expect(html).not.toContain("m-ob-fleet__row");
  });
});

describe("Done markup", () => {
  const render = (draft: OnboardingDraft, offers: Offer[]) =>
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Done, { draft, offers, onAddAnother: noop })));

  it("vehicles: the list as pending review, the next steps, Add another", () => {
    const html = render({ ...complete(), submitted: true }, ["trucks", "machinery"]);
    expectClean(html);
    const w = words(html);
    expect(w).toContain("Submitted for review");
    expect(w).toContain("2 vehicles");
    expect(w).toContain("Pending review");
    expect(w).toContain("What happens next");
    expect(w).toContain("We review each vehicle");
    expect(w).toContain("Add another vehicle");
    expect(html).toMatch(/<a[^>]*href="\/"/);
  });

  it("each offering alone has its own words and landing", () => {
    const cases: [Partial<OnboardingDraft>, Offer[], string, string][] = [
      [{ driversOnly: true }, ["drivers"], "Add your drivers", "/drivers/new"],
      [{ garageOnly: true }, ["garage"], "Add your premises", "/premises/new"],
      [{ garageOnly: true }, ["parts"], "Add your premises", "/premises/new?kind=parts"],
      [{ sellsOnly: true }, ["selling"], "List a car for sale", "/sales/new"],
    ];
    for (const [d, offers, label, href] of cases) {
      const html = render({ ...emptyDraft(), submitted: true, ...d }, offers);
      expectClean(html);
      expect(words(html)).toContain(label);
      expect(html).toContain(`href="${href}"`);
      expect(html).not.toContain("Pending review");
    }
  });
});
