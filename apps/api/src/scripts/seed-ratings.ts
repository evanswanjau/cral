import "../lib/load-env.js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import { db } from "../db/client.js";
import { generateId } from "../lib/ids.js";
import { writeAuditEntry } from "../lib/audit.js";
import { nextBookingRef } from "../lib/booking-ref.js";
import { computeBookingPricing } from "../lib/booking-pricing.js";
import { commissionRateFor, takeHome } from "../lib/commission.js";
import { nextOrderRef } from "../modules/garage/orders.js";
import { FLEET, MERCHANTS, RENTERS, SEED_EMAIL_DOMAIN, seedPlate } from "./seed-hire-fleet.js";
import { HIRES, PARTS_ORDERS, type SeedHire, type SeedPartsOrder } from "./seed-ratings-data.js";

/**
 * `npm run seed:ratings -w apps/api [-- --dry-run | --clear | --server]`
 *
 * Ratings on the seeded data (owner's call, 2026-12-10): completed hires
 * between `seed:hire` renters and merchants with a rating in one or both
 * directions, and completed parts orders with reviews. Run `seed:hire`
 * first, then `seed:parts` (without it the parts orders are skipped).
 *
 * Every star follows the real rules: a rating belongs to a completed hire
 * and is dated inside its 14-day window, a parts review belongs to a line
 * of a completed order. Some are left unrated. Averages and counts are
 * whatever the app works out from these rows; nothing is written as a count.
 *
 * Safety, enforced before anything is read or written: refuses
 * `NODE_ENV=production`, any database but `cral_dev`/`cral_test`, a checkout
 * under `/srv/cral/` (production), and a non-local database host unless
 * `--server` is passed (the dev VPS run). There is no `--sample` mode:
 * invented stars on production would be a fabricated trust signal.
 *
 * No money moves. Hires keep `deposit_released` false, so they are never
 * payable (`payouts/service.ts#payableBookings`). Completed parts orders do
 * count as owed, but seed merchants have no verified phone, so no run can
 * be cut for them; never give a seed merchant a phone.
 *
 * Each hire and order is marked by an `audit_log` row carrying its key, so
 * a re-run adds only what is missing and `--clear` removes exactly these.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const ALLOWED_DATABASES = ["cral_dev", "cral_test"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RATING_WINDOW_DAYS = 14;
const BOOKING_MARK = "seed.ratings.booking";
const ORDER_MARK = "seed.ratings.order";

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const CLEAR = args.has("--clear");
const SERVER = args.has("--server");

// eslint-disable-next-line no-console
const say = (line = ""): void => console.log(line);

function refuse(reason: string): never {
  console.error(`seed:ratings refused: ${reason}`);
  process.exit(1);
}

function assertSafeTarget(): void {
  const known = new Set(["--dry-run", "--clear", "--server"]);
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
  if (!ALLOWED_DATABASES.includes(database)) {
    refuse(`database "${database}" is not one of ${ALLOWED_DATABASES.join(", ")}.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!LOCAL_HOSTS.includes(host) && !SERVER) {
    refuse(`database host "${host}" is not local. Pass --server for the dev VPS run.`);
  }
  for (const path of [process.cwd(), __dirname]) {
    const p = resolve(path).replace(/\\/g, "/");
    if (p === "/srv/cral" || p.startsWith("/srv/cral/")) refuse(`running from the production checkout (${p}).`);
  }
}

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

/** 09:00 Nairobi, `n` days ago. */
function morning(n: number): Date {
  const d = new Date(Date.now() - n * DAY_MS);
  d.setUTCHours(6, 0, 0, 0);
  return d;
}
const plus = (d: Date, ms: number): Date => new Date(d.getTime() + ms);
const emailFor = (key: string): string => `${key}${SEED_EMAIL_DOMAIN}`;

/** Checked before any write, so a bad row in the data file stops the run. */
function checkData(): void {
  const renters = new Set(RENTERS.map((r) => r.key));
  const keys = new Set<string>();
  for (const row of [...HIRES, ...PARTS_ORDERS]) {
    if (keys.has(row.key)) refuse(`key ${row.key} is used twice.`);
    keys.add(row.key);
    if (!renters.has(row.renter)) refuse(`${row.key}: unknown renter ${row.renter}.`);
  }
  for (const h of HIRES) {
    const v = FLEET[h.vehicle];
    if (!v || v.price.unit !== "day" || v.price.quote) refuse(`${h.key}: FLEET row ${h.vehicle} is not priced per day.`);
    if (h.days < (v.minDays ?? 1)) refuse(`${h.key}: shorter than the car's minimum hire.`);
    // Rated up to two days after the return, so it must be further back than that.
    if (h.returned < 3 || h.returned >= RATING_WINDOW_DAYS) refuse(`${h.key}: return it 3 to 13 days ago.`);
    for (const other of HIRES) {
      if (other.key === h.key || (other.vehicle !== h.vehicle && other.renter !== h.renter)) continue;
      if (h.returned < other.returned + other.days && other.returned < h.returned + h.days) {
        refuse(`${h.key} and ${other.key} overlap.`);
      }
    }
  }
}

/** Keys this script already seeded whose row is still there (the audit row outlives `--clear`). */
async function seededKeys(trx: Knex | Knex.Transaction, table: "bookings" | "orders", action: string): Promise<Set<string>> {
  const rows = (await trx("audit_log as a")
    .join(`${table} as t`, "t.id", "a.entity_id")
    .where("a.action", action)
    .select(trx.raw(`a."after"->>'key' as key`))) as { key: string }[];
  return new Set(rows.map((r) => r.key));
}

async function mark(trx: Knex.Transaction, action: string, entityType: string, entityId: string, key: string): Promise<void> {
  await writeAuditEntry(trx, { actorId: null, actorType: "system", action, entityType, entityId, after: { key } });
}

// ---------------------------------------------------------------------
// Hires
// ---------------------------------------------------------------------

interface Person {
  id: string;
  full_name: string;
}

/** Adds one hire; returns why not when it was skipped. */
async function seedHire(trx: Knex.Transaction, h: SeedHire, renter: Person): Promise<string | null> {
  const plate = seedPlate(h.vehicle);
  const v = await trx("vehicles as v")
    .join("merchants as m", "m.id", "v.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .where("v.registration", plate)
    .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
    .first(
      "v.id",
      "v.merchant_id",
      "v.daily_rate_amount",
      "v.pickup_address",
      "v.submitted_at",
      "u.id as owner_id",
      "u.full_name as owner_name",
    );
  if (!v) return `${plate} is not in the database`;

  const pickupAt = morning(h.returned + h.days);
  const returnedAt = morning(h.returned);
  const bookedAt = plus(pickupAt, -DAY_MS);
  // Seeded listings went live a day after they were submitted.
  if (v.submitted_at && new Date(v.submitted_at).getTime() + DAY_MS > bookedAt.getTime()) return `${plate} was listed too recently`;
  const clash = await trx("bookings")
    .where({ vehicle_id: v.id })
    .whereIn("status", ["confirmed", "active", "completed"])
    .where("pickup_at", "<", returnedAt)
    .where("dropoff_at", ">", pickupAt)
    .first("ref");
  if (clash) return `${plate} was already out on ${clash.ref}`;

  const price = computeBookingPricing(Number(v.daily_rate_amount), h.days);
  const bookingId = generateId("booking");
  await trx("bookings").insert({
    id: bookingId,
    ref: await nextBookingRef(trx),
    merchant_id: v.merchant_id,
    vehicle_id: v.id,
    hirer_id: renter.id,
    status: "completed",
    pickup_at: pickupAt,
    dropoff_at: returnedAt,
    pickup_location: v.pickup_address,
    dropoff_location: v.pickup_address,
    rate_unit: "day",
    rate_quantity: h.days,
    gross_amount: price.gross.amount,
    commission_amount: price.commission.amount,
    merchant_net_amount: price.merchantNet.amount,
    deposit_amount: price.deposit.amount,
    payout_method: "mpesa",
    payout_detail: "Not set",
    payout_account_name: v.owner_name,
    has_pickup_condition_photos: true,
    returned_at: returnedAt,
    // Left unreleased with no release date, so it is never payable.
    deposit_released: false,
    deposit_release_at: null,
    rating_open_until: plus(returnedAt, RATING_WINDOW_DAYS * DAY_MS),
    created_at: bookedAt,
    updated_at: returnedAt,
  });

  const event = (kind: string, tone: string, label: string, body: string | null, actorType: string, at: Date) =>
    trx("booking_events").insert({
      id: generateId("bookingEvent"),
      booking_id: bookingId,
      merchant_id: v.merchant_id,
      kind,
      tone,
      label,
      body,
      actor_type: actorType,
      occurred_at: at,
      created_at: at,
    });
  await event("requested", "amber", "Request received", null, "hirer", bookedAt);
  await event("confirmed", "blue", "You accepted the booking", null, "merchant", plus(bookedAt, HOUR_MS));
  await event("vehicle_handed_over", "green", "Vehicle handed over", "Checked over together at pick-up.", "merchant", pickupAt);
  await event("vehicle_returned", "green", "Vehicle returned", "Checked over on return.", "merchant", returnedAt);

  const rate = (raterId: string, rateeId: string, rateeType: string, stars: number, comment: string | null, at: Date) =>
    trx("ratings").insert({
      id: generateId("review"),
      booking_id: bookingId,
      rater_id: raterId,
      ratee_id: rateeId,
      ratee_type: rateeType,
      stars,
      comment,
      created_at: at,
      updated_at: at,
    });
  if (h.renterSays) {
    const [stars, comment] = h.renterSays;
    await rate(renter.id, v.owner_id, "merchant", stars, comment, plus(returnedAt, 20 * HOUR_MS));
  }
  if (h.ownerSays) {
    const [stars, comment] = h.ownerSays;
    const at = plus(returnedAt, 30 * HOUR_MS);
    await rate(v.owner_id, renter.id, "hirer", stars, comment, at);
    await event("rated", "grey", `You rated ${renter.full_name} ${stars}/5`, comment, "merchant", at);
  }
  await mark(trx, BOOKING_MARK, "booking", bookingId, h.key);
  return null;
}

// ---------------------------------------------------------------------
// Parts orders
// ---------------------------------------------------------------------

interface ProductRow {
  id: string;
  sku: string;
  title: string;
  condition: string;
  price_amount: number;
  merchant_id: string;
  outlet_id: string;
}

/** Adds one collected parts order; returns why not when it was skipped. Stock is left alone. */
async function seedPartsOrder(trx: Knex.Transaction, o: SeedPartsOrder, renter: Person, rate: number): Promise<string | null> {
  const products = (await trx("parts_products as p")
    .join("merchants as m", "m.id", "p.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
    .where("p.status", "live")
    .whereIn(
      "p.sku",
      o.lines.map((l) => l.sku),
    )
    .select("p.id", "p.sku", "p.title", "p.condition", "p.price_amount", "p.merchant_id", "p.outlet_id")) as ProductRow[];
  const shop = products[0];
  if (!shop || products.length !== o.lines.length) return `${o.lines.map((l) => l.sku).join(", ")} not on sale (run seed:parts)`;
  if (products.some((p) => p.outlet_id !== shop.outlet_id)) return "its parts are from more than one shop";

  const completedAt = morning(o.completed);
  const paidAt = plus(completedAt, -2 * DAY_MS);
  const lines = o.lines.map((l) => {
    const product = products.find((p) => p.sku === l.sku);
    if (!product) throw new Error(`${o.key}: ${l.sku} is listed twice`);
    return { product, review: l.review, commission: product.price_amount - takeHome(product.price_amount, rate) };
  });
  const gross = lines.reduce((n, l) => n + l.product.price_amount, 0);
  const commission = lines.reduce((n, l) => n + l.commission, 0);

  const checkoutId = generateId("checkout");
  await trx("checkouts").insert({
    id: checkoutId,
    user_id: renter.id,
    status: "paid",
    items_amount: gross,
    delivery_amount: 0,
    total_amount: gross,
    reserved_until: plus(paidAt, HOUR_MS),
    paid_at: paidAt,
    closed_at: paidAt,
    created_at: paidAt,
    updated_at: paidAt,
  });
  await trx("checkout_shops").insert({
    id: generateId("checkoutShop"),
    checkout_id: checkoutId,
    merchant_id: shop.merchant_id,
    outlet_id: shop.outlet_id,
    fulfilment: "pickup",
    delivery_fee_amount: 0,
  });
  const orderId = generateId("order");
  await trx("orders").insert({
    id: orderId,
    ref: await nextOrderRef(trx, "part"),
    kind: "part",
    checkout_id: checkoutId,
    outlet_id: shop.outlet_id,
    merchant_id: shop.merchant_id,
    user_id: renter.id,
    status: "completed",
    gross_amount: gross,
    commission_amount: commission,
    merchant_net_amount: gross - commission,
    fulfilment: "pickup",
    delivery_fee_amount: 0,
    delivery_fee_currency: "KES",
    paid_at: paidAt,
    ready_at: plus(paidAt, DAY_MS),
    completed_at: completedAt,
    confirmed_by: "customer",
    created_at: paidAt,
    updated_at: completedAt,
  });
  for (const l of lines) {
    const item = {
      product_id: l.product.id,
      title: l.product.title,
      condition: l.product.condition,
      unit_price_amount: l.product.price_amount,
      qty: 1,
      line_amount: l.product.price_amount,
      commission_amount: l.commission,
    };
    await trx("checkout_items").insert({ id: generateId("checkoutItem"), checkout_id: checkoutId, outlet_id: shop.outlet_id, ...item });
    const itemId = generateId("orderItem");
    await trx("order_items").insert({
      id: itemId,
      order_id: orderId,
      ...item,
      merchant_net_amount: l.product.price_amount - l.commission,
      status: "ok",
    });
    if (!l.review) continue;
    const at = plus(completedAt, 26 * HOUR_MS);
    await trx("parts_product_reviews").insert({
      id: generateId("partsReview"),
      product_id: l.product.id,
      order_item_id: itemId,
      merchant_id: shop.merchant_id,
      user_id: renter.id,
      rating: l.review[0],
      body: l.review[1],
      created_at: at,
      updated_at: at,
    });
  }
  await mark(trx, ORDER_MARK, "order", orderId, o.key);
  return null;
}

// ---------------------------------------------------------------------
// Seed and clear
// ---------------------------------------------------------------------

async function seed(): Promise<void> {
  const rate = await commissionRateFor("parts");
  const skipped: string[] = [];
  let hires = 0;
  let orders = 0;
  await db.transaction(async (trx) => {
    const merchants = await trx("merchants as m")
      .join("users as u", "u.id", "m.user_id")
      .whereIn(
        "u.email",
        MERCHANTS.map((m) => emailFor(m.key)),
      )
      .select("m.is_sample");
    if (merchants.length !== MERCHANTS.length) throw new Error("run seed:hire first; nothing written.");
    if (merchants.some((m) => m.is_sample)) throw new Error("the seed merchants here are samples, which never get ratings; nothing written.");
    const people = (await trx("users")
      .whereIn(
        "email",
        RENTERS.map((r) => emailFor(r.key)),
      )
      .select("id", "email", "full_name")) as (Person & { email: string })[];
    const renters = new Map(people.map((p) => [p.email.replace(SEED_EMAIL_DOMAIN, ""), p]));
    const renterOf = (key: string): Person => {
      const found = renters.get(key);
      if (!found) throw new Error(`run seed:hire again - ${key} is missing; nothing written.`);
      return found;
    };

    const haveHires = await seededKeys(trx, "bookings", BOOKING_MARK);
    for (const h of HIRES) {
      if (haveHires.has(h.key)) continue;
      const why = await seedHire(trx, h, renterOf(h.renter));
      if (why) skipped.push(`${h.key}: ${why}`);
      else hires++;
    }
    const haveOrders = await seededKeys(trx, "orders", ORDER_MARK);
    for (const o of PARTS_ORDERS) {
      if (haveOrders.has(o.key)) continue;
      const why = await seedPartsOrder(trx, o, renterOf(o.renter), rate);
      if (why) skipped.push(`${o.key}: ${why}`);
      else orders++;
    }
  });
  say(`seed:ratings: added ${hires} of ${HIRES.length} hires and ${orders} of ${PARTS_ORDERS.length} parts orders.`);
  for (const s of skipped) say(`  skipped ${s}`);
}

async function clear(): Promise<void> {
  const marked = (table: "bookings" | "orders", action: string, customer: string) =>
    db(`${table} as t`)
      .join("audit_log as a", "a.entity_id", "t.id")
      .join("users as u", "u.id", `t.${customer}`)
      .where("a.action", action)
      .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`);
  const bookingIds = (await marked("bookings", BOOKING_MARK, "hirer_id").pluck("t.id")) as string[];
  const orderIds = (await marked("orders", ORDER_MARK, "user_id").pluck("t.id")) as string[];
  const checkoutIds = (await db("orders").whereIn("id", orderIds).pluck("checkout_id")) as string[];
  const paidOut = await db("payout_run_lines").whereIn("booking_id", bookingIds).orWhereIn("order_id", orderIds).first("id");
  if (paidOut) refuse("a seeded hire or order is on a payout run; clear it by hand.");

  await db.transaction(async (trx) => {
    // Ratings and events go with their booking, reviews with their order line.
    await trx("bookings").whereIn("id", bookingIds).delete();
    await trx("order_items").whereIn("order_id", orderIds).delete();
    await trx("orders").whereIn("id", orderIds).delete();
    await trx("checkouts").whereIn("id", checkoutIds).delete();
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "seed.ratings.clear",
      entityType: "seed",
      entityId: "seed-ratings",
      before: { bookings: bookingIds.length, orders: orderIds.length },
    });
  });
  say(`seed:ratings --clear: removed ${bookingIds.length} hires and ${orderIds.length} parts orders, with their ratings.`);
}

async function main(): Promise<void> {
  assertSafeTarget();
  checkData();
  if (CLEAR) {
    await clear();
  } else if (DRY_RUN) {
    const stars = HIRES.filter((h) => h.renterSays).length + HIRES.filter((h) => h.ownerSays).length;
    const reviews = PARTS_ORDERS.flatMap((o) => o.lines).filter((l) => l.review).length;
    say(`Would add ${HIRES.length} completed hires with ${stars} ratings, ${PARTS_ORDERS.length} parts orders with ${reviews} reviews.`);
    const hires = await seededKeys(db, "bookings", BOOKING_MARK);
    const orders = await seededKeys(db, "orders", ORDER_MARK);
    say(`Already in the database: ${hires.size} hires, ${orders.size} parts orders.`);
  } else {
    await seed();
  }
}

main()
  .then(() => 0)
  .catch((error: unknown) => {
    console.error("seed:ratings failed:", error);
    return 1;
  })
  .then(async (code) => {
    await db.destroy().catch(() => undefined);
    // The order helpers pull in modules that can hold a Redis connection open.
    process.exit(code);
  });
