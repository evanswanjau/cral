import type { StatusTone } from "@cral/ui/v2";
import { reviewTone } from "../components/console/status.js";
import { ApiClientError } from "./api.js";
import type { AdminRole } from "./auth-api.js";
import type { BackendVehicleStatus, DocState, ReviewCase } from "./vehicles-api.js";

/**
 * The Ops review screens' rules (Phase 7 O2a), pure so they are tested
 * without a DOM. Shared by the vehicle case and, as each moves to v2,
 * the other review pages (O2c, O2d). No API call lives here.
 */

/**
 * The API's own words only for an explained 4xx: an `ApiClientError` under
 * 500 with a real code. A 5xx, a network failure or `unknown_error` gets
 * the screen's plain fallback, never raw server text. Same rule as the
 * merchant portal's `auth-view.ts`.
 */
export function explainedWords(err: unknown, fallback: string): string {
  return err instanceof ApiClientError && err.status < 500 && err.code !== "unknown_error" ? err.message : fallback;
}

/**
 * After any failed action the page re-reads the case and the queue, so it
 * shows the server's truth: a 409 (say `vehicle_not_in_review`, someone
 * else decided it) then shows the new status instead of stale buttons.
 */
export function failureOutcome(err: unknown, fallback: string): { words: string; reRead: true } {
  return { words: explainedWords(err, fallback), reRead: true };
}

/**
 * Every decision, checklist answer, assign and document decision on a
 * review page is off while offline and while any of the page's actions is
 * on its way. Wider than v1 (which only locked the control in flight), on
 * purpose: a second click can't race the first. The scan viewer and the
 * way back stay usable.
 */
export function actionsLocked({ online, pending }: { online: boolean; pending: boolean }): boolean {
  return !online || pending;
}

/** Shown once under the dock while offline; the decision buttons are off. */
export const OFFLINE_ACTION_WORDS = "You're offline. Decisions are off until you're back.";

/**
 * The line over cached data when it can't be trusted to be current, or
 * null when it is. Same words as the Inbox (O1).
 */
export function staleLine({ online, refreshFailed }: { online: boolean; refreshFailed: boolean }): string | null {
  if (!online) return "You're offline. This may be out of date.";
  if (refreshFailed) return "This didn't refresh.";
  return null;
}

/**
 * A confirm sheet's main button: off while sending, off offline, and off
 * with an empty note where the note is what the merchant reads.
 */
export function canConfirm({
  pending,
  online,
  note,
  noteRequired,
}: {
  pending: boolean;
  online: boolean;
  note: string;
  noteRequired: boolean;
}): boolean {
  if (pending || !online) return false;
  return noteRequired ? note.trim().length > 0 : true;
}

/**
 * A confirm sheet's close (Esc, scrim, the x) while its action is on its
 * way: ignored, so the reviewer sees how it ended. Cancel is off too.
 */
export function closeUnlessBusy(busy: boolean, onClose: () => void): () => void {
  return busy ? () => {} : onClose;
}

/**
 * Only the owner waives a sale fee. The API enforces it
 * (`sale-fees/routes.ts`, `admin_super`); this only hides the button.
 */
export function canWaive(role: AdminRole | null | undefined): boolean {
  return role === "admin_super";
}

/**
 * The fewest photos each review kind needs before it can be approved.
 * Each matches the API's own constant (pinned by the parity test):
 * vehicles `MIN_VEHICLE_PHOTOS`, outlets `MIN_OUTLET_PHOTOS`, sale
 * listings `MIN_SALE_PHOTOS`, parts `MIN_PRODUCT_PHOTOS`.
 */
export const PHOTO_MINIMUM = { vehicle: 3, outlet: 2, sale: 4, part: 1 } as const;

/** "3 uploaded, 3 needed" under the photo section. */
export function photoLine(count: number, kind: keyof typeof PHOTO_MINIMUM): string {
  return `${count} uploaded, ${PHOTO_MINIMUM[kind]} needed`;
}

/**
 * What the vehicle case's dock offers once the checklist is done, from
 * the API's own `can_approve` and `approve_blockers` (the page never
 * recounts): approve; flags to send back; a business to verify first; or
 * documents still not accepted.
 */
export type VehicleDock = "approve" | "flagged" | "merchant" | "documents";

export function vehicleDock(c: Pick<ReviewCase, "can_approve" | "approve_blockers">): VehicleDock {
  if (c.can_approve) return "approve";
  if (c.approve_blockers.flagged > 0) return "flagged";
  if (c.approve_blockers.merchant_not_approved) return "merchant";
  return "documents";
}

const STATUS_WORDS: Record<BackendVehicleStatus, string> = {
  pending: "Needs review",
  review: "With you",
  action: "Changes sent",
  live: "Live",
  rejected: "Rejected",
};

/**
 * The case's badge. "Needs review" and "With you" describe the queue, not
 * the work: once every check is answered and nothing is decided (the
 * API's `can_decide`), it says "Ready to decide".
 */
export function caseBadge(c: Pick<ReviewCase, "status" | "can_decide">): { tone: StatusTone; label: string } {
  if (c.can_decide && (c.status === "pending" || c.status === "review")) return { tone: "review", label: "Ready to decide" };
  return { tone: reviewTone(c.status), label: STATUS_WORDS[c.status] };
}

/** Whether the case is still waiting on a reviewer (the age line only means something then). */
export function caseOpen(status: BackendVehicleStatus): boolean {
  return status === "pending" || status === "review";
}

/**
 * How long the case has waited against the SLA (`sla_days`): overdue past
 * it, due today past 62.5% of it (30 h of a two-day promise), else in time.
 */
export function waitingLine(hours: number, slaDays: number): { words: string; state: "overdue" | "due" | "ok" } {
  const sla = slaDays * 24;
  const span = hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : `${hours}h`;
  if (hours > sla) return { words: `Overdue, waiting ${span}`, state: "overdue" };
  if (hours > sla * 0.625) return { words: `Waiting ${span}, due today`, state: "due" };
  return { words: `Waiting ${span}`, state: "ok" };
}

/** An account document's state in words, for the merchant panel. */
export function docStateWords(state: DocState, verifiedWithAccount = false): string {
  if (verifiedWithAccount) return "Accepted";
  switch (state) {
    case "ok":
      return "Accepted";
    case "pending":
      return "Not reviewed yet";
    case "expiring":
      return "Expiring soon";
    case "rejected":
      return "Sent back";
    case "missing":
      return "Not uploaded";
  }
}

/** The dock's progress line. */
export function progressWords(p: { checked: number; total: number; flagged: number }, canDecide: boolean): string {
  if (canDecide) return p.flagged ? `Checklist done, ${p.flagged} flagged` : "Checklist done, everything passed";
  const left = p.total - p.checked;
  return `${left} check${left === 1 ? "" : "s"} left`;
}
