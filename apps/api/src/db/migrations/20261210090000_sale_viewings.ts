import type { Knex } from "knex";
import { addId, addTimestamps } from "../schema-helpers.js";

/**
 * Phase 6 CS3c - viewing requests for cars for sale
 * (docs/plans/buy-and-sell-cars.md "How a viewing works",
 * docs/decisions/car-sales.md).
 *
 * A signed-in buyer with a verified phone asks to see a live car; the
 * seller confirms a date, time and place or declines. Only once it is
 * confirmed do the two see each other's phone. Several buyers may ask for
 * the same car; nothing is reserved.
 *
 * States: requested -> confirmed | declined | cancelled | lapsed, and
 * confirmed -> cancelled | done. `lapsed` after 7 days unanswered and
 * `done` once the viewing day has passed are set by the sweep
 * (jobs/sale-viewing-sweep.ts). A listing sold, withdrawn or taken down
 * closes its open requests as `cancelled` by `system`.
 *
 * One open request (requested or confirmed) per buyer per car: a partial
 * unique index, the same shape as one open report per buyer per listing.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable("sale_viewings", (table) => {
    addId(table);
    table.string("sale_listing_id", 34).notNullable().references("id").inTable("sale_listings").onDelete("CASCADE");
    table.string("merchant_id", 34).notNullable().references("id").inTable("merchants").onDelete("CASCADE");
    table.string("buyer_user_id", 34).notNullable().references("id").inTable("users").onDelete("CASCADE");

    // requested | confirmed | declined | cancelled | lapsed | done
    table.string("status", 12).notNullable().defaultTo("requested");
    table.date("preferred_day").notNullable();
    table.string("preferred_slot", 12).notNullable(); // morning | afternoon | evening
    table.text("message").nullable();

    table.timestamp("scheduled_at", { useTz: true }).nullable();
    table.string("place", 160).nullable();
    table.string("decline_reason", 300).nullable();
    table.string("cancelled_by", 10).nullable(); // buyer | seller | system
    table.string("cancel_reason", 300).nullable();

    table.timestamp("responded_at", { useTz: true }).nullable();
    table.timestamp("closed_at", { useTz: true }).nullable();

    addTimestamps(knex, table);
    table.index(["sale_listing_id", "created_at"]);
    table.index(["buyer_user_id", "created_at"]);
    table.index(["merchant_id", "status"]);
    table.index(["status", "created_at"]);
  });

  await knex.raw(`
    CREATE UNIQUE INDEX sale_viewings_one_open
    ON sale_viewings (sale_listing_id, buyer_user_id)
    WHERE status IN ('requested', 'confirmed')
  `);
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists("sale_viewings");
}
