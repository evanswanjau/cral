import { nairobiDeadline } from "@cral/types";
import type { BookingDetail } from "./bookings-api.js";

/**
 * What the trip page says about the dates (hire safety HS4): held, waiting
 * behind someone else, or released. Pure, so the words are tested. Every
 * line comes from the server's own fields; "Nothing was charged" is said
 * only when the server says no money is involved.
 */

export type HoldSubject = Pick<BookingDetail, "status" | "hold" | "dates_held" | "close_reason" | "money_back" | "decline_reason_code">;

export interface HoldView {
  title: string;
  body: string;
  /** Whether a new payment can be started. Always false off the pay step. */
  canPay: boolean;
}

const MONEY: Record<BookingDetail["money_back"], string> = {
  none: "Nothing was charged.",
  checking: "We're still checking a payment for it. If it went through, it comes back to you in full.",
  on_its_way: "Your money is on its way back to you.",
  sent: "Your money has been sent back to you.",
  problem: "We haven't managed to send your money back yet. Contact CRAL support.",
};

export function holdView(b: HoldSubject, now: Date): HoldView | null {
  if (b.hold) {
    const by = nairobiDeadline(b.hold.due_at);
    if (b.hold.step === "papers") {
      return {
        title: "Dates held for you",
        body: `They're held until ${by} while CRAL clears your papers. We'll tell you when you can pay.`,
        canPay: false,
      };
    }
    if (Date.parse(b.hold.due_at) <= now.getTime()) {
      return { title: "Time to pay is up", body: "These dates are being released.", canPay: false };
    }
    return { title: "Dates held for you", body: `Pay by ${by} or the dates are released.`, canPay: true };
  }
  if (b.dates_held) {
    return {
      title: "Waiting for the dates",
      body: "Someone else has these dates for now. If that falls through, your request goes on. You can withdraw it any time.",
      canPay: false,
    };
  }
  if (b.status === "expired" && b.close_reason) {
    const why =
      b.close_reason === "not_paid"
        ? "These dates were released because payment didn't arrive in time."
        : "These dates were released because your papers weren't cleared in time.";
    return { title: "Dates released", body: `${why} ${MONEY[b.money_back]}`, canPay: false };
  }
  if (b.status === "declined" && b.decline_reason_code === "dates_taken") {
    return { title: "Dates taken", body: `Another renter paid for these dates first. ${MONEY[b.money_back]}`, canPay: false };
  }
  return null;
}

/** Where to collect a paid car or machine; null before payment, for a truck and for a driver alone. */
export function pickupLine(b: Pick<BookingDetail, "vehicle" | "pickup_address">, paid: boolean): string | null {
  if (!paid || !b.vehicle || b.vehicle.category === "truck") return null;
  if (b.pickup_address) return b.pickup_address;
  return `${b.vehicle.county ? `${b.vehicle.county}. ` : ""}Contact CRAL support for the exact place.`;
}
