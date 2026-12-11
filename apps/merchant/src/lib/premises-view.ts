import type { StatusTone } from "@cral/ui/v2";
import { DETAIL_EDITABLE, MIN_PHOTOS, SERVICE_LABELS, type Outlet, type OutletCounts, type OutletInput, type OutletPage } from "./outlets-api.js";
import { vehicleStatus } from "./vehicle-view.js";
import type { VehicleStatus } from "./vehicles-api.js";

/**
 * The words and gates of the merchant's Premises (Phase 7 M6a), kept pure
 * so they are tested. Every claim is backed by `modules/outlets/service.ts`
 * or the `outlet_review.checklist` seed (migration `20261120090000_outlets`).
 * A visit is a record, never a badge: no tick, no "verified".
 */

type Status = VehicleStatus;

/** Statuses that must keep 2 photos (API `KEEPS_PHOTOS`, else 422 `photos_required`). */
const KEEPS_PHOTOS: Status[] = ["pending", "review", "live", "paused"];

/** Same words as Vehicles, but pending says what comes next: a visit, unless one is already on record. */
export function outletStatus(o: Pick<Outlet, "status" | "visited">): { tone: StatusTone; label: string } {
  if (o.status === "pending") return { tone: "pending", label: o.visited ? "With CRAL" : "Waiting for a visit" };
  return vehicleStatus(o.status);
}

/** "Spare parts" for a parts shop; a garage's ticked services, or that none are. */
export function servicesWords(o: Pick<Outlet, "kind" | "service_types">): string {
  if (o.kind === "parts") return "Spare parts";
  return o.service_types.length ? o.service_types.map((t) => SERVICE_LABELS[t]).join(", ") : "No services ticked";
}

const dayMonthYear = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: "Africa/Nairobi", day: "numeric", month: "short", year: "numeric" });

/** Only a visit CRAL recorded (`visited_on` with who went). Never a tone or a tick. */
export function visitWords(o: Pick<Outlet, "visited" | "visited_on">): string {
  return o.visited && o.visited_on ? `Visited by CRAL on ${dayMonthYear(o.visited_on)}` : "Not visited yet";
}

export interface PremisesActions {
  /** The send button's words, or null when the API wouldn't take a send (409 `outlet_not_submittable`). */
  send: string | null;
  /** Pause on live, resume on paused. */
  pause: string | null;
  /** The API refuses to remove approved premises (409 `outlet_live`). */
  remove: boolean;
  /** Edit is always there; locked premises edit only hours, phone and services. */
  edit: string;
}

/** What the premises page offers, mirroring the API's moves. */
export function premisesActions(o: Pick<Outlet, "status" | "kind">): PremisesActions {
  const s = o.status;
  const locked = !DETAIL_EDITABLE.includes(s);
  return {
    send: s === "draft" ? "Send for a visit" : s === "action" || s === "rejected" ? "Send again" : null,
    pause: s === "live" ? "Pause requests" : s === "paused" ? "Take requests again" : null,
    remove: s !== "live" && s !== "paused",
    edit: locked ? (o.kind === "parts" ? "Edit hours and phone" : "Edit hours and services") : "Edit details",
  };
}

/** True when name, address and county are locked (CRAL has the premises, or approved them). */
/** `DETAIL_EDITABLE` (outlets-api) mirrors the API's: else 409 `outlet_locked`. */
export function detailsLocked(status: Status): boolean {
  return !DETAIL_EDITABLE.includes(status);
}

/**
 * What still stops a send: the API's checks in words, shown before the
 * tap. A garage needs a service (422 `service_types_required`); every
 * premises needs 2 photos (422 `photos_required`).
 */
export function premisesSendBlockers(o: Pick<Outlet, "status" | "kind" | "service_types" | "photos">): string[] {
  if (!premisesActions({ status: o.status, kind: o.kind }).send) return [];
  const out: string[] = [];
  if (o.kind === "garage" && o.service_types.length === 0) out.push("a service you do here");
  const short = MIN_PHOTOS - o.photos.length;
  if (short > 0) out.push(o.photos.length === 0 ? `${MIN_PHOTOS} photos` : `${short} more ${short === 1 ? "photo" : "photos"}`);
  return out;
}

/** False where the API answers 422 `photos_required`: a premises with CRAL or approved keeps 2. */
export function canRemovePhoto(status: Status, count: number): boolean {
  return !(KEEPS_PHOTOS.includes(status) && count <= MIN_PHOTOS);
}

/** Why the remove button is missing, in the API's own advice. */
export const KEEP_PHOTOS_WORDS = `Keep at least ${MIN_PHOTOS} photos. Add the new one first, then remove the old one.`;

/** What an edit sends: the whole form while editable, only phone, hours and services once locked. */
export function outletEditBody(form: OutletInput, status: Status): OutletInput | Pick<OutletInput, "phone" | "opening_hours" | "service_types"> {
  if (!detailsLocked(status)) return form;
  return { phone: form.phone, opening_hours: form.opening_hours, service_types: form.service_types };
}

/** The locked edit's reason, with the 409's own advice. Null while editable. */
export function lockWords(status: Status): string | null {
  if (!detailsLocked(status)) return null;
  const who = status === "live" || status === "paused" ? "CRAL approved these premises" : "CRAL has these premises";
  return `${who}, so the name, address and county stay as sent. Message support if they're wrong.`;
}

/** What pausing does. Quotes need live premises (422 `outlet_not_live`); a parts shop's products show only while it is live. */
export function pauseWords(kind: Outlet["kind"]): string {
  return kind === "parts"
    ? "No new parts requests, you can't quote, and your products are off the shop until you take requests again."
    : "No new requests, and you can't quote until you take requests again.";
}

/** The send toast: the API's notify words while no visit is on record. */
export function sentWords(o: Pick<Outlet, "visited">): string {
  return o.visited
    ? "Sent to CRAL. We'll tell you when it's decided."
    : "Sent. Someone from CRAL will visit before these premises can take requests. We'll tell you when it's decided.";
}

/** The list's lede, by the kinds of premises held; neutral when there are none. */
export function premisesLede(kinds: Outlet["kind"][]): string {
  const garage = kinds.includes("garage");
  const parts = kinds.includes("parts");
  const what = garage && parts ? "Your garages and parts shops." : garage ? "Where you fix cars." : parts ? "Where you sell spare parts." : "Your garage or parts shop.";
  return `${what} Someone from CRAL visits each address before it can take requests.`;
}

/** The list's counts come from the first page (the API counts the whole set on every page). */
export function pageCounts(pages: OutletPage[] | undefined): OutletCounts | undefined {
  return pages?.[0]?.counts;
}

// ---------------------------------------------------------------------
// The premises form (Phase 7 M10a): moved here unchanged from
// `components/outlet/OutletFields.tsx`, which re-exports the old names.
// Pinned by `form-fields.test.ts`.
// ---------------------------------------------------------------------

export type OutletFormValue = OutletInput;

export const EMPTY_OUTLET: OutletFormValue = {
  kind: "garage",
  name: "",
  address: "",
  county: "",
  phone: "",
  opening_hours: "",
  service_types: [],
};

export function outletFormMissing(v: OutletFormValue): boolean {
  return (
    v.name.trim().length < 2 ||
    v.address.trim().length < 5 ||
    !v.county ||
    v.opening_hours.trim().length < 3 ||
    (v.kind === "garage" && v.service_types.length === 0)
  );
}
