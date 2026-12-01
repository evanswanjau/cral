import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Ops moderation of parts products (Phase 5 PT5, `docs/decisions/parts.md`,
 * "Moderation, reports and prohibited parts").
 *
 * - `parts_product_review_checks`: one answer per (product, item), the
 *   shape of `sale_listing_review_checks`. Items in `platform_settings`
 *   (`parts_review.checklist`). A person compares the photos and the
 *   listing; nothing is checked automatically.
 * - `parts_product_reports` (`ppr_`): a signed-in customer reports a live
 *   product. One open report per customer per product. Ops dismisses it or
 *   takes the product down, which closes every open report on it.
 * - `parts_products.first_approved_at`: set on a product's first approval,
 *   so `merchants.parts_approved_products` counts each product once (a
 *   re-review after an edit doesn't count again).
 * - `parts_products.ops_paused`: paused by "pause this seller's parts",
 *   not by the seller; lifting the pause puts exactly these back on sale.
 * - `merchants.parts_paused_at` / `_note` / `_by`: Ops has paused this
 *   seller's parts. While set the seller can't submit or resume products.
 */

const PARTS_CHECKLIST = [
  {
    id: "photos_this_part",
    group: "Photos",
    document: "photos",
    severity: "block",
    label: "Photos are of this part",
    help: "Real photos of the item for sale, not a catalogue or stock image only. Labels or part numbers visible where the part has them.",
    changes_phrase: "Add a clear photo of the actual part you're selling, with its label or part number showing.",
    reject_phrase: "The photos are not of the part being sold.",
  },
  {
    id: "title_category",
    group: "Listing",
    document: null,
    severity: "block",
    label: "Title and category match the part",
    help: "The title says what the part is, and it sits in the right sub-category.",
    changes_phrase: "The title or category doesn't match the part. Name it as a mechanic would and pick the matching sub-category.",
    reject_phrase: "The listing does not describe the part shown.",
  },
  {
    id: "condition_believable",
    group: "Listing",
    document: null,
    severity: "block",
    label: "Condition is believable",
    help: "New parts look new and boxed; \"genuine\" carries the carmaker's branding; a used part is described as used.",
    changes_phrase: "The condition you picked doesn't match the photos. Correct the condition or the photos.",
    reject_phrase: "The part is sold as genuine or new but the photos show otherwise.",
  },
  {
    id: "not_prohibited",
    group: "Listing",
    document: null,
    severity: "block",
    label: "Not a prohibited item",
    help: "Check the prohibited list in the merchant terms: no counterfeit branded parts, no used safety parts where the category is new only, nothing stolen or tampered.",
    changes_phrase: "CRAL doesn't list this item. See the prohibited items in the merchant terms.",
    reject_phrase: "This is a prohibited item.",
  },
  {
    id: "fitment_plausible",
    group: "Listing",
    document: null,
    severity: "flag",
    label: "Fitment looks right",
    help: "The cars listed are ones this kind of part plausibly fits, or it is marked universal only when it really is.",
    changes_phrase: "The cars listed don't look right for this part. Check the makes, models and years it fits.",
    reject_phrase: "",
  },
  {
    id: "price_plausible",
    group: "Listing",
    document: null,
    severity: "flag",
    label: "Price is plausible",
    help: "Not a lure (far below what the part costs) and not a typo (a zero too many).",
    changes_phrase: "Check the price: it looks like a typo.",
    reject_phrase: "",
  },
];

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("merchants", (table) => {
    table.timestamp("parts_paused_at", { useTz: true }).nullable();
    table.text("parts_paused_note").nullable();
    table.string("parts_paused_by", 34).nullable();
  });

  await knex.schema.alterTable("parts_products", (table) => {
    table.timestamp("first_approved_at", { useTz: true }).nullable();
    table.boolean("ops_paused").notNullable().defaultTo(false);
  });

  await knex.schema.createTable("parts_product_review_checks", (table) => {
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("item_id", 40).notNullable();
    table.string("result", 10).notNullable().defaultTo("pending"); // pending | pass | flag
    table.text("note").nullable();
    table.string("checked_by", 34).nullable(); // admin_users.id
    table.timestamp("checked_at", { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.primary(["product_id", "item_id"]);
  });

  await knex.schema.createTable("parts_product_reports", (table) => {
    addId(table);
    table.string("product_id", 34).notNullable().references("id").inTable("parts_products").onDelete("CASCADE");
    table.string("user_id", 34).nullable().references("id").inTable("users").onDelete("SET NULL");
    // counterfeit | wrong_category | prohibited | misleading | other
    table.string("reason", 20).notNullable();
    table.text("details").nullable();
    // open | dismissed | actioned
    table.string("status", 12).notNullable().defaultTo("open");
    table.string("handled_by", 34).nullable().references("id").inTable("admin_users").onDelete("SET NULL");
    table.timestamp("handled_at", { useTz: true }).nullable();
    table.text("handled_note").nullable();
    addTimestamps(knex, table);
    table.index(["status", "created_at"]);
    table.index(["product_id"]);
  });
  await knex.raw(`
    ALTER TABLE parts_product_reports ADD CONSTRAINT parts_product_reports_reason_check
      CHECK (reason IN ('counterfeit', 'wrong_category', 'prohibited', 'misleading', 'other'))
  `);
  await knex.raw(`
    ALTER TABLE parts_product_reports ADD CONSTRAINT parts_product_reports_status_check
      CHECK (status IN ('open', 'dismissed', 'actioned'))
  `);
  await knex.raw(`
    CREATE UNIQUE INDEX parts_product_reports_one_open
    ON parts_product_reports (product_id, user_id)
    WHERE status = 'open'
  `);

  await knex("platform_settings").insert({ key: "parts_review.checklist", value: JSON.stringify(PARTS_CHECKLIST) });
}

export async function down(knex: Knex): Promise<void> {
  await knex("platform_settings").where({ key: "parts_review.checklist" }).delete();
  await knex.schema.dropTableIfExists("parts_product_reports");
  await knex.schema.dropTableIfExists("parts_product_review_checks");
  await knex.schema.alterTable("parts_products", (table) => {
    table.dropColumn("first_approved_at");
    table.dropColumn("ops_paused");
  });
  await knex.schema.alterTable("merchants", (table) => {
    table.dropColumn("parts_paused_at");
    table.dropColumn("parts_paused_note");
    table.dropColumn("parts_paused_by");
  });
}
