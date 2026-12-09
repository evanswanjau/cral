import type { IconName } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import type { OnboardingDraft } from "./onboarding-draft.js";
import { FLEET_WORDS, OFFER_ORDER, type FleetKind, type Offer } from "./onboarding-offer.js";

/**
 * Pure rules for the onboarding wizard on v2 (Phase 7 M10b1): the steps,
 * the page title, the save-state words, which steps can be jumped to, the
 * offer cards, what a failed load means and the assist banner's name.
 * No call, no state: the page and the step components hold those. Your
 * details' rules (`detailsBlockers`, the owner-type flip, payout words)
 * come with its v2 screen in M10b2.
 */

/** Step 3's label follows what the merchant offers (`FLEET_WORDS`). */
export function stepsFor(fleet: FleetKind): string[] {
  return ["What you offer", "Your details", FLEET_WORDS[fleet].step, "Documents", "Review"];
}

/** The page title: "Onboarding - <step>" once the draft is there. */
export function stepTitle(draft: Pick<OnboardingDraft, "step"> | null, fleet: FleetKind): string {
  if (!draft) return "Onboarding";
  return `Onboarding - ${stepsFor(fleet)[draft.step - 1] ?? "Set up"}`;
}

/**
 * Where the last commit stands. `idle`: nothing sent since load or since
 * the last save (a fresh resume says nothing: the server already holds
 * it). `saving` while a commit is in flight, `saved` only once one
 * resolved, `failed` once one failed (until the next commit).
 */
export type SaveState = "idle" | "saving" | "saved" | "failed";

export function saveWords(state: SaveState): string | null {
  if (state === "saving") return "Saving";
  if (state === "saved") return "Saved";
  if (state === "failed") return "Not saved yet";
  return null;
}

/**
 * Typing changes only this device: "Saved" and "Saving" stop being true
 * (the commit in flight no longer holds everything), a failure stays true.
 */
export function afterTyping(state: SaveState): SaveState {
  return state === "saved" || state === "saving" ? "idle" : state;
}

/** A step can be jumped to once it has been reached (v1's `maxStepReached`), but not the one you're on. */
export function canJumpTo(n: number, draft: Pick<OnboardingDraft, "step" | "maxStepReached">): boolean {
  return n >= 1 && n <= 5 && n !== draft.step && n <= Math.max(draft.maxStepReached, draft.step);
}

export const OFFER_COPY: Record<Offer, { title: string; body: string; icon: IconName }> = {
  cars: { title: "Cars and vans", body: "Self-drive or with your driver", icon: "car" },
  trucks: { title: "Trucks", body: "By trip, day, km or tonne, or quote each job", icon: "truck" },
  machinery: { title: "Machinery", body: "Excavators, loaders, rollers and other plant", icon: "machinery" },
  drivers: { title: "Driving", body: "You, or drivers who work for you", icon: "driver" },
  garage: { title: "Garage services", body: "Servicing and repairs at your own premises", icon: "wrench" },
  parts: { title: "Spare parts", body: "List your stock; customers buy it from your shop", icon: "box" },
  selling: { title: "Cars for sale", body: "List cars you are selling", icon: "tag" },
};

export interface OfferCard {
  offer: Offer;
  title: string;
  body: string;
  icon: IconName;
  on: boolean;
  /** A vehicle of this kind is already added: stays ticked. */
  locked: boolean;
}

/** Step 1's cards, in order. An offer the launch switch has closed is hidden unless it is ticked (R2), so it can be unticked. */
export function offerCards(offers: readonly Offer[], closed: ReadonlySet<Offer>, locked: ReadonlySet<Offer>): OfferCard[] {
  return OFFER_ORDER.filter((o) => !closed.has(o) || offers.includes(o)).map((o) => ({
    offer: o,
    ...OFFER_COPY[o],
    on: offers.includes(o),
    locked: locked.has(o),
  }));
}

/**
 * What a failed `GET /merchant/onboarding` means. Under assist a 401 (the
 * hour is up; assist never refreshes, `lib/api.ts`) or a 409
 * `onboarding_submitted` (the owner sent it) ends the session: the page
 * leaves for `/assist?ended=1`. Anything else is a plain retry.
 */
export function loadFailure(err: unknown, assist: boolean): "assist-ended" | "retry" {
  if (!assist || !(err instanceof ApiClientError)) return "retry";
  if (err.status === 401) return "assist-ended";
  if (err.status === 409 && err.code === "onboarding_submitted") return "assist-ended";
  return "retry";
}

/** The owner's name for the assist banner: the person, else the company. */
export function ownerName(draft: Pick<OnboardingDraft, "firstName" | "surname" | "companyName">): string {
  return [draft.firstName, draft.surname].filter(Boolean).join(" ") || draft.companyName;
}
