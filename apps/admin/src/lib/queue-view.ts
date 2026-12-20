import { formatKes } from "@cral/ui/v2";
import type { DriverQueueFilter, DriverQueueRow, DriverStatus } from "./drivers-api.js";
import type { OutletQueueFilter, OutletQueueRow, OutletStatus } from "./outlets-api.js";
import { CONDITION_LABELS, type PartsQueueFilter, type PartsQueueRow, type ProductStatus } from "./parts-api.js";
import type { RenterFilter } from "./renters-filter.js";
import type { RenterQueueRow, RenterQueueStatus } from "./renters-api.js";
import type { SaleQueueFilter, SaleQueueRow, SaleStatus } from "./sales-api.js";
import type { BackendVehicleStatus, QueueRow, ReviewBucket } from "./vehicles-api.js";
import { waited } from "./needs-view.js";
import { caseOpen, waitingLine } from "./review-view.js";

/**
 * The Review queues' list rules (Phase 7 O2b), pure so they are tested
 * without a DOM: "Show more" on each endpoint's own cursor, the count
 * line, filter labels, empty words, status words and each row's link name.
 * One shared frame (`components/console/review/QueueList.tsx`) draws them.
 * No API call lives here; nothing is counted on the client that the API
 * didn't send.
 */

/** One page of a cursor list, as every Review queue endpoint returns it. */
export interface CursorPage<T> {
  data: T[];
  has_more: boolean;
  next_cursor: string | null;
}

/** The next page's cursor, or undefined when the API says there is none. */
export function nextCursor(last: Pick<CursorPage<unknown>, "has_more" | "next_cursor">): string | undefined {
  return last.has_more && last.next_cursor ? last.next_cursor : undefined;
}

/** Every loaded page's rows, in order. */
export function joinPages<T>(pages: ReadonlyArray<{ data: T[] }> | undefined): T[] {
  return pages ? pages.flatMap((p) => p.data) : [];
}

/**
 * "Show more": hidden when the API says there is nothing more; off while
 * offline (with one line saying so) and while any fetch of the list is on
 * its way (the next page, or a refetch of the pages already loaded).
 */
export function showMoreView({ hasMore, online, loading }: { hasMore: boolean; online: boolean; loading: boolean }): {
  show: boolean;
  disabled: boolean;
  note: string | null;
} {
  if (!hasMore) return { show: false, disabled: true, note: null };
  if (!online) return { show: true, disabled: true, note: "You're offline. Show more is off until you're back." };
  return { show: true, disabled: loading, note: null };
}

export interface Noun {
  one: string;
  many: string;
}

const word = (n: number, noun: Noun) => (n === 1 ? noun.one : noun.many);

/**
 * The line over the list. Only the API's own `total` is printed as a
 * total, and "of" only while more pages exist: with every page loaded the
 * rows on screen are the count. A list with no total (vehicles "Only
 * mine") says more are waiting instead of inventing one.
 */
export function countLine({
  shown,
  total,
  hasMore,
  noun,
  order,
  mine = false,
}: {
  shown: number;
  total: number | null;
  hasMore: boolean;
  noun: Noun;
  order: string;
  /** Vehicles "Only mine": the rows are the reader's own. */
  mine?: boolean;
}): string {
  const yours = mine ? " assigned to you" : "";
  if (!hasMore) return `${shown} ${word(shown, noun)}${yours}, ${order}`;
  if (total !== null && total > shown) return `Showing ${shown} of ${total} ${word(total, noun)}${yours}, ${order}`;
  return `Showing the first ${shown} ${word(shown, noun)}${yours}, ${order}. More to load.`;
}

/**
 * An empty list. The waiting filter is done ("Nothing waiting"); "All"
 * empty means there are none yet; any other filter has nothing in it.
 */
export function emptyView({
  filter,
  waitingFilter,
  filterLabel,
  noun,
  mine = false,
  allKey = "all",
  waitingBody,
}: {
  filter: string;
  waitingFilter: string;
  filterLabel: string;
  noun: Noun;
  mine?: boolean;
  /** The filter that means every row (Bookings: ""). */
  allKey?: string;
  /** Who the waiting rows wait on, when it isn't a reviewer (Bookings: an owner). */
  waitingBody?: string | undefined;
}): { kind: "clear" | "empty"; title: string; body: string } {
  const yours = mine ? " assigned to you" : "";
  if (filter === waitingFilter)
    return { kind: "clear", title: "Nothing waiting", body: waitingBody ?? `No ${noun.many}${yours} are waiting on a reviewer.` };
  if (filter === allKey) return { kind: "empty", title: "Nothing here", body: `No ${noun.many}${yours} yet.` };
  return { kind: "empty", title: "Nothing here", body: `No ${noun.many}${yours} under ${filterLabel}.` };
}

// ---------------------------------------------------------------------
// Filters, nouns and status words
// ---------------------------------------------------------------------

export interface FilterOption<K extends string> {
  key: K;
  label: string;
  count?: number;
}

export const DRIVER_FILTERS: FilterOption<DriverQueueFilter>[] = [
  { key: "open", label: "To review" },
  { key: "changes_sent", label: "Changes sent" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

export const OUTLET_FILTERS: FilterOption<OutletQueueFilter>[] = [
  { key: "open", label: "To review" },
  { key: "changes_sent", label: "Changes sent" },
  { key: "approved", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "all", label: "All" },
];

export const PART_FILTERS: FilterOption<PartsQueueFilter>[] = [
  { key: "open", label: "To review" },
  { key: "changes_sent", label: "Changes sent" },
  { key: "live", label: "On sale" },
  { key: "rejected", label: "Rejected" },
  { key: "removed", label: "Taken down" },
  { key: "all", label: "All" },
];

export const SALE_FILTERS: FilterOption<SaleQueueFilter>[] = [
  { key: "open", label: "To review" },
  { key: "changes_sent", label: "Changes sent" },
  { key: "live", label: "Live" },
  { key: "rejected", label: "Rejected" },
  { key: "closed", label: "Sold or withdrawn" },
  { key: "all", label: "All" },
];

/** Same keys as `RENTER_FILTERS`, so `/renters?filter=pending` (the Inbox) still opens on Pending. */
export const RENTER_FILTER_OPTIONS: FilterOption<RenterFilter>[] = [
  { key: "all", label: "All" },
  { key: "pending", label: "Pending" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
];

/**
 * The vehicle buckets' words. The `with_you` bucket is every case in
 * review, whoever has it, so it reads "With a reviewer".
 */
export const VEHICLE_BUCKET_LABEL: Record<ReviewBucket | "all", string> = {
  needs_review: "Needs review",
  with_you: "With a reviewer",
  changes_sent: "Changes sent",
  approved: "Approved",
  rejected: "Rejected",
  all: "All",
};

export const NOUNS = {
  driver: { one: "driver", many: "drivers" },
  outlet: { one: "outlet", many: "outlets" },
  part: { one: "product", many: "products" },
  sale: { one: "listing", many: "listings" },
  renter: { one: "renter", many: "renters" },
  vehicle: { one: "case", many: "cases" },
} satisfies Record<string, Noun>;

/** A status in words with its tone: glyph and word, never colour alone. Never the paid `boosted` tone. */
export type QueueTone = "pending" | "review" | "verified" | "rejected" | "neutral";

/** A tone as the Portal table's pill colour (`components/ui/badge`). */
export const TONE_PILL: Record<QueueTone, "amber" | "blue" | "green" | "red" | "grey"> = {
  pending: "amber",
  review: "blue",
  verified: "green",
  rejected: "red",
  neutral: "grey",
};

/** A tone as a 6px dot's text colour, for the phone list. */
export const TONE_DOT: Record<QueueTone, string> = {
  pending: "text-[#B45309]",
  review: "text-[#2B47D9]",
  verified: "text-[#13724A]",
  rejected: "text-[#E5383B]",
  neutral: "text-[#6B7280]",
};
export interface StatusView {
  tone: QueueTone;
  label: string;
}

type ReviewStatus = "pending" | "review" | "action" | "rejected" | "live" | "paused";

const REVIEW_STATUS: Record<ReviewStatus, StatusView> = {
  pending: { tone: "pending", label: "Needs review" },
  review: { tone: "review", label: "With a reviewer" },
  action: { tone: "pending", label: "Changes sent" },
  rejected: { tone: "rejected", label: "Rejected" },
  live: { tone: "verified", label: "Approved" },
  paused: { tone: "neutral", label: "Paused" },
};

export const DRIVER_STATUS_VIEW: Record<DriverStatus, StatusView> = REVIEW_STATUS;
export const OUTLET_STATUS_VIEW: Record<OutletStatus, StatusView> = REVIEW_STATUS;
export const PRODUCT_STATUS_VIEW: Record<ProductStatus, StatusView> = {
  ...REVIEW_STATUS,
  live: { tone: "verified", label: "On sale" },
  removed: { tone: "rejected", label: "Taken down" },
};
export const SALE_STATUS_VIEW: Record<SaleStatus, StatusView> = {
  ...REVIEW_STATUS,
  live: { tone: "verified", label: "Live" },
  sold: { tone: "neutral", label: "Sold" },
  withdrawn: { tone: "neutral", label: "Withdrawn" },
  held: { tone: "pending", label: "On hold" },
};
export const RENTER_STATUS_VIEW: Record<RenterQueueStatus, StatusView> = {
  pending: { tone: "pending", label: "Pending" },
  verified: { tone: "verified", label: "Verified" },
  rejected: { tone: "rejected", label: "Rejected" },
};

const VEHICLE_STATUS: Record<BackendVehicleStatus, StatusView> = {
  pending: { tone: "pending", label: "Needs review" },
  review: { tone: "review", label: "With a reviewer" },
  action: { tone: "pending", label: "Changes sent" },
  live: { tone: "verified", label: "Approved" },
  rejected: { tone: "rejected", label: "Rejected" },
};

/** "With you" only when the API says the case is assigned to the reader. */
export function vehicleStatusView(status: BackendVehicleStatus, assignedToMe: boolean): StatusView {
  if (status === "review" && assignedToMe) return { tone: "review", label: "With you" };
  return VEHICLE_STATUS[status];
}

// ---------------------------------------------------------------------
// Rows
// ---------------------------------------------------------------------

export interface QueueFlag {
  words: string;
  tone: "pending" | "rejected";
}

/** One row of a Review list: one link, named in full for a screen reader. */
export interface QueueItem {
  id: string;
  to: string;
  /** The link's whole name. */
  name: string;
  title: string;
  /** A vehicle's registration, shown before the title. */
  reg?: string;
  sub: string;
  side?: string;
  sideNote?: string;
  flags: QueueFlag[];
  meta?: string;
  status: StatusView;
}

const join = (parts: Array<string | null | undefined | false>) => parts.filter((p): p is string => Boolean(p)).join(", ");

/** "Sent 2 days ago", or null with no time. */
export function sentWords(iso: string | null, now: Date = new Date()): string | null {
  return iso ? `Sent ${waited(iso, now)} ago` : null;
}

const accountFlag = (approved: boolean): QueueFlag[] => (approved ? [] : [{ words: "Account not approved", tone: "pending" }]);

const reportFlag = (n: number): QueueFlag[] =>
  n > 0 ? [{ words: `${n} open ${n === 1 ? "report" : "reports"}`, tone: "rejected" }] : [];

/** Full link name from the item's words: title, then the rest, then the status. */
function linkName(item: Omit<QueueItem, "name">, lead: string): string {
  return join([lead, item.sub, item.side, item.sideNote, ...item.flags.map((f) => f.words), item.meta, item.status.label]);
}

/** A row with its link named in full. */
export function finishItem(item: Omit<QueueItem, "name">, lead = item.title): QueueItem {
  return { ...item, name: linkName(item, lead) };
}

export function driverItem(r: DriverQueueRow, now: Date = new Date()): QueueItem {
  return finishItem({
    id: r.id,
    to: `/drivers/${r.id}`,
    title: r.full_name,
    sub: join([r.county, sentWords(r.submitted_at, now)]),
    side: `Merchant ${r.merchant_name}`,
    flags: [...(r.licence_expired ? [{ words: "Licence expired", tone: "rejected" as const }] : []), ...accountFlag(r.merchant_approved)],
    meta: `${r.docs_accepted} of 3 documents accepted`,
    status: DRIVER_STATUS_VIEW[r.status],
  });
}

export function outletItem(r: OutletQueueRow, now: Date = new Date()): QueueItem {
  return finishItem({
    id: r.id,
    to: `/outlets/${r.id}`,
    title: r.name,
    sub: join([r.kind === "parts" ? "Parts shop" : "Garage", r.county, sentWords(r.submitted_at, now), r.assignee_name && `with ${r.assignee_name}`]),
    side: `Merchant ${r.merchant_name}`,
    flags: accountFlag(r.merchant_approved),
    meta: r.visited ? "Visit recorded" : "Not visited yet",
    status: OUTLET_STATUS_VIEW[r.status],
  });
}

export function partItem(r: PartsQueueRow, now: Date = new Date()): QueueItem {
  return finishItem({
    id: r.id,
    to: `/parts/${r.id}`,
    title: r.title,
    sub: join([r.category, CONDITION_LABELS[r.condition] ?? r.condition, sentWords(r.submitted_at, now), r.assignee_name && `with ${r.assignee_name}`]),
    side: `Seller ${r.merchant_name}`,
    sideNote: `${r.merchant_approved_products} approved so far`,
    flags: reportFlag(r.open_reports),
    meta: formatKes(r.price.amount),
    status: PRODUCT_STATUS_VIEW[r.status],
  });
}

export function saleItem(r: SaleQueueRow, now: Date = new Date()): QueueItem {
  return finishItem({
    id: r.id,
    to: `/sales/${r.id}`,
    title: r.title,
    sub: join([r.ref, r.registration, r.county, sentWords(r.submitted_at, now), r.assignee_name && `with ${r.assignee_name}`]),
    side: `Merchant ${r.merchant_name}`,
    flags: [...accountFlag(r.merchant_approved), ...reportFlag(r.open_reports)],
    meta: formatKes(r.asking_price.amount),
    status: SALE_STATUS_VIEW[r.status],
  });
}

export function renterItem(r: RenterQueueRow, now: Date = new Date()): QueueItem {
  return finishItem({
    id: r.user_id,
    to: `/renters/${r.user_id}`,
    title: r.name,
    sub: r.email,
    flags: [],
    meta: `Uploaded ${waited(r.uploaded_at, now)} ago`,
    status: RENTER_STATUS_VIEW[r.status],
  });
}

/**
 * A vehicle case. The waiting words (against `sla_days`) only while it
 * waits on a reviewer; the reviewer's initials as the API sends them.
 */
export function vehicleItem(r: QueueRow, slaDays: number): QueueItem {
  const waiting = caseOpen(r.status) ? waitingLine(r.waiting_hours, slaDays) : null;
  const flags: QueueFlag[] = [];
  if (waiting?.state === "overdue") flags.push({ words: "Overdue", tone: "rejected" });
  if (r.docs_has_issue) flags.push({ words: "A document needs attention", tone: "rejected" });
  return finishItem(
    {
      id: r.id,
      to: `/vehicles/${r.id}`,
      title: r.title,
      reg: r.registration,
      sub: join([r.type, r.year, r.county, waiting?.words, r.assignee_initials && `reviewer ${r.assignee_initials}`]),
      side: `Merchant ${r.merchant_name}`,
      flags,
      meta: `${r.docs_accepted} of ${r.docs_total} documents accepted`,
      status: vehicleStatusView(r.status, r.assigned_to_me),
    },
    `${r.registration} ${r.title}`,
  );
}

/** The vehicle buckets that hold cases still waiting on a reviewer. */
export const OPEN_BUCKETS: ReadonlyArray<ReviewBucket | "all"> = ["needs_review", "with_you", "all"];

/** `?bucket=` read safely: anything that isn't a bucket opens on Needs review. */
export function bucketFrom(value: string | null): ReviewBucket | "all" {
  return value !== null && (Object.keys(VEHICLE_BUCKET_LABEL) as string[]).includes(value) ? (value as ReviewBucket | "all") : "needs_review";
}

/**
 * "Review next": the longest-waiting case on screen that still waits on a
 * reviewer (oldest `submitted_at` among open rows). None in a bucket of
 * decided cases, or when no open row is shown.
 */
export function reviewNext(rows: QueueRow[], bucket: ReviewBucket | "all"): QueueRow | null {
  if (!OPEN_BUCKETS.includes(bucket)) return null;
  let best: QueueRow | null = null;
  for (const r of rows) {
    if (!caseOpen(r.status)) continue;
    if (!best || r.submitted_at < best.submitted_at) best = r;
  }
  return best;
}

/**
 * The overdue banner, from the rows on screen only, and only cases still
 * waiting on a reviewer (a decided case keeps the API's `overdue` flag):
 * with more pages it says "of the N shown" and opens the oldest shown,
 * never a count the page doesn't have.
 */
export function overdueView(
  rows: QueueRow[],
  { hasMore, slaDays }: { hasMore: boolean; slaDays: number },
): { words: string; open: { id: string; label: string } } | null {
  const overdue = rows.filter((r) => r.overdue && caseOpen(r.status));
  if (overdue.length === 0) return null;
  const oldest = overdue.reduce((a, b) => (b.waiting_hours > a.waiting_hours ? b : a));
  const n = overdue.length;
  const promise = `the ${slaDays}-day promise`;
  const words = hasMore
    ? `${n} of the ${rows.length} cases shown ${n === 1 ? "is" : "are"} past ${promise}.`
    : `${n} ${n === 1 ? "case is" : "cases are"} past ${promise}.`;
  return { words, open: { id: oldest.id, label: hasMore ? "Open the oldest shown" : "Open the oldest" } };
}
