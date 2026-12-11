import type { Knex } from "knex";
import { db } from "../db/client.js";

/**
 * One Inbox queue's figure (Phase 7 O1, `openapi/admin-inbox.yaml`): how
 * many rows are waiting and when the longest-waiting one started. Each
 * queue's module builds the query from its own "open" rule and calls this.
 */
export interface InboxCount {
  count: number;
  oldest_at: Date | null;
}

/**
 * `count(*)` and, when given, `min(<oldestExpr>)` over `qb` in one query.
 * `oldestExpr` is a column or SQL expression written in code (never input).
 */
export async function countWaiting(qb: Knex.QueryBuilder, oldestExpr: string | null): Promise<InboxCount> {
  const cols = [db.raw("count(*)::int as count")];
  if (oldestExpr) cols.push(db.raw(`min(${oldestExpr}) as oldest_at`));
  const row = (await qb.clone().clearSelect().clearOrder().select(cols).first()) as
    | { count: number | string; oldest_at?: Date | null }
    | undefined;
  return { count: Number(row?.count ?? 0), oldest_at: row?.oldest_at ?? null };
}
