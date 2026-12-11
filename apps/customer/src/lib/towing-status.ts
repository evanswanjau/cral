import { formatKes, type StatusTone } from "@cral/ui/v2";
import type { ServiceRequest } from "./towing-api.js";

/**
 * A tow request's status in words (Phase 7 C7c), out of the component so
 * it can be tested. Towing is lead capture (`services.md`): CRAL quotes by
 * hand, a figure or "agreed on the call", and nothing is paid on the site.
 * Status is always told in words, never by colour alone.
 */

type Status = ServiceRequest["status"];

export const TOW_STATUS: Record<Status, string> = {
  requested: "Waiting on a quote",
  quoted: "Quote ready",
  accepted: "Accepted",
  declined: "Declined",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function towTone(s: Status): StatusTone {
  if (s === "quoted") return "review";
  if (s === "completed") return "verified";
  if (s === "declined" || s === "cancelled") return "rejected";
  return "pending";
}

/** The quote as CRAL sent it: a figure, or agreed on the call. Null before a quote. */
export function towQuote(r: Pick<ServiceRequest, "status" | "quoted_amount">): string | null {
  if (r.status !== "quoted" && r.status !== "accepted" && r.status !== "completed") return null;
  return r.quoted_amount ? formatKes(r.quoted_amount.amount) : "Price agreed on the call";
}

/** What happens next, one short line. */
export function towNext(r: Pick<ServiceRequest, "status">): string {
  switch (r.status) {
    case "requested":
      return "CRAL will call you with a price.";
    case "quoted":
      return "Accept it here or on the call. Nothing moves until you do.";
    case "accepted":
      return "CRAL will call you to send the tow.";
    case "completed":
      return "Done.";
    case "declined":
      return "CRAL couldn't take this one.";
    case "cancelled":
      return "This request was cancelled.";
  }
}

export const canAcceptTow = (r: Pick<ServiceRequest, "status">): boolean => r.status === "quoted";

/** The day a request was sent, from its full timestamp, Nairobi time. */
export function towDay(iso: string): string {
  return new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
}

/** Open requests first, then the rest; newest first within each. */
export function sortTows<T extends Pick<ServiceRequest, "status" | "created_at">>(rows: readonly T[]): T[] {
  const open = (s: Status) => s === "requested" || s === "quoted" || s === "accepted";
  return [...rows].sort((a, b) => Number(open(b.status)) - Number(open(a.status)) || b.created_at.localeCompare(a.created_at));
}
