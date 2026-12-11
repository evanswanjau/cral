import type { StatusTone } from "@cral/ui/v2";
import type { BackendVehicleStatus, ReviewBucket } from "../../lib/vehicles-api.js";

/**
 * Words and tones the review pages share. The v1 colour maps went with the
 * merchant file (Phase 7 O5b).
 */

/**
 * The v2 badge tone for a listing's review status (Phase 7 O2a). "Changes
 * sent" waits on the merchant, so it reads pending.
 */
export function reviewTone(status: BackendVehicleStatus): StatusTone {
  switch (status) {
    case "pending":
    case "action":
      return "pending";
    case "review":
      return "review";
    case "live":
      return "verified";
    case "rejected":
      return "rejected";
  }
}

/** A company has a "business"; an individual renting out their own car has an "account". */
export function entityWord(ownerType: string): "business" | "account" {
  return ownerType === "company" ? "business" : "account";
}

export const BUCKET_ORDER: (ReviewBucket | "all")[] = [
  "needs_review",
  "with_you",
  "changes_sent",
  "approved",
  "rejected",
  "all",
];

/** Canned reviewer-note templates — design `REASONS`. The reviewer edits the text before sending. */
export const REASON_TEMPLATES: { changes: [string, string][]; reject: [string, string][] } = {
  changes: [
    [
      "Scan is unreadable",
      "One or more corners of the scan are cut off, so we cannot read the details. Photograph the whole page flat, in daylight, with all four corners in frame.",
    ],
    [
      "Photos do not meet the minimum",
      "We need at least three photos: a three-quarter front, the interior, and the rear. Please add the missing ones and resubmit.",
    ],
    [
      "Expired document",
      "The document you uploaded has expired. Upload the current one and the listing carries on from where it stopped.",
    ],
  ],
  reject: [
    [
      "Logbook is in a third party’s name",
      "The name on the logbook does not match your account or your company registration. We can only list vehicles you own or are contracted to manage. Upload a logbook in your name, or a signed management agreement plus the owner’s ID.",
    ],
    ["Vehicle is outside what we list", "This vehicle type is not one we can list on Cruz Ride Auto at the moment."],
    [
      "Documents appear altered",
      "The document shows signs of alteration. We have paused this submission and will call you on the number on your account.",
    ],
    [
      "Duplicate of a live listing",
      "This registration is already live under another merchant account. Only one listing per vehicle is allowed.",
    ],
  ],
};

/** A missing amount reads "-"; a zero amount is a real KES 0 (Phase 7 O2a: was a dash too). */
export function money(amount: number | null | undefined): string {
  if (amount == null) return "-";
  return `KES ${(amount / 100).toLocaleString("en-KE")}`;
}
