import type { Knex } from "knex";
import { z } from "zod";
import { db } from "../db/client.js";
import { applyCursor, toPaginatedResult } from "./pagination.js";

/**
 * What every Portal list on `DataTable` asks the API for (2026-12-16,
 * after the Bookings list): a search, a sort key and direction, a page
 * size, and, in the answer, the total under the filters and the count per
 * status under everything but the status. `limit` is the older name for
 * `pageSize`; either works.
 */
export const ListExtrasSchema = z.object({
  q: z.string().trim().min(2).max(80).optional(),
  dir: z.enum(["asc", "desc"]).optional(),
  cursor: z.string().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  pageSize: z.coerce.number().int().min(1).max(50).optional(),
});

/** `pageSize` wins over `limit`; 25 when neither is sent. */
export const pageLimit = (v: { limit?: number | undefined; pageSize?: number | undefined }): number => v.pageSize ?? v.limit ?? 25;

/** A search term as a LIKE pattern; `%` and `_` typed by Ops are matched literally. */
export const likeOf = (q: string): string => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** The ids of merchants whose name matches, for an `whereIn("merchant_id", ...)`. */
export function merchantIdsLike(like: string): Knex.QueryBuilder {
  return db("merchants")
    .select("id")
    .whereILike("company_name", like)
    .orWhereRaw("concat_ws(' ', first_name, surname) ILIKE ?", [like]);
}

/** The ids of users whose name, email or phone matches. */
export function userIdsLike(like: string): Knex.QueryBuilder {
  return db("users").select("id").whereILike("full_name", like).orWhereILike("email", like).orWhereILike("phone", like);
}

export interface PagedRows<R extends { id: string }> {
  data: R[];
  next_cursor: string | null;
  has_more: boolean;
  /** Rows under every filter, the status included. */
  total: number;
  /** Rows per status value under every filter but the status. */
  perStatus: Map<string, number>;
}

/**
 * One page plus the two counts, in parallel. `wide` is the query under
 * every filter but the status; `narrow` adds the status. Both are cloned,
 * never mutated.
 */
export async function pageWithCounts<R extends { id: string }>(
  wide: Knex.QueryBuilder,
  narrow: Knex.QueryBuilder,
  opts: { sortColumn: string; direction: "asc" | "desc"; limit: number; cursor?: string | undefined; statusColumn?: string },
): Promise<PagedRows<R>> {
  const statusColumn = opts.statusColumn ?? "status";
  const [rows, totalRow, grouped] = await Promise.all([
    applyCursor(narrow.clone(), {
      sortColumn: opts.sortColumn,
      direction: opts.direction,
      limit: opts.limit,
      ...(opts.cursor ? { cursor: opts.cursor } : {}),
    }).select("*") as Promise<R[]>,
    narrow.clone().clearSelect().clearOrder().count<{ count: string }[]>({ count: "*" }).first(),
    wide.clone().clearSelect().clearOrder().select(statusColumn).count({ count: "*" }).groupBy(statusColumn) as unknown as Promise<Array<Record<string, string | number>>>,
  ]);
  const page = toPaginatedResult(rows, opts.limit, opts.sortColumn as keyof R);
  const perStatus = new Map<string, number>();
  for (const g of grouped) perStatus.set(String(g[statusColumn]), Number(g.count));
  return { ...page, total: Number(totalRow?.count ?? 0), perStatus };
}

/** Folds per-status counts onto filter keys, each a set of statuses. */
export function countsFor<K extends string>(perStatus: Map<string, number>, filters: Record<K, readonly string[]>): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const k of Object.keys(filters) as K[]) out[k] = filters[k].reduce<number>((t, s) => t + (perStatus.get(s) ?? 0), 0);
  return out;
}
