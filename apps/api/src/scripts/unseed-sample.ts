import "../lib/load-env.js";
import type { Knex } from "knex";
import { ulid } from "ulid";
import { db } from "../db/client.js";
import { writeAuditEntry } from "../lib/audit.js";
import { createStorageAdapter, type StorageAdapter } from "../adapters/storage/index.js";

/**
 * Removes the sample listings that `--sample` seed runs put on production
 * (`docs/decisions/admin-ops.md`, "Sample listings on production"), and
 * nothing else.
 *
 * `npm run unseed:sample -w apps/api` prints what would go (a dry run).
 * `npm run unseed:sample -w apps/api -- --confirm` deletes it.
 *
 * What counts as sample: every merchant with `merchants.is_sample`, and
 * the user behind it (a sample seller is a user made only for the seed,
 * with a random password nobody holds). Everything hanging off them goes
 * with them: most of it by `ON DELETE CASCADE` from `merchants`/`users`
 * (vehicles, drivers, documents, outlets, sale listings and their files,
 * viewings, records, events, checks, notifications, sessions); the tables
 * that RESTRICT are cleared here first, in FK order.
 *
 * Rules for real people's rows that touch a sample (2026-12-06):
 * - A real buyer's viewing request or sale record on a sample car goes with
 *   the listing (cascade). The car never existed.
 * - A real customer's cart line for a sample part is removed; the rest of
 *   the cart stays.
 * - A real person's notification about a sample item is removed, so no
 *   link points at something deleted.
 * - Anything that moved money - a booking, an order, a payout line - on a
 *   sample merchant should be impossible (the API refuses to book or sell a
 *   sample, `lib/sample-listings.ts`). If one exists the run stops and
 *   deletes nothing: that needs a person, not a script.
 *
 * Audit rows stay (append-only by trigger); the run writes one entry.
 * Stored files (documents, outlet photos, part photos, sale photos and
 * logbooks) are deleted after the transaction commits, so a rollback never
 * loses bytes a row still needs.
 */

export interface UnseedResult {
  merchants: number;
  users: number;
  counts: Record<string, number>;
  files: number;
  deleted: boolean;
}

class DryRun extends Error {}

const COUNTED: Array<[table: string, column: "merchant_id" | "user_id"]> = [
  ["vehicles", "merchant_id"],
  ["drivers", "merchant_id"],
  ["documents", "merchant_id"],
  ["outlets", "merchant_id"],
  ["parts_products", "merchant_id"],
  ["sale_listings", "merchant_id"],
  ["sale_viewings", "merchant_id"],
  ["sale_records", "merchant_id"],
  ["notifications", "merchant_id"],
  ["sessions", "user_id"],
];

async function idsWhere(trx: Knex.Transaction, table: string, column: string, values: string[]): Promise<string[]> {
  if (values.length === 0) return [];
  return (await trx(table).whereIn(column, values).select("id")).map((r: { id: string }) => r.id);
}

async function keysWhere(trx: Knex.Transaction, table: string, column: string, values: string[]): Promise<string[]> {
  if (values.length === 0) return [];
  return (await trx(table).whereIn(column, values).whereNotNull("storage_key").select("storage_key")).map(
    (r: { storage_key: string }) => r.storage_key,
  );
}

export async function removeSampleData(
  opts: { confirm: boolean; storage?: StorageAdapter; log?: (line: string) => void } = { confirm: false },
): Promise<UnseedResult> {
  const log = opts.log ?? (() => {});
  const result: UnseedResult = { merchants: 0, users: 0, counts: {}, files: 0, deleted: false };
  let keys: string[] = [];

  try {
    await db.transaction(async (trx) => {
      const merchants = await trx("merchants").where({ is_sample: true }).select("id", "user_id");
      const merchantIds = merchants.map((m: { id: string }) => m.id);
      const userIds = merchants.map((m: { user_id: string }) => m.user_id);
      result.merchants = merchantIds.length;
      result.users = userIds.length;
      if (merchantIds.length === 0) {
        log("No sample merchants. Nothing to do.");
        throw new DryRun();
      }

      // Money on a sample means something went wrong upstream: stop.
      const moneyChecks: Array<[string, Knex.QueryBuilder]> = [
        ["bookings on a sample merchant", trx("bookings").whereIn("merchant_id", merchantIds)],
        ["bookings hired by a sample user", trx("bookings").whereIn("hirer_id", userIds)],
        ["orders on a sample merchant", trx("orders").whereIn("merchant_id", merchantIds)],
        ["orders by a sample user", trx("orders").whereIn("user_id", userIds)],
        ["checkouts by a sample user", trx("checkouts").whereIn("user_id", userIds)],
        ["ratings by or about a sample user", trx("ratings").whereIn("rater_id", userIds).orWhereIn("ratee_id", userIds)],
        ["payout runs for a sample merchant", trx("payout_runs").whereIn("merchant_id", merchantIds)],
      ];
      const blockers: string[] = [];
      for (const [label, q] of moneyChecks) {
        const n = (await q.clone().count<{ n: string }[]>("* as n"))[0]?.n ?? 0;
        if (Number(n) > 0) blockers.push(`${n} ${label}`);
      }
      if (blockers.length) {
        throw new Error(`Stopped, nothing deleted. Found: ${blockers.join("; ")}. Look at these by hand first.`);
      }

      for (const [table, column] of COUNTED) {
        const values = column === "merchant_id" ? merchantIds : userIds;
        const n = (await trx(table).whereIn(column, values).count<{ n: string }[]>("* as n"))[0]?.n ?? 0;
        result.counts[table] = Number(n);
      }

      const productIds = await idsWhere(trx, "parts_products", "merchant_id", merchantIds);
      const subjectIds = [
        ...(await idsWhere(trx, "vehicles", "merchant_id", merchantIds)),
        ...(await idsWhere(trx, "drivers", "merchant_id", merchantIds)),
        ...(await idsWhere(trx, "outlets", "merchant_id", merchantIds)),
        ...(await idsWhere(trx, "sale_listings", "merchant_id", merchantIds)),
        ...productIds,
      ];

      keys = [
        ...(await keysWhere(trx, "documents", "merchant_id", merchantIds)),
        ...(await keysWhere(trx, "documents", "user_id", userIds)),
        ...(await keysWhere(trx, "outlet_photos", "merchant_id", merchantIds)),
        ...(await keysWhere(trx, "parts_product_photos", "merchant_id", merchantIds)),
        ...(await keysWhere(trx, "sale_listing_files", "merchant_id", merchantIds)),
      ];
      keys = [...new Set(keys)];
      result.files = keys.length;

      // RESTRICT tables first, in FK order.
      result.counts.checkout_items = productIds.length
        ? await trx("checkout_items").whereIn("product_id", productIds).delete()
        : 0;
      result.counts.checkout_shops = await trx("checkout_shops").whereIn("merchant_id", merchantIds).delete();
      await trx("parts_stock_movements").whereIn("merchant_id", merchantIds).delete();
      await trx("parts_product_photos").whereIn("merchant_id", merchantIds).delete();
      await trx("parts_products").whereIn("merchant_id", merchantIds).delete();
      // Real people's notifications about a sample item.
      result.counts.notifications_about_samples = subjectIds.length
        ? await trx("notifications")
            .whereIn("subject_id", subjectIds)
            .where((q) => q.whereNull("merchant_id").orWhereNotIn("merchant_id", merchantIds))
            .delete()
        : 0;

      // Vehicles before merchants: bookings.vehicle_id RESTRICTs, and the
      // guard above proved there are none, so this is order only.
      await trx("vehicles").whereIn("merchant_id", merchantIds).delete();
      await trx("merchants").whereIn("id", merchantIds).delete();
      await trx("users").whereIn("id", userIds).delete();

      await writeAuditEntry(trx, {
        actorId: null,
        actorType: "system",
        action: "sample_data.removed",
        // One run, not one merchant: audit_log.entity_id is NOT NULL, so the
        // run gets its own id; the merchant ids are in the seed's own docs.
        entityType: "sample_data_run",
        entityId: `run_${ulid()}`,
        before: { merchants: merchantIds.length, users: userIds.length, ...result.counts, files: keys.length },
        after: null,
      });

      if (!opts.confirm) throw new DryRun();
    });
    result.deleted = true;
  } catch (err) {
    if (!(err instanceof DryRun)) throw err;
    keys = [];
  }

  if (result.deleted && keys.length) {
    const storage = opts.storage ?? createStorageAdapter();
    let failed = 0;
    for (const key of keys) {
      try {
        await storage.deleteObject(key);
      } catch {
        failed += 1;
      }
    }
    if (failed) log(`${failed} of ${keys.length} stored files could not be deleted (rows are gone; files are orphans).`);
  }
  return result;
}

async function main(): Promise<void> {
  const args = new Set(process.argv.slice(2));
  const known = new Set(["--confirm"]);
  for (const a of args) if (!known.has(a)) throw new Error(`Unknown option ${a}. Use --confirm to delete.`);
  const confirm = args.has("--confirm");
  // A command-line report: stdout, not the console logger the lint rule guards.
  const say = (l: string) => process.stdout.write(`${l}
`);
  const r = await removeSampleData({ confirm, log: say });
  say(confirm ? "Deleted:" : "Dry run - nothing deleted. Would remove:");
  say(`  sample merchants: ${r.merchants}`);
  say(`  their users: ${r.users}`);
  for (const [table, n] of Object.entries(r.counts)) say(`  ${table}: ${n}`);
  say(`  stored files: ${r.files}`);
  if (!confirm && r.merchants > 0) say("Run again with --confirm to delete.");
}

if (process.argv[1] && /unseed-sample\.[tj]s$/.test(process.argv[1])) {
  main()
    .then(() => db.destroy())
    .catch(async (err) => {
      console.error((err as Error).message);
      await db.destroy();
      process.exit(1);
    });
}
