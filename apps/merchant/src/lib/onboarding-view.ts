import { formatKes, type IconName } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import type { DraftDocument, DraftVehicle, OnboardingDraft, OwnerDocs, OwnerType, PayoutMethod, VehicleDocs } from "./onboarding-draft.js";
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
 * the fleet row's words, the photo slots) and, since M10c2, Documents,
 * Review and Done's (the paper groups, the expiry words, what stops the
 * submit in the API's order, what happens next). No call, no state: the
 * page and the step components hold those.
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

// --- Documents, Review, Done (M10c2) ----------------------------------------

/** A change to the draft, or a function of the latest draft giving one (the page's `patch` takes both). */
export type DraftPatch = Partial<OnboardingDraft> | ((d: OnboardingDraft) => Partial<OnboardingDraft>);

export type OwnerDocKind = "national_id" | "kra_pin" | "certificate_of_incorporation" | "company_kra_pin" | "cr12";
export type VehicleDocKind = "logbook" | "comprehensive_insurance" | "tracker_certificate";

/** The draft's key for each kind. */
export const OWNER_DOC_KEY: Record<OwnerDocKind, keyof OwnerDocs> = {
  national_id: "nationalId",
  kra_pin: "kraPin",
  certificate_of_incorporation: "certificateOfIncorporation",
  company_kra_pin: "companyKraPin",
  cr12: "cr12",
};
export const VEHICLE_DOC_KEY: Record<VehicleDocKind, keyof VehicleDocs> = {
  logbook: "logbook",
  comprehensive_insurance: "comprehensiveInsurance",
  tracker_certificate: "trackerCertificate",
};
/** `VEHICLE_DOC_KINDS` in `merchant/service.ts`, in its order. */
export const VEHICLE_DOC_KINDS: readonly VehicleDocKind[] = ["logbook", "comprehensive_insurance", "tracker_certificate"];
/** `requiredOwnerDocs` in `assertCompleteForSubmission`, in its order. */
export function ownerDocKinds(ownerType: OwnerType): OwnerDocKind[] {
  return ownerType === "company"
    ? ["national_id", "kra_pin", "certificate_of_incorporation", "company_kra_pin", "cr12"]
    : ["national_id", "kra_pin"];
}

const DOC_NAME: Record<OwnerDocKind | VehicleDocKind, string> = {
  national_id: "national ID",
  kra_pin: "KRA PIN certificate",
  certificate_of_incorporation: "certificate of incorporation",
  company_kra_pin: "company KRA PIN certificate",
  cr12: "CR12",
  logbook: "logbook",
  comprehensive_insurance: "comprehensive insurance",
  tracker_certificate: "tracker certificate",
};

/** Today as `YYYY-MM-DD` in UTC: the calendar day the API's checks use. */
export function todayUtc(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/**
 * The insurance expiry field's words. Empty with the cover attached: the
 * date is needed. Before today: the client side of the 422
 * `expiry_in_past` (`assertNotPast`, `lib/dates.ts`: today passes).
 */
export function expiryError(expiry: string, hasCover: boolean, today: string = todayUtc()): string | null {
  if (!hasCover) return null;
  if (!expiry) return "Enter the insurance expiry date.";
  if (expiry.slice(0, 10) < today) return "That date has already passed. Enter the current cover's expiry date.";
  return null;
}

export interface SubmitBlocker {
  /** Stable, for tests and React keys. */
  key: string;
  /** The wizard step that fixes it (5 is Review itself: the email card, the terms). */
  step: number;
  words: string;
}

/**
 * Everything that stops the submit, in `assertCompleteForSubmission`'s
 * order (`apps/api/src/modules/merchant/service.ts`; the test reads that
 * file and checks the order): email verified; Your details
 * (`detailsBlockers`: name, ID, KRA, phone, phone verified, company
 * fields, payout); at least one vehicle unless the merchant only drives,
 * runs premises or sells; per vehicle its county, truck type and payload,
 * machine type, 3 photos, the three papers, the insurance expiry; the
 * owner's papers; the terms last. Review shows the first one.
 *
 * The insurance date mirrors the submit check (`new Date(expiry) < new
 * Date()`), so a cover that runs out today already stops it, though the
 * date field accepts today (`assertNotPast`): an API mismatch, recorded.
 */
export function submitBlockers(draft: OnboardingDraft, today: string = todayUtc()): SubmitBlocker[] {
  const out: SubmitBlocker[] = [];
  if (!draft.emailVerified) out.push({ key: "email", step: 5, words: "Verify your email first." });
  for (const b of detailsBlockers(draft, false)) out.push({ key: b.field, step: 2, words: b.words });
  if (draft.vehicles.length === 0 && !draft.driversOnly && !draft.garageOnly && !draft.sellsOnly) {
    out.push({ key: "vehicles", step: 3, words: "Add at least one vehicle." });
  }
  for (const v of draft.vehicles) {
    const name = v.registration.trim() || "A vehicle";
    const need = (what: string, step: number, ok: unknown, words: string) => {
      if (!ok) out.push({ key: `${v.id}:${what}`, step, words });
    };
    need("county", 3, v.county.trim(), `${name} is missing its county.`);
    need(
      "truck",
      3,
      v.type !== "truck" || (v.truckType && payloadKgFromTonnes(v.payloadT) !== null),
      `${name} needs its truck type and how much it carries.`,
    );
    need("machine", 3, v.type !== "machinery" || v.machineType, `Pick what kind of machine ${name} is.`);
    need("photos", 3, v.photos.length >= MIN_PHOTOS, `${name} needs at least ${MIN_PHOTOS} photos.`);
    for (const kind of VEHICLE_DOC_KINDS) {
      need(kind, 4, v.docs[VEHICLE_DOC_KEY[kind]], `${name} is missing its ${DOC_NAME[kind]}.`);
    }
    if (v.docs.comprehensiveInsurance) {
      const date = v.insuranceExpiry.slice(0, 10);
      need("insurance-date", 4, date, `Enter the insurance expiry date for ${name}.`);
      if (date) {
        need(
          "insurance-past",
          4,
          date > today,
          date === today
            ? `The insurance for ${name} runs out today. Enter the renewed cover's expiry date.`
            : `The insurance for ${name} has expired. Attach the current cover and its expiry date.`,
        );
      }
    }
  }
  for (const kind of ownerDocKinds(draft.ownerType)) {
    if (!draft.ownerDocs[OWNER_DOC_KEY[kind]]) {
      out.push({ key: `owner:${kind}`, step: 4, words: `Attach the ${DOC_NAME[kind]}.` });
    }
  }
  if (!draft.termsAccepted) out.push({ key: "terms", step: 5, words: "Accept the merchant terms to submit." });
  return out;
}

export interface DocSlot {
  kind: OwnerDocKind | VehicleDocKind;
  title: string;
  body: string;
  doc: DraftDocument | null;
}

export interface DocGroup {
  /** "company", "yours", or the vehicle's id. */
  id: string;
  title: string;
  sub: string;
  vehicle: DraftVehicle | null;
  slots: DocSlot[];
  /** Every paper attached (and, for a vehicle, a usable insurance date). */
  complete: boolean;
}

/**
 * The papers, grouped as Documents and Review show them: the company's
 * (a company only), yours, then each vehicle's (in `VEHICLE_DOC_KINDS`
 * order). A vehicle is complete with all three papers and an insurance
 * expiry after today, the submit's own rule (`submitBlockers`), so the
 * card, Review and Submit agree.
 */
export function docGroups(draft: OnboardingDraft, today: string = todayUtc()): DocGroup[] {
  const company = draft.ownerType === "company";
  const d = draft.ownerDocs;
  const groups: DocGroup[] = [];
  const owner = (kind: OwnerDocKind, title: string, body: string): DocSlot => ({ kind, title, body, doc: d[OWNER_DOC_KEY[kind]] });
  if (company) {
    const slots = [
      owner("certificate_of_incorporation", "Certificate of incorporation", "The certificate from the Registrar of Companies"),
      owner("company_kra_pin", "Company KRA PIN certificate", "The company's PIN, not your personal one"),
      owner("cr12", "CR12", "Company shareholding, issued within the last 12 months"),
    ];
    groups.push({
      id: "company",
      title: "Company documents",
      sub: "As registered with the Registrar of Companies and KRA",
      vehicle: null,
      slots,
      complete: slots.every((s) => s.doc),
    });
  }
  const yours = [
    owner("national_id", "National ID, both sides", "Front and back, one file or two photos"),
    owner("kra_pin", "KRA PIN certificate", company ? "Your personal KRA PIN certificate" : "Matching the PIN you entered"),
  ];
  groups.push({
    id: "yours",
    title: "Your documents",
    sub: company ? "The contact person's own ID and PIN" : "Uploaded once, they cover everything you list",
    vehicle: null,
    slots: yours,
    complete: yours.every((s) => s.doc),
  });
  for (const v of draft.vehicles) {
    const serial = v.type === "machinery" && v.registrationKind === "serial";
    const slots: DocSlot[] = [
      {
        kind: "logbook",
        title: "Logbook",
        // A machine often has no logbook plate (decision 4): its ownership
        // papers carry the serial number instead (PR H6).
        body: serial ? "Or the purchase or import papers showing the owner and serial number" : "All pages showing owner and chassis number",
        doc: v.docs.logbook,
      },
      { kind: "comprehensive_insurance", title: "Comprehensive insurance", body: "Cover note or certificate, not third-party", doc: v.docs.comprehensiveInsurance },
      { kind: "tracker_certificate", title: "Tracker certificate", body: "From your tracking provider", doc: v.docs.trackerCertificate },
    ];
    groups.push({
      id: v.id,
      title: [v.make, v.model].filter(Boolean).join(" ") || vehicleTypeLabel(v.type),
      sub: [v.registration, vehicleKindWords(v), v.year, v.county].filter(Boolean).join(", "),
      vehicle: v,
      slots,
      // As the submit (`submitBlockers`): the cover must run past today.
      complete: slots.every((s) => s.doc) && v.insuranceExpiry.slice(0, 10) > today,
    });
  }
  return groups;
}

/** "2 of 3 attached", or "All attached". */
export function attachedWords(slots: readonly DocSlot[]): string {
  const n = slots.filter((s) => s.doc).length;
  return n === slots.length ? "All attached" : `${n} of ${slots.length} attached`;
}

/**
 * A failed Remove of a paper or a photo. Outside an assist a 404 means it
 * is already gone, so it comes off the screen. Under an agent's assist the
 * API also 404s a file the agent didn't attach (`deleteDocument`:
 * `uploaded_by_admin_id`), which is still there, so a 404 is not "removed":
 * the caller reloads the draft (`recheck`) and drops the row only if the
 * file is no longer on it, else says `NOT_THIS_SESSION`.
 */
export type DeleteResult = { kind: "gone" } | { kind: "recheck" } | { kind: "error"; error: string };
export function docDeleteOutcome(err: unknown, assist: boolean, fallback: string): DeleteResult {
  if (err instanceof ApiClientError && err.status === 404) return assist ? { kind: "recheck" } : { kind: "gone" };
  return { kind: "error", error: errorWords(err, fallback) };
}
export const NOT_THIS_SESSION = "This file wasn't added in this assist session, so it can't be removed here.";

/** Whether a reloaded draft still holds the document: an owner paper, a vehicle paper or a photo. */
export function stillOnDraft(draft: Pick<OnboardingDraft, "ownerDocs" | "vehicles">, documentId: string): boolean {
  const owner = Object.values(draft.ownerDocs).some((d) => d?.documentId === documentId);
  return (
    owner ||
    draft.vehicles.some(
      (v) => Object.values(v.docs).some((d) => d?.documentId === documentId) || v.photos.some((p) => p.documentId === documentId),
    )
  );
}

/**
 * Done's "what happens next", by what the merchant offers. Each line is
 * backed by a real review and its notification: the account
 * (`admin-merchants`: "Your account is verified" or "need a change"), each
 * vehicle (`admin-vehicles`: "{reg} is live" or "needs a change"), each
 * driver (`admin-drivers`: "can take bookings"), each garage or shop
 * (`admin-outlets`: "CRAL visited ... approved"), each car for sale
 * (`admin-sale-listings`: "CRAL checked the logbook and photos"). No
 * review time, no fee words, no badge.
 */
export function doneNext(
  draft: Pick<OnboardingDraft, "vehicles" | "driversOnly" | "garageOnly" | "sellsOnly">,
  offers: readonly Offer[],
): { key: string; title: string; body: string }[] {
  const out = [
    {
      key: "account",
      title: "We check your details and papers",
      body: "We let you know when your account is approved, or what needs a change.",
    },
  ];
  if (draft.vehicles.length > 0) {
    out.push({
      key: "fleet",
      title: `We review each ${fleetNoun(draft.vehicles)}`,
      body: "We let you know when each one is live, or what needs a change before it can go live.",
    });
  }
  if (draft.driversOnly || offers.includes("drivers")) {
    out.push({
      key: "drivers",
      title: "Add your drivers",
      body: "Add yourself or the drivers who work for you from Drivers. We check each one and let you know when they can take bookings.",
    });
  }
  if (draft.garageOnly || offers.includes("garage") || offers.includes("parts")) {
    out.push({
      key: "premises",
      title: "Add your premises",
      body: "Add each garage or shop from Premises. CRAL visits each one and lets you know when it is approved.",
    });
  }
  if (draft.sellsOnly || offers.includes("selling")) {
    out.push({
      key: "selling",
      title: "List your cars for sale",
      body: "List each car from Cars for sale. CRAL checks the logbook and photos and lets you know when buyers can see it.",
    });
  }
  return out;
}

/** "machine" when every one is a machine, "truck" when every one is a truck, else "vehicle" (PR H6). */
export function fleetNoun(vehicles: readonly Pick<DraftVehicle, "type">[]): "machine" | "truck" | "vehicle" {
  const all = (t: string) => vehicles.length > 0 && vehicles.every((v) => v.type === t);
  return all("machinery") ? "machine" : all("truck") ? "truck" : "vehicle";
}

/** Done's count: "1 machine", "2 trucks", "3 vehicles". */
export function fleetCountWords(vehicles: readonly Pick<DraftVehicle, "type">[]): string {
  const n = vehicles.length;
  return `${n} ${fleetNoun(vehicles)}${n === 1 ? "" : "s"}`;
}
