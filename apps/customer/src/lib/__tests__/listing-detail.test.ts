import { describe, expect, it } from "vitest";
import { ApiClientError } from "../api.js";
import type { CatalogVehicleDetail } from "../catalog-api.js";
import { detail } from "./detail-fixture.js";
import {
  canonicalListingUrl,
  clearedPapers,
  detailFacts,
  detailState,
  detailView,
  listingTitle,
  reviewedByCral,
  whatsappShareHref,
} from "../listing-detail.js";

/**
 * Phase 7 C2 review focus: a missing fact is hidden, never a placeholder;
 * the share link is the canonical URL; a sample claims no check.
 */

const texts = (v: CatalogVehicleDetail) => detailFacts(v).map((f) => f.text);

describe("detailFacts", () => {
  it("a self-drive car: gearbox, seats, fuel, who drives", () =>
    expect(texts(detail())).toEqual(["Automatic", "5 seats", "Petrol", "Self-drive"]));

  it("a truck with no type or load set shows neither, and no placeholder", () => {
    const t = texts(detail({ category: "truck", truck_type: null, payload_kg: null }));
    expect(t.join("|")).not.toMatch(/Not given|seats|Self-drive|Carries/);
    expect(t).toEqual(["Automatic", "Petrol"]);
  });

  it("a chauffeured tipper reads its type, load and driver", () =>
    expect(texts(detail({ category: "truck", truck_type: "tipper", payload_kg: 14000, chauffeured: true }))).toEqual([
      "Tipper",
      "Carries 14 t",
      "Automatic",
      "Petrol",
      "With driver",
    ]));

  it("a machine never shows a gearbox, seats or Self-drive", () => {
    const t = texts(detail({ category: "machinery", machine_type: "excavator", chauffeured: true, fuel: "diesel" }));
    expect(t).toEqual(["Excavator", "Diesel", "With operator"]);
    expect(texts(detail({ category: "machinery", machine_type: null })).join("|")).not.toMatch(/Self-drive|seats|Automatic/);
  });
});

describe("clearedPapers and reviewedByCral", () => {
  it("lists only the papers a reviewer cleared", () => expect(clearedPapers(detail())).toEqual(["Logbook", "Tracker certificate"]));
  it("nothing cleared is an empty list, not a pending row", () =>
    expect(clearedPapers(detail({ documents_cleared: [{ kind: "logbook", label: "Logbook", cleared: false }] }))).toEqual([]));
  it("a sample claims no check at all", () => {
    expect(clearedPapers(detail({ sample: true }))).toEqual([]);
    expect(reviewedByCral(detail({ sample: true }))).toBe(false);
    expect(reviewedByCral(detail())).toBe(true);
  });
});

describe("the share link", () => {
  it("is the canonical URL of the listing's own kind", () => {
    expect(canonicalListingUrl({ id: "veh_1", category: "truck" })).toBe("https://cral.co.ke/trucks/veh_1");
    expect(canonicalListingUrl({ id: "veh_1", category: "suv" })).toBe("https://cral.co.ke/cars/veh_1");
    expect(canonicalListingUrl({ id: "veh_1", category: "machinery" })).toBe("https://cral.co.ke/machinery/veh_1");
  });

  it("shares title and canonical URL on WhatsApp, with no search or dates", () => {
    const href = whatsappShareHref("Toyota Axio 2016", canonicalListingUrl(detail()));
    expect(href.startsWith("https://wa.me/?text=")).toBe(true);
    const text = decodeURIComponent(href.slice("https://wa.me/?text=".length));
    expect(text).toBe("Toyota Axio 2016 on CRAL - https://cral.co.ke/cars/veh_1");
    expect(text).not.toMatch(/[?&](from|to|county|from_county)=/);
  });

  it("titles a machine without its year, like its card", () => {
    expect(listingTitle(detail({ category: "machinery", make: "CAT", model: "320" }))).toBe("CAT 320");
    expect(listingTitle(detail())).toBe("Toyota Axio 2016");
  });
});

describe("detailState", () => {
  const base = { hasData: false, isPending: true, fetchStatus: "fetching" as const, error: null, online: true };
  it("loading while the first fetch runs", () => expect(detailState(base)).toBe("loading"));
  it("offline when the first fetch is paused", () => expect(detailState({ ...base, fetchStatus: "paused" })).toBe("offline"));
  it("a 404 is not-found", () =>
    expect(detailState({ ...base, isPending: false, fetchStatus: "idle", error: new ApiClientError(404, "not_found", "x") })).toBe(
      "not-found",
    ));
  it("any other failure is a retryable error", () =>
    expect(detailState({ ...base, isPending: false, fetchStatus: "idle", error: new ApiClientError(500, "internal", "x") })).toBe(
      "error",
    ));
  it("a network failure while offline is the connection, not the listing", () =>
    expect(detailState({ ...base, isPending: false, fetchStatus: "idle", error: new TypeError("Failed to fetch"), online: false })).toBe(
      "offline",
    ));
  it("a 404 the server sent stays not-found if the network drops after", () =>
    expect(
      detailState({ ...base, isPending: false, fetchStatus: "idle", error: new ApiClientError(404, "not_found", "x"), online: false }),
    ).toBe("not-found"));
  it("a query that never ran (no id) is not-found", () => expect(detailState({ ...base, fetchStatus: "idle" })).toBe("not-found"));
  it("a gearbox is shown only for a known value; seats only when set", () => {
    expect(detailFacts(detail({ transmission: "" })).map((f) => f.key)).not.toContain("gearbox");
    expect(detailFacts(detail({ seats: 0 })).map((f) => f.key)).not.toContain("seats");
    expect(detailFacts(detail({ transmission: "manual" }))[0]!.text).toBe("Manual");
  });
  it("a listing on screen stays up when a refetch fails", () =>
    expect(detailState({ ...base, hasData: true, isPending: false, error: new Error("x") })).toBe("ready"));
});

describe("detailView", () => {
  it("a sample is never shared, has no phone bar and no booking panel", () =>
    expect(detailView(detail({ sample: true }))).toMatchObject({ panel: "sample", share: false, phoneBar: false }));
  it("a truck asks its route first", () =>
    expect(detailView(detail({ category: "truck" }))).toMatchObject({ panel: "truck", share: true, phoneBarLabel: "Add your route" }));
  it("a car or a machine picks dates", () => {
    expect(detailView(detail()).panel).toBe("dates");
    expect(detailView(detail({ category: "machinery" })).phoneBarLabel).toBe("Pick dates");
  });
});
