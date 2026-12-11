import type { Knex } from "knex";
import { db } from "../../db/client.js";
import { normalizePhone } from "../../lib/identifier.js";
import type { AdminRole } from "../../lib/jwt.js";
import { RENTER_DOC_KINDS } from "../customer-account/schemas.js";

/**
 * The Ops Ctrl-K search (Phase 7 R6, `openapi/admin-search.yaml`).
 * Read-only. Every kind is gated by the same role and queue its own page's
 * route requires, so search never shows a narrow role a record it could
 * not open.
 */

export type SearchKind = "booking" | "vehicle" | "sale" | "merchant" | "person";

export interface SearchHit {
  kind: SearchKind;
  id: string;
  ref: string | null;
  title: string;
  detail: string | null;
  status: string | null;
}

interface Access {
  role: AdminRole;
  queue: string;
}

/** Mirrors the guards in admin-bookings, admin-vehicles, admin-sale-listings, admin-merchants and admin-renters. */
export const SEARCH_ACCESS: Record<SearchKind, Access> = {
  booking: { role: "admin_support", queue: "bookings" },
  vehicle: { role: "admin_reviewer", queue: "vehicles" },
  sale: { role: "admin_reviewer", queue: "sales" },
  merchant: { role: "admin_reviewer", queue: "merchants" },
  person: { role: "admin_reviewer", queue: "renters" },
};

export interface Searcher {
  role: AdminRole;
  queues: string[];
}

export function canSee(admin: Searcher, kind: SearchKind): boolean {
  if (admin.role === "admin_super") return true;
  const a = SEARCH_ACCESS[kind];
  return admin.role === a.role && admin.queues.includes(a.queue);
}

const PER_KIND = 5;
const KIND_ORDER: SearchKind[] = ["booking", "vehicle", "sale", "merchant", "person"];

/**
 * `H-260924-001` however it was typed (`h260924001`, `H-260924001`), or
 * null. The sequence is padded to 3 and may grow past it on a busy day.
 * Pre-2026-11 refs (`CRAL-V-…`) are not searchable.
 */
export function plateRef(q: string, letter: "H" | "CB" | "S"): string | null {
  const m = new RegExp(`^${letter}-?(\\d{6})-?(\\d{3,})$`, "i").exec(q);
  return m ? `${letter}-${m[1]}-${m[2]}` : null;
}

/** `%`, `_` and `\` are text in a name search, never wildcards. */
export function likeContains(q: string): string {
  return `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** A booking's car, or for a driver-only booking the driver and the hirer's own car. */
function bookingTitle(r: { make: string | null; model: string | null; driver_name: string | null; hire_car_details: string | null }): string {
  if (r.make) return `${r.make} ${r.model ?? ""}`.trim();
  const car = r.hire_car_details ? ` - ${r.hire_car_details}` : "";
  return `Driver ${r.driver_name ?? ""}`.trim() + car;
}

async function bookingsWhere(where: (qb: Knex.QueryBuilder) => void): Promise<SearchHit[]> {
  const qb = db("bookings as b")
    .leftJoin("vehicles as v", "v.id", "b.vehicle_id")
    .leftJoin("drivers as d", "d.id", "b.driver_id")
    .join("users as u", "u.id", "b.hirer_id")
    .select("b.id", "b.ref", "b.status", "v.make", "v.model", "d.full_name as driver_name", "b.hire_car_details", "u.full_name")
    .orderBy("b.created_at", "desc")
    .limit(PER_KIND);
  where(qb);
  const rows = (await qb) as Array<{
    id: string;
    ref: string;
    status: string;
    make: string | null;
    model: string | null;
    driver_name: string | null;
    hire_car_details: string | null;
    full_name: string;
  }>;
  return rows.map((r) => ({ kind: "booking", id: r.id, ref: r.ref, title: bookingTitle(r), detail: r.full_name, status: r.status }));
}

async function vehiclesWhere(where: (qb: Knex.QueryBuilder) => void): Promise<SearchHit[]> {
  const qb = db("vehicles").select("id", "listing_ref", "make", "model", "year", "registration", "status").limit(PER_KIND);
  where(qb);
  const rows = (await qb) as Array<{ id: string; listing_ref: string | null; make: string; model: string; year: string; registration: string; status: string }>;
  return rows.map((r) => ({
    kind: "vehicle",
    id: r.id,
    ref: r.listing_ref,
    title: `${r.make} ${r.model} ${r.year}`,
    detail: r.registration,
    status: r.status,
  }));
}

async function salesByRef(ref: string): Promise<SearchHit[]> {
  const rows = (await db("sale_listings").select("id", "ref", "make", "model", "year", "status").where({ ref }).limit(PER_KIND)) as Array<{
    id: string;
    ref: string;
    make: string;
    model: string;
    year: number;
    status: string;
  }>;
  return rows.map((r) => ({ kind: "sale", id: r.id, ref: r.ref, title: `${r.make} ${r.model} ${r.year}`, detail: null, status: r.status }));
}

type MerchantRow = {
  id: string;
  company_name: string | null;
  first_name: string | null;
  surname: string | null;
  owner_name: string | null;
  phone: string | null;
  approved_at: Date | null;
  review_changes_requested_at: Date | null;
  user_status: string;
};

/** The Merchants lens's own words (`admin-merchants` `reviewStateOf`), and a suspended account says so. */
function merchantStatus(r: MerchantRow): string {
  if (r.user_status === "suspended") return "suspended";
  if (r.approved_at !== null) return "approved";
  if (r.review_changes_requested_at !== null) return "changes_requested";
  return "in_review";
}

async function merchantsWhere(where: (qb: Knex.QueryBuilder) => void): Promise<SearchHit[]> {
  const qb = db("merchants as m")
    .join("users as u", "u.id", "m.user_id")
    .whereNot("u.status", "deleted")
    .select("m.id", "m.company_name", "m.first_name", "m.surname", "u.full_name as owner_name", "u.phone", "m.approved_at", "m.review_changes_requested_at", "u.status as user_status")
    .orderBy("m.created_at", "desc")
    .limit(PER_KIND);
  where(qb);
  const rows = (await qb) as MerchantRow[];
  return rows.map((r) => {
    const person = [r.first_name, r.surname].filter(Boolean).join(" ");
    return {
      kind: "merchant",
      id: r.id,
      ref: null,
      title: r.company_name || person || r.owner_name || "Merchant",
      detail: r.phone,
      status: merchantStatus(r),
    };
  });
}

/**
 * A "person" is a renter: someone with identity documents on file, the
 * same test `/admin/renters/:id` applies (it 404s otherwise). Deleted
 * accounts never show.
 */
async function peopleWhere(where: (qb: Knex.QueryBuilder) => void): Promise<SearchHit[]> {
  const qb = db("users")
    .select("id", "full_name", "phone")
    .whereNot("status", "deleted")
    .whereExists(
      db("documents").select(db.raw("1")).whereRaw("documents.user_id = users.id").whereIn("kind", RENTER_DOC_KINDS as readonly string[]),
    )
    .orderBy("created_at", "desc")
    .limit(PER_KIND);
  where(qb);
  const rows = (await qb) as Array<{ id: string; full_name: string; phone: string | null }>;
  return rows.map((r) => ({ kind: "person", id: r.id, ref: null, title: r.full_name, detail: r.phone, status: null }));
}

export async function adminSearch(admin: Searcher, rawQ: string): Promise<SearchHit[]> {
  const q = rawQ.trim();
  const can = (k: SearchKind) => canSee(admin, k);
  const found: Partial<Record<SearchKind, Promise<SearchHit[]>>> = {};

  const listing = plateRef(q, "H");
  const oldBooking = /^CB-?(\d{3,5})$/i.exec(q);
  const booking = plateRef(q, "CB") ?? (oldBooking ? `CB-${oldBooking[1]}` : null);
  const sale = plateRef(q, "S");
  const phone = listing || booking || sale ? null : normalizePhone(q);

  if (listing) {
    if (can("vehicle")) found.vehicle = vehiclesWhere((qb) => qb.where({ listing_ref: listing }));
    if (can("booking")) found.booking = bookingsWhere((qb) => qb.where("v.listing_ref", listing));
  } else if (booking) {
    if (can("booking")) found.booking = bookingsWhere((qb) => qb.where("b.ref", booking));
  } else if (sale) {
    if (can("sale")) found.sale = salesByRef(sale);
  } else if (phone) {
    if (can("person")) found.person = peopleWhere((qb) => qb.where({ phone }));
    if (can("merchant")) found.merchant = merchantsWhere((qb) => qb.where("u.phone", phone));
  } else {
    const like = likeContains(q);
    if (can("person")) found.person = peopleWhere((qb) => qb.whereRaw("full_name ILIKE ? ESCAPE '\\'", [like]));
    if (can("merchant"))
      found.merchant = merchantsWhere((qb) =>
        qb.where((w) =>
          w
            .whereRaw("m.company_name ILIKE ? ESCAPE '\\'", [like])
            .orWhereRaw("concat_ws(' ', m.first_name, m.surname) ILIKE ? ESCAPE '\\'", [like])
            .orWhereRaw("u.full_name ILIKE ? ESCAPE '\\'", [like]),
        ),
      );
  }

  // Await together: two started queries awaited one by one would leave the
  // second's rejection unhandled if both fail.
  const kinds = KIND_ORDER.filter((k) => found[k]);
  const results = await Promise.all(kinds.map((k) => found[k]!));
  return results.flat();
}
