import type { Knex } from "knex";

/**
 * Vehicle insurance may be comprehensive or third party (owner's call,
 * 2026-12-10). It is still required and still expires.
 *
 * The Ops checklist's `ins_comp` item said "Cover is comprehensive, not
 * third-party", and a flag on it blocks approval. It keeps its id, so
 * answers already given still count, and now asks only that the paper is
 * motor insurance of either kind. The list in `platform_settings` is
 * edited item by item, never overwritten, because Ops can edit it.
 *
 * A flag given under the old rule goes back to "not answered", so a
 * reviewer looks again; their note stays. No document, document decision
 * or listing status is touched. The stored kind stays
 * `comprehensive_insurance`: it is a key, not a claim, and every word a
 * person reads says "Insurance".
 */

type Item = { id: string; label: string; help: string; changes_phrase: string } & Record<string, unknown>;

const KEY = "vehicle_review.checklist";
const ITEM = "ins_comp";

const EITHER = {
  label: "The paper is motor insurance, comprehensive or third party",
  help: "Either type is accepted. It is a certificate or cover note from an insurer, not a quote or a receipt.",
  changes_phrase:
    "The file you uploaded isn't a motor insurance certificate. Upload the current certificate or cover note; comprehensive or third party is fine.",
};

const COMPREHENSIVE_ONLY = {
  label: "Cover is comprehensive, not third-party",
  help: "The certificate says COMPREHENSIVE, not THIRD PARTY ONLY.",
  changes_phrase:
    "The insurance uploaded is third-party only. A vehicle on Cruz Ride Auto must carry comprehensive cover. Upload the comprehensive certificate.",
};

async function reword(knex: Knex, words: typeof EITHER): Promise<void> {
  const row = await knex("platform_settings").where({ key: KEY }).first("value");
  if (!Array.isArray(row?.value)) return;
  const value = (row.value as Item[]).map((item) => (item.id === ITEM ? { ...item, ...words } : item));
  await knex("platform_settings").where({ key: KEY }).update({ value: JSON.stringify(value), updated_at: knex.fn.now() });
}

export async function up(knex: Knex): Promise<void> {
  await reword(knex, EITHER);
  await knex("vehicle_review_checks")
    .where({ item_id: ITEM, result: "flag" })
    .update({ result: "pending", checked_at: null, updated_at: knex.fn.now() });
}

/** Puts the words back. A flag reset above stays reset: which ones is not recorded. */
export async function down(knex: Knex): Promise<void> {
  await reword(knex, COMPREHENSIVE_ONLY);
}
