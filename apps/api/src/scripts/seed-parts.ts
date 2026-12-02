import "../lib/load-env.js";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Knex } from "knex";
import { db } from "../db/client.js";
import { generateId } from "../lib/ids.js";
import { writeAuditEntry } from "../lib/audit.js";
import { createStorageAdapter, type StorageAdapter } from "../adapters/storage/index.js";
import { MERCHANTS, SEED_EMAIL_DOMAIN } from "./seed-hire-fleet.js";
import { PRODUCTS, SEED_SKU_PREFIX, SHOPS, type SeedProduct } from "./seed-parts-data.js";

/**
 * `npm run seed:parts -w apps/api [-- --dry-run | --clear | --server | --sample]`
 *
 * A browsable parts store for local dev: 4 live parts shops on `seed:hire`
 * merchants (Nairobi, Kiambu, Mombasa, Uasin Gishu) and 33 live products
 * across the CRAL categories, with fitments, prices, stock and delivery
 * fees. A few are low or out of stock so the merchant overview has
 * something to show. Run `seed:hire` first; this adds no accounts of its
 * own, and it needs the PT3 category and make/model lists (migrations).
 *
 * Each product has one photo of its own, `seed-assets/parts/NNN.jpg` for
 * `SEED-NNN`: free-licence (see `seed-assets/parts/CREDITS.md`), shipped in
 * the repo so the server never fetches from a random host, and checked to
 * be distinct so no two products share an image (owner's call 2026-12-02).
 * They show the kind of part, not the seller's actual item; these are demo
 * rows and nothing here fakes a check or a count.
 *
 * Safety, enforced before anything is read or written (the same as
 * `seed:drivers`):
 * - refuses `NODE_ENV=production`, any database but `cral_dev`/`cral_test`,
 *   a checkout under `/srv/cral/` (production), and a non-local database
 *   host unless `--server` is passed (the dev VPS run);
 * - only `@cral-seed.test` merchants get shops; products are found again
 *   by their `SEED-` SKU, so it is re-runnable; `--clear` removes exactly
 *   the shops and products this made, and refuses while any of them is in
 *   a checkout or an order.
 *
 * `--sample` (owner's call, 2026-12-03, `docs/decisions/admin-ops.md`
 * "Sample listings on production") is for production: it needs the
 * merchants a `seed:hire --sample` run made (`is_sample`), whose products
 * show tagged and are never sold - checkout lists `sample_listing`
 * (`lib/sample-listings.ts`). It may target any database and checkout.
 */

const __dirname = dirname(fileURLToPath(import.meta.url));
const PHOTOS_DIR = join(__dirname, "seed-assets", "parts");
const KEY_PREFIX = "seed-parts/";
const ALLOWED_DATABASES = ["cral_dev", "cral_test"];
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
const DAY_MS = 24 * 60 * 60 * 1000;

const args = new Set(process.argv.slice(2));
const DRY_RUN = args.has("--dry-run");
const CLEAR = args.has("--clear");
const SERVER = args.has("--server");
const SAMPLE = args.has("--sample");

// eslint-disable-next-line no-console
const say = (line = ""): void => console.log(line);

// ---------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------

function refuse(reason: string): never {
  console.error(`seed:parts refused: ${reason}`);
  process.exit(1);
}

function assertSafeTarget(): void {
  const known = new Set(["--dry-run", "--clear", "--server", "--sample"]);
  for (const a of args) if (!known.has(a)) refuse(`unknown option ${a}.`);
  if (DRY_RUN && CLEAR) refuse("pick one of --dry-run and --clear.");
  if (process.env.NODE_ENV === "production" && !SAMPLE) refuse("NODE_ENV is production. Production takes --sample runs only.");

  const raw = process.env.DATABASE_URL;
  if (!raw) refuse("DATABASE_URL is not set.");
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    refuse("DATABASE_URL is not a URL.");
  }
  const database = decodeURIComponent(url.pathname.replace(/^\//, ""));
  if (!SAMPLE && !ALLOWED_DATABASES.includes(database)) {
    refuse(`database "${database}" is not one of ${ALLOWED_DATABASES.join(", ")}.`);
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!LOCAL_HOSTS.includes(host) && !SERVER) {
    refuse(`database host "${host}" is not local. Pass --server for the dev VPS run.`);
  }

  for (const path of SAMPLE ? [] : [process.cwd(), __dirname]) {
    const p = resolve(path).replace(/\\/g, "/");
    if (p === "/srv/cral" || p.startsWith("/srv/cral/")) refuse(`running from the production checkout (${p}).`);
  }
}

// ---------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------

const daysAgo = (n: number): Date => new Date(Date.now() - n * DAY_MS);
const kesCents = (kes: number): number => kes * 100;
const pad = (n: number, width: number): string => String(n).padStart(width, "0");
const seedSku = (n: number): string => `${SEED_SKU_PREFIX}${pad(n, 3)}`;
const LOW_STOCK_DEFAULT = 2;

function stockAlert(p: SeedProduct): "none" | "low" | "out" {
  const threshold = p.lowStock ?? LOW_STOCK_DEFAULT;
  return p.stock <= 0 ? "out" : p.stock <= threshold ? "low" : "none";
}

let storage: StorageAdapter | null = null;
const getStorage = (): StorageAdapter => (storage ??= createStorageAdapter());

function storageLine(): string {
  const kind = process.env.STORAGE_ADAPTER ?? "local";
  if (kind === "b2") return `b2, bucket "${process.env.B2_BUCKET ?? "(unset)"}"`;
  return `local, ${resolve(process.env.STORAGE_LOCAL_DIR ?? "./.local-storage")}`;
}

/** Product `n`'s photo file, `001.jpg` for `SEED-001`. */
const photoName = (n: number): string => `${pad(n, 3)}.jpg`;

/** One photo per product, present and no two the same image, checked before any write. */
function loadPhotos(): Buffer[] {
  const seen = new Map<string, string>();
  return PRODUCTS.map((_, i) => {
    const name = photoName(i + 1);
    const path = join(PHOTOS_DIR, name);
    if (!existsSync(path)) refuse(`missing photo ${path}.`);
    const body = readFileSync(path);
    const hash = createHash("sha256").update(body).digest("hex");
    const twin = seen.get(hash);
    if (twin) refuse(`${name} is the same image as ${twin}; every product needs its own photo.`);
    seen.set(hash, name);
    return body;
  });
}

/** The seed's own products: a `SEED-` SKU on a `@cral-seed.test` merchant. */
function seededProductQuery(): Knex.QueryBuilder {
  return db("parts_products as p")
    .join("merchants as m", "m.id", "p.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
    .where("p.sku", "like", `${SEED_SKU_PREFIX}%`);
}

/** The seed's own shops: a parts outlet named in SHOPS on a seed merchant. */
function seededShopQuery(): Knex.QueryBuilder {
  return db("outlets as o")
    .join("merchants as m", "m.id", "o.merchant_id")
    .join("users as u", "u.id", "m.user_id")
    .where("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
    .where("o.kind", "parts")
    .whereIn(
      "o.name",
      SHOPS.map((s) => s.name),
    );
}

/** Checked before any write, so a bad row in the data file stops the run. */
function checkData(): void {
  const merchantKeys = new Set(MERCHANTS.map((m) => m.key));
  const shopMerchants = new Set(SHOPS.map((s) => s.merchant));
  for (const s of SHOPS) if (!merchantKeys.has(s.merchant)) refuse(`shop ${s.name} names unknown merchant ${s.merchant}.`);
  for (const [i, p] of PRODUCTS.entries()) {
    const at = `PRODUCTS row ${i + 1} (${p.title})`;
    if (!shopMerchants.has(p.merchant)) refuse(`${at}: merchant ${p.merchant} has no shop in SHOPS.`);
    if (p.price <= 0 || p.stock < 0) refuse(`${at}: price must be above 0 and stock 0 or more.`);
    if (!p.universal && !p.fits?.length) refuse(`${at}: give it fitments or mark it universal.`);
  }
}

// ---------------------------------------------------------------------
// Seed
// ---------------------------------------------------------------------

async function seed(): Promise<void> {
  const photos = loadPhotos();
  const counts = { shopsCreated: 0, shopsUpdated: 0, productsCreated: 0, productsUpdated: 0, fitments: 0, photosUploaded: 0 };
  const uploaded: string[] = [];

  try {
  await db.transaction(async (trx) => {
    const merchantRows = await trx("merchants as m")
      .join("users as u", "u.id", "m.user_id")
      .whereIn(
        "u.email",
        SHOPS.map((s) => `${s.merchant}${SEED_EMAIL_DOMAIN}`),
      )
      .whereNotNull("m.approved_at")
      .select("m.id", "u.email", "m.is_sample");
    // A sample run only adds to sample merchants, and a normal run only to
    // sellable ones: the two never mix on one database.
    if (merchantRows.some((r) => Boolean(r.is_sample) !== SAMPLE)) {
      throw new Error(
        SAMPLE
          ? "the seed merchants here are not samples - run seed:hire --sample first; nothing written."
          : "the seed merchants here are samples - pass --sample; nothing written.",
      );
    }
    const merchantIds = new Map(merchantRows.map((r) => [String(r.email).replace(SEED_EMAIL_DOMAIN, ""), r.id as string]));
    const missing = SHOPS.filter((s) => !merchantIds.has(s.merchant)).map((s) => s.merchant);
    if (missing.length) throw new Error(`run seed:hire first - no approved seed merchant for ${missing.join(", ")}; nothing written.`);

    // A SEED- SKU on someone else's product means the series isn't ours
    // alone on this database: stop rather than touch it.
    const foreign = await trx("parts_products as p")
      .join("merchants as m", "m.id", "p.merchant_id")
      .join("users as u", "u.id", "m.user_id")
      .whereNot("u.email", "like", `%${SEED_EMAIL_DOMAIN}`)
      .where("p.sku", "like", `${SEED_SKU_PREFIX}%`)
      .select("p.title");
    if (foreign.length) throw new Error(`${foreign.map((r) => r.title).join(", ")} use SEED- SKUs on a non-seed merchant; nothing written.`);

    // Reference lists, by slug and by "Make|Model".
    const categories = new Map(
      ((await trx("part_categories").whereNotNull("parent_id").select("id", "slug", "used_allowed")) as {
        id: string;
        slug: string;
        used_allowed: boolean;
      }[]).map((c) => [c.slug, c]),
    );
    const models = new Map(
      ((await trx("vehicle_models as md").join("vehicle_makes as mk", "mk.id", "md.make_id").select("md.id", "md.make_id", "mk.name as make", "md.name as model")) as {
        id: string;
        make_id: string;
        make: string;
        model: string;
      }[]).map((r) => [`${r.make}|${r.model}`, r]),
    );
    if (!categories.size || !models.size) throw new Error("the part categories or makes/models are empty - run the migrations first; nothing written.");

    // Shops.
    const shopIds = new Map<string, string>();
    for (const [i, s] of SHOPS.entries()) {
      const merchantId = merchantIds.get(s.merchant)!;
      const submittedAt = daysAgo(30 - i);
      const fields = {
        address: s.address,
        county: s.county,
        phone: null,
        opening_hours: s.openingHours,
        status: "live",
        reviewer_note: null,
        delivery_in_county_amount: s.deliveryInCounty === null ? null : kesCents(s.deliveryInCounty),
        delivery_in_county_currency: s.deliveryInCounty === null ? null : "KES",
        delivery_elsewhere_amount: s.deliveryElsewhere === null ? null : kesCents(s.deliveryElsewhere),
        delivery_elsewhere_currency: s.deliveryElsewhere === null ? null : "KES",
      };
      const existing = await trx("outlets").where({ merchant_id: merchantId, kind: "parts", name: s.name }).first("id");
      if (existing) {
        await trx("outlets").where({ id: existing.id }).update(fields);
        shopIds.set(s.merchant, existing.id as string);
        counts.shopsUpdated++;
      } else {
        const id = generateId("outlet");
        // No visit is recorded: `visited` must be backed by a real visit.
        await trx("outlets").insert({
          id,
          merchant_id: merchantId,
          kind: "parts",
          name: s.name,
          service_types: [],
          submitted_at: submittedAt,
          decided_at: new Date(submittedAt.getTime() + DAY_MS),
          ...fields,
        });
        shopIds.set(s.merchant, id);
        counts.shopsCreated++;
      }
    }

    // Products.
    const approvedAdded = new Map<string, number>();
    for (const [index, spec] of PRODUCTS.entries()) {
      const n = index + 1;
      const sku = seedSku(n);
      const merchantId = merchantIds.get(spec.merchant)!;
      const cat = categories.get(spec.category);
      if (!cat) throw new Error(`PRODUCTS row ${n}: no sub-category "${spec.category}"; nothing written.`);
      if (!cat.used_allowed && (spec.condition === "used" || spec.condition === "refurbished")) {
        throw new Error(`PRODUCTS row ${n}: ${spec.category} is new only; nothing written.`);
      }
      const fits = (spec.fits ?? []).map((f) => {
        const m = models.get(`${f.make}|${f.model}`);
        if (!m) throw new Error(`PRODUCTS row ${n}: no model ${f.make} ${f.model}; nothing written.`);
        return { ...f, make_id: m.make_id, model_id: m.id };
      });

      const submittedAt = daysAgo(25 - (index % 20));
      const liveAt = new Date(submittedAt.getTime() + DAY_MS - index * 60_000);
      const threshold = spec.lowStock ?? LOW_STOCK_DEFAULT;
      const fields = {
        outlet_id: shopIds.get(spec.merchant)!,
        category_id: cat.id,
        title: spec.title,
        brand: spec.brand ?? null,
        description: spec.description,
        condition: spec.condition,
        price_amount: kesCents(spec.price),
        price_currency: "KES",
        oem_numbers: spec.oem ?? [],
        universal_fit: spec.universal ?? false,
        low_stock_threshold: threshold,
        stock_alert: stockAlert(spec),
        status: "live",
        ops_paused: false,
        reviewer_note: null,
      };

      const existing = await trx("parts_products").where({ merchant_id: merchantId, sku }).first("id", "stock_reserved");
      let productId: string;
      if (existing) {
        productId = existing.id as string;
        // Stock is left as it is on a re-run: orders may have moved it.
        await trx("parts_products").where({ id: productId }).update(fields);
        await trx("parts_product_fitments").where({ product_id: productId }).delete();
        counts.productsUpdated++;
      } else {
        productId = generateId("partsProduct");
        // Its own millisecond-exact timestamps, so the newest-first cursor
        // never skips rows that tie inside one transaction.
        await trx("parts_products").insert({
          id: productId,
          merchant_id: merchantId,
          sku,
          created_at: new Date(submittedAt.getTime() - index * 60_000),
          stock_on_hand: spec.stock,
          stock_reserved: 0,
          submitted_at: submittedAt,
          decided_at: liveAt,
          first_approved_at: liveAt,
          live_at: liveAt,
          ...fields,
        });
        await trx("parts_stock_movements").insert({
          id: generateId("stockMovement"),
          product_id: productId,
          merchant_id: merchantId,
          kind: "adjust",
          on_hand_change: spec.stock,
          reserved_change: 0,
          on_hand_after: spec.stock,
          reserved_after: 0,
          reason: "Opening stock (seed)",
          actor_type: "system",
          actor_id: null,
          checkout_id: null,
        });
        approvedAdded.set(merchantId, (approvedAdded.get(merchantId) ?? 0) + 1);
        counts.productsCreated++;
      }

      // One photo of its own; a re-run finds it by its fixed key.
      const photoKey = `${KEY_PREFIX}${sku.toLowerCase()}/${photoName(n)}`;
      if (!(await trx("parts_product_photos").where({ product_id: productId, storage_key: photoKey }).first("id"))) {
        const body = photos[index]!;
        await getStorage().putObject({ key: photoKey, body, contentType: "image/jpeg" });
        uploaded.push(photoKey);
        await trx("parts_product_photos").insert({
          id: generateId("partsProductPhoto"),
          product_id: productId,
          merchant_id: merchantId,
          storage_key: photoKey,
          original_name: photoName(n),
          content_type: "image/jpeg",
          size_bytes: body.length,
          position: 0,
        });
        counts.photosUploaded++;
      }

      for (const f of fits) {
        await trx("parts_product_fitments").insert({
          id: generateId("partsFitment"),
          product_id: productId,
          make_id: f.make_id,
          model_id: f.model_id,
          year_from: f.from,
          year_to: f.to,
          engine: f.engine ?? null,
        });
        counts.fitments++;
      }
    }

    // Each new product was "approved" once, as Ops approval counts it.
    for (const [merchantId, added] of approvedAdded) {
      await trx("merchants").where({ id: merchantId }).increment("parts_approved_products", added);
    }

    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "seed.parts.run",
      entityType: "seed",
      entityId: "seed-parts",
      after: { ...counts, shops: SHOPS.length, products: PRODUCTS.length },
    });
  });
  } catch (error) {
    // The rows rolled back; take the files this run stored with them.
    for (const key of uploaded) await getStorage().deleteObject(key).catch(() => undefined);
    throw error;
  }

  say(`seed:parts done. Storage: ${storageLine()}.`);
  say(
    `Shops: ${counts.shopsCreated} added, ${counts.shopsUpdated} updated. ` +
      `Products: ${counts.productsCreated} added, ${counts.productsUpdated} updated; ${counts.fitments} fitments, ${counts.photosUploaded} photos uploaded.`,
  );
  await printDatabaseCounts();
}

/** Counts of what is in the database now, read back rather than assumed. */
async function printDatabaseCounts(): Promise<void> {
  const shops = await seededShopQuery().where("o.status", "live").count<{ count: string }[]>("* as count");
  const live = await seededProductQuery().where("p.status", "live").count<{ count: string }[]>("* as count");
  const alerts = await seededProductQuery()
    .groupBy("p.stock_alert")
    .select("p.stock_alert")
    .count<{ stock_alert: string; count: string }[]>("* as count");
  const byShop = await seededProductQuery()
    .join("outlets as o", "o.id", "p.outlet_id")
    .groupBy("o.name", "o.county")
    .select("o.name", "o.county")
    .count<{ name: string; county: string; count: string }[]>("* as count");
  say();
  say(`In the database: ${shops[0]?.count ?? 0} live seeded shops, ${live[0]?.count ?? 0} live seeded products.`);
  say(`Stock alerts: ${alerts.map((a) => `${a.stock_alert} ${a.count}`).join(", ")}`);
  for (const r of byShop) say(`  ${r.name.padEnd(24)} ${r.county.padEnd(12)} ${r.count}`);
  const withPhoto = await seededProductQuery()
    .whereExists(function () {
      this.select(db.raw("1")).from("parts_product_photos as ph").whereRaw("ph.product_id = p.id");
    })
    .count<{ count: string }[]>("* as count");
  say(`With a photo: ${withPhoto[0]?.count ?? 0}.`);
}

function printPlan(): void {
  const tally = (f: (p: SeedProduct) => string): string => {
    const t: Record<string, number> = {};
    for (const p of PRODUCTS) t[f(p)] = (t[f(p)] ?? 0) + 1;
    return Object.entries(t)
      .sort((a, b) => b[1] - a[1])
      .map(([k, n]) => `${k} ${n}`)
      .join(", ");
  };
  const db_ = new URL(process.env.DATABASE_URL!);
  say("seed:parts --dry-run: nothing written.");
  say(`Database: ${db_.pathname.slice(1)} on ${db_.hostname}`);
  say(`Would seed ${SHOPS.length} shops and ${PRODUCTS.length} products.`);
  say(`By shop:      ${tally((p) => SHOPS.find((s) => s.merchant === p.merchant)!.name)}`);
  say(`By condition: ${tally((p) => p.condition)}`);
  say(`Stock alerts: ${tally((p) => stockAlert(p))}`);
  say(`SKUs:         ${seedSku(1)} to ${seedSku(PRODUCTS.length)}`);
}

// ---------------------------------------------------------------------
// Clear
// ---------------------------------------------------------------------

async function clear(): Promise<void> {
  const products: { id: string; merchant_id: string; first_approved_at: Date | null }[] = await seededProductQuery().select(
    "p.id",
    "p.merchant_id",
    "p.first_approved_at",
  );
  const shops: { id: string }[] = await seededShopQuery().select("o.id");
  if (!products.length && !shops.length) {
    say("seed:parts --clear: nothing to clear.");
    return;
  }
  const productIds = products.map((p) => p.id);
  const photoKeys = (await db("parts_product_photos").whereIn("product_id", productIds).select("storage_key")).map((r) => r.storage_key as string);
  const shopIds = shops.map((s) => s.id);

  const inCheckouts = await db("checkout_items").whereIn("product_id", productIds).orWhereIn("outlet_id", shopIds).count<{ count: string }[]>("* as count");
  const inOrders = await db("orders").whereIn("outlet_id", shopIds).count<{ count: string }[]>("* as count");
  const quoted = await db("quote_request_outlets").whereIn("outlet_id", shopIds).count<{ count: string }[]>("* as count");
  const busy = Number(inCheckouts[0]?.count ?? 0) + Number(inOrders[0]?.count ?? 0) + Number(quoted[0]?.count ?? 0);
  if (busy) refuse("seeded shops or products are in checkouts, orders or quote requests. seed:parts never deletes those; clear them by hand first.");

  const approvedBy = new Map<string, number>();
  for (const p of products) if (p.first_approved_at) approvedBy.set(p.merchant_id, (approvedBy.get(p.merchant_id) ?? 0) + 1);

  await db.transaction(async (trx) => {
    // Photos, fitments, stock movements, review checks and reports go by cascade.
    await trx("parts_products").whereIn("id", productIds).delete();
    await trx("outlets").whereIn("id", shopIds).delete();
    for (const [merchantId, n] of approvedBy) {
      await trx("merchants")
        .where({ id: merchantId })
        .update({ parts_approved_products: trx.raw("GREATEST(parts_approved_products - ?, 0)", [n]) });
    }
    await writeAuditEntry(trx, {
      actorId: null,
      actorType: "system",
      action: "seed.parts.clear",
      entityType: "seed",
      entityId: "seed-parts",
      before: { shops: shopIds.length, products: productIds.length },
    });
  });
  // Storage after the commit, so the database never points at a missing file.
  let removed = 0;
  for (const key of photoKeys) {
    try {
      await getStorage().deleteObject(key);
      removed++;
    } catch (error) {
      console.error(`  could not delete ${key}: ${(error as Error).message}`);
    }
  }
  say(`seed:parts --clear: removed ${productIds.length} products, ${shopIds.length} shops, ${removed}/${photoKeys.length} photos.`);
}

// ---------------------------------------------------------------------

async function main(): Promise<void> {
  assertSafeTarget();
  checkData();
  if (DRY_RUN) {
    loadPhotos();
    printPlan();
    const existing = await seededProductQuery().count<{ count: string }[]>("* as count");
    say(`Already in the database: ${existing[0]?.count ?? 0} seeded products.`);
  } else if (CLEAR) {
    await clear();
  } else {
    await seed();
  }
  await db.destroy();
}

main().catch(async (error: unknown) => {
  console.error("seed:parts failed:", error);
  await db.destroy().catch(() => undefined);
  process.exit(1);
});
