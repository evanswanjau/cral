import type { Knex } from "knex";

/**
 * The Portal's Services and Payouts lists (2026-12-16, after the Bookings
 * list) sort and count on columns that had no index: a service request's
 * `created_at`, `status` and `quoted_amount`; a payout run's `created_at`,
 * `run_date`, `net_amount` and `status`.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable("service_requests", (table) => {
    table.index(["created_at"], "service_requests_created_at_idx");
    table.index(["status"], "service_requests_status_idx");
    table.index(["quoted_amount"], "service_requests_quoted_amount_idx");
  });
  await knex.schema.alterTable("payout_runs", (table) => {
    table.index(["created_at"], "payout_runs_created_at_idx");
    table.index(["run_date"], "payout_runs_run_date_idx");
    table.index(["net_amount"], "payout_runs_net_amount_idx");
    table.index(["status"], "payout_runs_status_idx");
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable("service_requests", (table) => {
    table.dropIndex(["created_at"], "service_requests_created_at_idx");
    table.dropIndex(["status"], "service_requests_status_idx");
    table.dropIndex(["quoted_amount"], "service_requests_quoted_amount_idx");
  });
  await knex.schema.alterTable("payout_runs", (table) => {
    table.dropIndex(["created_at"], "payout_runs_created_at_idx");
    table.dropIndex(["run_date"], "payout_runs_run_date_idx");
    table.dropIndex(["net_amount"], "payout_runs_net_amount_idx");
    table.dropIndex(["status"], "payout_runs_status_idx");
  });
}
