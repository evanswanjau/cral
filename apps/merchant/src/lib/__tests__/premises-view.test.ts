import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { OutletPhotos } from "../../components/premises/OutletPhotos.js";
import { PremisesFacts, PremisesMast, PremisesNote, PremisesServices } from "../../components/premises/PremisesParts.js";
import { PremisesRows } from "../../components/premises/PremisesRows.js";
import type { Outlet, OutletInput, OutletPage } from "../outlets-api.js";
import type { VehicleStatus } from "../vehicles-api.js";
import {
  KEEP_PHOTOS_WORDS,
  canRemovePhoto,
  detailsLocked,
  lockWords,
  outletEditBody,
  outletStatus,
  pageCounts,
  pauseWords,
  premisesActions,
  premisesLede,
  premisesSendBlockers,
  sentWords,
  servicesWords,
  visitWords,
} from "../premises-view.js";

/**
 * Phase 7 M6a, the merchant's Premises on v2: the API's gates in words,
 * photo remove never offered where the API refuses, the locked edit sends
 * only phone, hours and services, a visit only from CRAL's record, and no
 * unbacked claim.
 */

const ALL: VehicleStatus[] = ["draft", "pending", "review", "action", "rejected", "live", "paused"];
const photo = (id: string) => ({ id, original_name: `${id}.jpg`, created_at: "2026-12-01T07:00:00Z" });

const outlet = (over: Partial<Outlet> = {}): Outlet => ({
  id: "out_01",
  kind: "garage",
  name: "Mwangi Motors",
  address: "Enterprise Road, next to the Total station",
  county: "Nairobi",
  phone: "0712345678",
  opening_hours: "Mon to Sat, 8am to 6pm",
  service_types: ["service", "tyres"],
  status: "draft",
  reviewer_note: null,
  visited: false,
  visited_on: null,
  photos: [photo("olp_1"), photo("olp_2")],
  delivery_fees: null,
  submitted_at: null,
  created_at: "2026-12-01T07:00:00Z",
  ...over,
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ");
/** Merchant copy: no "%", no deposit, no commission, no "verified", no en/em dash or ellipsis. Words only: badge classes carry tone names. */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission|verified/i);
  expect(words).not.toMatch(/[\u2013\u2014\u2026]/);
};

const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));

describe("outletStatus", () => {
  it("says a visit comes next on a pending premises with none on record", () => {
    expect(outletStatus(outlet({ status: "pending" }))).toEqual({ tone: "pending", label: "Waiting for a visit" });
  });

  it("says With CRAL when a visit already stands (sent again with no detail change)", () => {
    expect(outletStatus(outlet({ status: "pending", visited: true, visited_on: "2026-12-02" }))).toEqual({ tone: "pending", label: "With CRAL" });
  });

  it("keeps the Vehicles words otherwise; only live is the verified tone", () => {
    expect(outletStatus(outlet({ status: "review" })).label).toBe("In review");
    expect(outletStatus(outlet({ status: "action" })).label).toBe("Sent back");
    expect(outletStatus(outlet({ status: "paused" })).tone).toBe("pending");
    expect(ALL.filter((s) => outletStatus(outlet({ status: s })).tone === "verified")).toEqual(["live"]);
  });
});

describe("words", () => {
  it("reads a parts shop as spare parts, and a garage's services or none", () => {
    expect(servicesWords(outlet({ kind: "parts", service_types: [] }))).toBe("Spare parts");
    expect(servicesWords(outlet())).toBe("Servicing, Tyres and alignment");
    expect(servicesWords(outlet({ service_types: [] }))).toBe("No services ticked");
  });

  it("names a visit only when CRAL recorded one with its date", () => {
    expect(visitWords(outlet({ visited: true, visited_on: "2026-12-02" }))).toBe("Visited by CRAL on 2 Dec 2026");
    expect(visitWords(outlet({ visited: true, visited_on: null }))).toBe("Not visited yet");
    expect(visitWords(outlet({ visited: false, visited_on: "2026-12-02" }))).toBe("Not visited yet");
  });

  it("uses the API's notify words on send while no visit is on record", () => {
    expect(sentWords({ visited: false })).toContain("Someone from CRAL will visit before these premises can take requests.");
    expect(sentWords({ visited: true })).not.toContain("will visit");
  });

  it("words pausing by kind: a parts shop's products leave the shop too", () => {
    expect(pauseWords("garage")).toBe("No new requests, and you can't quote until you take requests again.");
    expect(pauseWords("parts")).toContain("your products are off the shop");
  });

  it("words the list by the kinds held, neutral when there are none", () => {
    expect(premisesLede([])).toMatch(/^Your garage or parts shop\./);
    expect(premisesLede(["parts", "parts"])).toMatch(/^Where you sell spare parts\./);
    expect(premisesLede(["garage"])).toMatch(/^Where you fix cars\./);
    expect(premisesLede(["garage", "parts"])).toMatch(/^Your garages and parts shops\./);
    expect(premisesLede(["parts"])).not.toMatch(/fix cars|garage/);
  });

  it("says why the edit is locked, with the 409's advice", () => {
    expect(lockWords("draft")).toBeNull();
    expect(lockWords("pending")).toMatch(/^CRAL has these premises, .*Message support if they're wrong\.$/);
    expect(lockWords("live")).toMatch(/^CRAL approved these premises/);
  });
});

describe("premisesActions", () => {
  it("sends on draft, sent back and turned down, as the API", () => {
    expect(ALL.filter((s) => premisesActions({ status: s, kind: "garage" }).send)).toEqual(["draft", "action", "rejected"]);
    expect(premisesActions({ status: "draft", kind: "garage" }).send).toBe("Send for a visit");
    expect(premisesActions({ status: "action", kind: "garage" }).send).toBe("Send again");
  });

  it("pauses live, resumes paused, and never offers remove on either (409 outlet_live)", () => {
    expect(premisesActions({ status: "live", kind: "garage" }).pause).toBe("Pause requests");
    expect(premisesActions({ status: "paused", kind: "garage" }).pause).toBe("Take requests again");
    expect(ALL.filter((s) => premisesActions({ status: s, kind: "garage" }).remove)).toEqual(["draft", "pending", "review", "action", "rejected"]);
  });

  it("edits only hours, phone and services once locked; a parts shop has no services", () => {
    expect(ALL.filter(detailsLocked)).toEqual(["pending", "review", "live", "paused"]);
    expect(premisesActions({ status: "live", kind: "garage" }).edit).toBe("Edit hours and services");
    expect(premisesActions({ status: "live", kind: "parts" }).edit).toBe("Edit hours and phone");
    expect(premisesActions({ status: "draft", kind: "parts" }).edit).toBe("Edit details");
  });
});

describe("premisesSendBlockers", () => {
  it("is empty for a complete draft and once not sendable", () => {
    expect(premisesSendBlockers(outlet())).toEqual([]);
    expect(premisesSendBlockers(outlet({ status: "live", photos: [] }))).toEqual([]);
  });

  it("names the API's checks: a garage's service and the photos", () => {
    expect(premisesSendBlockers(outlet({ service_types: [], photos: [] }))).toEqual(["a service you do here", "2 photos"]);
    expect(premisesSendBlockers(outlet({ photos: [photo("olp_1")] }))).toEqual(["1 more photo"]);
    expect(premisesSendBlockers(outlet({ kind: "parts", service_types: [], status: "rejected" }))).toEqual([]);
  });
});

describe("canRemovePhoto", () => {
  it("never offers remove where the API answers 422 photos_required", () => {
    for (const s of ["pending", "review", "live", "paused"] as const) {
      expect(canRemovePhoto(s, 2)).toBe(false);
      expect(canRemovePhoto(s, 3)).toBe(true);
    }
    for (const s of ["draft", "action", "rejected"] as const) expect(canRemovePhoto(s, 1)).toBe(true);
  });
});

describe("outletEditBody", () => {
  const form: OutletInput = {
    kind: "garage",
    name: "Mwangi Motors",
    address: "Enterprise Road",
    county: "Nairobi",
    phone: "0712345678",
    opening_hours: "Mon to Sat",
    service_types: ["service"],
  };

  it("sends the whole form while editable, as before", () => {
    for (const s of ["draft", "action", "rejected"] as const) {
      expect(Object.keys(outletEditBody(form, s)).sort()).toEqual(["address", "county", "kind", "name", "opening_hours", "phone", "service_types"]);
    }
  });

  it("sends exactly phone, hours and services once locked", () => {
    for (const s of ["pending", "review", "live", "paused"] as const) {
      expect(outletEditBody(form, s)).toEqual({ phone: "0712345678", opening_hours: "Mon to Sat", service_types: ["service"] });
    }
  });
});

describe("the list's cache", () => {
  it("is reached by the mutations' ['outlets'] prefix invalidation", async () => {
    const qc = new QueryClient();
    const page: OutletPage = { data: [outlet()], next_cursor: null, has_more: false, counts: { all: 3, needs_action: 1, live: 1 } };
    qc.setQueryData(["outlets", "pages"], { pages: [page], pageParams: [undefined] });
    qc.setQueryData(["outlets"], { data: [], counts: page.counts });
    await qc.invalidateQueries({ queryKey: ["outlets"] });
    expect(qc.getQueryState(["outlets", "pages"])?.isInvalidated).toBe(true);
    expect(qc.getQueryState(["outlets"])?.isInvalidated).toBe(true);
  });

  it("reads the counts from the first page (the whole set)", () => {
    const first: OutletPage = { data: [], next_cursor: "c", has_more: true, counts: { all: 60, needs_action: 2, live: 40 } };
    const second: OutletPage = { ...first, next_cursor: null, has_more: false, counts: { all: 0, needs_action: 0, live: 0 } };
    expect(pageCounts([first, second])).toEqual({ all: 60, needs_action: 2, live: 40 });
    expect(pageCounts(undefined)).toBeUndefined();
  });
});

describe("markup", () => {
  it("links each row with no visit claim and no unbacked word", () => {
    const html = render(createElement(PremisesRows, { rows: [outlet(), outlet({ id: "out_02", kind: "parts", service_types: [], status: "live", visited: true, visited_on: "2026-12-02" })] }));
    expect(html).toContain('href="/premises/out_01"');
    expect(html).toContain("Not visited yet");
    expect(html).toContain("Visited by CRAL on 2 Dec 2026");
    expect(html).toContain("Spare parts");
    expectClean(html);
  });

  it("shows the send blockers before the tap, with the send disabled", () => {
    const html = render(createElement(PremisesMast, { o: outlet({ photos: [] }), online: true, sending: false, pausing: false, onSend: () => {}, onPause: () => {}, onEdit: () => {}, onRemove: () => {} }));
    expect(html).toContain("To send, add 2 photos.");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Send for a visit/);
    expect(html).toContain("Remove premises");
    expectClean(html);
  });

  it("has no remove on a live mast, and says what pausing does on a paused one", () => {
    const live = render(createElement(PremisesMast, { o: outlet({ status: "live" }), online: true, sending: false, pausing: false, onSend: () => {}, onPause: () => {}, onEdit: () => {}, onRemove: () => {} }));
    expect(live).not.toContain("Remove premises");
    expect(live).toContain("Pause requests");
    const paused = render(createElement(PremisesMast, { o: outlet({ kind: "parts", service_types: [], status: "paused" }), online: true, sending: false, pausing: false, onSend: () => {}, onPause: () => {}, onEdit: () => {}, onRemove: () => {} }));
    expect(paused).toContain("your products are off the shop");
    expectClean(live + paused);
  });

  it("can't send or pause offline", () => {
    const draft = render(createElement(PremisesMast, { o: outlet(), online: false, sending: false, pausing: false, onSend: () => {}, onPause: () => {}, onEdit: () => {}, onRemove: () => {} }));
    expect(draft).toMatch(/<button[^>]*disabled[^>]*>.*Send for a visit/);
    const live = render(createElement(PremisesMast, { o: outlet({ status: "live" }), online: false, sending: false, pausing: false, onSend: () => {}, onPause: () => {}, onEdit: () => {}, onRemove: () => {} }));
    expect(live).toMatch(/<button[^>]*disabled[^>]*>.*Pause requests/);
  });

  it("reads a parts shop as a parts shop: no services card", () => {
    const html = render(createElement(PremisesServices, { o: outlet({ kind: "parts", service_types: [], status: "live" }) }));
    expect(html).toContain("Spare parts shop");
    expect(html).not.toContain("Services");
    expectClean(html);
  });

  it("shows the visit only from the record in the facts, and the note only while it asks for something", () => {
    expect(render(createElement(PremisesFacts, { o: outlet() }))).toContain("Not visited yet");
    const note = render(createElement(PremisesNote, { o: outlet({ status: "action", reviewer_note: "Retake the front" }) }));
    expect(note).toContain("Retake the front");
    expect(note).not.toContain('role="alert"');
    expect(render(createElement(PremisesNote, { o: outlet({ status: "live", reviewer_note: "Old note" }) }))).toBe("");
  });

  it("hides photo remove at pending with 2 photos, and says why", () => {
    const html = render(createElement(OutletPhotos, { o: outlet({ status: "pending" }), flash: () => {}, onRefresh: () => {} }));
    expect(html).not.toContain("Remove olp_1.jpg");
    expect(html).toContain(KEEP_PHOTOS_WORDS);
    expectClean(html);
  });

  it("asks for the new photo before the old one goes", () => {
    expect(KEEP_PHOTOS_WORDS).toBe("Keep at least 2 photos. Add the new one first, then remove the old one.");
  });

  it("offers photo remove on a draft", () => {
    const html = render(createElement(OutletPhotos, { o: outlet({ photos: [photo("olp_1")] }), flash: () => {}, onRefresh: () => {} }));
    expect(html).toContain('aria-label="Remove olp_1.jpg"');
    expect(html).not.toContain(KEEP_PHOTOS_WORDS);
    expectClean(html);
  });
});
