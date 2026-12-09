import { formatKes, type IconName } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import type { DraftVehicle, OnboardingDraft, OwnerType, PayoutMethod } from "./onboarding-draft.js";
import { FLEET_WORDS, OFFER_ORDER, type FleetKind, type Offer } from "./onboarding-offer.js";
import { scheduleWords } from "./settings-view.js";
import { formatPayload, machineTypeLabel, truckTypeLabel, vehicleTypeLabel } from "./vehicle-categories.js";
import {
  classDetailsMissing,
  payloadKgFromTonnes,
  truckDetailsMissing,
  type VehicleDetailsValue,
} from "./vehicle-form-view.js";
import { MAX_PHOTOS } from "./vehicle-view.js";

/**
 * Pure rules for the onboarding wizard on v2 (Phase 7 M10b1, M10b2,
 * M10c1): the steps, the page title, the save-state words, which steps
 * can be jumped to, the offer cards, what a failed load means, the assist
 * banner's name, Your details' rules (the owner-type flip, the payout
 * words, what stops it going on) and the vehicle step's (the form's gate,
 * the fleet row's words, the photo slots). No call, no state: the page
 * and the step components hold those.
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

// --- Your details (M10b2) ------------------------------------------------

/** Picking who lists: a company is paid by bank, an individual goes back to M-Pesa (v1's `pickOwnerType`). */
export function ownerTypePatch(type: OwnerType): Pick<OnboardingDraft, "ownerType" | "payoutMethod"> {
  return { ownerType: type, payoutMethod: type === "company" ? "bank" : "mpesa" };
}

/**
 * A company whose draft still says M-Pesa (picked under an agent's assist,
 * where `payout_method` is an assist-forbidden key, so only `owner_type`
 * reached the server) gets bank sent once the owner opens the step, as
 * v1's card click would have. Nothing under assist (the server refuses
 * the key) and nothing when it already says bank.
 */
export function companyPayoutFix(
  draft: Pick<OnboardingDraft, "ownerType" | "payoutMethod">,
  assist: boolean,
): Pick<OnboardingDraft, "payoutMethod"> | null {
  return !assist && draft.ownerType === "company" && draft.payoutMethod !== "bank" ? { payoutMethod: "bank" } : null;
}

/** Companies are paid by bank whatever the draft says (v1's `payByBank`). */
export function paysByBank(draft: Pick<OnboardingDraft, "ownerType" | "payoutMethod">): boolean {
  return draft.ownerType === "company" || draft.payoutMethod === "bank";
}

/**
 * The payout choice's words. Timing as Settings says it (M9a
 * `scheduleWords`): a new merchant's runs are weekly (the
 * `merchants.payout_schedule` default), and `payoutDueOn` puts bank, so
 * every company, on the 1st. Never a "paid on" day: Finance sends each
 * run from Ops, so v1's "same-day" and "1 - 2 working days" are gone.
 */
export function payoutWords(ownerType: OwnerType, method: PayoutMethod): {
  mpesa: string;
  bank: string;
  helper: string;
  /** Whose name the bank account must be in (Settings' `bankNameRule`). */
  bankRule: (companyName: string) => string;
} {
  const company = ownerType === "company";
  const bank = company || method === "bank";
  const when = scheduleWords(bank ? "bank" : "mpesa", "weekly");
  return {
    mpesa: company ? "Not available for companies" : "To your M-Pesa line",
    bank: "Any bank in Kenya",
    helper: company ? `Registered companies are paid by bank transfer only. ${when}` : when,
    bankRule: (companyName) =>
      company ? `The account must be in the name of ${companyName.trim() || "your company"}.` : "The account must be in your own name.",
  };
}

/** Whether the national ID is checked against a logbook: only when there are vehicles to list. */
export function idCheckedAgainstLogbook(fleet: FleetKind): boolean {
  return fleet === "vehicles" || fleet === "trucks" || fleet === "machinery";
}

/**
 * Which phone-code buttons are off. Send needs nine digits; Confirm a
 * six-digit code; all three need the network (`POST
 * /auth/phone/verification/start|confirm`), so offline they are off.
 * Log out and Exit are never off (the frame's rule). While a call is in
 * flight Send and Confirm show their spinner (which ignores presses) and
 * Resend is off.
 */
export function phoneCodeControls(o: { phone: string; code: string; online: boolean; busy: boolean }): {
  send: boolean;
  confirm: boolean;
  resend: boolean;
} {
  return {
    send: !o.online || o.phone.replace(/\D/g, "").length < 9,
    confirm: !o.online || o.code.length !== 6,
    resend: !o.online || o.busy,
  };
}

export type DetailsField =
  | "firstName"
  | "surname"
  | "nationalId"
  | "kraPin"
  | "phone"
  | "phoneVerified"
  | "companyName"
  | "certNo"
  | "companyKra"
  | "companyEmail"
  | "companyAddress"
  | "payout";

/**
 * What stops "Your details" going on, in the API's order
 * (`assertCompleteForSubmission`), with its words. Empty exactly when v1's
 * `requiredFilled` was truthy (fixture-tested): a verified phone is needed
 * under assist too, but an agent isn't asked for the payout, which is the
 * owner's to set (an assist-forbidden key). Under assist the phone words
 * say only the owner can verify it (there is no Send code there).
 */
export function detailsBlockers(draft: OnboardingDraft, assist: boolean): { field: DetailsField; words: string }[] {
  const out: { field: DetailsField; words: string }[] = [];
  const need = (field: DetailsField, ok: unknown, words: string) => {
    if (!ok) out.push({ field, words });
  };
  need("firstName", draft.firstName.trim(), "First name is required.");
  need("surname", draft.surname.trim(), "Surname is required.");
  need("nationalId", draft.nationalId.trim(), "National ID number is required.");
  need("kraPin", draft.kraPin.trim(), "KRA PIN is required.");
  need("phone", draft.phone.trim(), assist ? "The owner's phone number is missing. Only they can add it." : "Phone number is required.");
  need(
    "phoneVerified",
    draft.phoneVerified,
    assist ? "The owner's phone number isn't verified yet. Only they can verify it." : "Verify your phone number.",
  );
  if (draft.ownerType === "company") {
    need("companyName", draft.companyName.trim(), "Company name is required.");
    need("certNo", draft.certNo.trim(), "Certificate of incorporation number is required.");
    need("companyKra", draft.companyKra.trim(), "Company KRA PIN is required.");
    need("companyEmail", draft.companyEmail.trim(), "Company email is required.");
    need("companyAddress", draft.companyAddress.trim(), "Company physical location is required.");
  }
  if (!assist) {
    const filled = paysByBank(draft)
      ? draft.bankName.trim() && draft.bankBranch.trim() && draft.bankAccountName.trim() && draft.bankAccountNumber.trim()
      : (draft.payoutSame ? draft.phone : draft.payoutDetail).trim();
    need("payout", filled, "Payout details are incomplete.");
  }
  return out;
}

// --- Vehicles step (M10c1) -------------------------------------------------

/** At least 3 photos to submit (`MIN_VEHICLE_PHOTOS`, `merchant/service.ts`); up to 8 (`MAX_PHOTOS`, 422 `too_many_photos`). */
export const MIN_PHOTOS = 3;

/** The draft vehicle's logbook fields in the shape the shared v2 `VehicleDetailsFields` takes. */
export function detailsOf(v: DraftVehicle): VehicleDetailsValue {
  return {
    type: v.type,
    make: v.make,
    model: v.model,
    year: v.year,
    registration: v.registration,
    transmission: v.transmission,
    fuel: v.fuel,
    colour: v.colour,
    truck_type: v.truckType,
    payload_t: v.payloadT,
    machine_type: v.machineType,
    registration_kind: v.registrationKind,
    seats: v.seats,
  };
}

/** The inverse: what `VehicleDetailsFields` changed, as a draft-vehicle patch (the same keys v1's form patched). */
export function detailsPatch(d: VehicleDetailsValue): Partial<DraftVehicle> {
  return {
    type: d.type,
    make: d.make,
    model: d.model,
    year: d.year,
    registration: d.registration,
    transmission: d.transmission,
    fuel: d.fuel,
    colour: d.colour,
    truckType: d.truck_type,
    payloadT: d.payload_t,
    machineType: d.machine_type,
    registrationKind: d.registration_kind,
    seats: d.seats,
  };
}

/**
 * True while the vehicle form can't save: v1's `requiredFilled`, negated
 * (fixture-tested against a copy). Also when the vehicle is created on the
 * server so photos can attach to it.
 */
export function vehicleFormMissing(v: DraftVehicle): boolean {
  const d = detailsOf(v);
  return !(
    v.make.trim() &&
    v.model.trim() &&
    v.year.trim() &&
    v.registration.trim() &&
    v.county.trim() &&
    v.pickupAddress.trim() &&
    v.dailyRate.trim() &&
    !truckDetailsMissing(d) &&
    !classDetailsMissing(d)
  );
}

/** "Excavator", "Tipper (14 t)", "Sedan / small cars": what the fleet row calls a vehicle (v1's `fleetKind`). */
export function vehicleKindWords(v: DraftVehicle): string {
  if (v.type === "machinery" && v.machineType) return machineTypeLabel(v.machineType);
  if (v.type !== "truck") return vehicleTypeLabel(v.type);
  const kg = payloadKgFromTonnes(v.payloadT);
  const name = v.truckType ? truckTypeLabel(v.truckType) : vehicleTypeLabel(v.type);
  return kg ? `${name} (${formatPayload(kg)})` : name;
}

/** The fleet row's second line: kind, year, gearbox (not for a machine), colour, county and who comes with it; commas, no middle dot. */
export function fleetLine(v: DraftVehicle, crew: { withCrew: string; withoutCrew: string }): string {
  return [
    vehicleKindWords(v),
    v.year,
    v.type === "machinery" ? "" : v.transmission,
    v.colour,
    v.county,
    v.chauffeured ? crew.withCrew : crew.withoutCrew,
  ]
    .filter(Boolean)
    .join(", ");
}

/** The fleet row's rate, whole shillings a day ("/day" for trucks and machines too: an owner item, `daily_rate` is required). */
export function fleetRate(v: Pick<DraftVehicle, "dailyRate">): string {
  const n = Math.round(Number(v.dailyRate) || 0);
  return n > 0 ? `${formatKes(n * 100)}/day` : "No rate yet";
}

/** "2 of 3 photos" until the minimum, then "4 photos". */
export function photoCountWords(n: number): string {
  return n >= MIN_PHOTOS ? `${n} photos` : `${n} of ${MIN_PHOTOS} photos`;
}

/**
 * The empty photo slots after `count` photos: the required ones still
 * missing, or one optional slot once they're filled (never a wall of eight
 * empty boxes), none at `MAX_PHOTOS`. Each with its caption.
 */
export function photoSlots(count: number, captions: readonly string[]): string[] {
  const n = count < MIN_PHOTOS ? MIN_PHOTOS - count : count < MAX_PHOTOS ? 1 : 0;
  return Array.from({ length: n }, (_, slot) => {
    const i = count + slot;
    return captions[i] ?? (i >= MIN_PHOTOS ? "Optional, any angle" : "Any angle");
  });
}

/** The file that failed, plus whatever uploaded before it: never a bare "try again". The server's own words when it gave some (`too_many_photos`). */
export function photoUploadError(err: unknown, fileName: string, savedCount: number): string {
  const saved = savedCount > 0 ? ` The ${savedCount === 1 ? "photo" : `${savedCount} photos`} before it uploaded fine.` : "";
  if (err instanceof ApiClientError) return `${fileName}: ${err.message}${saved}`;
  return `Couldn't upload ${fileName}. Check your connection and try again.${saved}`;
}

/**
 * What a failed call says on screen: the API's own words when it explained
 * itself (a 4xx `ApiClientError`), else the friendly fallback (a network
 * failure or a 5xx says nothing useful).
 */
export function errorWords(err: unknown, fallback: string): string {
  return err instanceof ApiClientError && err.status >= 400 && err.status < 500 ? err.message : fallback;
}

/** A failed DELETE of a vehicle or a photo: a 404 means it is already gone (so it comes off the screen); anything else stays, with words. */
export function deleteOutcome(err: unknown, fallback: string): { gone: true } | { gone: false; error: string } {
  if (err instanceof ApiClientError && err.status === 404) return { gone: true };
  return { gone: false, error: errorWords(err, fallback) };
}

/**
 * The vehicle's server id for Save: the one it has, else the lazy create
 * already in flight (awaited, so no second `POST`), else a new create.
 */
export async function ensureVehicleId(
  current: string | null,
  pending: Promise<string> | null,
  create: () => Promise<string>,
): Promise<string> {
  if (current) return current;
  if (pending) return pending;
  return create();
}
