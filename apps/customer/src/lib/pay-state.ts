import type { PaymentState } from "./payments-api.js";

/**
 * What the pay panel shows, from the API's own payment state (Phase 7 C3).
 * The client never infers a payment from local state a reload would lose:
 * the one local fact is when this tab sent a prompt (`sentAt`), which only
 * splits "sent" from "still waiting".
 */
export type PayView = "loading" | "unknown" | "ready" | "sent" | "waiting" | "timed-out" | "failed" | "cancelled" | "paid";

/** How long a fresh prompt reads "check your phone" before "still waiting". */
export const STILL_WAITING_MS = 20_000;

export function payView(
  p: PaymentState | undefined,
  opts: { sentAt: number | null; now: number; loadFailed?: boolean },
): PayView {
  if (!p) return opts.loadFailed ? "unknown" : "loading";
  switch (p.status) {
    case "none":
      return "ready";
    case "success":
      return "paid";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    case "expired":
      return "timed-out";
    case "pending": {
      // Past its expiry by this device's clock: still waiting. Only the
      // server's `expired` means timed out (a fast clock would otherwise
      // offer "Try again" on a live prompt); the panel re-reads at expiry.
      if (p.expires_at && opts.now >= Date.parse(p.expires_at)) return "waiting";
      // A reload mid-prompt has no send time of its own: still waiting,
      // never a fresh Pay button.
      if (opts.sentAt === null) return "waiting";
      return opts.now - opts.sentAt < STILL_WAITING_MS ? "sent" : "waiting";
    }
    default:
      return "unknown";
  }
}

/** A prompt that ended without money: "Try again" is a new attempt. */
export function isTerminalFailure(v: PayView): boolean {
  return v === "timed-out" || v === "failed" || v === "cancelled";
}

/**
 * How often to read the payment: every 3 s while a prompt is live (today's
 * rate), every 10 s for two minutes after one ended without money, so a
 * late callback still lands as paid, else not at all.
 */
export function paymentPollMs(p: PaymentState | undefined, now: number): number | false {
  if (!p) return false;
  if (p.status === "pending") return 3000;
  if ((p.status === "expired" || p.status === "failed") && p.expires_at) {
    return now - Date.parse(p.expires_at) < 2 * 60_000 ? 10_000 : false;
  }
  return false;
}
