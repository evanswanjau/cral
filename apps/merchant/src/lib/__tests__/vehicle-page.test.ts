import { netFromGross } from "@cral/types";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { DocRow, OwnerDocRow } from "../../components/vehicles/VehicleParts.js";
import type { VehicleDetail, VehicleDocInfo, VehicleStatus } from "../vehicles-api.js";
import {
  badgeCard,
  canEditDetails,
  canMessageReviewer,
  docLine,
  docStatus,
  isApproved,
  isPriceLocked,
  keepPer,
  priceRows,
  submitBlockers,
} from "../vehicle-view.js";

/**
 * Phase 7 M3b, the merchant's vehicle page on v2: the API's submit checks
 * in words, take-home from `netFromGross` (never a percentage), the badge
 * only as the API holds it, and no unbacked claim.
 */

const kes = (amount: number) => ({ amount, currency: "KES" });
const doc = (over: Partial<VehicleDocInfo> = {}): VehicleDocInfo =>
  ({ document_id: "doc_01", original_name: "a.pdf", review_state: "ok", expires_at: null, review_note: null, ...over }) as VehicleDocInfo;

const vehicle = (over: Partial<VehicleDetail> = {}): VehicleDetail =>
  ({
    id: "veh_01",
    listing_ref: "V-1001",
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
    status: "draft",
    verification_badge: "none",
    verification_badge_expires_at: null,
    doc_count: 3,
    doc_has_issue: false,
    daily_rate: kes(650_000),
    hiring_unit: "day",
    hourly_rate: null,
    trip_rate: null,
    km_rate: null,
    tonne_rate: null,
    minimum_charge: null,
    minimum_hire_days: 1,
    quote_required: false,
    chauffeured: false,
    documents: {
      logbook: doc(),
      comprehensive_insurance: doc({ expires_at: "2027-06-30T00:00:00Z" }),
      tracker_certificate: doc(),
    },
    photos: [1, 2, 3].map((i) => ({ document_id: `doc_p${i}`, original_name: `p${i}.jpg` })),
    ...over,
  }) as VehicleDetail;

const ALL: VehicleStatus[] = ["draft", "pending", "review", "action", "rejected", "live", "paused"];
const UNBACKED = /search|remind|PIN|M-Pesa request sent|booked more|in person|agent|%|deposit|[–—…]/i;

describe("submitBlockers", () => {
  it("is empty for a complete car", () => {
    expect(submitBlockers(vehicle())).toEqual([]);
  });

  it("names every missing piece, as the API checks them", () => {
    expect(
      submitBlockers(vehicle({ registration: "NEW 01", daily_rate: null, doc_count: 2, photos: [] })),
    ).toEqual(["its registration", "a daily rate", "all three documents", "at least three photos"]);
  });

  it("asks for the truck type and payload, and the machine type", () => {
    expect(submitBlockers(vehicle({ type: "truck", truck_type: "flatbed", payload_kg: null }))).toEqual(["the truck type and payload"]);
    expect(submitBlockers(vehicle({ type: "machinery", machine_type: null }))).toEqual(["the machine type"]);
    expect(submitBlockers(vehicle({ type: "machinery", machine_type: "excavator" }))).toEqual([]);
  });

  it("asks for the insurance expiry only once the three documents are in", () => {
    const noExpiry = { ...vehicle().documents, comprehensive_insurance: doc() };
    expect(submitBlockers(vehicle({ documents: noExpiry }))).toEqual(["the insurance expiry date"]);
    expect(submitBlockers(vehicle({ documents: noExpiry, doc_has_issue: true }))).toEqual(["all three documents"]);
  });
});

describe("keepPer and priceRows", () => {
  it("keeps per day and per trip from netFromGross", () => {
    expect(keepPer(vehicle())).toEqual({ label: "You keep per day", cents: netFromGross(650_000) });
    expect(keepPer(vehicle({ hiring_unit: "trip", trip_rate: kes(1_200_000) }))).toEqual({ label: "You keep per trip", cents: netFromGross(1_200_000) });
  });

  it("has no fixed take-home per km, per tonne, per hour or when quoting first", () => {
    expect(keepPer(vehicle({ hiring_unit: "km", km_rate: kes(15_000) }))).toBeNull();
    expect(keepPer(vehicle({ hiring_unit: "tonne", tonne_rate: kes(50_000) }))).toBeNull();
    expect(keepPer(vehicle({ hiring_unit: "hour", hourly_rate: kes(80_000) }))).toBeNull();
    expect(keepPer(vehicle({ quote_required: true }))).toBeNull();
  });

  it("reads a per-km listing as a guide with its minimum charge, never as a daily rate", () => {
    const rows = priceRows(vehicle({ type: "truck", hiring_unit: "km", km_rate: kes(15_000), minimum_charge: kes(500_000) }));
    const text = rows.flat().join(" | ");
    expect(text).toContain("Guide rate per km | KES 150");
    expect(text).toContain("Minimum charge | KES 5,000");
    expect(text).toContain("You quote each request");
    expect(text).not.toMatch(/Daily rate|Minimum hire|You keep/);
    expect(text).not.toMatch(UNBACKED);
  });

  it("shows minimum hire only per day", () => {
    expect(priceRows(vehicle({ minimum_hire_days: 2 })).flat()).toContain("2 days");
    expect(priceRows(vehicle({ hiring_unit: "trip", trip_rate: kes(1_200_000) })).flat().join(" ")).not.toContain("Minimum hire");
  });
});

describe("badgeCard", () => {
  it("shows the badge only as the API holds it, and offers no request", () => {
    expect(badgeCard(vehicle({ verification_badge: "none", status: "live" }))).toBeNull();
    expect(badgeCard(vehicle({ verification_badge: "active", verification_badge_expires_at: "2027-12-01T00:00:00Z" }))?.body).toContain("1 Dec 2027");
    const pending = badgeCard(vehicle({ verification_badge: "pending" }));
    expect(pending?.title).toBe("Badge requested");
    expect(pending).not.toHaveProperty("action");
  });

  it("makes no unbacked claim in any state", () => {
    for (const b of ["none", "pending", "active"] as const) {
      const card = badgeCard(vehicle({ verification_badge: b, verification_badge_expires_at: "2027-12-01T00:00:00Z", status: "live" }));
      expect(`${card?.title ?? ""} ${card?.body ?? ""}`).not.toMatch(UNBACKED);
    }
  });
});

describe("gates", () => {
  it("lets each status do only what the API allows", () => {
    const pick = (f: (s: VehicleStatus) => boolean) => ALL.filter(f);
    expect(pick(canEditDetails)).toEqual(["draft", "action", "rejected"]);
    expect(pick(isPriceLocked)).toEqual(["pending"]);
    expect(pick(canMessageReviewer)).toEqual(["action", "rejected"]);
    expect(pick(isApproved)).toEqual(["live", "paused"]);
  });
});

describe("document rows", () => {
  it("words each state", () => {
    expect(docStatus("ok")).toEqual({ tone: "verified", label: "Accepted" });
    expect(docStatus("rejected")).toEqual({ tone: "rejected", label: "Sent back" });
    expect(docStatus("missing")).toEqual({ tone: "pending", label: "Needed" });
    expect(docLine(null, "x")).toBe("Not uploaded yet");
    expect(docLine(doc({ review_state: "rejected", review_note: "Blurry" }), "x")).toBe("Sent back: Blurry");
    expect(docLine(doc({ review_state: "rejected" }), "x")).toBe("Sent back by the reviewer");
    expect(docLine(doc({ review_state: "expiring", expires_at: "2027-01-15T00:00:00Z" }), "x")).toBe("Runs out 15 Jan 2027");
    expect(docLine(doc(), "Fallback")).toBe("Fallback");
  });

  it("asks for the insurance expiry before upload, and offers Remove only on a draft", () => {
    const row = (status: VehicleStatus, info: VehicleDocInfo | null) =>
      renderToStaticMarkup(
        createElement(DocRow, { kind: "comprehensive_insurance", info, vehicleStatus: status, onUpload: () => {}, onRemove: () => {}, uploading: false, removing: false }),
      );
    const missing = row("draft", null);
    expect(missing).toContain("Pick the expiry date first, then upload.");
    expect(missing).toMatch(/<button[^>]*disabled[^>]*>.*Upload/);
    expect(row("draft", doc({ expires_at: "2027-06-30T00:00:00Z" }))).toContain("Remove");
    const live = row("live", doc({ expires_at: "2027-06-30T00:00:00Z" }));
    expect(live).not.toContain("Remove");
    expect(live).not.toContain("Replace");
    expect(live).not.toMatch(UNBACKED);
  });

  it("shows owner documents without upload buttons", () => {
    const html = renderToStaticMarkup(createElement(OwnerDocRow, { kind: "national_id", info: null }));
    expect(html).toContain("Not uploaded yet");
    expect(html).not.toContain("<button");
  });
});
