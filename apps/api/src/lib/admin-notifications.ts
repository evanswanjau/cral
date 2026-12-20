import type { Knex } from "knex";
import { ADMIN_NOTIFICATION_ACCESS, canOpenOps, type AdminNotificationKind, type AdminRole } from "@cral/types";
import { generateId } from "./ids.js";

/**
 * Staff notifications (the Portal bell, 2026-12-17). The writing half;
 * the reading half is `modules/admin-notifications`.
 *
 * `notifyAdmins` is called by the service that owns the event, with that
 * event's own transaction, so a notification exists exactly when its event
 * committed. It fans out at write time to the active admins whose role and
 * queue can open the page `href` points at (`ADMIN_NOTIFICATION_ACCESS`,
 * the same table as the menu and the Inbox, via `canOpenOps`), never to
 * everyone. The owner (`admin_super`) opens everything, so gets every kind.
 *
 * In-app only: no email, no SMS. Titles and bodies carry refs and names
 * Ops already sees on the linked page; never the commission percentage.
 */

export interface AdminNotificationInput {
  kind: AdminNotificationKind;
  title: string;
  body?: string | null;
  /** A Portal path, e.g. `/bookings/bkg_...`. */
  href: string;
  /** Leave this admin out (whoever did it does not need telling). */
  exceptAdminId?: string;
  /**
   * Write nothing to an admin who already has this kind for this `href`
   * (the overdue sweep runs every 15 minutes and must say it once).
   */
  once?: boolean;
}

interface AdminRecipientRow {
  id: string;
  role: AdminRole;
  assigned_queues: string[] | null;
}

/**
 * The admins who may open a notification of `kind`. Their rows stay locked
 * against deletion until `trx` ends (a key-share lock, which ordinary
 * updates pass), and one already being deleted is skipped rather than
 * waited for: otherwise an admin deleted between this read and the insert
 * breaks its foreign key and rolls back the booking or payout it reports.
 */
export async function recipientsFor(trx: Knex | Knex.Transaction, kind: AdminNotificationKind): Promise<string[]> {
  const access = ADMIN_NOTIFICATION_ACCESS[kind];
  const admins = (await trx("admin_users").where({ status: "active" }).select("id", "role", "assigned_queues").forKeyShare().skipLocked()) as AdminRecipientRow[];
  return admins.filter((a) => canOpenOps({ role: a.role, assigned_queues: a.assigned_queues ?? [] }, access)).map((a) => a.id);
}

/** Writes one row per recipient in `trx`. Returns how many were written. */
export async function notifyAdmins(trx: Knex | Knex.Transaction, input: AdminNotificationInput): Promise<number> {
  let ids = (await recipientsFor(trx, input.kind)).filter((id) => id !== input.exceptAdminId);
  if (ids.length === 0) return 0;
  if (input.once) {
    const already = (await trx("admin_notifications").whereIn("admin_id", ids).where({ kind: input.kind, href: input.href }).distinct("admin_id")) as Array<{ admin_id: string }>;
    const told = new Set(already.map((r) => r.admin_id));
    ids = ids.filter((id) => !told.has(id));
    if (ids.length === 0) return 0;
  }
  const title = input.title.slice(0, 200);
  await trx("admin_notifications").insert(
    ids.map((adminId) => ({
      id: generateId("adminNotification"),
      admin_id: adminId,
      kind: input.kind,
      title,
      body: input.body ?? null,
      href: input.href,
      read_at: null,
    })),
  );
  return ids.length;
}
