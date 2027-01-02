import type { StatusTone } from "@cral/ui/v2";
import type { BookingDetail, BookingStatus, HandoverStatus } from "./bookings-api.js";

/**
 * The words of the trip pages (Phase 7 C6), kept pure so they are tested:
 * a booking's status as glyph + word, a handover's state, and what
 * withdrawing or cancelling does to the money.
 *
 * A handover line never carries the code: the API sends only its state and
 * where it went (masked). Nothing here is a trust claim.
 */

const STATUS: Record<BookingStatus, { tone: StatusTone; label: string }> = {
  requested: { tone: "pending", label: "Waiting on the owner" },
  quote_requested: { tone: "pending", label: "Waiting for a price" },
  quoted: { tone: "review", label: "Price in" },
  confirmed: { tone: "verified", label: "Confirmed" },
  active: { tone: "verified", label: "On hire" },
  completed: { tone: "verified", label: "Completed" },
  declined: { tone: "rejected", label: "Declined" },
  expired: { tone: "rejected", label: "Expired" },
  cancelled: { tone: "rejected", label: "Cancelled" },
};

export function tripStatus(status: BookingStatus): { tone: StatusTone; label: string } {
  return STATUS[status];
}

const HANDOVER: Record<HandoverStatus["state"], string> = {
  otp_sent: "Sent to your email.",
  otp_verified: "Code confirmed.",
  condition_logged: "Condition logged.",
  confirmed: "Confirmed.",
  completed: "Done.",
  expired: "Expired. Ask the owner for a new one.",
  failed: "Too many wrong tries. Ask the owner for a new one.",
};

/** Where a pickup or return code stands. Never the code itself. */
export function handoverLine(h: Pick<HandoverStatus, "state" | "code_holder" | "masked_destination">): string {
  if (h.code_holder === "driver") {
    // DR4: the driver reads it out; the hirer types it in on this page.
    if (h.state === "otp_sent") return "Your driver has it. Enter it above when you meet.";
    if (h.state === "failed") return "Too many wrong tries. Ask the owner to start it again.";
    return HANDOVER[h.state];
  }
  if (h.state === "otp_sent" && h.masked_destination) return `Sent to ${h.masked_destination}. Read it to the owner.`;
  return HANDOVER[h.state];
}

export interface CancelCopy {
  /** The button that opens the confirm. */
  action: string;
  title: string;
  body: string;
  confirm: string;
}

/**
 * What withdrawing or cancelling says, or null when it can't be done. An
 * open request or an unpaid booking has had nothing charged; a paid one
 * goes back in full to the number that paid (`total` is the booking's own
 * `total_due`, formatted). `paid` undefined: the payment state hasn't
 * loaded, so nothing is claimed either way.
 */
export function cancelCopy(status: BookingStatus, paid: boolean | undefined, total: string): CancelCopy | null {
  if (status === "quoted") {
    return { action: "No thanks", title: "Turn down this price?", body: "Nothing has been charged.", confirm: "Yes, turn it down" };
  }
  if (status === "requested" || status === "quote_requested") {
    return { action: "Withdraw request", title: "Withdraw this request?", body: "Nothing has been charged.", confirm: "Yes, withdraw it" };
  }
  if (status === "confirmed") {
    return {
      action: "Cancel booking",
      title: "Cancel this booking?",
      body:
        paid === undefined
          ? "If you've paid, it goes back to the number you paid with."
          : paid
            ? `${total} goes back to the number you paid with.`
            : "Nothing has been charged.",
      confirm: "Yes, cancel it",
    };
  }
  return null;
}

export interface TripStage {
  /** "wait" on the owner, "quote" (T3), "pay" (C3's panel), "papers" (H5: pay waits on CRAL), or nothing to do now. */
  now: "wait" | "quote" | "pay" | "papers" | null;
  /** While the owner decides, which papers are still being read (shown under the wait or quote card). */
  papersWhileOpen: boolean;
  /** DR4: the hirer types in the driver's code. */
  driverCode: boolean;
}

/**
 * Which cards the trip page shows, from server state only. The owner
 * answers first, then the hirer pays; no Pay until CRAL clears the papers
 * this hire needs (the API refuses `papers_not_cleared`), but a paid
 * booking always shows its receipt. `requested` and paid is an old flow's
 * booking: its receipt.
 */
export function tripStage(
  b: Pick<BookingDetail, "status" | "documents" | "handovers">,
  paid: boolean,
): TripStage {
  const open = b.status === "requested" || b.status === "quote_requested" || b.status === "quoted";
  let now: TripStage["now"] = null;
  if (b.status === "requested") now = paid ? "pay" : "wait";
  else if (b.status === "quote_requested" || b.status === "quoted") now = "quote";
  else if (b.status === "confirmed" || b.status === "active") now = paid || b.documents.cleared ? "pay" : "papers";
  const pickup = b.handovers.find((h) => h.kind === "pickup");
  const driverCode =
    b.status === "confirmed" && !!pickup && pickup.code_holder === "driver" && (pickup.state === "otp_sent" || pickup.state === "failed");
  return { now, papersWhileOpen: open && !b.documents.cleared, driverCode };
}

/**
 * How often the trip page asks again: while someone else has to answer
 * (8 s), while CRAL reads the papers of an accepted booking (30 s), and
 * while a paid driver-only job waits for the driver's code to be texted
 * (10 s). Once the time to pay is up it asks until the dates are released
 * (15 s), and a released booking asks while its money is still moving
 * (30 s). Otherwise not at all.
 */
export function tripPollMs(
  b: (Pick<BookingDetail, "status" | "documents" | "vehicle" | "driver" | "handovers"> & Partial<Pick<BookingDetail, "hold" | "money_back">>) | undefined,
  now: number = Date.now(),
): number | false {
  if (!b) return false;
  if (b.hold && Date.parse(b.hold.due_at) <= now) return 15000;
  if (b.money_back === "checking" || b.money_back === "on_its_way") return 30000;
  if (b.status === "requested" || b.status === "quote_requested" || b.status === "quoted") return 8000;
  if (b.status === "confirmed" && !b.documents.cleared) return 30000;
  if (b.status === "confirmed" && !b.vehicle && b.driver && !b.handovers.some((h) => h.code_holder === "driver")) return 10000;
  return false;
}
