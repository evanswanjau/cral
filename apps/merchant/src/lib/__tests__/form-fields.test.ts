import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FormRow, TextArea, rowAria } from "../../components/form/FormRow.js";
import * as OutletFieldsModule from "../../components/outlet/OutletFields.js";
import { ProductFields } from "../../components/parts/ProductFields.js";
import * as SaleFieldsModule from "../../components/sale/SaleFields.js";
import type { Outlet } from "../outlets-api.js";
import type { PartCategory, VehicleMake } from "../parts-products-api.js";
import { EMPTY_OUTLET, outletEditBody, outletFormMissing, type OutletFormValue } from "../premises-view.js";
import { digits, emptyProduct, yearText } from "../product-view.js";
import { EMPTY_SALE, fromListing, saleFeeLine, saleFormErrors, toInput, type SaleFormValue } from "../sale-view.js";
import type { SaleListing } from "../sales-api.js";

/**
 * Phase 7 M10a: the sale, premises and product fields on v2. The payload
 * mappers moved to lib/*-view.ts unchanged (the old names still export
 * from the components), so the values each form sends are pinned here on
 * fixtures. The markup: labels linked, errors described, "" first in
 * every select, locked fields disabled, and no rate, deposit or dash.
 */

const { OutletFields } = OutletFieldsModule;
const { SaleFields } = SaleFieldsModule;

const BANNED = [/%/, /deposit/i, /commission/i, /[\u2013\u2014\u2026]/];
/** Words only: tags stripped, entities decoded. */
const words = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
const expectClean = (html: string) => {
  const w = words(html);
  for (const re of BANNED) expect(w).not.toMatch(re);
};

const render = (el: ReactElement, cache: [unknown[], unknown][] = []) => {
  const client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false, staleTime: Infinity } } });
  for (const [key, data] of cache) client.setQueryData(key, data);
  return renderToStaticMarkup(createElement(QueryClientProvider, { client }, el));
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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

// ---------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------

const listing = (over: Partial<SaleListing> = {}): SaleListing =>
  ({
    id: "sal_01",
    status: "live",
    body_type: "suv",
    make: "Toyota",
    model: "Prado TX",
    year: 2016,
    registration: "KDA 123A",
    mileage_km: 98000,
    transmission: "automatic",
    fuel: "diesel",
    engine_cc: 2800,
    colour: "Pearl white",
    import_status: "foreign_used",
    accident_history: "none",
    known_faults: "None known",
    encumbered: false,
    asking_price: { amount: 645_000_000, currency: "KES" },
    negotiable: true,
    county: "Nairobi",
    viewing_area: "Westlands",
    description: "Full service history.",
    ...over,
  }) as SaleListing;

const TYPED: SaleFormValue = {
  body_type: "suv",
  make: "  Toyota ",
  model: " Prado TX ",
  year: "2,016",
  registration: " kda 123a ",
  mileage_km: "98,000 km",
  transmission: "manual",
  fuel: "petrol",
  engine_cc: "2,800cc",
  colour: "   ",
  import_status: "locally_used",
  accident_history: "minor",
  known_faults: " Small dent, rear door ",
  encumbered: "yes",
  price: "KES 1,250,000",
  negotiable: false,
  county: "Kiambu",
  viewing_area: " Ruaka ",
  description: "  ",
};

const outlet = (over: Partial<OutletFormValue> = {}): OutletFormValue => ({
  kind: "garage",
  name: "Mwangi Motors",
  address: "Enterprise Road, next to the Total station",
  county: "Nairobi",
  phone: "0712 345 678",
  opening_hours: "Mon to Sat, 8am to 6pm",
  service_types: ["service", "tyres"],
  ...over,
});

const CATS: PartCategory[] = [
  {
    id: "pc_brakes",
    name: "Brakes",
    slug: "brakes",
    used_allowed: true,
    children: [
      { id: "pc_pads", name: "Brake pads", slug: "pads", used_allowed: false },
      { id: "pc_discs", name: "Discs", slug: "discs", used_allowed: true },
    ],
  },
];
const MAKES: VehicleMake[] = [{ id: "mk_toyota", name: "Toyota", models: [{ id: "md_fielder", name: "Fielder" }] }];
const SHOPS = [{ id: "out_01", name: "Mwangi Spares", county: "Nairobi", status: "live" }] as Outlet[];
const PRODUCT_CACHE: [unknown[], unknown][] = [
  [["catalog", "part-categories"], { data: CATS }],
  [["catalog", "vehicle-makes"], { data: MAKES }],
];

// ---------------------------------------------------------------------
// Payload mappers: moved, not changed
// ---------------------------------------------------------------------

describe("the moved mappers keep their old names", () => {
  it("SaleFields re-exports the very functions in sale-view", () => {
    expect(SaleFieldsModule.toInput).toBe(toInput);
    expect(SaleFieldsModule.fromListing).toBe(fromListing);
    expect(SaleFieldsModule.saleFormErrors).toBe(saleFormErrors);
    expect(SaleFieldsModule.EMPTY_SALE).toBe(EMPTY_SALE);
  });
  it("OutletFields re-exports the very rule in premises-view", () => {
    expect(OutletFieldsModule.outletFormMissing).toBe(outletFormMissing);
    expect(OutletFieldsModule.EMPTY_OUTLET).toBe(EMPTY_OUTLET);
  });
});

describe("toInput (sale payload, pinned)", () => {
  it("turns typed text into the API's shape, as v1 did", () => {
    expect(toInput(TYPED)).toEqual({
      body_type: "suv",
      make: "Toyota",
      model: "Prado TX",
      year: 2016,
      registration: "KDA 123A",
      mileage_km: 98000,
      transmission: "manual",
      fuel: "petrol",
      engine_cc: 2800,
      colour: null,
      import_status: "locally_used",
      accident_history: "minor",
      known_faults: "Small dent, rear door",
      encumbered: true,
      asking_price: { amount: 125_000_000, currency: "KES" },
      negotiable: false,
      county: "Kiambu",
      viewing_area: "Ruaka",
      description: null,
    });
  });
  it("a blank engine is null; the keys sent never change", () => {
    const body = toInput({ ...TYPED, engine_cc: "" });
    expect(body.engine_cc).toBeNull();
    expect(Object.keys(body).sort()).toEqual(
      [
        "accident_history",
        "asking_price",
        "body_type",
        "colour",
        "county",
        "description",
        "encumbered",
        "engine_cc",
        "fuel",
        "import_status",
        "known_faults",
        "make",
        "mileage_km",
        "model",
        "negotiable",
        "registration",
        "transmission",
        "viewing_area",
        "year",
      ].sort(),
    );
  });
  it("round-trips a listing (whole shillings)", () => {
    const l = listing();
    expect(toInput(fromListing(l))).toEqual({
      body_type: "suv",
      make: "Toyota",
      model: "Prado TX",
      year: 2016,
      registration: "KDA 123A",
      mileage_km: 98000,
      transmission: "automatic",
      fuel: "diesel",
      engine_cc: 2800,
      colour: "Pearl white",
      import_status: "foreign_used",
      accident_history: "none",
      known_faults: "None known",
      encumbered: false,
      asking_price: { amount: 645_000_000, currency: "KES" },
      negotiable: true,
      county: "Nairobi",
      viewing_area: "Westlands",
      description: "Full service history.",
    });
  });
});

describe("fromListing (pinned)", () => {
  it("fills the form as text", () => {
    expect(fromListing(listing({ engine_cc: null, colour: null, description: null, encumbered: true }))).toEqual({
      body_type: "suv",
      make: "Toyota",
      model: "Prado TX",
      year: "2016",
      registration: "KDA 123A",
      mileage_km: "98000",
      transmission: "automatic",
      fuel: "diesel",
      engine_cc: "",
      colour: "",
      import_status: "foreign_used",
      accident_history: "none",
      known_faults: "None known",
      encumbered: "yes",
      price: "6450000",
      negotiable: true,
      county: "Nairobi",
      viewing_area: "Westlands",
      description: "",
    });
  });
  it("rounds a price with cents to whole shillings, as v1 did", () => {
    expect(fromListing(listing({ asking_price: { amount: 125_000_050, currency: "KES" } })).price).toBe("1250001");
    expect(fromListing(listing({ asking_price: { amount: 125_000_049, currency: "KES" } })).price).toBe("1250000");
  });
});

describe("saleFormErrors (pinned)", () => {
  it("an empty form names every required field", () => {
    expect(Object.keys(saleFormErrors(EMPTY_SALE)).sort()).toEqual(
      [
        "accident_history",
        "body_type",
        "county",
        "encumbered",
        "fuel",
        "import_status",
        "known_faults",
        "make",
        "mileage_km",
        "model",
        "price",
        "registration",
        "transmission",
        "viewing_area",
        "year",
      ].sort(),
    );
  });
  it("a listing's own values pass; the bounds hold", () => {
    expect(saleFormErrors(fromListing(listing()))).toEqual({});
    const v = fromListing(listing());
    expect(saleFormErrors({ ...v, year: "1949" }).year).toBe("Enter the year of manufacture.");
    expect(saleFormErrors({ ...v, year: String(new Date().getFullYear() + 2) }).year).toBeDefined();
    expect(saleFormErrors({ ...v, registration: "KD1" }).registration).toBeDefined();
    expect(saleFormErrors({ ...v, price: "999" }).price).toBe("Enter the asking price in shillings.");
    expect(saleFormErrors({ ...v, known_faults: "x" }).known_faults).toBe('Describe any known faults, or write "None known".');
  });
});

describe("saleFeeLine (the price helper, same words)", () => {
  const bands = { agreed: true, bands: [{ up_to: { amount: 100_000_000, currency: "KES" as const }, fee: { amount: 1_500_000, currency: "KES" as const } }, { up_to: null, fee: { amount: 3_000_000, currency: "KES" as const } }] };
  it("nothing until CRAL has agreed its fees", () => {
    expect(saleFeeLine(undefined, "500000")).toBeUndefined();
    expect(saleFeeLine({ fee_bands: { ...bands, agreed: false }, listing_fee: null }, "500000")).toBeUndefined();
    expect(saleFeeLine({ fee_bands: bands, listing_fee: null }, "")).toBeUndefined();
  });
  it("the fee for the band, and the listing fee from the API", () => {
    expect(saleFeeLine({ fee_bands: bands, listing_fee: null }, "500,000")).toBe("When this car sells, CRAL's fee is KES 15,000. Listing is free.");
    expect(saleFeeLine({ fee_bands: bands, listing_fee: { amount: 0, currency: "KES" } }, "2000000")).toBe("When this car sells, CRAL's fee is KES 30,000. Listing is free.");
    expect(saleFeeLine({ fee_bands: bands, listing_fee: { amount: 200_000, currency: "KES" } }, "2000000")).toBe(
      "When this car sells, CRAL's fee is KES 30,000. Listing it costs KES 2,000.",
    );
  });
});

describe("outletFormMissing and the locked body (pinned)", () => {
  it("as v1: name 2, address 5, county, hours 3, and a service for a garage", () => {
    expect(outletFormMissing(EMPTY_OUTLET)).toBe(true);
    expect(outletFormMissing(outlet())).toBe(false);
    expect(outletFormMissing(outlet({ service_types: [] }))).toBe(true);
    expect(outletFormMissing(outlet({ kind: "parts", service_types: [] }))).toBe(false);
    expect(outletFormMissing(outlet({ name: " M " }))).toBe(true);
    expect(outletFormMissing(outlet({ address: "Road" }))).toBe(true);
    expect(outletFormMissing(outlet({ county: "" }))).toBe(true);
    expect(outletFormMissing(outlet({ opening_hours: "24" }))).toBe(true);
  });
  it("a locked edit still sends only phone, hours and services", () => {
    expect(outletEditBody(outlet(), "live")).toEqual({ phone: "0712 345 678", opening_hours: "Mon to Sat, 8am to 6pm", service_types: ["service", "tyres"] });
    expect(outletEditBody(outlet(), "draft")).toEqual(outlet());
  });
});

describe("input sanitisers, unchanged", () => {
  it("stock and threshold keep digits only; a fitment year keeps four digits", () => {
    expect(digits("1 2a3,")).toBe("123");
    expect(yearText("2007")).toBe("2007");
    expect(yearText("20071")).toBe("2007");
    expect(yearText("y2k12")).toBe("212");
    expect(yearText("")).toBe("");
  });
  it("the registration goes up upper case and trimmed", () => {
    expect(toInput({ ...TYPED, registration: " kcb 9z " }).registration).toBe("KCB 9Z");
  });
});

// ---------------------------------------------------------------------
// Markup
// ---------------------------------------------------------------------

describe("SaleFields on v2", () => {
  const cache: [unknown[], unknown][] = [[["sale-fees"], { data: [], fee_bands: null, boost_packages: null, listing_fee: null }]];
  const noop = () => undefined;

  it("labels linked, every select starts blank (but Open to offers), required marked", () => {
    const html = render(createElement(SaleFields, { value: EMPTY_SALE, onChange: noop, showErrors: false }), cache);
    expectLabelsLinked(html);
    expect(html).toContain('class="m-form"');
    for (const s of selects(html)) {
      if (s.label === "Open to offers?") expect(s.first).toBe("yes");
      else expect(s.first, s.label).toBe("");
    }
    expect(control(html, "Make")).toContain('aria-required="true"');
    expect(control(html, "County")).toContain('aria-required="true"');
    expect(control(html, "Engine (cc)")).not.toContain("aria-required");
    expect(html).not.toContain("disabled");
    expectClean(html);
  });

  it("errors sit on the field they name, described and announced", () => {
    const html = render(createElement(SaleFields, { value: EMPTY_SALE, onChange: noop, showErrors: true }), cache);
    const make = control(html, "Make");
    expect(make).toContain('aria-invalid="true"');
    const id = /id="([^"]+)"/.exec(make)![1]!;
    expect(make).toContain(`aria-describedby="${id}-msg"`);
    expect(html).toMatch(new RegExp(`<p[^>]*id="${esc(id)}-msg"[^>]*role="alert"`));
    expect(words(html)).toContain("Enter the make.");
    expect(control(html, "Body type")).toContain('aria-invalid="true"');
    expectClean(html);
  });

  it("a live or paused listing: CRAL-checked fields and selects locked; price, offers, area and description open", () => {
    const html = render(createElement(SaleFields, { value: fromListing(listing()), onChange: noop, showErrors: false, checkedLocked: true }), cache);
    for (const label of ["Make", "Model", "Year of manufacture", "Registration plate", "Mileage (km)", "Engine (cc)", "Colour", "Known faults"]) {
      expect(control(html, label), label).toContain('disabled=""');
    }
    for (const label of ["Asking price (KES)", "Where buyers can view it", "Description"]) {
      expect(control(html, label), label).not.toContain("disabled");
    }
    for (const s of selects(html)) expect(s.disabled, s.label).toBe(s.label !== "Open to offers?");
  });

  it("the fee helper in shillings, never a rate", () => {
    const bands = { agreed: true, bands: [{ up_to: null, fee: { amount: 3_000_000, currency: "KES" } }] };
    const html = render(createElement(SaleFields, { value: fromListing(listing()), onChange: noop, showErrors: false }), [
      [["sale-fees"], { data: [], fee_bands: bands, boost_packages: null, listing_fee: { amount: 200_000, currency: "KES" } }],
    ]);
    expect(words(html)).toContain("When this car sells, CRAL's fee is KES 30,000. Listing it costs KES 2,000.");
    expectClean(html);
  });
});

describe("OutletFields on v2", () => {
  const noop = () => undefined;

  it("adding: the kind select (always set) first, county blank first, services a labelled group of toggles", () => {
    const html = render(createElement(OutletFields, { value: EMPTY_OUTLET, onChange: noop, showErrors: false, kindEditable: true }));
    expectLabelsLinked(html);
    const s = selects(html);
    expect(s.map((x) => [x.label, x.first])).toEqual([
      ["What these premises are", "garage"],
      ["County", ""],
    ]);
    expect(html).toMatch(/role="group"[^>]*aria-labelledby="[^"]+-label"/);
    expect((html.match(/aria-pressed="false"/g) ?? []).length).toBe(7);
    expect(html).toContain('class="m-form__req"');
    expectClean(html);
  });

  it("a missing service is an error the group is described by", () => {
    const html = render(createElement(OutletFields, { value: outlet({ service_types: [] }), onChange: noop, showErrors: true }));
    const group = /<div[^>]*role="group"[^>]*>/.exec(html)![0];
    const msg = /aria-describedby="([^"]+)"/.exec(group)![1]!;
    expect(html).toMatch(new RegExp(`<p[^>]*id="${esc(msg)}"[^>]*role="alert"`));
    expect(words(html)).toContain("Tick at least one service.");
  });

  it("locked (CRAL has it): name, address and county disabled; hours, phone and services open", () => {
    const html = render(createElement(OutletFields, { value: outlet(), onChange: noop, showErrors: false, detailsLocked: true }));
    for (const label of ["Name on site", "Address"]) expect(control(html, label), label).toContain('disabled=""');
    for (const label of ["Opening hours", "Phone at the premises"]) expect(control(html, label), label).not.toContain("disabled");
    expect(selects(html)).toEqual([{ label: "County", first: "", disabled: true }]);
    expect(html).not.toContain("What these premises are");
    expect((html.match(/aria-pressed="true"/g) ?? []).length).toBe(2);
  });

  it("a parts shop has no service list", () => {
    const html = render(createElement(OutletFields, { value: outlet({ kind: "parts", service_types: [] }), onChange: noop, showErrors: true }));
    expect(html).not.toContain("Services you do here");
    expect(html).not.toContain("aria-pressed");
  });
});

describe("ProductFields on v2", () => {
  const noop = () => undefined;

  it("labels linked, every select starts blank, the description a required text area", () => {
    const html = render(createElement(ProductFields, { value: emptyProduct(), onChange: noop, showErrors: false, outlets: SHOPS, isNew: true }), PRODUCT_CACHE);
    expectLabelsLinked(html);
    for (const s of selects(html)) expect(s.first, s.label).toBe("");
    const desc = control(html, "Description");
    expect(desc.startsWith("<textarea")).toBe(true);
    expect(desc).toContain('aria-required="true"');
    expect(control(html, "How many you have")).toContain('aria-required="true"');
    // No category yet: the sub-category and model wait.
    expect(selects(html).filter((s) => s.disabled).map((s) => s.label)).toEqual(["Sub-category", "Model"]);
    expect(html).toContain("<legend");
    expectClean(html);
  });

  it("errors on the field and on the car row they name", () => {
    const v = { ...emptyProduct(), fitments: [{ make_id: "mk_toyota", model_id: "", year_from: "", year_to: "", engine: "" }] };
    const html = render(createElement(ProductFields, { value: v, onChange: noop, showErrors: true, outlets: SHOPS, isNew: true }), PRODUCT_CACHE);
    expect(control(html, "What the part is")).toContain('aria-invalid="true"');
    expect(control(html, "Description")).toContain('aria-invalid="true"');
    const set = /<fieldset class="m-form__fit"[^>]*aria-describedby="([^"]+)"/.exec(html)![1]!;
    expect(html).toMatch(new RegExp(`<p[^>]*id="${esc(set)}"[^>]*role="alert"`));
    expect(words(html)).toContain("Pick the make and model.");
    expectClean(html);
  });

  it("a new-parts-only sub-category offers new conditions only; the edit form has no stock count", () => {
    const v = { ...emptyProduct("out_01"), top_category_id: "pc_brakes", category_id: "pc_pads" };
    const html = render(createElement(ProductFields, { value: v, onChange: noop, showErrors: false, outlets: SHOPS, isNew: false }), PRODUCT_CACHE);
    expect(words(html)).toContain("CRAL only lists new parts in Brake pads.");
    expect(html).not.toContain("How many you have");
    const cond = /<select[^>]*>(?:(?!<\/select>).)*Select<\/option>(.*?)<\/select>/.exec(html)![1]!;
    expect(cond).toContain('value="new_genuine"');
    expect(cond).not.toMatch(/value="used/);
  });

  it("fits any car hides the car rows", () => {
    const html = render(createElement(ProductFields, { value: { ...emptyProduct(), universal_fit: true }, onChange: noop, showErrors: false, outlets: SHOPS, isNew: true }), PRODUCT_CACHE);
    expect(html).not.toContain("m-form__fit\"");
    expect(html).not.toContain("Add another car");
  });
});

describe("FormRow", () => {
  it("links label, control and message; marks required without reading the mark", () => {
    const html = renderToStaticMarkup(createElement(TextArea, { id: "t1", label: "Note", required: true, hint: "Say why." }));
    expect(html).toContain('<label class="cr-field__label" for="t1" id="t1-label">Note<span class="m-form__req" aria-hidden="true"> *</span></label>');
    expect(html).toMatch(/<textarea[^>]*id="t1"[^>]*aria-required="true"[^>]*aria-describedby="t1-msg"/);
    expect(html).toContain('<p class="cr-field__msg" id="t1-msg">Say why.</p>');
  });
  it("rowAria adds only what applies", () => {
    expect(rowAria("a", {})).toEqual({ id: "a" });
    expect(rowAria("a", { required: true, error: "Bad." })).toEqual({ id: "a", "aria-required": true, "aria-invalid": true, "aria-describedby": "a-msg" });
  });
  it("a group: span label, role=group labelled by it", () => {
    const html = renderToStaticMarkup(createElement(FormRow, { id: "g", label: "Pick", group: true, children: "x" }));
    expect(html).toContain('<span class="cr-field__label" id="g-label">Pick</span>');
    expect(html).toContain('role="group" id="g" aria-labelledby="g-label"');
  });
});
