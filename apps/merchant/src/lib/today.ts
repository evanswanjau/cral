import type { StatusTone } from "@cral/ui/v2";
import type { DashboardExpiring, DashboardNeedsAction, DashboardNextHandover } from "./dashboard-api.js";

/**
 * The merchant's Today screen (Phase 7 M1), its rules out of the page so
 * they can be tested. Every line is built from a real count or record the
 * API returned. Nothing here shows a commission percentage or a hirer's
 * deposit, and nothing here computes money: amounts are the API's.
 */

export type HandoverKind = "pickup" | "return";

/**
 * What the next-handover card's button does. A pickup with a vehicle (car,
 * truck, or car with driver) opens the booking's own code check: the hirer
 * holds the code and the merchant types it in. A driver-only job (the
 * renter's own car) just opens the job: there the driver holds the code,
 * and there is no vehicle to mark returned.
 */
export function handoverAction(h: Pick<DashboardNextHandover, "booking_id" | "kind" | "has_vehicle">): { label: string; to: string } {
  const base = `/bookings/${h.booking_id}`;
  if (!h.has_vehicle) return { label: "Open the job", to: base };
  if (h.kind === "return") return { label: "Mark returned", to: `${base}?handover=return` };
  return { label: "Enter pickup code", to: `${base}?handover=pickup` };
}

/**
 * BookingDetail opens its handover only when the status allows it: a
 * pickup on a confirmed booking, a return on an active one.
 */
export function handoverParam(search: string, status: string): HandoverKind | null {
  const want = new URLSearchParams(search).get("handover");
  if (want === "pickup" && status === "confirmed") return "pickup";
  if (want === "return" && status === "active") return "return";
  return null;
}

/** "Today" / "Tomorrow" / "Wed 9 Dec" against the API's Nairobi day, then the time. */
export function whenWords(iso: string, today: string): { day: string; time: string } {
  const tz = "Africa/Nairobi";
  const at = new Date(iso);
  const day = at.toLocaleDateString("en-CA", { timeZone: tz });
  const tomorrow = new Date(Date.parse(`${today}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const time = at.toLocaleTimeString("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false });
  return {
    day: day === today ? "Today" : day === tomorrow ? "Tomorrow" : at.toLocaleDateString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short" }),
    time,
  };
}

/** Due today or already late: the handover button is the day's primary. */
export function handoverIsToday(h: Pick<DashboardNextHandover, "at" | "late">, today: string): boolean {
  return h.late || new Date(h.at).toLocaleDateString("en-CA", { timeZone: "Africa/Nairobi" }) <= today;
}

export interface Fix {
  id: string;
  title: string;
  badge: string;
  tone: StatusTone;
  action: string;
  to: string;
  /** A short label when this fix is the page's primary button (a reviewer note is too long for one). */
  primary?: string;
}

export interface FixInput {
  needsAction: DashboardNeedsAction;
  ownerDocsOutstanding: number;
  vehicleDocsOutstanding: number;
  expiring: DashboardExpiring | null;
  /** Nairobi day, "YYYY-MM-DD". */
  today: string;
  premisesSentBack: number;
  productsSentBack: number;
  productsOutOfStock: number;
  salesSentBack: number;
  feesDue: number;
  driversNeedAction: number;
}

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const DOC_WORD: Record<DashboardExpiring["kind"], string> = {
  comprehensive_insurance: "Insurance",
  logbook: "Logbook",
  tracker_certificate: "Tracker certificate",
};

function daysBetween(from: string, to: string): number {
  return Math.max(0, Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000));
}

/** What needs fixing, most blocking first. Only non-zero facts. */
export function fixList(i: FixInput): Fix[] {
  const out: Fix[] = [];
  if (i.ownerDocsOutstanding > 0)
    out.push({ id: "owner-docs", title: `${n(i.ownerDocsOutstanding, "account document", "account documents")} missing or sent back`, badge: "Needed", tone: "rejected", action: "Upload", to: "/settings" });
  // Each sent-back listing with the reviewer's note (the API caps the list at two), then the rest as a count.
  const v = i.needsAction;
  for (const one of v.vehicles) {
    out.push({
      id: `vehicle-${one.id}`,
      title: one.reviewer_note ? `${one.registration} - ${one.reviewer_note}` : `${one.registration} needs something from you`,
      badge: "Sent back",
      tone: "rejected",
      action: "Open",
      to: `/vehicles/${one.id}`,
      primary: `Fix ${one.registration}`,
    });
  }
  const rest = v.vehicle_count - v.vehicles.length;
  if (rest > 0)
    out.push({ id: "vehicles-more", title: `${n(rest, "more listing needs", "more listings need")} something from you`, badge: "Sent back", tone: "rejected", action: "Open", to: "/vehicles?filter=needs_action" });
  if (i.vehicleDocsOutstanding > 0)
    out.push({ id: "vehicle-docs", title: `${n(i.vehicleDocsOutstanding, "vehicle document", "vehicle documents")} missing or sent back`, badge: "Needed", tone: "pending", action: "Open", to: "/vehicles" });
  if (i.expiring) {
    const days = daysBetween(i.today, i.expiring.expires_on);
    out.push({
      id: "expiring",
      title: `${DOC_WORD[i.expiring.kind]} for ${i.expiring.registration} runs out ${days === 0 ? "today" : `in ${n(days, "day", "days")}`}`,
      badge: "Expiring",
      tone: "pending",
      action: "Upload",
      to: `/vehicles/${i.expiring.vehicle_id}`,
    });
  }
  if (i.driversNeedAction > 0)
    out.push({ id: "drivers", title: `${n(i.driversNeedAction, "driver profile needs", "driver profiles need")} something from you`, badge: "Sent back", tone: "rejected", action: "Open", to: "/drivers" });
  if (i.premisesSentBack > 0)
    out.push({ id: "premises", title: `${n(i.premisesSentBack, "premises listing", "premises listings")} sent back`, badge: "Sent back", tone: "rejected", action: "Open", to: "/premises" });
  if (i.productsSentBack > 0)
    out.push({ id: "products", title: `${n(i.productsSentBack, "product", "products")} sent back`, badge: "Sent back", tone: "rejected", action: "Open", to: "/products" });
  if (i.productsOutOfStock > 0)
    out.push({ id: "stock", title: `${n(i.productsOutOfStock, "product is", "products are")} out of stock`, badge: "Out of stock", tone: "pending", action: "Restock", to: "/products" });
  if (i.salesSentBack > 0)
    out.push({ id: "sales", title: `${n(i.salesSentBack, "car for sale", "cars for sale")} sent back`, badge: "Sent back", tone: "rejected", action: "Open", to: "/sales" });
  if (i.feesDue > 0)
    out.push({ id: "fees", title: `${n(i.feesDue, "fee", "fees")} to pay`, badge: "Due", tone: "pending", action: "Pay", to: "/sales/fees" });
  return out;
}

export interface Waiting {
  id: string;
  title: string;
  to: string;
}

export interface WaitingInput {
  bookingRequests: number;
  quoteRequests: number;
  garageJobsToStart: number;
  partsOrdersToSend: number;
  viewingsWaiting: number;
}

/** Things waiting on the merchant's answer. Only non-zero. */
export function waitingList(c: WaitingInput): Waiting[] {
  const out: Waiting[] = [];
  if (c.bookingRequests > 0) out.push({ id: "requests", title: `Answer ${n(c.bookingRequests, "booking request", "booking requests")}`, to: "/bookings?filter=requests" });
  if (c.quoteRequests > 0) out.push({ id: "quotes", title: `Price ${n(c.quoteRequests, "garage request", "garage requests")}`, to: "/garage/requests" });
  if (c.garageJobsToStart > 0) out.push({ id: "jobs", title: `Start ${n(c.garageJobsToStart, "paid job", "paid jobs")}`, to: "/garage/orders" });
  if (c.partsOrdersToSend > 0) out.push({ id: "parts", title: `Send ${n(c.partsOrdersToSend, "parts order", "parts orders")}`, to: "/parts-orders" });
  if (c.viewingsWaiting > 0) out.push({ id: "viewings", title: `Answer ${n(c.viewingsWaiting, "viewing request", "viewing requests")}`, to: "/sales" });
  return out;
}

export interface PrimaryInput {
  handover: DashboardNextHandover | null;
  /** The handover is due today (Nairobi): its button is the primary. */
  handoverToday: boolean;
  waiting: Waiting[];
  fixes: Fix[];
  /** No vehicles, and not a driver-, garage- or sells-only merchant. */
  canAddVehicle: boolean;
  fleetOne: string;
}

/**
 * The one primary action. Booking requests come first (they expire), then
 * a handover due today, then anything else waiting, then the first fix.
 * "handover" means the next-handover card's own button is the primary.
 */
export function primaryAction(p: PrimaryInput): { kind: "handover" } | { kind: "link"; label: string; to: string } {
  const requests = p.waiting.find((w) => w.id === "requests");
  if (requests) return { kind: "link", label: requests.title, to: requests.to };
  if (p.handover && p.handoverToday) return { kind: "handover" };
  const first = p.waiting[0];
  if (first) return { kind: "link", label: first.title, to: first.to };
  const fix = p.fixes[0];
  if (fix) return { kind: "link", label: fix.primary ?? `${fix.action}: ${fix.title}`, to: fix.to };
  if (p.canAddVehicle) return { kind: "link", label: `Add your first ${p.fleetOne}`, to: "/vehicles/new" };
  return { kind: "link", label: "See bookings", to: "/bookings" };
}
