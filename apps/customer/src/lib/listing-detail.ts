import type { IconName } from "@cral/ui/v2";
import { ApiClientError } from "./api.js";
import type { CatalogVehicleDetail, CatalogVehicleSummary } from "./catalog-api.js";
import { SITE_URL } from "./seo-pages.js";
import { crewNote, formatPayload, listingBase, machineTypeLabel, truckTypeLabel } from "./vehicle-categories.js";

/**
 * The rules of a hire listing's detail page (Phase 7 C2), kept out of the
 * page so they can be tested without a DOM. One principle throughout: a
 * fact the API doesn't have is left out, never shown as a placeholder
 * ("Not given", "No reviews yet"), and nothing claims a check that no
 * record backs (CLAUDE.md, "Never fabricate a trust signal").
 */

export interface DetailFact {
  key: string;
  icon: IconName;
  text: string;
}

function capitalise(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

/** "Make Model Year"; a machine without the year (C1's card rule, so card and page agree). */
export function listingTitle(v: Pick<CatalogVehicleSummary, "make" | "model" | "year" | "category">): string {
  return `${v.make} ${v.model}${v.category === "machinery" ? "" : ` ${v.year}`}`.trim();
}

/**
 * The listing's facts, in the order a renter picks by. A car: gearbox,
 * seats, fuel, who drives. A truck: its type and load, gearbox, fuel, a
 * driver only when one comes (never seats, never "Self-drive", trucks.md).
 * A machine: its type, fuel, an operator only when one comes.
 */
export function detailFacts(v: CatalogVehicleDetail): DetailFact[] {
  const gearbox: DetailFact = {
    key: "gearbox",
    icon: "settings",
    text: v.transmission === "manual" ? "Manual" : v.transmission === "automatic" ? "Automatic" : "",
  };
  const fuel: DetailFact = { key: "fuel", icon: "car", text: capitalise(v.fuel ?? "") };
  const crew: DetailFact = { key: "crew", icon: "driver", text: crewNote(v) };
  let facts: DetailFact[];
  if (v.category === "truck") {
    facts = [
      { key: "type", icon: "truck", text: truckTypeLabel(v.truck_type) },
      { key: "load", icon: "box", text: v.payload_kg ? `Carries ${formatPayload(v.payload_kg)}` : "" },
      gearbox,
      fuel,
      crew,
    ];
  } else if (v.category === "machinery") {
    facts = [{ key: "type", icon: "machinery", text: machineTypeLabel(v.machine_type) }, fuel, crew];
  } else {
    facts = [gearbox, { key: "seats", icon: "users", text: v.seats > 0 ? `${v.seats} seats` : "" }, fuel, crew];
  }
  return facts.filter((f) => f.text);
}

/**
 * The papers a CRAL reviewer cleared on this listing, by label. Only the
 * cleared ones: a paper still in review is not a fact to show. A sample's
 * papers were never checked by anyone (the API already marks them not
 * cleared); this says so again rather than trusting one layer.
 */
export function clearedPapers(v: Pick<CatalogVehicleDetail, "documents_cleared" | "sample">): string[] {
  if (v.sample) return [];
  return v.documents_cleared.filter((d) => d.cleared).map((d) => d.label);
}

/**
 * True for every listing the public catalog serves except a sample: the
 * catalog shows only `status = live` listings of approved merchants, and a
 * listing becomes live only through Ops approval
 * (`admin-vehicles/service.ts`).
 */
export function reviewedByCral(v: Pick<CatalogVehicleDetail, "sample">): boolean {
  return !v.sample;
}

/**
 * The one URL a listing is shared at: its canonical page, never the
 * address the renter happens to be on (no dates, route or search in it).
 * It is the URL the share preview (R4) fills in.
 */
export function canonicalListingUrl(v: Pick<CatalogVehicleDetail, "id" | "category">): string {
  return `${SITE_URL}${listingBase(v.category)}/${encodeURIComponent(v.id)}`;
}

/** A WhatsApp share (the preview's wording): "<title> on CRAL - <url>". */
export function whatsappShareHref(title: string, url: string): string {
  return `https://wa.me/?text=${encodeURIComponent(`${title} on CRAL - ${url}`)}`;
}

export type DetailState = "loading" | "offline" | "not-found" | "error" | "ready";

/**
 * Which screen the page shows. Offline wins over everything else: TanStack
 * pauses a first fetch while offline (pending, `fetchStatus: "paused"`),
 * and a failure while offline is the connection, not the listing. Only a
 * 404 means the listing is gone (hidden, paused or deleted). A listing
 * already on screen stays up when a background refetch fails.
 */
export function detailState(q: {
  hasData: boolean;
  isPending: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
  error: unknown;
  online: boolean;
}): DetailState {
  if (q.hasData) return "ready";
  if (q.isPending && q.fetchStatus === "paused") return "offline";
  if (q.error) {
    // A 404 is the server's answer, so it stands even if the network has
    // dropped since; any other failure while offline is the connection.
    if (q.error instanceof ApiClientError && q.error.status === 404) return "not-found";
    return q.online ? "error" : "offline";
  }
  // Pending and idle: the query never ran (no id in the address).
  if (q.isPending && q.fetchStatus === "idle") return "not-found";
  return q.online || q.fetchStatus === "fetching" ? "loading" : "offline";
}

export interface DetailView {
  /** Which booking panel the page shows: today's panels until C3. */
  panel: "sample" | "truck" | "dates";
  /** A sample is never shared or booked, so it gets neither. */
  share: boolean;
  phoneBar: boolean;
  /** The phone bar's button: where the panel starts. */
  phoneBarLabel: string;
}

/** What the page offers for a listing, kept here so the sample rules are tested. */
export function detailView(v: Pick<CatalogVehicleDetail, "sample" | "category">): DetailView {
  if (v.sample) return { panel: "sample", share: false, phoneBar: false, phoneBarLabel: "" };
  const truck = v.category === "truck";
  return { panel: truck ? "truck" : "dates", share: true, phoneBar: true, phoneBarLabel: truck ? "Add your route" : "Pick dates" };
}
