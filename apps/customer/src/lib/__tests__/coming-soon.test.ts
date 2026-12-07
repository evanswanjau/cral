import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { comingSoonRow } from "../coming-soon.js";
import { ComingSoonButtons } from "../../components/home/ComingSoonButtons.js";

/** Phase 7 C1: Home's Coming soon row follows the launch switch (R2). */
describe("comingSoonRow", () => {
  it("launch off: all three, as coming", () =>
    expect(comingSoonRow({ garage: false, parts: false, towing: false }).map((x) => x.key)).toEqual([
      "garage",
      "parts",
      "towing",
    ]));

  it("a launched service leaves the row", () =>
    expect(comingSoonRow({ garage: true, parts: false, towing: true }).map((x) => x.key)).toEqual(["parts"]));

  it("all launched: empty, so the row is not drawn", () =>
    expect(comingSoonRow({ garage: true, parts: true, towing: true })).toEqual([]));

  it("no item carries a link: coming soon is a sheet, never a route", () => {
    for (const item of comingSoonRow({ garage: false, parts: false, towing: false })) {
      expect(item).not.toHaveProperty("href");
      expect(JSON.stringify(item)).not.toMatch(/\/(garage|parts|towing)\b/);
    }
  });

  it("makes no trust claim", () => {
    for (const item of comingSoonRow({ garage: false, parts: false, towing: false })) {
      expect(item.line).not.toMatch(/checked|verified|vetted/i);
    }
  });
});

describe("the Coming soon row on Home", () => {
  const render = (launch: Parameters<typeof comingSoonRow>[0]) =>
    renderToStaticMarkup(createElement(ComingSoonButtons, { items: comingSoonRow(launch), onOpen: () => undefined }));

  it("launch off: three buttons, and no link to a closed service", () => {
    const html = render({ garage: false, parts: false, towing: false });
    expect(html.match(/<button/g)).toHaveLength(3);
    expect(html).not.toMatch(/href=/);
    expect(html).toContain("Garage");
  });

  it("a launched service is not in the row", () => {
    const html = render({ garage: true, parts: false, towing: false });
    expect(html).not.toContain("Garage");
    expect(html.match(/<button/g)).toHaveLength(2);
  });
});
