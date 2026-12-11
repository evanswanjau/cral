import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { DriverDocRow } from "../../components/drivers/DriverDocRow.js";
import { DriverRows } from "../../components/drivers/DriverRows.js";
import type { Driver, DriverDocSlot } from "../drivers-api.js";
import type { VehicleStatus } from "../vehicles-api.js";
import { canEditIdentity, canUploadDriverDoc, driverDocLine, driverEditBody, driverRateWords, driverStatus, driverSubmitBlockers, licenceWords } from "../driver-view.js";

/**
 * Phase 7 M4, the merchant's Drivers on v2: the API's submit checks in
 * words, account documents never uploaded here, rates in shillings, and
 * no unbacked claim.
 */

const kes = (amount: number) => ({ amount, currency: "KES" });
const slot = (over: Partial<DriverDocSlot> = {}): DriverDocSlot => ({
  document_id: "doc_01",
  original_name: "licence.pdf",
  review_state: "ok",
  review_note: null,
  expires_at: null,
  from_account: false,
  ...over,
});

const driver = (over: Partial<Driver> = {}): Driver =>
  ({
    id: "drv_01",
    full_name: "Wanjiku Kamau",
    phone: "+254712345678",
    national_id: "12345678",
    kra_pin: "A123456789B",
    licence_number: "DL123",
    licence_expiry: "2028-03-03",
    licence_expired: false,
    county: "Nairobi",
    is_account_holder: false,
    rates: { day: kes(300_000), hour: null, trip: null },
    status: "draft",
    reviewer_note: null,
    photo_id: null,
    documents: { driving_licence: slot(), national_id: slot(), kra_pin: slot() },
    doc_count: 3,
    submitted_at: null,
    created_at: "2026-12-01T07:00:00Z",
    ...over,
  }) as Driver;

const ALL: VehicleStatus[] = ["draft", "pending", "review", "action", "rejected", "live", "paused"];
const UNBACKED = /two working days|pick drivers|verified|%|deposit|[–—…]/i;

describe("driverRateWords and licenceWords", () => {
  it("lists only the rates that are set, in shillings", () => {
    expect(driverRateWords(driver({ rates: { day: kes(300_000), hour: kes(50_000), trip: null } }))).toBe("KES 3,000 / day, KES 500 / hour");
    expect(driverRateWords(driver({ rates: { day: null, hour: null, trip: null } }))).toBe("No rate yet");
  });

  it("reads the licence date, or expired from the API's flag", () => {
    expect(licenceWords(driver())).toBe("Licence to 3 Mar 2028");
    expect(licenceWords(driver({ licence_expired: true }))).toBe("Licence expired");
  });
});

describe("driverSubmitBlockers", () => {
  it("is empty for a complete draft", () => {
    expect(driverSubmitBlockers(driver())).toEqual([]);
  });

  it("names the API's checks, each document by name", () => {
    expect(
      driverSubmitBlockers(
        driver({ rates: { day: null, hour: null, trip: null }, licence_expired: true, documents: { driving_licence: null, national_id: slot(), kra_pin: null } }),
      ),
    ).toEqual(["a rate per day, hour or trip", "a licence that is in date", "the driving licence", "the KRA PIN certificate"]);
    expect(driverSubmitBlockers(driver({ rates: { day: null, hour: null, trip: kes(100_000) } }))).toEqual([]);
  });

  it("counts a sent-back document as missing, a pending or expiring one as attached", () => {
    expect(driverSubmitBlockers(driver({ documents: { driving_licence: slot({ review_state: "rejected" }), national_id: slot(), kra_pin: slot() } }))).toEqual(["the driving licence"]);
    expect(driverSubmitBlockers(driver({ documents: { driving_licence: slot({ review_state: "pending" }), national_id: slot({ review_state: "expiring" }), kra_pin: slot() } }))).toEqual([]);
  });

  it("points the account holder to Settings for their ID and KRA PIN", () => {
    expect(driverSubmitBlockers(driver({ is_account_holder: true, documents: { driving_licence: slot(), national_id: null, kra_pin: slot() } }))).toEqual([
      "your national ID under Settings - My profile",
    ]);
  });

  it("has nothing to say once the driver is no longer a draft (the API sends only drafts)", () => {
    expect(driverSubmitBlockers(driver({ status: "action", rates: { day: null, hour: null, trip: null } }))).toEqual([]);
  });
});

describe("documents", () => {
  it("never offers an upload for the account holder's ID or KRA PIN", () => {
    const me = driver({ is_account_holder: true, status: "draft" });
    expect(canUploadDriverDoc("national_id", null, me)).toBe(false);
    expect(canUploadDriverDoc("kra_pin", slot(), me)).toBe(false);
    expect(canUploadDriverDoc("driving_licence", null, me)).toBe(true);
    expect(driverDocLine("national_id", slot({ from_account: true }), true)).toBe("From your account documents");
    expect(driverDocLine("kra_pin", null, true)).toBe("Add it under Settings - My profile");
  });

  it("offers an upload on a live driver only for a document that needs one", () => {
    const live = driver({ status: "live" });
    expect(canUploadDriverDoc("driving_licence", slot(), live)).toBe(false);
    expect(canUploadDriverDoc("driving_licence", slot({ review_state: "expiring" }), live)).toBe(true);
    expect(canUploadDriverDoc("driving_licence", slot({ review_state: "rejected" }), live)).toBe(true);
    expect(canUploadDriverDoc("driving_licence", null, live)).toBe(true);
  });

  it("words a sent-back document with the reviewer's note, before where it comes from", () => {
    expect(driverDocLine("driving_licence", slot({ review_state: "rejected", review_note: "Blurry" }), false)).toBe("Sent back: Blurry");
    expect(driverDocLine("national_id", slot({ review_state: "rejected", from_account: true }), true)).toBe("Sent back by the reviewer");
    expect(driverDocLine("driving_licence", null, false)).toBe("Not uploaded yet");
    expect(driverDocLine("driving_licence", slot({ expires_at: "2028-03-03T00:00:00Z" }), false)).toBe("Valid to 3 Mar 2028");
    expect(driverDocLine("driving_licence", slot({ review_state: "expiring", expires_at: "2027-01-15T00:00:00Z" }), false)).toBe("Runs out 15 Jan 2027");
  });

  it("asks for the licence's expiry before its upload", () => {
    const html = renderToStaticMarkup(
      createElement(DriverDocRow, { kind: "driving_licence", driver: driver({ documents: { driving_licence: null, national_id: slot(), kra_pin: slot() }, licence_expiry: "2020-01-01" }), uploading: false, onUpload: () => {} }),
    );
    expect(html).toContain("Expiry date on this licence");
    expect(html).toContain("Pick the expiry date first, then upload.");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Upload/);
  });

  it("renders an account document without a button", () => {
    const html = renderToStaticMarkup(
      createElement(DriverDocRow, { kind: "national_id", driver: driver({ is_account_holder: true }), uploading: false, onUpload: () => {} }),
    );
    expect(html).toContain("From your account documents");
    expect(html).not.toContain("<button");
  });
});

describe("gates", () => {
  it("edits identity only on draft, sent back or turned down, as the API", () => {
    expect(ALL.filter(canEditIdentity)).toEqual(["draft", "action", "rejected"]);
  });

  it("sends only county and rates once a reviewer has the identity details", () => {
    const form = { full_name: "A", phone: "0712345678", national_id: "1", kra_pin: "P", licence_number: "L", licence_expiry: "2028-01-01", county: "Nairobi", daily_rate: "3000", hourly_rate: "", trip_rate: "" };
    expect(driverEditBody(form, "draft")).toEqual(form);
    for (const st of ["pending", "review", "live", "paused"] as const) {
      expect(driverEditBody(form, st)).toEqual({ county: "Nairobi", daily_rate: "3000", hourly_rate: "", trip_rate: "" });
    }
  });

  it("never shows a live driver with an expired licence in the verified tone", () => {
    expect(driverStatus(driver({ status: "live", licence_expired: true }))).toEqual({ tone: "rejected", label: "Not bookable - licence expired" });
    expect(driverStatus(driver({ status: "live" }))).toEqual({ tone: "verified", label: "Live" });
  });
});

describe("DriverRows", () => {
  it("links each driver with shilling rates and no unbacked claim", () => {
    const html = renderToStaticMarkup(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(MemoryRouter, null, createElement(DriverRows, { rows: [driver({ is_account_holder: true, status: "live" })] })),
      ),
    );
    expect(html).toContain('href="/drivers/drv_01"');
    expect(html).toContain("Wanjiku Kamau - you");
    expect(html).toContain("KES 3,000 / day");
    // The words only: the status badge's class names carry its tone.
    expect(html.replace(/<[^>]+>/g, " ")).not.toMatch(UNBACKED);
  });
});
