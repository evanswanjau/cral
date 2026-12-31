import type { Knex } from "knex";
import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { decodeCursor, encodeCursor } from "../../lib/pagination.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { notifyAdmins } from "../../lib/admin-notifications.js";
import type { BookingRow } from "../bookings/db-types.js";

/**
 * The Portal bell's reads (2026-12-17, `openapi/admin-notifications.yaml`).
 * Every read and write is the signed-in admin's own rows: an id that
 * belongs to someone else answers 404, the same as one that doesn't exist.
 *
 * The list is unread first, then newest first, on a keyset cursor (the
 * `encodeCursor`/`decodeCursor` pair from lib/pagination.ts; never offset).
 * The cursor's value is `u|<iso>` or `r|<iso>`: which half of the list the
 * last row sat in, and its time.
 */

export interface AdminNotificationRow {
  id: string;
  admin_id: string;
  kind: string;
  title: string;
  body: string | null;
  href: string;
  read_at: Date | null;
  created_at: Date;
  updated_at: Date;
}

export interface NotificationCtx {
  adminId: string;
  ip: string | null;
  requestId: string | null;
}

export function serialize(r: AdminNotificationRow) {
  return {
    id: r.id,
    kind: r.kind,
    title: r.title,
    body: r.body,
    href: r.href,
    read_at: r.read_at ? r.read_at.toISOString() : null,
    created_at: r.created_at.toISOString(),
  };
}

export type NotificationTab = "unread" | "all";

export async function listNotifications(adminId: string, q: { tab: NotificationTab; limit: number; cursor?: string | undefined; q?: string | undefined }) {
  const text = q.q ? `%${q.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : null;
  const mine = () => {
    const base = db<AdminNotificationRow>("admin_notifications").where({ admin_id: adminId });
    return text ? base.where((w) => w.whereILike("title", text).orWhereILike("body", text)) : base;
  };
  let qb = mine();
  if (q.tab === "unread") qb = qb.whereNull("read_at");

  const after = q.cursor ? decodeCursor(q.cursor) : null;
  if (after && typeof after.v === "string" && /^[ur]\|/.test(after.v)) {
    const half = after.v.slice(0, 1);
    const at = new Date(after.v.slice(2));
    const older = (w: Knex.QueryBuilder) => w.where("created_at", "<", at).orWhere((o) => o.where("created_at", "=", at).andWhere("id", "<", after.id));
    qb = qb.where((w) => {
      if (half === "u") {
        // Still in the unread half: older unread rows, then every read row.
        void w.where((u) => u.whereNull("read_at").andWhere((o) => older(o))).orWhereNotNull("read_at");
      } else {
        void w.whereNotNull("read_at").andWhere((o) => older(o));
      }
    });
  }

  const [rows, totalRow, unreadRow] = await Promise.all([
    qb
      .clone()
      .orderByRaw("(read_at is null) desc")
      .orderBy("created_at", "desc")
      .orderBy("id", "desc")
      .limit(q.limit + 1)
      .select("*") as Promise<AdminNotificationRow[]>,
    mine().count<{ count: string }[]>({ count: "*" }).first(),
    mine().whereNull("read_at").count<{ count: string }[]>({ count: "*" }).first(),
  ]);
  const has_more = rows.length > q.limit;
  const page = has_more ? rows.slice(0, q.limit) : rows;
  const last = page[page.length - 1];
  const next_cursor = has_more && last ? encodeCursor({ v: `${last.read_at ? "r" : "u"}|${last.created_at.toISOString()}`, id: last.id }) : null;
  const all = Number(totalRow?.count ?? 0);
  const unread = Number(unreadRow?.count ?? 0);
  return {
    items: page.map(serialize),
    total: q.tab === "unread" ? unread : all,
    counts: { unread, all },
    next_cursor,
    has_more,
  };
}

export async function unreadCount(adminId: string): Promise<number> {
  const row = await db("admin_notifications").where({ admin_id: adminId }).whereNull("read_at").count<{ count: string }[]>({ count: "*" }).first();
  return Number(row?.count ?? 0);
}

/** Marks one of the admin's own notifications read. Already read: unchanged, no audit row. */
export async function markRead(id: string, ctx: NotificationCtx) {
  return db.transaction(async (trx) => {
    const row = (await trx<AdminNotificationRow>("admin_notifications").where({ id, admin_id: ctx.adminId }).first()) as AdminNotificationRow | undefined;
    if (!row) {
      throw new ApiError({ status: 404, type: "not_found", code: "notification_not_found", message: "That notification doesn't exist." });
    }
    if (row.read_at) return serialize(row);
    const now = new Date();
    const [updated] = (await trx("admin_notifications").where({ id: row.id }).update({ read_at: now, updated_at: now }).returning("*")) as AdminNotificationRow[];
    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "admin_notification.read",
      entityType: "admin_notification",
      entityId: row.id,
      after: { read_at: now.toISOString() },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
    return serialize(updated!);
  });
}

/** Marks every unread notification of the admin's read. One audit row, with how many. */
export async function markAllRead(ctx: NotificationCtx): Promise<{ updated: number }> {
  return db.transaction(async (trx) => {
    const now = new Date();
    const updated = await trx("admin_notifications").where({ admin_id: ctx.adminId }).whereNull("read_at").update({ read_at: now, updated_at: now });
    if (updated > 0) {
      await writeAuditEntry(trx, {
        actorId: ctx.adminId,
        actorType: "admin",
        action: "admin_notification.read_all",
        entityType: "admin_user",
        entityId: ctx.adminId,
        after: { updated, read_at: now.toISOString() },
        requestId: ctx.requestId,
        ip: ctx.ip,
      });
    }
    return { updated };
  });
}

/**
 * Overdue pickups and returns (2026-12-17), run by the booking-expiry
 * sweep every 15 minutes. The rules are the Booking detail timeline's
 * (`apps/admin/src/lib/orders-view.ts`): a pickup is overdue while the
 * booking is `confirmed` past `pickup_at`; a return while it is `active`,
 * not returned, past `dropoff_at`. Each booking is said once per kind
 * (`once`), so the sweep can run as often as it likes.
 */
export async function notifyOverdueHandovers(now: Date = new Date()): Promise<number> {
  const [pickups, returns] = await Promise.all([
    // A pickup whose whole hire window has gone by is a no-show, a booking
    // matter, not a handover to chase (the merchant dashboard's rule too).
    db<BookingRow>("bookings").where({ status: "confirmed" }).where("pickup_at", "<", now).where("dropoff_at", ">", now).select("id", "ref", "pickup_at", "pickup_location"),
    db<BookingRow>("bookings").where({ status: "active" }).whereNull("returned_at").where("dropoff_at", "<", now).select("id", "ref", "dropoff_at", "dropoff_location"),
  ]);
  let written = 0;
  const at = (d: Date) =>
    new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Nairobi", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  for (const b of pickups) {
    written += await db.transaction((trx) =>
      notifyAdmins(trx, { kind: "pickup_overdue", title: `${b.ref} pickup overdue`, body: `Due ${at(b.pickup_at)} at ${b.pickup_location}.`, href: `/bookings/${b.id}`, once: true }),
    );
  }
  for (const b of returns) {
    written += await db.transaction((trx) =>
      notifyAdmins(trx, { kind: "return_overdue", title: `${b.ref} return overdue`, body: `Due back ${at(b.dropoff_at)} at ${b.dropoff_location}.`, href: `/bookings/${b.id}`, once: true }),
    );
  }
  return written;
}
