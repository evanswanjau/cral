import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it } from "vitest";
import type { DraftVehicle, OnboardingDraft } from "../onboarding-draft.js";
import { stubBrowser } from "./browser-stubs.js";

/**
 * Phase 7 M10c1: onboarding's vehicle step on v2. `vehicleFormMissing` is
 * true exactly when v1's `requiredFilled` was falsy (a copy of it is
 * below), the draft <-> shared-fields mapping keeps v1's keys, the fleet
 * row's words, the photo slots, and the markup: the v2 form grid, no v1
 * inline styles, no rate, deposit, dash, middle dot, minus sign or the
 * dropped "nothing is charged" lines; Save, Remove and the photo slots
 * off offline, Back and Cancel never.
 */

const stores = stubBrowser();

const { emptyDraft, emptyVehicle } = await import("../onboarding-draft.js");
const { ApiClientError } = await import("../api.js");
const view = await import("../onboarding-view.js");
const { asksSeats, machineTypeMissing, payloadKgFromTonnes, seatsFromText } = await import("../vehicle-form-view.js");
const { formWords } = await import("../../components/onboarding/vehicle-form-words.js");
const { Vehicles } = await import("../../components/onboarding/steps/Vehicles.js");

beforeEach(() => {
  stores.localStorage.clear();
  stores.sessionStorage.clear();
});

/** v1's `requiredFilled` (steps/Vehicles.tsx before M10c1), copied as it was. */
function v1RequiredFilled(v: DraftVehicle): boolean {
  const truckMissing = v.type === "truck" && (!v.truckType || payloadKgFromTonnes(v.payloadT) === null);
  const seatsMissing = asksSeats(v.type) && seatsFromText(v.seats) === null;
  return Boolean(
    v.make.trim() &&
      v.model.trim() &&
      v.year.trim() &&
      v.registration.trim() &&
      v.county.trim() &&
      v.pickupAddress.trim() &&
      v.dailyRate.trim() &&
      !truckMissing &&
      !seatsMissing &&
      !machineTypeMissing(v.type, v.machineType),
  );
}

const FULL: Partial<DraftVehicle> = {
  make: "Toyota",
  model: "Prado",
  year: "2019",
  registration: "KDL 442N",
  county: "Nairobi",
  pickupAddress: "Westlands, Nairobi",
  dailyRate: "8500",
  seats: "7",
  truckType: "tipper",
  payloadT: "14",
  machineType: "excavator",
  colour: "White",
};
const car = (p: Partial<DraftVehicle> = {}): DraftVehicle => ({ ...emptyVehicle("veh_1"), ...FULL, ...p });

describe("vehicleFormMissing: v1 requiredFilled parity", () => {
  const BLANKABLE = ["make", "model", "year", "registration", "county", "pickupAddress", "dailyRate", "seats", "truckType", "payloadT", "machineType"] as const;
  const TYPES = ["sedan", "suv", "van", "truck", "machinery"] as const;
  const ODD = ["", " ", "0", "abc", "1.5", "71", "101"];

  it("matches over every type, each field blank or spaces, and odd seats and tonnes", () => {
    let n = 0;
    for (const type of TYPES) {
      const cases: DraftVehicle[] = [car({ type })];
      for (const k of BLANKABLE) {
        cases.push(car({ type, [k]: "" } as Partial<DraftVehicle>));
        cases.push(car({ type, [k]: "  " } as Partial<DraftVehicle>));
      }
      for (const o of ODD) cases.push(car({ type, seats: o }), car({ type, payloadT: o }));
      for (const v of cases) {
        expect(view.vehicleFormMissing(v)).toBe(!v1RequiredFilled(v));
        n++;
      }
    }
    expect(n).toBeGreaterThan(150);
    expect(view.vehicleFormMissing(car())).toBe(false);
    expect(view.vehicleFormMissing(car({ type: "truck", payloadT: "" }))).toBe(true);
    expect(view.vehicleFormMissing(car({ type: "machinery", machineType: "" }))).toBe(true);
    // Seats aren't asked of a truck or a machine.
    expect(view.vehicleFormMissing(car({ type: "truck", seats: "" }))).toBe(false);
  });
});

describe("vehicle step rules", () => {
  it("detailsOf / detailsPatch round-trip and patch only v1's draft keys", () => {
    const v = car({ type: "machinery", registrationKind: "serial", registration: "CAT0320D", transmission: "Manual", fuel: "Diesel" });
    const patch = view.detailsPatch(view.detailsOf(v));
    expect({ ...v, ...patch }).toEqual(v);
    expect(Object.keys(patch).sort()).toEqual(
      ["colour", "fuel", "machineType", "make", "model", "payloadT", "registration", "registrationKind", "seats", "transmission", "truckType", "type", "year"].sort(),
    );
    expect(view.detailsOf(v)).toMatchObject({ registration_kind: "serial", machine_type: "excavator", payload_t: "14", truck_type: "tipper" });
  });

  it("the fleet row: kind words, commas not middle dots, no gearbox for a machine", () => {
    const truck = car({ type: "truck", transmission: "Manual" });
    expect(view.vehicleKindWords(truck)).toMatch(/\(14 t\)$/);
    expect(view.vehicleKindWords(car({ type: "truck", payloadT: "" }))).not.toMatch(/\(/);
    const line = view.fleetLine(truck, formWords(truck));
    expect(line).toContain(", 2019, Manual, White, Nairobi, With driver");
    expect(line).not.toMatch(/[\u00b7\u2013\u2014]/);
    const machine = car({ type: "machinery", chauffeured: false });
    const mLine = view.fleetLine(machine, formWords(machine));
    expect(mLine).not.toContain("Automatic");
    expect(mLine).toContain("Hirer's own operator");
    expect(view.fleetRate(car())).toBe("KES 8,500/day");
    expect(view.fleetRate(car({ dailyRate: "" }))).toBe("No rate yet");
  });

  it("photo slots: the required ones, then one optional at a time, none at 8", () => {
    const caps = ["A", "B", "C"];
    expect(view.MIN_PHOTOS).toBe(3);
    expect(view.photoSlots(0, caps)).toEqual(["A", "B", "C"]);
    expect(view.photoSlots(2, caps)).toEqual(["C"]);
    expect(view.photoSlots(3, caps)).toEqual(["Optional, any angle"]);
    expect(view.photoSlots(7, caps)).toEqual(["Optional, any angle"]);
    expect(view.photoSlots(8, caps)).toEqual([]);
    expect(view.photoSlots(1, ["A"])).toEqual(["Any angle", "Any angle"]);
    expect(view.photoCountWords(2)).toBe("2 of 3 photos");
    expect(view.photoCountWords(4)).toBe("4 photos");
  });

  it("an upload error names the file, keeps the server's words and says what already uploaded", () => {
    expect(view.photoUploadError(new ApiClientError(422, "too_many_photos", "Up to 8 photos."), "a.jpg", 2)).toBe(
      "a.jpg: Up to 8 photos. The 2 photos before it uploaded fine.",
    );
    expect(view.photoUploadError(new Error("x"), "b.png", 0)).toBe("Couldn't upload b.png. Check your connection and try again.");
    expect(view.photoUploadError(new Error("x"), "b.png", 1)).toMatch(/The photo before it uploaded fine\.$/);
  });

  it("a failed delete: 404 means gone, anything else stays with words (Fable 1, 8)", () => {
    expect(view.deleteOutcome(new ApiClientError(404, "not_found", "Not found."), "x")).toEqual({ gone: true });
    expect(view.deleteOutcome(new ApiClientError(409, "conflict", "It has bookings."), "x")).toEqual({
      gone: false,
      error: "It has bookings.",
    });
    expect(view.deleteOutcome(new ApiClientError(500, "server_error", "boom"), "Try again.")).toEqual({ gone: false, error: "Try again." });
    expect(view.deleteOutcome(new TypeError("Failed to fetch"), "Try again.")).toEqual({ gone: false, error: "Try again." });
  });

  it("errorWords: the API's words for an explained 4xx only (Fable 2)", () => {
    expect(view.errorWords(new ApiClientError(422, "too_many_photos", "Up to 8 photos."), "fb")).toBe("Up to 8 photos.");
    expect(view.errorWords(new ApiClientError(503, "unavailable", "upstream"), "fb")).toBe("fb");
    expect(view.errorWords(new Error("Failed to fetch"), "fb")).toBe("fb");
  });

  it("ensureVehicleId: the id it has, else the create in flight, never a second POST (Fable 3, 4)", async () => {
    let creates = 0;
    const create = () => {
      creates++;
      return Promise.resolve("veh_new");
    };
    expect(await view.ensureVehicleId("veh_1", Promise.resolve("veh_2"), create)).toBe("veh_1");
    expect(await view.ensureVehicleId(null, Promise.resolve("veh_lazy"), create)).toBe("veh_lazy");
    expect(creates).toBe(0);
    expect(await view.ensureVehicleId(null, null, create)).toBe("veh_new");
    expect(creates).toBe(1);
  });

  it("the form words are ASCII (no middle dot) for a car, a truck and a machine", () => {
    for (const type of ["sedan", "truck", "machinery"] as const) {
      for (const kind of ["plate", "serial"] as const) {
        const w = formWords(car({ type, registrationKind: kind }));
        const all = JSON.stringify(w);
        expect(all).not.toMatch(/[^\x20-\x7e]/);
      }
    }
  });
});

// --- markup -----------------------------------------------------------------

const BANNED = [
  /%/,
  /deposit/i,
  /commission/i,
  /[\u2013\u2014\u2026\u00b7\u2212]/,
  /nothing is charged/i,
  /sits idle/i,
  /working days/i,
  /verified badge/i,
  /same.day/i,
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
  // No v1 inline look left.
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

function render(draft: OnboardingDraft, o: { online?: boolean; type?: DraftVehicle["type"] } = {}): string {
  return renderToStaticMarkup(
    createElement(Vehicles, {
      draft,
      fleet: "vehicles",
      newVehicleType: o.type ?? "sedan",
      online: o.online ?? true,
      onChange: noop,
      onBack: noop,
      onContinue: noop,
    }),
  );
}

describe("vehicle step markup", () => {
  it("fleet list: each row's words, Edit and Remove named, Continue on", () => {
    const html = render({ ...emptyDraft(), step: 3, vehicles: [car({ id: "veh_1" }), car({ id: "veh_2", type: "truck" })] });
    expectClean(html);
    const w = words(html);
    expect(w).toContain("2 vehicles added");
    expect(w).toContain("Toyota Prado - KDL 442N");
    expect(w).toContain("KES 8,500/day");
    expect(html).toContain('aria-label="Edit Toyota Prado KDL 442N"');
    expect(html).toContain('aria-label="Remove Toyota Prado KDL 442N"');
    expect(html).toContain('id="m-ob-fleet-add"');
    expect(buttonTag(html, "Continue to documents")).not.toMatch(/\sdisabled=""/);
    expect(w).toContain("Add another vehicle");
  });

  it("an empty fleet: Continue is off and says why", () => {
    const html = render({ ...emptyDraft(), step: 3 });
    expectClean(html);
    const tag = buttonTag(html, "Continue to documents");
    expect(tag).toMatch(/\sdisabled=""/);
    expect(tag).toMatch(/aria-describedby="m-ob-fleet-need"/);
    expect(html).toContain('id="m-ob-fleet-need"');
    expect(words(html)).toContain("Add your first vehicle");
  });

  const form = (v: Partial<DraftVehicle>, online = true) =>
    render({ ...emptyDraft(), step: 3, screen: "vehicle-form", editingVehicleId: "v_new", vehicleDraft: { ...emptyVehicle("v_new"), ...v } }, { online });

  it("a new car: the v2 grid, the shared fields, photo slots off until it exists, Save on", () => {
    const html = form({ type: "sedan" });
    expectClean(html);
    const w = words(html);
    expect(html).toContain('class="m-form"');
    expect(w).toContain("Add a vehicle");
    for (const label of ["Vehicle type", "Make", "Model", "Year", "Registration", "Seats", "Transmission", "Fuel", "Colour", "County", "Pickup address", "Driver"]) {
      expect(w).toContain(label);
    }
    expect(html).toContain('placeholder="Toyota"');
    expect(w).toContain("CRAL's service fee");
    expect(w).toContain("0 of 3 photos");
    expect(w).toContain("Photos can be added once the required details above are filled in.");
    expect(buttonTag(html, "Front three-quarter")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Save vehicle")).not.toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Cancel")).not.toMatch(/\sdisabled=""/);
    // The "What you earn" aside is gone.
    expect(w).not.toMatch(/what you earn/i);
  });

  it("a truck and a machine read for their type", () => {
    const truck = form({ type: "truck" });
    expectClean(truck);
    expect(words(truck)).toContain("Add a truck");
    expect(words(truck)).toContain("Carries up to (tonnes)");
    expect(words(truck)).not.toContain("Seats");
    expect(truck).toContain('placeholder="Isuzu"');
    const machine = form({ type: "machinery" });
    expectClean(machine);
    expect(words(machine)).toContain("Add a machine");
    expect(words(machine)).toContain("Operator");
    expect(words(machine)).not.toContain("Transmission");
    expect(words(machine)).toContain("Whole machine, side on");
  });

  it("offline: Save and the photo slots are off and say why; Cancel is not", () => {
    const html = form({ type: "sedan" }, false);
    expectClean(html);
    expect(buttonTag(html, "Save vehicle")).toMatch(/\sdisabled=""/);
    expect(buttonTag(html, "Cancel")).not.toMatch(/\sdisabled=""/);
    expect(words(html)).toContain("Saving a vehicle needs a connection.");
    expect(words(html)).toContain("Adding photos needs a connection.");
  });
});
