import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { VehicleRows } from "../../components/vehicles/VehicleRows.js";
import type { VehicleSummary } from "../vehicles-api.js";
import { docsWords, plateWords, rateWords, vehicleMeta, vehicleStatus } from "../vehicle-view.js";

/**
 * Phase 7 M3a, the merchant's Vehicles on v2: "Verified" only from the
 * API's badge, rates in shillings (never a percentage), machines and
 * trucks read right, and every listing needs three documents.
 */

const kes = (amount: number) => ({ amount, currency: "KES" });

const car = (over: Partial<VehicleSummary> = {}): VehicleSummary => ({
  id: "veh_01",
  listing_ref: null,
  registration: "KDA 123A",
  make: "Toyota",
  model: "Axio",
  type: "sedan",
  year: "2016",
  seats: 5,
  truck_type: null,
  payload_kg: null,
  machine_type: null,
  registration_kind: "plate",
  county: "Nairobi",
  pickup_address: "Westlands",
  status: "live",
  verification_badge: "none",
  doc_count: 3,
  doc_has_issue: false,
  daily_rate: kes(650_000),
  hiring_unit: "day",
  hourly_rate: null,
  trip_rate: null,
  km_rate: null,
  tonne_rate: null,
  minimum_charge: null,
  quote_required: false,
  submitted_at: "2026-12-01T07:00:00Z",
  created_at: "2026-12-01T07:00:00Z",
  ...over,
});

describe("vehicleStatus", () => {
  it("maps every status onto the five tones, never review or verified for draft or paused", () => {
    expect(vehicleStatus("draft")).toEqual({ tone: "pending", label: "Draft" });
    expect(vehicleStatus("pending")).toEqual({ tone: "pending", label: "Waiting for review" });
    expect(vehicleStatus("review")).toEqual({ tone: "review", label: "In review" });
    expect(vehicleStatus("action")).toEqual({ tone: "rejected", label: "Sent back" });
    expect(vehicleStatus("rejected")).toEqual({ tone: "rejected", label: "Turned down" });
    expect(vehicleStatus("live")).toEqual({ tone: "verified", label: "Live" });
    expect(vehicleStatus("paused")).toEqual({ tone: "pending", label: "Paused" });
  });
});

describe("words", () => {
  it("rates are shillings per unit, guides say so, quote-first says so", () => {
    expect(rateWords(car())).toBe("KES 6,500 / day");
    expect(rateWords(car({ daily_rate: null }))).toBe("No rate yet");
    expect(rateWords(car({ daily_rate: null, quote_required: true }))).toBe("Quote first");
    expect(rateWords(car({ hiring_unit: "km", km_rate: kes(15_000), quote_required: true }))).toBe("KES 150 / km guide - quote first");
  });
  it("documents are of three, with a generic flag", () => {
    expect(docsWords(car())).toBe("3 of 3 documents");
    expect(docsWords(car({ doc_count: 2, doc_has_issue: true }))).toBe("2 of 3 documents - needs attention");
  });
  it("a machine reads its serial and type; a truck its payload, not seats", () => {
    const machine = car({ registration: "CAT320-0091", registration_kind: "serial", machine_type: "excavator", type: "machinery", seats: 1 });
    expect(plateWords(machine)).toBe("Serial CAT320-0091");
    expect(vehicleMeta(machine)).toBe("Excavator - 2016 - Nairobi");
    expect(vehicleMeta(car({ machine_type: "backhoe_loader", type: "machinery" }))).toContain("Backhoe loader");
    expect(vehicleMeta(car({ type: "truck", truck_type: "flatbed", payload_kg: 7000, seats: 2 }))).not.toContain("seats");
    expect(vehicleMeta(car({ type: "truck", truck_type: "flatbed", payload_kg: 7000 }))).toContain("7 t");
    expect(vehicleMeta(car())).toContain("5 seats");
  });
});

const render = (rows: VehicleSummary[]) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(VehicleRows, { rows })));

describe("VehicleRows markup", () => {
  it("links each row; no %, no deposit, no dashes", () => {
    const html = render([car(), car({ id: "veh_02", status: "action", doc_count: 2, doc_has_issue: true })]);
    expect(html).toContain('href="/vehicles/veh_01"');
    expect(html).toContain("Sent back");
    const text = html.replace(/<[^>]+>/g, " ");
    expect(text).not.toContain("%");
    expect(text.toLowerCase()).not.toContain("deposit");
    for (const ch of ["\u2013", "\u2014", "\u2026", "\u2212"]) expect(text).not.toContain(ch);
  });
  it("shows Verified only when the API's badge is active", () => {
    expect(render([car({ verification_badge: "none" })])).not.toContain("Verified");
    expect(render([car({ verification_badge: "pending" })])).not.toContain("Verified");
    expect(render([car({ verification_badge: "active" })])).toContain("Verified");
  });
});
