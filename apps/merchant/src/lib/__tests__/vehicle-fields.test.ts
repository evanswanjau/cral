import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as ClassFieldsModule from "../../components/vehicle/ClassFields.js";
import * as VehicleDetailsFieldsModule from "../../components/vehicle/VehicleDetailsFields.js";
import * as DriverFieldsModule from "../../components/driver/DriverFields.js";
import { PhotoTile, PhotoView } from "../../components/driver/DriverPhoto.js";
import * as OldCombobox from "../../components/onboarding/Combobox.js";
import { Combobox } from "../../components/form/Combobox.js";
import { RateField } from "../../components/form/RateField.js";
import { Switch } from "../../components/form/Switch.js";
import { rowAria } from "../../components/form/FormRow.js";
import * as driverView from "../driver-view.js";
import * as formView from "../vehicle-form-view.js";
import type { VehicleDetailsValue } from "../vehicle-form-view.js";

/**
 * Phase 7 M10a2: the vehicle, driver and rate fields on v2. The payload
 * rules moved unchanged to lib/vehicle-form-view.ts and lib/driver-view.ts
 * (the old names still export from the components), so the values each
 * form sends are pinned here on literal fixtures. The markup: labels
 * linked, errors described, "" first in every select that can be blank,
 * locked identity fields disabled, seats only for a sedan, SUV or van,
 * no gearbox for a machine, and no percentage, deposit or long dash.
 */

const { VehicleDetailsFields, EMPTY_VEHICLE_DETAILS } = VehicleDetailsFieldsModule;
const { DriverFields } = DriverFieldsModule;

const BANNED = [/%/, /deposit/i, /commission/i, /[\u2013\u2014\u2026\u2212\u2715]/];
/** Words only: tags stripped, entities decoded. */
const words = (html: string) =>
  html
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
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const noop = () => undefined;

/** The opening tag of the control a visible label points at (label for= id). */
function control(html: string, label: string): string {
  const m = new RegExp(`<label[^>]*for="([^"]+)"[^>]*>${esc(label)}`).exec(html);
  if (!m) throw new Error(`no label "${label}"`);
  const at = html.indexOf(` id="${m[1]}"`);
  if (at < 0) throw new Error(`label "${label}" points at nothing`);
  return html.slice(html.lastIndexOf("<", at), html.indexOf(">", at) + 1);
}

/** Every <select>: its label and first option's value. */
function selects(html: string): { label: string; first: string; disabled: boolean }[] {
  const out: { label: string; first: string; disabled: boolean }[] = [];
  const re = /<select([^>]*)>(.*?)<\/select>/g;
  for (let m = re.exec(html); m; m = re.exec(html)) {
    const attrs = m[1]!;
    const id = /id="([^"]+)"/.exec(attrs)![1]!;
    const label = new RegExp(`<label[^>]*for="${esc(id)}"[^>]*>([^<]*)`).exec(html)?.[1] ?? "";
    const first = /<option value="([^"]*)"/.exec(m[2]!)![1]!;
    out.push({ label, first, disabled: /\sdisabled=""/.test(attrs) });
  }
  return out;
}

/** Every label's for= points at a real control. */
function expectLabelsLinked(html: string) {
  const fors = [...html.matchAll(/<label[^>]*for="([^"]+)"/g)].map((m) => m[1]!);
  expect(fors.length).toBeGreaterThan(0);
  for (const id of fors) expect(html).toMatch(new RegExp(`<(input|select|textarea)[^>]*id="${esc(id)}"`));
}

/** An attribute's value on a tag, whatever the attribute order or name case (React may write inputMode). */
const attr = (tag: string, name: string) => new RegExp(`\\s${esc(name)}="([^"]*)"`, "i").exec(tag)?.[1];

/** The message a control's aria-describedby points at. */
function message(html: string, tag: string): string {
  const id = attr(tag, "aria-describedby");
  if (!id) throw new Error(`no aria-describedby on ${tag}`);
  const m = new RegExp(`<p[^>]*id="${esc(id)}"[^>]*>(.*?)</p>`).exec(html);
  if (!m) throw new Error(`no message ${id}`);
  return m[0];
}

const vehicle = (over: Partial<VehicleDetailsValue> = {}): VehicleDetailsValue => ({ ...EMPTY_VEHICLE_DETAILS, ...over });
const vehicleHtml = (v: VehicleDetailsValue, showErrors = false) =>
  render(createElement("div", { className: "m-form" }, createElement(VehicleDetailsFields, { value: v, onChange: noop, showErrors })));

// ---------------------------------------------------------------------
// The moved rules: same functions, same outputs
// ---------------------------------------------------------------------

describe("vehicle form rules (moved unchanged)", () => {
  it("the components re-export the lib functions themselves", () => {
    expect(ClassFieldsModule.asksSeats).toBe(formView.asksSeats);
    expect(ClassFieldsModule.formatPlate).toBe(formView.formatPlate);
    expect(ClassFieldsModule.formatSerial).toBe(formView.formatSerial);
    expect(ClassFieldsModule.machineTypeMissing).toBe(formView.machineTypeMissing);
    expect(ClassFieldsModule.seatsFromText).toBe(formView.seatsFromText);
    expect(VehicleDetailsFieldsModule.classPayload).toBe(formView.classPayload);
    expect(VehicleDetailsFieldsModule.truckPayload).toBe(formView.truckPayload);
    expect(VehicleDetailsFieldsModule.payloadKgFromTonnes).toBe(formView.payloadKgFromTonnes);
    expect(VehicleDetailsFieldsModule.tonnesFromKg).toBe(formView.tonnesFromKg);
    expect(VehicleDetailsFieldsModule.truckDetailsMissing).toBe(formView.truckDetailsMissing);
    expect(VehicleDetailsFieldsModule.classDetailsMissing).toBe(formView.classDetailsMissing);
    expect(VehicleDetailsFieldsModule.formatPlate).toBe(formView.formatPlate);
    expect(VehicleDetailsFieldsModule.EMPTY_VEHICLE_DETAILS).toBe(formView.EMPTY_VEHICLE_DETAILS);
    expect(OldCombobox.Combobox).toBe(Combobox);
  });

  it("the empty form", () => {
    expect(formView.EMPTY_VEHICLE_DETAILS).toEqual({
      type: "sedan",
      make: "",
      model: "",
      year: "",
      registration: "",
      transmission: "Automatic",
      fuel: "Petrol",
      colour: "",
      truck_type: "",
      payload_t: "",
      machine_type: "",
      registration_kind: "plate",
      seats: "5",
    });
    expect(formView.TRANSMISSIONS).toEqual(["Automatic", "Manual"]);
    expect(formView.FUELS).toEqual(["Petrol", "Diesel", "Hybrid", "Electric"]);
  });

  it("classPayload: seats only for a sedan, SUV or van; machine type and serial only for a machine", () => {
    expect(formView.classPayload(vehicle({ seats: "7" }))).toEqual({ machine_type: null, registration_kind: "plate", seats: 7 });
    expect(formView.classPayload(vehicle({ type: "suv", seats: "" }))).toEqual({ machine_type: null, registration_kind: "plate" });
    expect(formView.classPayload(vehicle({ type: "van", seats: "71" }))).toEqual({ machine_type: null, registration_kind: "plate" });
    expect(formView.classPayload(vehicle({ type: "truck", seats: "3", registration_kind: "serial" }))).toEqual({ machine_type: null, registration_kind: "plate" });
    expect(formView.classPayload(vehicle({ type: "machinery", machine_type: "excavator", registration_kind: "serial", seats: "5" }))).toEqual({
      machine_type: "excavator",
      registration_kind: "serial",
    });
    expect(formView.classPayload(vehicle({ type: "machinery" }))).toEqual({ machine_type: null, registration_kind: "plate" });
    expect(Object.keys(formView.classPayload(vehicle()))).toEqual(["machine_type", "registration_kind", "seats"]);
  });

  it("truckPayload: tonnes to kg for a truck, nulls for anything else", () => {
    expect(formView.truckPayload(vehicle({ truck_type: "flatbed", payload_t: "4" }))).toEqual({ truck_type: null, payload_kg: null });
    expect(formView.truckPayload(vehicle({ type: "truck", truck_type: "flatbed", payload_t: "1.5" }))).toEqual({ truck_type: "flatbed", payload_kg: 1500 });
    expect(formView.truckPayload(vehicle({ type: "truck", payload_t: "0" }))).toEqual({ truck_type: null, payload_kg: null });
    expect(formView.payloadKgFromTonnes("4")).toBe(4000);
    expect(formView.payloadKgFromTonnes("100")).toBe(100_000);
    expect(formView.payloadKgFromTonnes("100.5")).toBeNull();
    expect(formView.payloadKgFromTonnes("")).toBeNull();
    expect(formView.payloadKgFromTonnes("1.")).toBe(1000);
    expect(formView.tonnesFromKg(1500)).toBe("1.5");
    expect(formView.tonnesFromKg(null)).toBe("");
  });

  it("what is missing before save", () => {
    expect(formView.truckDetailsMissing(vehicle({ type: "truck", truck_type: "tipper", payload_t: "" }))).toBe(true);
    expect(formView.truckDetailsMissing(vehicle({ type: "truck", truck_type: "tipper", payload_t: "10" }))).toBe(false);
    expect(formView.truckDetailsMissing(vehicle())).toBe(false);
    expect(formView.classDetailsMissing(vehicle({ type: "machinery" }))).toBe(true);
    expect(formView.classDetailsMissing(vehicle({ seats: "0" }))).toBe(true);
    expect(formView.classDetailsMissing(vehicle({ type: "truck", seats: "" }))).toBe(false);
  });

  it("sanitisers: the fields' inline rules, unchanged", () => {
    expect(formView.formatPlate("kdl442n")).toBe("KDL 442N");
    expect(formView.formatPlate("kd")).toBe("KD");
    expect(formView.formatPlate("kdl-442n-xyz")).toBe("KDL 442N");
    expect(formView.formatSerial("cat-0320 dkj!")).toBe("CAT-0320DKJ");
    expect(formView.formatSerial("a".repeat(25))).toBe("A".repeat(20));
    expect(formView.seatsText("1a23")).toBe("12");
    expect(formView.tonnesText("1,5t.25kg")).toBe("15.25");
    expect(formView.vehicleYearText("20a19x9")).toBe("2019");
    expect(formView.registrationText("kdl442n", false)).toEqual({ registration: "KDL 442N", registrationKind: "plate" });
    expect(formView.registrationText("cat 03-x", true)).toEqual({ registration: "CAT03-X", registrationKind: "serial" });
  });
});

describe("driver form rules (moved unchanged)", () => {
  const full: driverView.DriverFormValue = {
    full_name: "Jane Wanjiku",
    phone: "0712 345 678",
    national_id: "12345678",
    kra_pin: "A012345678Z",
    licence_number: "DL123",
    licence_expiry: "2030-01-31",
    county: "Nairobi",
    daily_rate: "",
    hourly_rate: "500",
    trip_rate: "",
  };

  it("the component re-exports the lib names", () => {
    expect(DriverFieldsModule.driverFormMissing).toBe(driverView.driverFormMissing);
    expect(DriverFieldsModule.EMPTY_DRIVER).toBe(driverView.EMPTY_DRIVER);
  });

  it("the empty form and what is missing", () => {
    expect(driverView.EMPTY_DRIVER).toEqual({
      full_name: "",
      phone: "",
      national_id: "",
      kra_pin: "",
      licence_number: "",
      licence_expiry: "",
      county: "",
      daily_rate: "",
      hourly_rate: "",
      trip_rate: "",
    });
    expect(driverView.driverFormMissing(driverView.EMPTY_DRIVER)).toBe(true);
    expect(driverView.driverFormMissing(full)).toBe(false);
    for (const k of ["full_name", "phone", "national_id", "kra_pin", "licence_number", "licence_expiry", "county"] as const) {
      expect(driverView.driverFormMissing({ ...full, [k]: k === "licence_expiry" || k === "county" ? "" : "  " }), k).toBe(true);
    }
    expect(driverView.driverFormMissing({ ...full, hourly_rate: " " })).toBe(true);
    expect(driverView.driverFormMissing({ ...full, hourly_rate: "", trip_rate: "8000" })).toBe(false);
    expect(driverView.driverRateText("KES 3,000")).toBe("3000");
  });
});

// ---------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------

describe("VehicleDetailsFields on v2", () => {
  it("a car: labels linked, required marked, seats asked, only the never-blank selects without a blank", () => {
    const html = vehicleHtml(vehicle());
    expectLabelsLinked(html);
    expect(selects(html).map((s) => [s.label, s.first])).toEqual([
      ["Vehicle type", "sedan"],
      ["Transmission", "Automatic"],
      ["Fuel", "Petrol"],
    ]);
    for (const label of ["Make", "Model", "Year", "Registration", "Seats"]) {
      expect(attr(control(html, label), "aria-required"), label).toBe("true");
    }
    expect(attr(control(html, "Colour"), "aria-required")).toBeUndefined();
    expect(words(html)).toContain("Spaced and uppercased as you type.");
    expectClean(html);
  });

  it("seats only for a sedan, SUV or van", () => {
    for (const type of ["sedan", "suv", "van"] as const) expect(words(vehicleHtml(vehicle({ type }))), type).toContain("Seats");
    for (const type of ["truck", "machinery"] as const) expect(words(vehicleHtml(vehicle({ type }))), type).not.toContain("Seats");
  });

  it("a truck: truck type starts blank, the tonnes field is required", () => {
    const html = vehicleHtml(vehicle({ type: "truck" }));
    expect(selects(html).find((s) => s.label === "Truck type")?.first).toBe("");
    expect(attr(control(html, "Carries up to (tonnes)"), "aria-required")).toBe("true");
    expect(attr(control(html, "Carries up to (tonnes)"), "inputmode")).toBe("decimal");
  });

  it("a machine: machine type starts blank, the plate question has no blank, no seats or gearbox; serial relabels the field", () => {
    const html = vehicleHtml(vehicle({ type: "machinery" }));
    const s = selects(html).map((x) => [x.label, x.first]);
    expect(s).toContainEqual(["Machine type", ""]);
    expect(s).toContainEqual(["Number plate", "plate"]);
    expect(s.map((x) => x[0])).not.toContain("Transmission");
    expect(words(html)).not.toContain("Seats");
    const serial = vehicleHtml(vehicle({ type: "machinery", registration_kind: "serial" }));
    expect(attr(control(serial, "Serial number"), "aria-required")).toBe("true");
    expect(words(serial)).toContain("From the machine's plate or its papers.");
  });

  it("errors sit on the field they name and are described by an alert", () => {
    const html = vehicleHtml(vehicle({ type: "truck", seats: "" }), true);
    for (const label of ["Make", "Model", "Year", "Registration", "Truck type", "Carries up to (tonnes)"]) {
      const tag = control(html, label);
      expect(attr(tag, "aria-invalid"), label).toBe("true");
      expect(message(html, tag), label).toContain('role="alert"');
    }
    expect(words(html)).toContain("Enter tonnes, e.g. 4 or 1.5.");
    expectClean(html);
  });

  it("make and model are comboboxes linked to their label and hint, closed until focused", () => {
    const html = vehicleHtml(vehicle());
    const make = control(html, "Make");
    expect(attr(make, "role")).toBe("combobox");
    expect(attr(make, "aria-expanded")).toBe("false");
    expect(attr(make, "aria-autocomplete")).toBe("list");
    expect(attr(make, "autocomplete")).toBe("off");
    expect(attr(make, "aria-controls")).toBeTruthy();
    expect(attr(make, "aria-activedescendant")).toBeUndefined();
    expect(message(html, make)).toContain("Pick from the list or type your own.");
    expect(html).not.toContain('role="listbox"');
  });
});

describe("Combobox on its own (onboarding's use)", () => {
  it("keeps working without a row: no id needed, error flags the input", () => {
    const html = render(createElement(Combobox, { value: "Toy", onChange: noop, options: ["Toyota"], error: true }));
    const input = /<input[^>]*>/.exec(html)![0];
    expect(attr(input, "role")).toBe("combobox");
    expect(attr(input, "aria-invalid")).toBe("true");
    expect(attr(input, "value")).toBe("Toy");
  });
  it("without a row, its label names the input; the no-match status line is mounted and empty while closed", () => {
    const html = render(createElement(Combobox, { value: "", onChange: noop, options: [], label: "Make" }));
    expect(attr(/<input[^>]*>/.exec(html)![0], "aria-label")).toBe("Make");
    expect(html).toMatch(/<p role="status" class="cr-visually-hidden"><\/p>/);
  });
  it("takes the row's id and ARIA", () => {
    const html = render(createElement(Combobox, { value: "", onChange: noop, options: [], aria: rowAria("mk", { required: true, hint: "h" }) }));
    const input = /<input[^>]*>/.exec(html)![0];
    expect(attr(input, "id")).toBe("mk");
    expect(attr(input, "aria-required")).toBe("true");
    expect(attr(input, "aria-describedby")).toBe("mk-msg");
    expect(attr(input, "aria-invalid")).toBeUndefined();
  });
});

describe("DriverFields on v2", () => {
  afterEach(() => vi.useRealTimers());

  it("the licence expiry's min is today (todayIso), on a fixed clock", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 9, 23, 59, 30));
    const fixed = render(createElement(DriverFields, { value: driverView.EMPTY_DRIVER, onChange: noop, showErrors: false }));
    expect(attr(control(fixed, "Licence expiry"), "min")).toBe("2026-12-09");
  });

  const html = render(createElement(DriverFields, { value: driverView.EMPTY_DRIVER, onChange: noop, showErrors: false }));

  it("labels linked, county starts blank, required marked, the expiry can't be backdated", () => {
    expectLabelsLinked(html);
    expect(selects(html)).toEqual([{ label: "County", first: "", disabled: false }]);
    for (const label of ["Full name", "Phone", "National ID number", "KRA PIN", "Licence number", "Licence expiry", "County"]) {
      expect(attr(control(html, label), "aria-required"), label).toBe("true");
    }
    const expiry = control(html, "Licence expiry");
    expect(attr(expiry, "type")).toBe("date");
    expect(words(html)).toMatch(/Rates \* \(required\)/);
    // The rates hint describes the fieldset, not each box, while there is no error.
    const set = /<fieldset[^>]*>/.exec(html)![0];
    expect(message(html, set)).toContain("Set any you offer.");
    expect(attr(control(html, "Per day (KES)"), "aria-describedby")).toBeUndefined();
    expectClean(html);
  });

  it("identity locked: name, phone, ID, KRA PIN and licence disabled; county and rates open", () => {
    const locked = render(createElement(DriverFields, { value: driverView.EMPTY_DRIVER, onChange: noop, showErrors: false, identityLocked: true }));
    for (const label of ["Full name", "Phone", "National ID number", "KRA PIN", "Licence number", "Licence expiry"]) {
      expect(control(locked, label), label).toContain('disabled=""');
    }
    for (const label of ["Per day (KES)", "Per hour (KES)", "Per trip (KES)"]) expect(control(locked, label), label).not.toContain("disabled");
    expect(selects(locked)[0]!.disabled).toBe(false);
  });

  it("errors: each blank field flagged, the rates flagged and pointed at one alert", () => {
    const bad = render(createElement(DriverFields, { value: driverView.EMPTY_DRIVER, onChange: noop, showErrors: true }));
    for (const label of ["Full name", "Phone", "National ID number", "KRA PIN", "Licence number", "Licence expiry", "County"]) {
      const tag = control(bad, label);
      expect(attr(tag, "aria-invalid"), label).toBe("true");
      expect(message(bad, tag), label).toContain('role="alert"');
    }
    const msgs = new Set<string>();
    for (const label of ["Per day (KES)", "Per hour (KES)", "Per trip (KES)"]) {
      const tag = control(bad, label);
      expect(attr(tag, "aria-invalid"), label).toBe("true");
      expect(attr(tag, "inputmode"), label).toBe("numeric");
      msgs.add(message(bad, tag));
    }
    expect(msgs.size).toBe(1);
    expect([...msgs][0]).toContain('role="alert"');
    expect(words([...msgs][0]!)).toContain("Set at least one rate.");
    expectClean(bad);
  });

  it("the rate line names the service fee in words only", () => {
    expect(words(html)).toContain("you keep it after CRAL's service fee (see the merchant terms).");
  });
});

describe("RateField on v2", () => {
  const rate = (grossValue: string, mode: "list" | "net", error = false) =>
    render(createElement(RateField, { grossValue, mode, onChange: noop, error }));

  it("list price: the three shilling amounts, the mode chips pressed right, the input labelled", () => {
    const html = rate("8500", "list");
    expect(words(html)).toMatch(/Hirer pays KES 8,500 CRAL's service fee KES 850 You keep KES 7,650/);
    expect(html).toMatch(/aria-pressed="true"[^>]*>(?:(?!<\/button>).)*List price/);
    expect(html).toMatch(/aria-pressed="false"[^>]*>(?:(?!<\/button>).)*What I keep/);
    expect(html).toMatch(/role="group"[^>]*aria-labelledby="[^"]+-label"/);
    const input = control(html, "Daily rate, per day");
    expect(attr(input, "value")).toBe("8500");
    expect(attr(input, "aria-required")).toBe("true");
    expect(attr(input, "inputmode")).toBe("numeric");
    expect(message(html, input)).toContain("What a hirer pays.");
    expectClean(html);
  });

  it("what I keep: grossed up, and the fee is said in words, never a percentage", () => {
    const html = rate("8889", "net");
    expect(attr(control(html, "Amount you keep, per day"), "value")).toBe("8000");
    expect(words(html)).toMatch(/Hirer pays KES 8,889 CRAL's service fee KES 889 You keep KES 8,000/);
    expect(words(html)).toContain("CRAL's service fee is added on top");
    expectClean(html);
  });

  it("nothing typed: no amounts; required error on the input", () => {
    const html = rate("", "list", true);
    expect(words(html)).not.toContain("Hirer pays");
    const input = control(html, "Daily rate, per day");
    expect(attr(input, "aria-invalid")).toBe("true");
    expect(message(html, input)).toMatch(/role="alert"[\s\S]*Required\./);
  });
});

describe("Driver photo and switch on v2", () => {
  it("empty tile: add a photo, optional words, no symbol glyphs", () => {
    const html = render(createElement(PhotoTile, { name: "Jane", preview: undefined, hasPhoto: false, busy: false, onPick: noop, onRemove: noop }));
    expect(words(html)).toContain("Add a photo");
    expect(words(html)).toContain("Optional. Face and shoulders.");
    expect(html).toMatch(/<input[^>]*type="file"/);
    expectClean(html);
  });

  it("a photo: the picture named, a named remove button, change photo; busy says so", () => {
    const html = render(createElement(PhotoTile, { name: "Jane", preview: "blob:x", hasPhoto: true, busy: false, onPick: noop, onRemove: noop }));
    expect(html).toMatch(/<img[^>]*alt="Jane"/);
    expect(html).toMatch(/<button[^>]*aria-label="Remove photo"/);
    expect(words(html)).toContain("Change photo");
    expectClean(html);
    const busy = render(createElement(PhotoTile, { name: "Jane", preview: "blob:x", hasPhoto: true, busy: true, onPick: noop, onRemove: noop }));
    expect(busy).not.toContain("Remove photo");
    expect(words(busy)).toContain("Saving");
  });

  it("no photo: the first letter, hidden from the screen reader", () => {
    const html = render(createElement(PhotoView, { src: undefined, name: " jane", size: 44 }));
    expect(html).toContain('<span aria-hidden="true">J</span>');
  });

  it("the switch row: a plain checkbox named by its title and described by its line", () => {
    const html = render(createElement(Switch, { id: "me", label: "This is me", sub: "Uses your account details.", on: true, onToggle: noop }));
    const input = /<input[^>]*>/.exec(html)![0];
    expect(attr(input, "role")).toBeUndefined();
    expect(attr(input, "aria-labelledby")).toBe("me-title");
    expect(html).toContain('id="me-title"');
    expect(attr(input, "type")).toBe("checkbox");
    expect(input).toContain('checked=""');
    expect(attr(input, "aria-describedby")).toBe("me-sub");
    expect(html).toMatch(/<label[^>]*for="me"/);
  });
});
