import "../lib/load-env.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import { db } from "../db/client.js";
import { generateId } from "../lib/ids.js";
import { writeAuditEntry } from "../lib/audit.js";
import { nextBookingRef } from "../lib/booking-ref.js";
import { computeBookingPricing } from "../lib/booking-pricing.js";
import { hashPassword } from "../lib/password.js";
import { RENTERS, SEED_EMAIL_DOMAIN, SEED_PLATE_SQL_PATTERN } from "./seed-hire-fleet.js";

/**
 * `npm run seed:dashboard -w apps/api [-- --dry-run | --clear]`
 *
 * Three weeks of activity for the Portal dashboard on a local database
 * (owner's ask, 2026-12-18): hires between the `seed:hire` renters and
 * vehicles, booked on each of the last 21 days, with the payment, the
 * audit rows and the events a real hire leaves, each dated when it would
 * have happened; plus towing requests. Run `seed:hire` first, for the
 * vehicles. A `seed:hire` renter missing here is added the way that script
 * adds one (same email, no phone), without the identity papers it uploads.
 *
 * The same every run on the same day (a fixed random sequence), and safe
 * to run twice: a day already seeded is skipped.
 *
 * Safety, enforced before anything is read or written: refuses
 * `NODE_ENV=production`, any database but `cral_dev`/`cral_test`, a
 * database host that is not this machine, and a checkout under
 * `/srv/cral/`. There is no server mode: this is invented activity and
 * belongs on no shared database.
 *
 * No money moves and nothing is left for a job to act on. Every payment is
 * written already succeeded, on the `console` provider, so no prompt goes
 * out. Hires keep `deposit_released` false, so none is ever payable, and
 * no payout run is made. Seed renters have no phone, so no reminder is
 * texted. Nothing is left `requested`, so the expiry job has nothing to
 * expire.
 *
 * `--clear` removes the hires, payments and towing requests this script
 * made. The audit rows stay (the log is append-only), so the dashboard's
 * confirmed, picked-up and cancelled counts keep them until they age out
 * of its 14 days.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const ALLOWED_DATABASES = ["cral_dev", "cral_test"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const DAYS_BACK = 21;
const BOOKING_MARK = "seed.dashboard.booking";
const SERVICE_MARK = "seed.dashboard.service";

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const CLEAR = args.has("--clear");

// eslint-disable-next-line no-console
const say = (line = ""): void => console.log(line);

function refuse(reason: string): never {
  console.error(`seed:dashboard refused: ${reason}`);
  process.exit(1);
}

function assertSafeTarget(): void {
  const known = new Set(["--dry-run", "--clear"]);
  for (const a of args) if (!known.has(a)) refuse(`unknown option ${a}.`);
  if (DRY_RUN && CLEAR) refuse("pick one of --dry-run and --clear.");
  if (process.env.NODE_ENV === "production") refuse("NODE_ENV is production.");
  const raw = process.env.DATABASE_URL;
  if (!raw) refuse("DATABASE_URL is not set.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse("DATABASE_URL is not a URL.");
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!ALLOWED_DATABASES.includes(database)) refuse(`database "${database}" is not one of ${ALLOWED_DATABASES.join(", ")}.`);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!LOCAL_HOSTS.includes(host)) refuse(`database host "${host}" is not this machine.`);
  for (const path of [process.cwd(), __dirname]) {
    const p = resolve(path).replace(/\\/g, "/");
    if (p === "/srv/cral" || p.startsWith("/srv/cral/")) refuse(`running from the production checkout (${p}).`);
  }
}

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

/** A fixed random sequence (mulberry32), so a day seeds the same way every run. */
function sequence(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NAIROBI_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi", year: "numeric", month: "2-digit", day: "2-digit" });
const nairobiDay = (d: Date): string => NAIROBI_DAY.format(d);
/** A Nairobi clock time on a Nairobi day, as an instant. */
const at = (day: string, hour: number, minute: number): Date => new Date(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+03:00`);
const plus = (d: Date, ms: number): Date => new Date(d.getTime() + ms);

interface Vehicle {
  id: string;
  merchant_id: string;
  daily_rate_amount: number;
  pickup_address: string;
  owner_name: string;
  /** Hire windows already taken, so no two hires overlap on one vehicle. */
  busy: Array<[number, number]>;
}

interface Renter {
  id: string;
  full_name: string;
}

async function mark(trx: Knex.Transaction, action: string, entityType: string, entityId: string, day: string): Promise<void> {
  await writeAuditEntry(trx, { actorId: null, actorType: "system", action, entityType, entityId, after: { day } });
}

/** An audit row dated when the move happened, as the owning service would have written it. */
async function audit(trx: Knex.Transaction, action: string, bookingId: string, actorId: string | null, actorType: "user" | "system", when: Date, after: unknown): Promise<void> {
  await trx("audit_log").insert({
    id: generateId("auditLog"),
    actor_id: actorId,
    actor_type: actorType,
    action,
    entity_type: "booking",
    entity_id: bookingId,
    after: JSON.stringify(after),
    created_at: when,
    updated_at: when,
  });
}

/** Days this script already seeded whose rows are still there. */
async function seededDays(table: "bookings" | "service_requests", action: string): Promise<Set<string>> {
  const rows = (await db("audit_log as a").join(`${table} as t`, "t.id", "a.entity_id").where("a.action", action).select(db.raw(`a."after"->>'day' as day`))) as { day: string }[];
  return new Set(rows.map((r) => r.day));
}

// ---------------------------------------------------------------------
// Hires
// ---------------------------------------------------------------------

const TOWNS = ["Westlands, Nairobi", "Kilimani, Nairobi", "Karen, Nairobi", "Thika Road, Nairobi", "Nyali, Mombasa", "Milimani, Kisumu", "Nakuru town", "Eldoret town"];

/** How many hires are booked on a day: busier towards the weekend, a little more each week. */
function bookedOn(day: string, daysAgo: number, rnd: () => number): number {
  const weekday = new Date(`${day}T12:00:00+03:00`).getUTCDay();
  const base = [5, 6, 6, 7, 9, 11, 8][weekday] ?? 6;
  const growth = 1 + (DAYS_BACK - daysAgo) * 0.012;
  return Math.max(2, Math.round(base * growth + (rnd() - 0.5) * 4));
}

/** One hire booked on `day`; null when no vehicle was free. */
async function seedHire(trx: Knex.Transaction, day: string, isToday: boolean, now: Date, rnd: () => number, vehicles: Vehicle[], renters: Renter[]): Promise<"confirmed" | "cancelled" | "declined" | null> {
  const dayStart = at(day, 0, 0).getTime();
  // Booked between 07:00 and 21:00; today, only before now.
  const latest = isToday ? Math.max(1, Math.min(14 * 60, Math.floor((now.getTime() - dayStart) / 60_000) - 7 * 60 - 30)) : 14 * 60;
  if (isToday && now.getTime() - dayStart < 8 * HOUR_MS) return null;
  const bookedAt = new Date(dayStart + (7 * 60 + Math.floor(rnd() * latest)) * 60_000);
  const days = 1 + Math.floor(rnd() * rnd() * 6);
  const pickupDay = nairobiDay(plus(bookedAt, (1 + Math.floor(rnd() * 3)) * DAY_MS));
  const pickupAt = at(pickupDay, 8 + Math.floor(rnd() * 9), rnd() < 0.5 ? 0 : 30);
  const dropoffAt = plus(pickupAt, days * DAY_MS);

  const start = Math.floor(rnd() * vehicles.length);
  let v: Vehicle | undefined;
  for (let i = 0; i < vehicles.length; i++) {
    const c = vehicles[(start + i) % vehicles.length];
    if (c && !c.busy.some(([a, b]) => a < dropoffAt.getTime() && b > pickupAt.getTime())) {
      v = c;
      break;
    }
  }
  const renter = renters[Math.floor(rnd() * renters.length)];
  if (!v || !renter) return null;

  const roll = rnd();
  const outcome = roll < 0.08 ? "declined" : roll < 0.2 ? "cancelled" : "confirmed";
  const decidedAt = plus(bookedAt, (20 + Math.floor(rnd() * 200)) * 60_000);
  // Today's later requests have no answer yet in real life; here they are simply not made, so nothing is left `requested`.
  if (decidedAt.getTime() > now.getTime()) return null;

  const price = computeBookingPricing(Number(v.daily_rate_amount), days);
  const bookingId = generateId("booking");
  const pickedUp = outcome === "confirmed" && pickupAt.getTime() <= now.getTime();
  // One hire in forty runs over its return time, so the dashboard has an overdue return.
  const returned = pickedUp && dropoffAt.getTime() <= now.getTime() && rnd() > 0.025;
  const status = outcome !== "confirmed" ? outcome : returned ? "completed" : pickedUp ? "active" : "confirmed";

  await trx("bookings").insert({
    id: bookingId,
    ref: await nextBookingRef(trx),
    merchant_id: v.merchant_id,
    vehicle_id: v.id,
    hirer_id: renter.id,
    status,
    pickup_at: pickupAt,
    dropoff_at: dropoffAt,
    pickup_location: v.pickup_address,
    dropoff_location: v.pickup_address,
    rate_unit: "day",
    rate_quantity: days,
    gross_amount: price.gross.amount,
    commission_amount: price.commission.amount,
    merchant_net_amount: price.merchantNet.amount,
    deposit_amount: price.deposit.amount,
    payout_method: "mpesa",
    payout_detail: "Not set",
    payout_account_name: v.owner_name,
    has_pickup_condition_photos: pickedUp,
    returned_at: returned ? dropoffAt : null,
    // Left unreleased with no release date, so it is never payable.
    deposit_released: false,
    deposit_release_at: null,
    decline_reason_code: null,
    cancel_reason: outcome === "cancelled" ? "Plans changed" : null,
    created_at: bookedAt,
    updated_at: returned ? dropoffAt : pickedUp ? pickupAt : decidedAt,
  });

  const event = (kind: string, tone: string, label: string, actorType: string, when: Date) =>
    trx("booking_events").insert({ id: generateId("bookingEvent"), booking_id: bookingId, merchant_id: v.merchant_id, kind, tone, label, body: null, actor_type: actorType, occurred_at: when, created_at: when });
  await event("requested", "amber", "Request received", "hirer", bookedAt);

  if (outcome === "confirmed") {
    v.busy.push([pickupAt.getTime(), dropoffAt.getTime()]);
    const paymentId = generateId("payment");
    await trx("payment_requests").insert({
      id: paymentId,
      booking_id: bookingId,
      purpose: "full",
      amount_amount: price.gross.amount + price.deposit.amount,
      // Not a real line: no prompt is sent, the row is written already succeeded.
      phone: "+254700000000",
      status: "success",
      provider: "console",
      provider_receipt: `SEED${bookingId.slice(-8).toUpperCase()}`,
      expires_at: plus(decidedAt, 5 * 60_000),
      created_at: decidedAt,
      updated_at: decidedAt,
    });
    await trx("bookings").where({ id: bookingId }).update({ payment_request_id: paymentId });
    await audit(trx, "booking.confirmed", bookingId, null, "system", decidedAt, { seeded: true });
    await event("confirmed", "blue", "You accepted the booking", "merchant", decidedAt);
    if (pickedUp) {
      await audit(trx, "booking.activated", bookingId, null, "system", pickupAt, { seeded: true });
      await event("vehicle_handed_over", "green", "Vehicle handed over", "merchant", pickupAt);
    }
    if (returned) await event("vehicle_returned", "green", "Vehicle returned", "merchant", dropoffAt);
  } else if (outcome === "cancelled") {
    await audit(trx, "booking.withdrawn", bookingId, renter.id, "user", decidedAt, { seeded: true });
  }
  await mark(trx, BOOKING_MARK, "booking", bookingId, day);
  return outcome;
}

// ---------------------------------------------------------------------
// Towing requests
// ---------------------------------------------------------------------

async function seedServices(trx: Knex.Transaction, day: string, isToday: boolean, now: Date, rnd: () => number, renters: Renter[]): Promise<number> {
  const count = Math.floor(rnd() * 4);
  let made = 0;
  for (let i = 0; i < count; i++) {
    const askedAt = at(day, 6 + Math.floor(rnd() * 15), Math.floor(rnd() * 60));
    const doneAt = plus(askedAt, (60 + Math.floor(rnd() * 180)) * 60_000);
    if (isToday && doneAt.getTime() > now.getTime()) continue;
    const renter = renters[Math.floor(rnd() * renters.length)];
    if (!renter) continue;
    const roll = rnd();
    const status = roll < 0.7 ? "completed" : roll < 0.85 ? "cancelled" : "declined";
    const id = generateId("serviceRequest");
    await trx("service_requests").insert({
      id,
      user_id: renter.id,
      reason: rnd() < 0.75 ? "mechanical_breakdown" : "accident",
      pickup_location: TOWNS[Math.floor(rnd() * TOWNS.length)] ?? "Nairobi",
      destination_location: TOWNS[Math.floor(rnd() * TOWNS.length)] ?? "Nairobi",
      // Not a real line; a seeded request is already closed, so nobody is called.
      contact_phone: "+254700000000",
      description: "Seeded request for the dashboard.",
      status,
      cancel_reason: status === "cancelled" ? "Sorted it another way" : null,
      decline_reason: status === "declined" ? "Outside the area we cover" : null,
      decided_at: doneAt,
      created_at: askedAt,
      updated_at: doneAt,
    });
    await mark(trx, SERVICE_MARK, "service_request", id, day);
    made++;
  }
  return made;
}

// ---------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------

/**
 * The `seed:hire` renters, adding any that are missing with that script's
 * own fields (`seed-hire.ts#ensureUser`): a `@cral-seed.test` address, no
 * phone, so nothing can text one. An existing account is left as it is.
 */
async function ensureRenters(): Promise<Renter[]> {
  const passwordHash = await hashPassword(process.env.SEED_HIRE_PASSWORD ?? "CralSeed2026!");
  const out: Renter[] = [];
  for (const r of RENTERS) {
    const email = `${r.key}${SEED_EMAIL_DOMAIN}`;
    const existing = (await db("users").where({ email }).first("id", "full_name")) as Renter | undefined;
    if (existing) {
      out.push(existing);
      continue;
    }
    const id = generateId("user");
    await db.transaction(async (trx) => {
      await trx("users").insert({
        id,
        email,
        password_hash: passwordHash,
        full_name: r.fullName,
        phone: null,
        phone_verified: false,
        two_factor_enabled: false,
        two_factor_phone: null,
        email_verified: true,
        roles: ["customer"],
        status: "active",
        terms_accepted_version: "2026-06-01",
        terms_accepted_at: new Date(Date.now() - 60 * DAY_MS),
      });
      await writeAuditEntry(trx, { actorId: null, actorType: "system", action: "seed.dashboard.renter", entityType: "user", entityId: id, after: { email } });
    });
    out.push({ id, full_name: r.fullName });
  }
  return out;
}

async function seed(): Promise<void> {
  const now = new Date();
  const renters = await ensureRenters();
  const rows = (await db("vehicles as v")
    .join("merchants as m", "m.id", "v.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
    .whereRaw("v.registration ~ ?", [SEED_PLATE_SQL_PATTERN])
    .where("v.status", "live")
    .where("v.hiring_unit", "day")
    .where("v.daily_rate_amount", ">", 0)
    .orderBy("v.registration")
    .select("v.id", "v.merchant_id", "v.daily_rate_amount", "v.pickup_address", "u.full_name as owner_name")) as Array<Omit<Vehicle, "busy">>;
  if (renters.length === 0 || rows.length === 0) refuse("no seed renters or day-rate seed vehicles here. Run `npm run seed:hire -w apps/api` first.");

  const taken = (await db("bookings")
    .whereIn(
      "vehicle_id",
      rows.map((r) => r.id),
    )
    .whereIn("status", ["confirmed", "active", "completed"])
    .select("vehicle_id", "pickup_at", "dropoff_at")) as Array<{ vehicle_id: string; pickup_at: Date; dropoff_at: Date }>;
  const vehicles: Vehicle[] = rows.map((r) => ({
    ...r,
    busy: taken.filter((t) => t.vehicle_id === r.id).map((t): [number, number] => [new Date(t.pickup_at).getTime(), new Date(t.dropoff_at).getTime()]),
  }));

  const doneHires = await seededDays("bookings", BOOKING_MARK);
  const doneServices = await seededDays("service_requests", SERVICE_MARK);
  const tally = { confirmed: 0, cancelled: 0, declined: 0, services: 0, days: 0 };

  for (let daysAgo = DAYS_BACK - 1; daysAgo >= 0; daysAgo--) {
    const day = nairobiDay(new Date(now.getTime() - daysAgo * DAY_MS));
    const isToday = daysAgo === 0;
    const rnd = sequence(Number(day.replace(/-/g, "")));
    const hires = bookedOn(day, daysAgo, rnd);
    await db.transaction(async (trx) => {
      if (!doneHires.has(day)) {
        for (let i = 0; i < hires; i++) {
          const outcome = await seedHire(trx, day, isToday, now, rnd, vehicles, renters);
          if (outcome) tally[outcome]++;
        }
        tally.days++;
      }
      if (!doneServices.has(day)) tally.services += await seedServices(trx, day, isToday, now, rnd, renters);
    });
  }
  say(`seed:dashboard: ${tally.days} days. Hires: ${tally.confirmed} confirmed and paid, ${tally.cancelled} withdrawn, ${tally.declined} declined. Towing requests: ${tally.services}.`);
  if (tally.days === 0) say("Every day was already seeded. Run with --clear first to start again.");
}

async function clear(): Promise<void> {
  const bookingIds = (await db("audit_log as a").join("bookings as t", "t.id", "a.entity_id").where("a.action", BOOKING_MARK).pluck("t.id")) as string[];
  const serviceIds = (await db("audit_log as a").join("service_requests as t", "t.id", "a.entity_id").where("a.action", SERVICE_MARK).pluck("t.id")) as string[];
  const paidOut = await db("payout_run_lines").whereIn("booking_id", bookingIds).first("id");
  if (paidOut) refuse("a seeded hire is on a payout run; clear it by hand.");
  await db.transaction(async (trx) => {
    await trx("bookings").whereIn("id", bookingIds).update({ payment_request_id: null });
    await trx("payment_requests").whereIn("booking_id", bookingIds).where("provider", "console").delete();
    await trx("booking_events").whereIn("booking_id", bookingIds).delete();
    await trx("bookings").whereIn("id", bookingIds).delete();
    await trx("service_requests").whereIn("id", serviceIds).delete();
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "seed.dashboard.clear",
      entityType: "seed",
      entityId: "seed-dashboard",
      before: { bookings: bookingIds.length, service_requests: serviceIds.length },
    });
  });
  say(`seed:dashboard --clear: removed ${bookingIds.length} hires with their payments, and ${serviceIds.length} towing requests. Their audit rows stay.`);
}

async function main(): Promise<void> {
  assertSafeTarget();
  if (CLEAR) {
    await clear();
  } else if (DRY_RUN) {
    const hires = await seededDays("bookings", BOOKING_MARK);
    say(`Would seed the last ${DAYS_BACK} days of hires and towing requests. Days already seeded: ${hires.size}.`);
  } else {
    await seed();
  }
}

main()
  .then(() => 0)
  .catch((error: unknown) => {
    console.error("seed:dashboard failed:", error);
    return 1;
  })
  .then(async (code) => {
    await db.destroy().catch(() => undefined);
    process.exit(code);
  });
