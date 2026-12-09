import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { FitmentInput, Movement, PartCondition, Product, ProductCounts, ProductInput, ProductStatus } from "./parts-products-api.js";

/**
 * The words, gates and form rules of a parts seller's Products (Phase 7
 * M7a), kept pure so they are tested. Every claim is backed by
 * `modules/parts-products/*`. Money is the API's integer cents, shown
 * with `formatKes` (exact cents); the commission rate never reaches this
 * app, and nothing here knows how many approvals the seller has.
 */

// ---------------------------------------------------------------------
// Status, stock, actions
// ---------------------------------------------------------------------

const STATUS: Record<ProductStatus, { tone: StatusTone; label: string }> = {
  // v2 has five tones and no neutral one (design.md status vocabulary): Draft reads pending, as on Vehicles.
  draft: { tone: "pending", label: "Draft" },
  pending: { tone: "pending", label: "With CRAL" },
  // Set when a reviewer has it: CRAL is looking at it.
  review: { tone: "review", label: "With CRAL" },
  action: { tone: "rejected", label: "Sent back" },
  rejected: { tone: "rejected", label: "Turned down" },
  live: { tone: "verified", label: "On sale" },
  // Customers can't see it, so never the verified tone.
  paused: { tone: "pending", label: "Paused" },
  removed: { tone: "rejected", label: "Taken down" },
};

/** A product's status as glyph + word. */
export function productStatus(status: ProductStatus): { tone: StatusTone; label: string } {
  return STATUS[status];
}

/** The API's `stock.state` in words: out = none available, low = at or under the seller's flag. */
export function stockWords(stock: Product["stock"]): string {
  if (stock.state === "out") return "Out of stock";
  if (stock.state === "low") return `Low: ${stock.available} left`;
  return `${stock.available} in stock`;
}

/** API `EDITABLE`: else 409 `product_locked` (with CRAL) or `product_removed`. */
const EDITABLE: ProductStatus[] = ["draft", "action", "rejected", "live", "paused"];
/** API `SUBMITTABLE`: else 409 `product_not_submittable`. */
const SUBMITTABLE: ProductStatus[] = ["draft", "action", "rejected"];

export interface ProductActions {
  /** The send button's words, or null where the API wouldn't take a send. */
  send: string | null;
  edit: boolean;
  /** Photos change on every status but taken down (409 `product_removed`); remove keeps the last-photo rule. */
  photos: boolean;
  stock: boolean;
  pause: boolean;
  /** Not while CRAL paused the seller's parts: only CRAL puts those back. */
  resume: boolean;
  /** Only a draft deletes (409 `product_not_draft`). */
  remove: boolean;
}

export function productActions(p: Pick<Product, "status" | "paused_by_cral">): ProductActions {
  const s = p.status;
  return {
    send: SUBMITTABLE.includes(s) ? (s === "draft" ? "Send" : "Send again") : null,
    edit: EDITABLE.includes(s),
    // The API refuses photo moves only on a taken-down product (409 `product_removed`).
    photos: s !== "removed",
    stock: s !== "removed",
    pause: s === "live",
    resume: s === "paused" && !p.paused_by_cral,
    remove: s === "draft",
  };
}

/**
 * What still stops a send, in the API's words, shown before the tap: a
 * photo (422 `photos_required`), the cars it fits (422 `fitment_required`)
 * and a live shop (422 `outlet_not_live`). The account checks come back
 * from the API inline.
 */
export function productSendBlockers(p: Pick<Product, "status" | "paused_by_cral" | "photos" | "universal_fit" | "fitments" | "outlet">): string[] {
  if (!productActions(p).send) return [];
  const out: string[] = [];
  if (p.photos.length === 0) out.push("Add at least one photo of the part.");
  if (!p.universal_fit && p.fitments.length === 0) out.push("Add the cars it fits, or mark it as fitting any car.");
  if (!p.outlet || p.outlet.status !== "live") out.push("The shop this ships from isn't approved yet. CRAL visits it first.");
  return out;
}

/** The send toast from the status the API returned: a new seller's goes to CRAL first. */
export function sentWords(next: Pick<Product, "status">): string {
  return next.status === "live" ? "On sale now." : "Sent. It's with CRAL, off sale until checked.";
}

/** The edit toast from the status the API returned. */
export function savedWords(before: ProductStatus, next: Pick<Product, "status">): string {
  const backToCral = (before === "live" || before === "paused") && (next.status === "pending" || next.status === "review");
  return backToCral ? "Saved. It's with CRAL, off sale until checked." : "Product saved.";
}

/** API `deletePhoto`: a draft can lose its last photo; anything else keeps one (422 `photos_required`). */
export function canRemoveProductPhoto(status: ProductStatus, count: number): boolean {
  if (status === "removed") return false;
  return status === "draft" || count > 1;
}

const nairobiTime = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const MOVE_WORDS: Record<Movement["kind"], string> = {
  adjust: "Stock changed",
  reserve: "Held for a customer paying",
  release: "Hold released",
  sale: "Sold",
  return: "Returned",
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

/** One stock history line: what, why, when (Nairobi), who, and the change. */
export function moveWords(m: Movement): { what: string; when: string; change: string; down: boolean } {
  const who = m.by === "you" ? "you" : m.by === "cral" ? "CRAL" : "the system";
  return {
    what: m.reason ? `${MOVE_WORDS[m.kind]}: ${m.reason}` : MOVE_WORDS[m.kind],
    when: `${nairobiTime(m.created_at)} - by ${who}`,
    change: m.on_hand_change !== 0 ? `${signed(m.on_hand_change)}, now ${m.on_hand_after} on hand` : `${signed(m.reserved_change)} held`,
    down: m.on_hand_change < 0,
  };
}

/** "Toyota Fielder 2007-2012 (1.5 1NZ)"; "Any car" for a universal part. */
export function fitsWords(p: Pick<Product, "universal_fit" | "fitments">): string {
  if (p.universal_fit) return "Any car";
  if (p.fitments.length === 0) return "No cars added yet";
  return p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`).join("; ");
}

/** The mast's price line: what the customer pays, and the API's per-unit take-home. */
export function priceWords(p: Pick<Product, "price" | "take_home">): string {
  return `${formatKes(p.price.amount)} each - you keep ${formatKes(p.take_home.amount)}`;
}

// ---------------------------------------------------------------------
// The list: filters and counts
// ---------------------------------------------------------------------

export type ProductFilterKey = "all" | "live" | "needs_action" | "with_cral" | "low" | "out" | "draft";

export const PRODUCT_FILTERS: { key: ProductFilterKey; label: string; status: string; stock: "any" | "low" | "out" }[] = [
  { key: "all", label: "All", status: "all", stock: "any" },
  { key: "live", label: "On sale", status: "live", stock: "any" },
  { key: "needs_action", label: "Needs action", status: "needs_action", stock: "any" },
  // The API's `with_cral` filter (pending + review), matching its count.
  { key: "with_cral", label: "With CRAL", status: "with_cral", stock: "any" },
  { key: "low", label: "Low stock", status: "all", stock: "low" },
  { key: "out", label: "Out of stock", status: "all", stock: "out" },
  { key: "draft", label: "Drafts", status: "draft", stock: "any" },
];

/** The chip's whole-set count from the API (drafts have none). */
export function filterCount(key: ProductFilterKey, c: ProductCounts | undefined): number | undefined {
  if (!c) return undefined;
  const map: Partial<Record<ProductFilterKey, number>> = {
    all: c.all,
    live: c.live,
    needs_action: c.needs_action,
    with_cral: c.with_cral,
    low: c.low_stock,
    out: c.out_of_stock,
  };
  return map[key];
}

/** The empty list's words: by whether a shop exists, any product exists, and what was asked. */
export function emptyWords(o: { hasShop: boolean; any: boolean; key: ProductFilterKey; search: string }): { title: string; body: string } {
  if (!o.hasShop) {
    return { title: "Add your shop first", body: "Products ship from your parts shop. Add it under Premises; someone from CRAL visits it before you can sell." };
  }
  if (!o.any) return { title: "No products yet", body: "Add a part with a photo, its price, how many you have and the cars it fits." };
  if (o.search.trim()) return { title: "Nothing matches", body: `No product matches "${o.search.trim()}" here.` };
  return { title: "Nothing here", body: "No product matches this filter." };
}

// ---------------------------------------------------------------------
// The form: typed text in, the API's shape out
// ---------------------------------------------------------------------

export interface FitmentDraft {
  make_id: string;
  model_id: string;
  year_from: string;
  year_to: string;
  engine: string;
}

export interface ProductFormValue {
  outlet_id: string;
  top_category_id: string;
  category_id: string;
  title: string;
  brand: string;
  description: string;
  condition: PartCondition | "";
  price: string;
  sku: string;
  oem_numbers: string;
  universal_fit: boolean;
  fitments: FitmentDraft[];
  stock_on_hand: string;
  low_stock_threshold: string;
}

export const EMPTY_FITMENT: FitmentDraft = { make_id: "", model_id: "", year_from: "", year_to: "", engine: "" };

export function emptyProduct(outletId = ""): ProductFormValue {
  return {
    outlet_id: outletId,
    top_category_id: "",
    category_id: "",
    title: "",
    brand: "",
    description: "",
    condition: "",
    price: "",
    sku: "",
    oem_numbers: "",
    universal_fit: false,
    fitments: [{ ...EMPTY_FITMENT }],
    stock_on_hand: "",
    low_stock_threshold: "2",
  };
}

export const digits = (s: string) => s.replace(/[^\d]/g, "");
/** A fitment year as typed: digits only, at most four (the form's old inline rule, M10a). */
export const yearText = (s: string) => digits(s).slice(0, 4);
const int = (s: string) => Number(digits(s));

/** API price bounds: KES 10 to KES 5M (`MoneySchema`). */
const MIN_PRICE = 10 * 100;
const MAX_PRICE = 5_000_000 * 100;

/**
 * Typed shillings to cents by splitting the text, never `Number(x) * 100`
 * (floats drift): "4,054.50" is 405450. Null when it isn't a price.
 */
export function parseShillings(text: string): number | null {
  const t = text.replace(/[,\s]/g, "");
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const whole = Number(m[1]);
  const cents = m[2] ? Number(m[2].padEnd(2, "0")) : 0;
  return whole * 100 + cents;
}

/** Cents back to the text the field shows: "4500", or "4054.50" when there are cents. */
export function shillingsText(cents: number): string {
  const whole = Math.floor(cents / 100);
  const rest = cents % 100;
  return rest === 0 ? String(whole) : `${whole}.${String(rest).padStart(2, "0")}`;
}

/** Upper case, letters and digits only, no repeats: the API's `normalisePartNumber` and dedup. */
export function partNumbers(text: string): string[] {
  const list = text
    .split(/[,\n]/)
    .map((s) => s.toUpperCase().replace(/[^A-Z0-9]/g, ""))
    .filter(Boolean);
  return [...new Set(list)];
}

export function fromProduct(p: Product, topCategoryId: string): ProductFormValue {
  return {
    outlet_id: p.outlet?.id ?? "",
    top_category_id: topCategoryId,
    category_id: p.category?.id ?? "",
    title: p.title,
    brand: p.brand ?? "",
    description: p.description,
    condition: p.condition,
    // Cents kept: a KES 4,054.50 price reads "4054.50", never rounded.
    price: shillingsText(p.price.amount),
    sku: p.sku ?? "",
    oem_numbers: p.oem_numbers.join(", "),
    universal_fit: p.universal_fit,
    fitments: p.fitments.length
      ? p.fitments.map((f) => ({
          make_id: f.make_id,
          model_id: f.model_id,
          year_from: String(f.year_from),
          year_to: String(f.year_to),
          engine: f.engine ?? "",
        }))
      : [{ ...EMPTY_FITMENT }],
    stock_on_hand: String(p.stock.on_hand),
    low_stock_threshold: String(p.stock.low_stock_threshold),
  };
}

/** A fitment row the seller has started; blank rows are ignored. */
const started = (f: FitmentDraft) => Boolean(f.make_id || f.model_id || f.year_from || f.year_to);

export function productFormErrors(v: ProductFormValue, isNew: boolean, thisYear = new Date().getUTCFullYear()): Record<string, string> {
  const e: Record<string, string> = {};
  if (!v.outlet_id) e.outlet_id = "Pick the shop it ships from.";
  if (!v.category_id) e.category_id = "Pick the category and sub-category.";
  if (v.title.trim().length < 3) e.title = "Name the part, like Front brake pads.";
  if (v.description.trim().length < 10) e.description = "Say a little more about the part.";
  if (!v.condition) e.condition = "Pick the condition.";
  const price = parseShillings(v.price);
  if (price === null) e.price = "Enter the price in shillings, like 4500 or 4054.50.";
  else if (price < MIN_PRICE) e.price = "The price is at least KES 10.";
  else if (price > MAX_PRICE) e.price = "That price looks wrong. Check the number of zeros.";
  if (isNew && !digits(v.stock_on_hand)) e.stock_on_hand = "Enter how many you have, even 0.";
  v.fitments.forEach((f, i) => {
    if (!started(f)) return;
    const from = int(f.year_from);
    const to = int(f.year_to);
    if (!f.model_id) e[`fitments.${i}`] = "Pick the make and model.";
    else if (from < 1950 || from > thisYear + 1 || to < from || to > thisYear + 1) e[`fitments.${i}`] = "Enter the years it fits, like 2007 to 2012.";
  });
  return e;
}

function fitmentList(v: ProductFormValue): FitmentInput[] {
  if (v.universal_fit) return [];
  return v.fitments.filter(started).map((f) => ({
    model_id: f.model_id,
    year_from: int(f.year_from),
    year_to: int(f.year_to),
    engine: f.engine.trim() || null,
  }));
}

/** A new product's body. Call only once `productFormErrors` is empty. */
export function toCreateInput(v: ProductFormValue): ProductInput {
  return {
    outlet_id: v.outlet_id,
    category_id: v.category_id,
    title: v.title.trim(),
    brand: v.brand.trim() || null,
    description: v.description.trim(),
    condition: v.condition as PartCondition,
    price: { amount: parseShillings(v.price) ?? 0, currency: "KES" },
    sku: v.sku.trim() || null,
    oem_numbers: partNumbers(v.oem_numbers),
    universal_fit: v.universal_fit,
    fitments: fitmentList(v),
    stock_on_hand: int(v.stock_on_hand),
    // Blank: the API's default flag (2).
    ...(digits(v.low_stock_threshold) ? { low_stock_threshold: int(v.low_stock_threshold) } : {}),
  };
}

const fitKey = (f: { model_id: string; year_from: number; year_to: number; engine: string | null }) =>
  `${f.model_id}|${f.year_from}|${f.year_to}|${(f.engine ?? "").trim()}`;
const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const orNull = (s: string | null) => (s ?? "").trim() || null;

/**
 * An edit's body: only what changed, compared after the API's own
 * normalising (part numbers, blank brand/SKU/engine, fitment order). The
 * fitment list goes up only when it differs: the API treats any fitment
 * list as a change that sends a live product of a new seller back to CRAL.
 * The price goes up only when its cents differ. Empty: nothing to send.
 */
export function productEditBody(v: ProductFormValue, p: Product): Partial<ProductInput> {
  const body: Partial<ProductInput> = {};
  if (v.outlet_id && v.outlet_id !== (p.outlet?.id ?? "")) body.outlet_id = v.outlet_id;
  if (v.category_id && v.category_id !== (p.category?.id ?? "")) body.category_id = v.category_id;
  if (v.condition && v.condition !== p.condition) body.condition = v.condition;
  if (v.title.trim() !== p.title) body.title = v.title.trim();
  if (orNull(v.brand) !== orNull(p.brand)) body.brand = orNull(v.brand);
  if (v.description.trim() !== p.description) body.description = v.description.trim();
  const price = parseShillings(v.price);
  if (price !== null && price !== p.price.amount) body.price = { amount: price, currency: "KES" };
  if (orNull(v.sku) !== orNull(p.sku)) body.sku = orNull(v.sku);
  const oem = partNumbers(v.oem_numbers);
  if (!sameList(oem, partNumbers(p.oem_numbers.join(",")))) body.oem_numbers = oem;
  if (v.universal_fit !== p.universal_fit) body.universal_fit = v.universal_fit;
  // Universal before and after: the hidden list isn't a change (a stale one would read as one).
  if (!(v.universal_fit && p.universal_fit)) {
    const fits = fitmentList(v);
    const before = p.fitments.map(fitKey).sort();
    if (!sameList(fits.map(fitKey).sort(), before)) body.fitments = fits;
  }
  const threshold = int(v.low_stock_threshold);
  if (digits(v.low_stock_threshold) && threshold !== p.stock.low_stock_threshold) body.low_stock_threshold = threshold;
  return body;
}

/** True when a save would send a live or paused product back to CRAL, if the seller is still under CRAL's checks. */
export function backToCralWarning(body: Partial<ProductInput>, status: ProductStatus): boolean {
  if (status !== "live" && status !== "paused") return false;
  return body.category_id !== undefined || body.condition !== undefined || body.universal_fit !== undefined || body.fitments !== undefined;
}

/** A stock change: a whole number and a reason (API `AdjustStockSchema`). Null until both are there. */
export function stockChange(count: string, direction: "add" | "remove", reason: string): { change: number; reason: string } | null {
  const n = int(count);
  if (!digits(count) || n <= 0 || reason.trim().length < 2) return null;
  return { change: direction === "add" ? n : -n, reason: reason.trim() };
}
