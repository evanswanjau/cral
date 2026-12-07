import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { canonicalListingUrl, detailFacts, whatsappShareHref } from "../../../lib/listing-detail.js";
import { detail } from "../../../lib/__tests__/detail-fixture.js";
import { CheckedPapers, DetailFacts, ListedBy, ShareOnWhatsApp } from "../DetailBlocks.js";

/** Phase 7 C2: a block with nothing real to show renders nothing; nothing claims a check that isn't there. */

const html = (el: ReactElement) => renderToStaticMarkup(createElement(MemoryRouter, null, el));

describe("DetailFacts", () => {
  it("claims an Ops review only when told the listing had one", () => {
    expect(html(createElement(DetailFacts, { facts: detailFacts(detail()), reviewed: false }))).not.toContain("reviewed by CRAL");
    expect(html(createElement(DetailFacts, { facts: detailFacts(detail()), reviewed: true }))).toContain("Listing reviewed by CRAL");
  });
  it("renders nothing with no facts and no review", () => expect(html(createElement(DetailFacts, { facts: [], reviewed: false }))).toBe(""));
  it("a truck with no type or load shows no placeholder", () => {
    const out = html(createElement(DetailFacts, { facts: detailFacts(detail({ category: "truck" })), reviewed: true }));
    expect(out).not.toMatch(/Not given|seats|Self-drive/);
  });
});

describe("CheckedPapers", () => {
  it("renders nothing when no paper is cleared", () => expect(html(createElement(CheckedPapers, { labels: [] }))).toBe(""));
  it("names each cleared paper and links what a check covers once", () => {
    const out = html(createElement(CheckedPapers, { labels: ["Logbook"] }));
    expect(out).toContain("Logbook");
    expect(out.match(/href="\/how-we-protect-you"/g)).toHaveLength(1);
  });
});

describe("ShareOnWhatsApp", () => {
  it("shares the canonical URL in a new tab", () => {
    const url = canonicalListingUrl(detail({ category: "truck" }));
    const out = html(createElement(ShareOnWhatsApp, { title: "Isuzu FRR 2018", url }));
    expect(out).toContain(`href="${whatsappShareHref("Isuzu FRR 2018", url).replace(/&/g, "&amp;")}"`);
    expect(out).toContain('target="_blank"');
    expect(decodeURIComponent(out)).toContain("https://cral.co.ke/trucks/veh_1");
  });
});

describe("ListedBy", () => {
  it("shows the name and the year joined, and no score", () => {
    const out = html(createElement(ListedBy, { owner: { display_name: "Wanjiru", since: "2025-03-01T00:00:00.000Z" } }));
    expect(out).toContain("Wanjiru");
    expect(out).toContain("On CRAL since 2025");
    expect(out).not.toMatch(/review|★/);
  });
});
