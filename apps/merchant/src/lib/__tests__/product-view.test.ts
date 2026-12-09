import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { ProductFacts, ProductMast, ProductNotes } from "../../components/products/ProductParts.js";
import { ProductPhotos } from "../../components/products/ProductPhotos.js";
import { OverviewTiles, ProductRows } from "../../components/products/ProductRows.js";
import { StockCard } from "../../components/products/StockCard.js";
import type { Movement, PartsOverview, Product, ProductStatus } from "../parts-products-api.js";
import {
  PRODUCT_FILTERS,
  backToCralWarning,
  canRemoveProductPhoto,
  emptyProduct,
  emptyWords,
  filterCount,
  fitsWords,
  fromProduct,
  moveWords,
  parseShillings,
  partNumbers,
  priceWords,
  productActions,
  productEditBody,
  productFormErrors,
  productSendBlockers,
  productStatus,
  savedWords,
  sentWords,
  shillingsText,
  stockChange,
  stockWords,
  toCreateInput,
} from "../product-view.js";

/**
 * Phase 7 M7a, a parts seller's Products on v2: an edit sends only what
 * changed (a price edit of a live product never resends the fitment list,
 * which would send it back to CRAL), prices keep their cents, the API's
 * gates in words, photo remove never offered where the API refuses, and
 * no unbacked claim.
 */

const ALL: ProductStatus[] = ["draft", "pending", "review", "action", "rejected", "live", "paused", "removed"];
const photo = (id: string) => ({ id, original_name: `${id}.jpg`, created_at: "2026-12-01T07:00:00Z" });

const product = (over: Partial<Product> = {}): Product => ({
  id: "prd_01",
  title: "Front brake discs",
  brand: "Bosch",
  description: "A pair of vented front discs, boxed.",
  condition: "new_aftermarket",
  price: { amount: 405450, currency: "KES" },
  take_home: { amount: 372014, currency: "KES" },
  sku: "BD-1",
  oem_numbers: ["4351212690"],
  universal_fit: false,
  fitments: [
    { id: "pft_1", make_id: "mk_1", make: "Toyota", model_id: "vm_1", model: "Fielder", year_from: 2007, year_to: 2012, engine: "1.5 1NZ" },
    { id: "pft_2", make_id: "mk_1", make: "Toyota", model_id: "vm_2", model: "Axio", year_from: 2006, year_to: 2012, engine: null },
  ],
  category: { id: "pct_leaf", name: "Discs", slug: "discs", parent_name: "Brakes" },
  outlet: { id: "out_01", name: "Kirinyaga Spares", county: "Nairobi", status: "live" },
  stock: { on_hand: 5, reserved: 1, available: 4, low_stock_threshold: 2, state: "ok" },
  units_sold: 3,
  status: "live",
  paused_by_cral: false,
  reviewer_note: null,
  photos: [photo("pph_1"), photo("pph_2")],
  submitted_at: "2026-12-02T07:00:00Z",
  live_at: "2026-12-02T09:00:00Z",
  created_at: "2026-12-01T07:00:00Z",
  updated_at: "2026-12-02T09:00:00Z",
  ...over,
});

const text = (html: string) =>
  html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
/** Merchant copy: no "%", no deposit, no commission, no "verified", no en/em dash or ellipsis. Words only (tags carry class names). */
const expectClean = (html: string) => {
  const words = text(html);
  expect(words).not.toMatch(/%|deposit|commission|verified/i);
  expect(words).not.toMatch(/[–—…]/);
};

const render = (el: ReactElement) =>
  renderToStaticMarkup(createElement(QueryClientProvider, { client: new QueryClient() }, createElement(MemoryRouter, null, el)));

const noop = () => {};
const mast = (p: Product, online = true) =>
  render(
    createElement(ProductMast, {
      p,
      online,
      sending: false,
      pausing: false,
      error: null,
      onSend: noop,
      onEdit: noop,
      onStock: noop,
      onPause: noop,
      onDelete: noop,
    }),
  );

describe("prices keep their cents", () => {
  it("parses typed shillings by splitting the text, never Number(x) * 100", () => {
    expect(parseShillings("4054.50")).toBe(405450);
    expect(parseShillings("4,054.5")).toBe(405450);
    expect(parseShillings("4054.05")).toBe(405405);
    expect(parseShillings("4500")).toBe(450000);
    expect(parseShillings(" 1 200 ")).toBe(120000);
    // 1.15 * 100 is 114.99999999999999 in floats; the split gives 115.
    expect(parseShillings("1.15")).toBe(115);
    expect(parseShillings("4054.505")).toBeNull();
    expect(parseShillings("KES 40")).toBeNull();
    expect(parseShillings("")).toBeNull();
  });

  it("shows a stored price with its cents, and whole shillings without", () => {
    expect(shillingsText(405450)).toBe("4054.50");
    expect(shillingsText(405405)).toBe("4054.05");
    expect(shillingsText(450000)).toBe("4500");
    expect(fromProduct(product(), "pct_top").price).toBe("4054.50");
  });

  it("round-trips: opening and saving an untouched KES 4,054.50 product sends nothing", () => {
    const p = product();
    expect(productEditBody(fromProduct(p, "pct_top"), p)).toEqual({});
  });

  it("sends the exact cents when the price changes", () => {
    const p = product();
    expect(productEditBody({ ...fromProduct(p, "pct_top"), price: "4100.75" }, p)).toEqual({ price: { amount: 410075, currency: "KES" } });
  });

  it("checks the price against the API's bounds", () => {
    const form = { ...fromProduct(product(), "pct_top") };
    expect(productFormErrors({ ...form, price: "abc" }, false).price).toBe("Enter the price in shillings, like 4500 or 4054.50.");
    expect(productFormErrors({ ...form, price: "9.99" }, false).price).toBe("The price is at least KES 10.");
    expect(productFormErrors({ ...form, price: "5000000.01" }, false).price).toBe("That price looks wrong. Check the number of zeros.");
    expect(productFormErrors({ ...form, price: "4054.50" }, false).price).toBeUndefined();
  });

  it("creates with cents too", () => {
    const v = { ...emptyProduct("out_01"), category_id: "pct_leaf", title: "Pads", description: "Front pads, set of 4", condition: "used" as const, price: "4054.50", stock_on_hand: "3", universal_fit: true };
    const body = toCreateInput(v);
    expect(body.price).toEqual({ amount: 405450, currency: "KES" });
    expect(body.fitments).toEqual([]);
    expect(body.stock_on_hand).toBe(3);
    expect(body.low_stock_threshold).toBe(2);
    // A blank flag is left out: the API defaults it.
    expect("low_stock_threshold" in toCreateInput({ ...v, low_stock_threshold: "" })).toBe(false);
  });
});

describe("productEditBody: only what changed", () => {
  it("a price edit of a live product sends no fitments (it stays on sale)", () => {
    const p = product();
    const body = productEditBody({ ...fromProduct(p, "pct_top"), price: "4200" }, p);
    expect(body).toEqual({ price: { amount: 420000, currency: "KES" } });
    expect(backToCralWarning(body, "live")).toBe(false);
  });

  it("fitment order, blank rows and blank engines are not a change", () => {
    const p = product();
    const form = fromProduct(p, "pct_top");
    const reordered = { ...form, fitments: [{ ...form.fitments[1]!, engine: "  " }, form.fitments[0]!, { make_id: "", model_id: "", year_from: "", year_to: "", engine: "" }] };
    expect(productEditBody(reordered, p)).toEqual({});
  });

  it("a new year range is a fitment change, and warns on a live product", () => {
    const p = product();
    const form = fromProduct(p, "pct_top");
    const body = productEditBody({ ...form, fitments: [{ ...form.fitments[0]!, year_to: "2014" }, form.fitments[1]!] }, p);
    expect(body.fitments).toHaveLength(2);
    expect(backToCralWarning(body, "live")).toBe(true);
    expect(backToCralWarning(body, "paused")).toBe(true);
    expect(backToCralWarning(body, "draft")).toBe(false);
  });

  it("part numbers compare as the API stores them (upper case, letters and digits, no repeats)", () => {
    const p = product();
    expect(productEditBody({ ...fromProduct(p, "pct_top"), oem_numbers: "43512-12690, 4351212690 " }, p)).toEqual({});
    expect(partNumbers("43512-12690, ab 12\n ab-12")).toEqual(["4351212690", "AB12"]);
    expect(productEditBody({ ...fromProduct(p, "pct_top"), oem_numbers: "43512-12690, 04465-12592" }, p)).toEqual({ oem_numbers: ["4351212690", "0446512592"] });
  });

  it("blank brand and SKU equal null", () => {
    const p = product({ brand: null, sku: null });
    expect(productEditBody({ ...fromProduct(p, "pct_top"), brand: "  ", sku: "" }, p)).toEqual({});
    expect(productEditBody({ ...fromProduct(p, "pct_top"), brand: "Denso" }, p)).toEqual({ brand: "Denso" });
  });

  it("an unchanged category and condition are not sent; a changed condition is, and warns", () => {
    const p = product();
    const body = productEditBody({ ...fromProduct(p, "pct_top"), condition: "used" }, p);
    expect(body).toEqual({ condition: "used" });
    expect(backToCralWarning(body, "live")).toBe(true);
  });

  it("ticking Fits any car sends universal_fit and clears the list", () => {
    const p = product();
    const body = productEditBody({ ...fromProduct(p, "pct_top"), universal_fit: true }, p);
    expect(body).toEqual({ universal_fit: true, fitments: [] });
  });

  it("universal before and after: a stale hidden list is not a change", () => {
    const p = product({ universal_fit: true, fitments: [] });
    const form = { ...fromProduct(p, "pct_top"), fitments: [{ make_id: "mk_1", model_id: "vm_1", year_from: "2007", year_to: "2012", engine: "" }] };
    expect(productEditBody(form, p)).toEqual({});
  });

  it("a universal product with no list stays unchanged", () => {
    const p = product({ universal_fit: true, fitments: [] });
    expect(productEditBody(fromProduct(p, "pct_top"), p)).toEqual({});
  });

  it("words and the flag go up on their own", () => {
    const p = product();
    expect(productEditBody({ ...fromProduct(p, "pct_top"), title: " Front discs ", low_stock_threshold: "4" }, p)).toEqual({ title: "Front discs", low_stock_threshold: 4 });
  });
});

describe("status, stock and actions", () => {
  it("names every status; only On sale has the verified tone", () => {
    expect(productStatus("live")).toEqual({ tone: "verified", label: "On sale" });
    expect(productStatus("pending").label).toBe("With CRAL");
    expect(productStatus("review").label).toBe("With CRAL");
    expect(productStatus("removed")).toEqual({ tone: "rejected", label: "Taken down" });
    for (const s of ALL.filter((x) => x !== "live")) expect(productStatus(s).tone).not.toBe("verified");
  });

  it("stock words from the API's state", () => {
    expect(stockWords({ on_hand: 2, reserved: 2, available: 0, low_stock_threshold: 2, state: "out" })).toBe("Out of stock");
    expect(stockWords({ on_hand: 3, reserved: 1, available: 2, low_stock_threshold: 2, state: "low" })).toBe("Low: 2 left");
    expect(stockWords({ on_hand: 9, reserved: 0, available: 9, low_stock_threshold: 2, state: "ok" })).toBe("9 in stock");
  });

  it("mirrors the API's moves", () => {
    expect(productActions(product({ status: "draft" }))).toMatchObject({ send: "Send", edit: true, photos: true, remove: true, pause: false });
    expect(productActions(product({ status: "action" })).send).toBe("Send again");
    expect(productActions(product({ status: "pending" }))).toMatchObject({ send: null, edit: false, photos: true, stock: true });
    expect(productActions(product({ status: "live" }))).toMatchObject({ send: null, edit: true, pause: true, resume: false, remove: false });
    expect(productActions(product({ status: "paused" })).resume).toBe(true);
    expect(productActions(product({ status: "paused", paused_by_cral: true })).resume).toBe(false);
    expect(productActions(product({ status: "removed" }))).toMatchObject({ send: null, edit: false, photos: false, stock: false, pause: false, resume: false, remove: false });
  });

  it("names the send blockers, and none once it can't be sent", () => {
    const draft = product({ status: "draft", photos: [], fitments: [], outlet: { id: "out_01", name: "S", county: "Nairobi", status: "pending" } });
    expect(productSendBlockers(draft)).toEqual([
      "Add at least one photo of the part.",
      "Add the cars it fits, or mark it as fitting any car.",
      "The shop this ships from isn't approved yet. CRAL visits it first.",
    ]);
    expect(productSendBlockers({ ...draft, universal_fit: true, photos: [photo("pph_1")], outlet: product().outlet })).toEqual([]);
    expect(productSendBlockers(product({ status: "live", photos: [] }))).toEqual([]);
  });

  it("toasts from the status the API returned", () => {
    expect(sentWords({ status: "live" })).toBe("On sale now.");
    expect(sentWords({ status: "pending" })).toBe("Sent. It's with CRAL, off sale until checked.");
    expect(savedWords("live", { status: "pending" })).toBe("Saved. It's with CRAL, off sale until checked.");
    expect(savedWords("live", { status: "live" })).toBe("Product saved.");
    expect(savedWords("draft", { status: "draft" })).toBe("Product saved.");
  });

  it("photo remove: a draft may lose its last; otherwise one stays; never on a taken-down product", () => {
    expect(canRemoveProductPhoto("draft", 1)).toBe(true);
    expect(canRemoveProductPhoto("live", 1)).toBe(false);
    expect(canRemoveProductPhoto("live", 2)).toBe(true);
    expect(canRemoveProductPhoto("removed", 3)).toBe(false);
  });

  it("a stock change needs a whole number and a reason", () => {
    expect(stockChange("5", "add", "Delivery")).toEqual({ change: 5, reason: "Delivery" });
    expect(stockChange("2", "remove", " Damaged ")).toEqual({ change: -2, reason: "Damaged" });
    expect(stockChange("0", "add", "Delivery")).toBeNull();
    expect(stockChange("3", "add", "x")).toBeNull();
    expect(stockChange("", "add", "Delivery")).toBeNull();
  });

  it("history lines say what, when (Nairobi), who and the change", () => {
    const m: Movement = { id: "psm_1", kind: "adjust", on_hand_change: -2, reserved_change: 0, on_hand_after: 3, reserved_after: 1, reason: "Damaged", by: "you", created_at: "2026-12-02T21:30:00Z" };
    expect(moveWords(m)).toEqual({ what: "Stock changed: Damaged", when: "3 Dec, 00:30 - by you", change: "-2, now 3 on hand", down: true });
    expect(moveWords({ ...m, kind: "reserve", on_hand_change: 0, reserved_change: 1, reason: null, by: "system" }).change).toBe("+1 held");
    expect(moveWords({ ...m, by: "cral" }).when).toContain("by CRAL");
  });

  it("fits and price words", () => {
    expect(fitsWords(product())).toBe("Toyota Fielder 2007-2012 (1.5 1NZ); Toyota Axio 2006-2012");
    expect(fitsWords(product({ universal_fit: true, fitments: [] }))).toBe("Any car");
    expect(priceWords(product())).toBe("KES 4,054.50 each - you keep KES 3,720.14");
  });
});

describe("the list", () => {
  it("With CRAL sends the API's with_cral filter, matching its count", () => {
    expect(PRODUCT_FILTERS.find((f) => f.key === "with_cral")).toMatchObject({ status: "with_cral", stock: "any" });
    const counts = { all: 9, live: 4, needs_action: 1, with_cral: 2, low_stock: 1, out_of_stock: 3 };
    expect(filterCount("with_cral", counts)).toBe(2);
    expect(filterCount("out", counts)).toBe(3);
    expect(filterCount("draft", counts)).toBeUndefined();
  });

  it("empty words by shop, products and search", () => {
    expect(emptyWords({ hasShop: false, any: false, key: "all", search: "" }).title).toBe("Add your shop first");
    expect(emptyWords({ hasShop: true, any: false, key: "all", search: "" }).title).toBe("No products yet");
    expect(emptyWords({ hasShop: true, any: true, key: "all", search: "pads" }).body).toBe('No product matches "pads" here.');
    expect(emptyWords({ hasShop: true, any: true, key: "low", search: "" }).title).toBe("Nothing here");
  });
});

describe("markup", () => {
  it("rows link to each product with the customer price and stock words", () => {
    const html = render(createElement(ProductRows, { rows: [product(), product({ id: "prd_02", status: "pending", stock: { on_hand: 0, reserved: 0, available: 0, low_stock_threshold: 2, state: "out" } })] }));
    expect(html).toContain('href="/products/prd_01"');
    expect(text(html)).toContain("KES 4,054.50");
    expect(text(html)).toContain("Out of stock");
    expect(text(html)).toContain("With CRAL");
    expectClean(html);
  });

  it("overview tiles: from orders done this month, never paid or earned", () => {
    const o: PartsOverview = {
      take_home_this_month: { amount: 405450, currency: "KES" },
      orders_to_send: 2,
      open_problems: 1,
      low_stock: 1,
      out_of_stock: 3,
      products_by_status: { live: 4 },
      best_sellers_30d: [{ product_id: "prd_01", title: "Front brake discs", units: 5 }],
    };
    const html = render(createElement(OverviewTiles, { o }));
    const words = text(html);
    expect(words).toContain("From orders done this month");
    expect(words).toContain("KES 4,054.50");
    expect(words).toContain("To hand over");
    expect(words).toContain("Front brake discs (5 sold)");
    expect(words).not.toMatch(/\bpaid\b|earned/i);
    expectClean(html);
  });

  it("the mast shows blockers before the tap, with Send disabled", () => {
    const html = mast(product({ status: "draft", photos: [] }));
    expect(text(html)).toContain("Add at least one photo of the part.");
    expect(html).toMatch(/<button[^>]*disabled[^>]*>.*Send</);
    expect(text(html)).toContain("Delete draft");
    expect(text(html)).toContain("KES 4,054.50 each - you keep KES 3,720.14");
    expectClean(html);
  });

  it("the mast says the first-products check only as the rule, by the send button", () => {
    const ready = text(mast(product({ status: "draft" })));
    expect(ready).toContain("CRAL checks a new seller's first 20 products before they go on sale.");
    expect(text(mast(product()))).not.toContain("first 20");
  });

  it("a taken-down product offers nothing but its record", () => {
    const html = text(mast(product({ status: "removed" })));
    for (const word of ["Send", "Edit details", "Change stock", "Pause", "Put back on sale", "Delete draft"]) expect(html).not.toContain(word);
  });

  it("no resume while CRAL paused the seller's parts, and the note says so", () => {
    const p = product({ status: "paused", paused_by_cral: true });
    expect(text(mast(p))).not.toContain("Put back on sale");
    const note = text(render(createElement(ProductNotes, { p })));
    expect(note).toContain("Only CRAL can put them back on sale.");
    expectClean(note);
  });

  it("can't send or pause offline", () => {
    expect(mast(product({ status: "draft" }), false)).toMatch(/<button[^>]*disabled[^>]*>.*Send</);
    expect(mast(product(), false)).toMatch(/<button[^>]*disabled[^>]*>.*Pause</);
  });

  it("the reviewer's note shows on sent back, turned down and taken down only", () => {
    expect(text(render(createElement(ProductNotes, { p: product({ status: "action", reviewer_note: "Retake the photo" }) })))).toContain("Retake the photo");
    expect(render(createElement(ProductNotes, { p: product({ status: "live", reviewer_note: "Old note" }) }))).toBe("");
  });

  it("facts read the part", () => {
    const html = render(createElement(ProductFacts, { p: product() }));
    expect(text(html)).toContain("Brakes - Discs");
    expect(text(html)).toContain("Toyota Fielder 2007-2012 (1.5 1NZ)");
    expectClean(html);
  });

  it("stock card: history with Show more, its own error, offline line", () => {
    const m: Movement = { id: "psm_1", kind: "sale", on_hand_change: -1, reserved_change: -1, on_hand_after: 4, reserved_after: 0, reason: null, by: "system", created_at: "2026-12-02T07:00:00Z" };
    const base = { p: product(), loading: false, failed: false, hasMore: false, loadingMore: false, moreFailed: false, online: true, onRetry: noop, onMore: noop };
    const html = render(createElement(StockCard, { ...base, moves: [m], hasMore: true }));
    expect(text(html)).toContain("Sold");
    expect(text(html)).toContain("Show more");
    expect(text(render(createElement(StockCard, { ...base, moves: undefined, failed: true })))).toContain("Couldn't load the stock history.");
    expect(text(render(createElement(StockCard, { ...base, moves: undefined, online: false })))).toContain("You're offline");
    expectClean(html);
  });

  it("hides photo remove on a live product's last photo, and says why", () => {
    const html = render(createElement(ProductPhotos, { p: product({ photos: [photo("pph_1")] }), flash: noop, onRefresh: noop }));
    expect(html).not.toContain("Remove pph_1.jpg");
    expect(text(html)).toContain("Keep at least one photo. Add the new one first, then remove this one.");
    expectClean(html);
  });

  it("offers photo remove on a draft's last photo, and nothing on a taken-down product", () => {
    expect(render(createElement(ProductPhotos, { p: product({ status: "draft", photos: [photo("pph_1")] }), flash: noop, onRefresh: noop }))).toContain('aria-label="Remove pph_1.jpg"');
    const removed = render(createElement(ProductPhotos, { p: product({ status: "removed" }), flash: noop, onRefresh: noop }));
    expect(removed).not.toContain("Remove pph_1.jpg");
    expect(removed).not.toContain("Add a photo");
  });
});
