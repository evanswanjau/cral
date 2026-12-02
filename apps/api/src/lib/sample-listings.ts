import { ApiError } from "@cral/types";
import type { Knex } from "knex";
import { db } from "../db/client.js";

/**
 * Sample listings (owner's call, 2026-12-03, `docs/decisions/admin-ops.md`,
 * "Sample listings on production").
 *
 * A merchant with `is_sample` is a demo account a `--sample` seed run made.
 * Its cars, drivers and parts are public so the store doesn't look empty,
 * always tagged "Sample listing", and nothing can be booked, quoted or
 * bought from them. This is the one server-side refusal every entry point
 * calls; the screen hiding the button is a courtesy, not the rule.
 */
export const SAMPLE_LISTING_MESSAGE = "This is a sample listing. It shows what CRAL offers and can't be booked or bought.";

export async function sampleMerchantIds(
  merchantIds: readonly string[],
  trx: Knex | Knex.Transaction = db,
): Promise<Set<string>> {
  const ids = [...new Set(merchantIds)].filter(Boolean);
  if (ids.length === 0) return new Set();
  const rows = await trx("merchants").whereIn("id", ids).where("is_sample", true).select("id");
  return new Set(rows.map((r: { id: string }) => r.id));
}

/** Throws 409 `sample_listing` when any of these merchants is a sample. */
export async function assertNotSample(merchantIds: readonly string[], trx: Knex | Knex.Transaction = db): Promise<void> {
  if ((await sampleMerchantIds(merchantIds, trx)).size > 0) {
    throw new ApiError({ status: 409, type: "conflict", code: "sample_listing", message: SAMPLE_LISTING_MESSAGE });
  }
}
