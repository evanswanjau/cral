import { formatKes, type Photo } from "@cral/ui/v2";
import { photoSrc } from "./catalog-api.js";
import { COUNTIES } from "./kenya.js";
import { CART_MAX_QTY, CONDITION_LABEL, type PartCondition, type Product, type ProductSummary, type Rating, type StoreSearch, type StoreSort } from "./parts-store-api.js";

/**
 * The parts shop's words and rules (Phase 7 C7b2), out of the pages so
 * they can be tested. Every line comes from a real field: stock from the
 * live count, fit from the seller's own fitment, the visit date only from
 * `visited_on`, a rating only with its real count.
 */

export const SHOP_PAGE = 24;
export const SORTS: Array<{ value: StoreSort; label: string }> = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
];
export const PRICE_CEILINGS: Array<{ value: string; label: string }> = [
  { value: "100000", label: "Up to KES 1,000" },
  { value: "500000", label: "Up to KES 5,000" },
  { value: "1500000", label: "Up to KES 15,000" },
  { value: "5000000", label: "Up to KES 50,000" },
];

export type StockTone = "verified" | "pending" | "rejected";

/** The product page's stock line: always one, from the live count. */
export function stockLine(available: number): { text: string; tone: StockTone } {
  if (available <= 0) return { text: "Out of stock", tone: "rejected" };
  if (available <= 3) return { text: `Only ${available} left`, tone: "pending" };
  return { text: "In stock", tone: "verified" };
}

/** A card says stock only when it is low or gone; plenty says nothing. */
export function cardStock(available: number): string | undefined {
  return available <= 3 ? stockLine(available).text : undefined;
}

/** What a part fits on a card, as the seller says; null when unstated. */
export function fitsWords(p: Pick<ProductSummary, "universal_fit" | "fits_summary">): string | null {
  if (p.universal_fit) return "Fits any car";
  return p.fits_summary ? `Fits ${p.fits_summary}` : null;
}

/** Every fitment on the product page, or "Not stated". */
export function fitmentWords(p: Pick<Product, "universal_fit" | "fitments">): string {
  if (p.universal_fit) return "Any car";
  if (p.fitments.length === 0) return "Not stated";
  return p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`).join("; ");
}

/** A shop's delivery fee in words: null means it doesn't deliver there. */
export function deliveryWords(fee: { amount: number } | null, where: string): string {
  if (fee === null) return `No delivery ${where}`;
  if (fee.amount === 0) return `Free delivery ${where}`;
  return `${formatKes(fee.amount)} delivery ${where}`;
}

/** CRAL's recorded visit, only when there is one. */
export function visitedLine(visitedOn: string | null): string | null {
  if (!visitedOn) return null;
  const day = new Date(`${visitedOn}T00:00:00Z`).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
  return `Premises visited by CRAL on ${day}`;
}

/** "4.5 (3 reviews)", only from a real rating. */
export function ratingWords(r: Rating | null | undefined): string | null {
  if (!r || r.count <= 0) return null;
  return `${r.average.toFixed(1)} (${r.count} ${r.count === 1 ? "review" : "reviews"})`;
}

/** How many more of a part the cart can take (the same cap as `addToCart`). */
export function qtyRoom(p: Pick<Product, "max_per_order">, inCart: number): number {
  return Math.max(0, Math.min(p.max_per_order, CART_MAX_QTY) - inCart);
}

export interface ProductCardProps {
  title: string;
  place: string;
  facts: string[];
  priceCents: number;
  priceNote: string | undefined;
  photos: Photo[];
  sample: boolean;
}

/** A part as a v2 `ListingCard`: one photo, the seller's claims as facts. */
export function productCardProps(p: ProductSummary): ProductCardProps {
  const rating = ratingWords(p.rating);
  return {
    title: p.title,
    place: p.shop ? `${p.shop.name}, ${p.shop.county}` : "",
    facts: [p.brand, CONDITION_LABEL[p.condition], fitsWords(p), rating ? `Rated ${rating}` : null].filter((f): f is string => !!f),
    priceCents: p.price.amount,
    priceNote: cardStock(p.available),
    photos: p.primary_photo_url ? [{ src: photoSrc(p.primary_photo_url), alt: p.title }] : [],
    sample: p.sample,
  };
}

/** The search the address asks for; anything not on the lists is dropped. */
export function shopSearch(params: URLSearchParams, slug: string | undefined): StoreSearch {
  const s: StoreSearch = { sort: SORTS.find((o) => o.value === params.get("sort"))?.value ?? "newest", limit: SHOP_PAGE };
  const get = (k: string) => params.get(k) ?? "";
  const category = slug ?? get("category");
  if (get("q").trim()) s.q = get("q").trim();
  if (category) s.category = category;
  if (get("model_id")) s.model_id = get("model_id");
  else if (get("make_id")) s.make_id = get("make_id");
  // A year narrows a make or model; on its own it has no tag, so it is dropped.
  const year = Number(get("year"));
  if ((s.model_id || s.make_id) && Number.isInteger(year) && year > 1900) s.year = year;
  if (Object.hasOwn(CONDITION_LABEL, get("condition"))) s.condition = get("condition") as PartCondition;
  if ((COUNTIES as readonly string[]).includes(get("county"))) s.county = get("county");
  if (PRICE_CEILINGS.some((p) => p.value === get("max_price"))) s.max_price = Number(get("max_price"));
  if (get("stock") === "all") s.in_stock = false;
  return s;
}
