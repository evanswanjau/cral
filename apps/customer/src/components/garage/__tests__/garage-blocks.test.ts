import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { QuoteCard } from "../QuoteCard.js";
import type { GarageQuote } from "../../../lib/garage-api.js";

/** Phase 7 C7a: a quote on v2 shows only what the API sent. */

const KES = (amount: number) => ({ amount, currency: "KES" as const });
const quote = (over: Partial<GarageQuote> = {}): GarageQuote => ({
  id: "gqt_1",
  outlet: { id: "out_1", name: "Westlands Motors", county: "Nairobi", address: "Waiyaki Way", visited_on: null },
  lines: [
    { kind: "part", description: "Brake pads", amount: KES(400000) },
    { kind: "labour", description: "Fitting", amount: KES(100000) },
  ],
  total: KES(550000),
  days_needed: 1,
  part_condition: null,
  fulfilment: null,
  note: null,
  sent_at: "2026-12-07T08:00:00Z",
  valid_until: "2026-12-09T08:00:00Z",
  expired: false,
  ...over,
});
const render = (props: Parameters<typeof QuoteCard>[0]) => renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QuoteCard, props)));

describe("QuoteCard", () => {
  it("the total is the API's, not the lines summed", () => {
    const html = render({ q: quote(), rank: 0, best: true, onAccept: () => undefined });
    expect(html).toContain("Lowest price");
    expect(html).toContain("KES 5,500");
    expect(html).toContain("Accept and pay KES 5,500");
    expect(html).not.toContain("KES 5,000");
  });

  it("says visited only when CRAL's visit is on record", () => {
    expect(render({ q: quote(), rank: 0 })).not.toMatch(/Visited/);
    const visited = quote({ outlet: { id: "out_1", name: "Westlands Motors", county: "Nairobi", address: "Waiyaki Way", visited_on: "2026-05-03" } });
    expect(render({ q: visited, rank: 0 })).toContain("Visited by CRAL on 3 May 2026");
  });

  it("an expired quote has no Accept and says the garage can send a new price", () => {
    const html = render({ q: quote({ expired: true }), rank: 0, onAccept: () => undefined });
    expect(html).not.toContain("Accept and pay");
    expect(html).toContain("The garage can send a new price");
    expect(html).not.toContain("Lowest price");
  });

  it("a part quote reads as a dealer's, with its condition and how it comes", () => {
    const html = render({ q: quote({ outlet: null, part_condition: "oem", fulfilment: "delivered", expired: true }), rank: 1 });
    expect(html).toContain("A parts dealer");
    expect(html).toContain("OEM");
    expect(html).toContain("The dealer can send a new price");
    expect(html).not.toMatch(/garage/i);
  });

  it("no commission or fee wording", () => expect(render({ q: quote(), rank: 0, onAccept: () => undefined })).not.toMatch(/commission|\bfee\b/i));
});
