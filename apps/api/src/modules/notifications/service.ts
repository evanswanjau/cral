import { ApiError, type PaginatedResult } from "@cral/types";
import { db } from "../../db/client.js";
import { generateId } from "../../lib/ids.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_ORDER,
  NOTIFICATION_KIND,
  categoryLocksSms,
  kindForCategory,
  notify,
} from "../../lib/notifications.js";
import { getOrCreateMerchant, type RequestContext } from "../merchant/service.js";
import { EXPIRING_WITHIN_DAYS } from "../vehicles/service.js";
import type { DriverRow, VehicleRow } from "../merchant/db-types.js";
import type {
  NotificationCategory,
  NotificationKind,
  NotificationPreferenceRow,
  NotificationRow,
} from "./db-types.js";
import type { ListNotificationsQuery, NotificationFilter, UpdateNotificationPreferencesInput } from "./schemas.js";

const RETENTION_DAYS = 90;

/** Filter -> the feed `kind` it narrows to (`all` / `unread` narrow differently). */
const FILTER_KIND: Record<Exclude<NotificationFilter, "all" | "unread">, NotificationKind> = {
  bookings: "hire",
  money: "money",
  documents: "doc",
  ratings: "rate",
};

function notFound(): never {
  throw new ApiError({
    status: 404,
    type: "not_found",
    code: "notification_not_found",
    message: "That notification isn't on your account.",
  });
}

// ---------------------------------------------------------------------
// Serialization
// ---------------------------------------------------------------------

/**
 * The row's "{{cta}} ›" link — label and a client-relative href. A renter's
 * row (`user_id` set) links into the customer portal's own routes
 * (`/bookings/:id`), which happen to share the same path text as the
 * merchant portal's `/bookings/:id` for the same booking, but the two apps
 * are separate origins with separate route maps.
 */
function ctaFor(row: NotificationRow): { cta: string; cta_href: string } | null {
  const bookingHref = (id: string) => `/bookings/${id}`;
  if (row.category === "rating" && row.subject_type === "booking" && row.subject_id) {
    return { cta: "Rate back", cta_href: bookingHref(row.subject_id) };
  }
  switch (row.subject_type) {
    case "booking":
      return row.subject_id ? { cta: "Open booking", cta_href: bookingHref(row.subject_id) } : null;
    case "vehicle":
      return row.subject_id ? { cta: "Open vehicle", cta_href: `/vehicles/${row.subject_id}` } : null;
    case "driver":
      return row.subject_id ? { cta: "Open driver", cta_href: `/drivers/${row.subject_id}` } : null;
    case "garage_request":
      // Same path in both apps: the customer's request page and the merchant's quote screen.
      return row.subject_id ? { cta: row.user_id ? "See quotes" : "Open request", cta_href: `/garage/requests/${row.subject_id}` } : null;
    case "garage_order":
      // Same path in both apps: the customer's order page and the garage's job screen.
      return row.subject_id ? { cta: "Open job", cta_href: `/garage/orders/${row.subject_id}` } : null;
    case "outlet":
      return row.subject_id ? { cta: "Open premises", cta_href: `/premises/${row.subject_id}` } : null;
    case "sale_listing":
      return row.subject_id ? { cta: "Open listing", cta_href: `/sales/${row.subject_id}` } : null;
    case "sale_viewing":
      // No longer raised (owner, 2026-12-10); a buyer's old row opens cars for sale.
      return { cta: "See cars for sale", cta_href: "/buy" };
    case "parts_product":
      return row.subject_id ? { cta: "Open product", cta_href: `/products/${row.subject_id}` } : null;
    case "parts_order":
      // Same path in both apps: the customer's order page and the shop's.
      return row.subject_id ? { cta: "Open order", cta_href: `/parts-orders/${row.subject_id}` } : null;
    case "payout_run":
      return row.subject_id ? { cta: "Open payout", cta_href: `/payouts/${row.subject_id}` } : null;
    case "merchant":
      return { cta: "Open settings", cta_href: "/settings/notifications" };
    case "document":
      // A rejected account document: straight to the row to replace it.
      return { cta: "Upload a new one", cta_href: "/settings?tab=business" };
    case "invoice":
      return { cta: "Pay the fee", cta_href: "/sales/fees" };
    default:
      return null;
  }
}

/**
 * Exported as `serializeNotification` so the dashboard's activity list is
 * literally the same rows the feed renders, CTA hrefs and all - not a
 * second, drifting shape for the same data.
 */
export function serialize(row: NotificationRow) {
  const kind = NOTIFICATION_KIND[row.kind];
  return {
    id: row.id,
    category: row.category,
    kind: row.kind,
    group: kind.group,
    icon: kind.icon,
    title: row.title,
    body: row.body,
    ref: row.ref,
    subject_type: row.subject_type,
    subject_id: row.subject_id,
    occurred_at: row.occurred_at.toISOString(),
    read: row.read_at !== null,
    ...(ctaFor(row) ?? {}),
  };
}

// ---------------------------------------------------------------------
// Feed
// ---------------------------------------------------------------------

/** Exactly one of the two - a merchant's own feed, or a renter's. */
type Owner = { merchant_id: string } | { user_id: string };

async function filterCounts(owner: Owner) {
  const byKind = await db<NotificationRow>("notifications")
    .where(owner)
    .groupBy("kind")
    .select("kind")
    .count<{ kind: NotificationKind; count: string }[]>("id as count");
  const kindCount = new Map(byKind.map((r) => [r.kind, Number(r.count)]));

  const unreadRow = await db<NotificationRow>("notifications")
    .where(owner)
    .whereNull("read_at")
    .count<{ count: string }[]>("id as count");
  const unread = Number(unreadRow[0]?.count ?? 0);
  const all = [...kindCount.values()].reduce((sum, n) => sum + n, 0);

  return {
    all,
    unread,
    bookings: kindCount.get("hire") ?? 0,
    money: kindCount.get("money") ?? 0,
    documents: kindCount.get("doc") ?? 0,
    ratings: kindCount.get("rate") ?? 0,
  };
}

async function listNotificationsFor(owner: Owner, query: ListNotificationsQuery) {
  let base = db<NotificationRow>("notifications").where(owner);
  if (query.filter === "unread") base = base.whereNull("read_at");
  else if (query.filter !== "all") base = base.where("kind", FILTER_KIND[query.filter]);

  const rows = await applyCursor(base.select("*"), {
    sortColumn: "occurred_at",
    direction: "desc",
    limit: query.limit,
    ...(query.cursor ? { cursor: query.cursor } : {}),
  });
  const page: PaginatedResult<NotificationRow> = toPaginatedResult(rows, query.limit, "occurred_at");

  const counts = await filterCounts(owner);

  // The urgent banner surfaces the first unread booking request.
  const urgentRow = await db<NotificationRow>("notifications")
    .where({ ...owner, category: "booking" })
    .whereNull("read_at")
    .orderBy("occurred_at", "desc")
    .orderBy("id", "desc")
    .first();

  return {
    data: page.data.map(serialize),
    next_cursor: page.next_cursor,
    has_more: page.has_more,
    counts,
    unread: counts.unread,
    urgent: urgentRow ? serialize(urgentRow) : null,
  };
}

async function markNotificationReadFor(owner: Owner, notificationId: string) {
  const updated = await db<NotificationRow>("notifications")
    .where({ ...owner, id: notificationId })
    .whereNull("read_at")
    .update({ read_at: new Date(), updated_at: new Date() });
  if (updated === 0) {
    const exists = await db<NotificationRow>("notifications").where({ ...owner, id: notificationId }).first();
    if (!exists) notFound();
  }
  return { unread: (await filterCounts(owner)).unread };
}

async function markAllNotificationsReadFor(owner: Owner) {
  const now = new Date();
  const updated = await db<NotificationRow>("notifications")
    .where(owner)
    .whereNull("read_at")
    .update({ read_at: now, updated_at: now });
  return { marked: updated, unread: 0 };
}

export async function listNotifications(userId: string, query: ListNotificationsQuery) {
  const merchant = await getOrCreateMerchant(userId);
  return listNotificationsFor({ merchant_id: merchant.id }, query);
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const merchant = await getOrCreateMerchant(userId);
  return markNotificationReadFor({ merchant_id: merchant.id }, notificationId);
}

export async function markAllNotificationsRead(userId: string) {
  const merchant = await getOrCreateMerchant(userId);
  return markAllNotificationsReadFor({ merchant_id: merchant.id });
}

// ---------------------------------------------------------------------
// The renter's own feed - Migration B, docs/plans/customer-portal.md C8.
// Renters have no channel preferences or quiet hours (no Settings screen
// for it yet), so this is in-app only; email for the events that generate
// these rows is sent inline at the call site, same pattern the merchant
// side used before this table supported a renter owner at all.
// ---------------------------------------------------------------------

export async function listMyNotifications(userId: string, query: ListNotificationsQuery) {
  return listNotificationsFor({ user_id: userId }, query);
}

export async function markMyNotificationRead(userId: string, notificationId: string) {
  return markNotificationReadFor({ user_id: userId }, notificationId);
}

export async function markAllMyNotificationsRead(userId: string) {
  return markAllNotificationsReadFor({ user_id: userId });
}

// ---------------------------------------------------------------------
// Preferences
// ---------------------------------------------------------------------

export async function getNotificationPreferences(userId: string) {
  const merchant = await getOrCreateMerchant(userId);
  const rows = await db<NotificationPreferenceRow>("notification_preferences").where({ merchant_id: merchant.id });
  const byCategory = new Map(rows.map((r) => [r.category, r]));

  return {
    categories: NOTIFICATION_CATEGORY_ORDER.map((category) => {
      const meta = NOTIFICATION_CATEGORIES[category];
      const row = byCategory.get(category);
      return {
        category,
        label: meta.label,
        body: meta.body,
        kind: kindForCategory(category),
        sms: (row ? row.sms : meta.default.sms) || categoryLocksSms(category),
        email: row ? row.email : meta.default.email,
        locked: meta.locked,
      };
    }),
  };
}

export async function updateNotificationPreferences(
  userId: string,
  input: UpdateNotificationPreferencesInput,
  ctx: RequestContext,
) {
  const merchant = await getOrCreateMerchant(userId);

  // A locked channel arriving switched off is a client bug — the design
  // renders the toggle as visibly locked. Reject rather than coerce.
  for (const row of input.categories) {
    const meta = NOTIFICATION_CATEGORIES[row.category as NotificationCategory];
    if (meta.locked.includes("sms") && !row.sms) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "channel_locked",
        message: `"${meta.label}" always sends by SMS — that channel can't be turned off.`,
        field: `categories.${row.category}.sms`,
      });
    }
    if (meta.locked.includes("email") && !row.email) {
      throw new ApiError({
        status: 422,
        type: "validation_error",
        code: "channel_locked",
        message: `"${meta.label}" always sends by email — that channel can't be turned off.`,
        field: `categories.${row.category}.email`,
      });
    }
  }

  await db.transaction(async (trx) => {
    // Upsert on the (merchant_id, category) unique index rather than
    // select-then-insert: two saves racing each other would otherwise turn
    // the constraint into a 500.
    for (const row of input.categories) {
      await trx("notification_preferences")
        .insert({
          id: generateId("notificationPreference"),
          merchant_id: merchant.id,
          category: row.category,
          sms: row.sms,
          email: row.email,
          updated_at: new Date(),
        })
        .onConflict(["merchant_id", "category"])
        .merge(["sms", "email", "updated_at"]);
    }

    await writeAuditEntry(trx, {
      actorId: userId,
      actorType: "user",
      action: "notification_preferences.updated",
      entityType: "merchant",
      entityId: merchant.id,
      after: { categories: input.categories },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });
  });

  return getNotificationPreferences(userId);
}

// ---------------------------------------------------------------------
// Retention + a real generator (insurance / inspection expiry)
// ---------------------------------------------------------------------

/**
 * Deletes notifications older than the 90-day retention window. Called from
 * the daily 10:00 Nairobi reminder sweep so the feed footer's "Kept for 90
 * days" is enforced, not just claimed.
 */
export async function purgeExpiredNotifications(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - RETENTION_DAYS * 24 * 60 * 60 * 1000);
  return db<NotificationRow>("notifications").where("occurred_at", "<", cutoff).delete();
}

/**
 * Writes an "insurance expiring" notification for every live/paused vehicle
 * whose cover lapses within 30 days and hasn't already been flagged this
 * cycle. Unlike most notification sources this one is a real generator
 * today — `vehicles.insurance_expiry` is real merchant data, not a
 * dev-seed fixture. Also run from the daily sweep.
 */
export async function runExpiryNotificationSweep(now: Date = new Date()): Promise<number> {
  // Same horizon the vehicles service uses to call a document `expiring`, so
  // the dashboard card and this notification always describe the same set.
  const horizon = new Date(now.getTime() + EXPIRING_WITHIN_DAYS * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  const today = now.toISOString().slice(0, 10);

  const vehicles = await db<VehicleRow>("vehicles")
    .whereIn("status", ["live", "paused"])
    .whereNotNull("insurance_expiry")
    .where("insurance_expiry", ">=", today)
    .where("insurance_expiry", "<=", horizon)
    .select("*");

  // Collected per merchant as we go, so the post-commit enqueue delivers
  // exactly the rows this sweep wrote. An earlier version re-queried by a
  // `created_at >= now - 60s` window instead, which was wrong twice over:
  // it wasn't merchant-scoped (a concurrent writer's expiry rows would be
  // enqueued a second time), and `now` is a parameter — pass anything but
  // the current instant and the window matches nothing, or everything.
  const writtenByMerchant = new Map<string, string[]>();

  for (const vehicle of vehicles) {
    // One flag per vehicle per 30-day run of the window — a row inside the
    // retention horizon for this vehicle+category is enough to skip.
    const already = await db<NotificationRow>("notifications")
      .where({ merchant_id: vehicle.merchant_id, category: "expiry", subject_id: vehicle.id })
      .where("occurred_at", ">=", new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000))
      .first();
    if (already) continue;

    const expiry = vehicle.insurance_expiry as string;
    const days = Math.max(
      0,
      Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000),
    );
    const when = new Date(`${expiry}T00:00:00.000Z`).toLocaleDateString("en-GB", {
      timeZone: "UTC",
      day: "numeric",
      month: "long",
      year: "numeric",
    });

    const id = await db.transaction(async (trx) =>
      notify(trx, {
        merchantId: vehicle.merchant_id,
        category: "expiry",
        title: `Insurance expires in ${days} ${days === 1 ? "day" : "days"} · ${vehicle.registration}`,
        body: `Cover lapses ${when}. Upload the renewal and the listing keeps taking bookings without a break.`,
        ref: vehicle.registration,
        subjectType: "vehicle",
        subjectId: vehicle.id,
      }),
    );
    writtenByMerchant.set(vehicle.merchant_id, [
      ...(writtenByMerchant.get(vehicle.merchant_id) ?? []),
      id,
    ]);
  }

  // Drivers' licences, on the same horizon and the same once-per-30-days
  // rule (owner's call, 2026-10-18 - docs/plans/drivers.md). An expired
  // licence is already unbookable (the catalog filters on it); this is the
  // warning before that happens.
  const drivers = await db<DriverRow>("drivers")
    .whereIn("status", ["live", "paused"])
    .where("licence_expiry", ">=", today)
    .where("licence_expiry", "<=", horizon)
    .select("*");
  for (const driver of drivers) {
    const already = await db<NotificationRow>("notifications")
      .where({ merchant_id: driver.merchant_id, category: "expiry", subject_id: driver.id })
      .where("occurred_at", ">=", new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000))
      .first();
    if (already) continue;

    const expiry = String(driver.licence_expiry).slice(0, 10);
    const days = Math.max(
      0,
      Math.round((Date.parse(`${expiry}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000),
    );
    const id = await db.transaction(async (trx) =>
      notify(trx, {
        merchantId: driver.merchant_id,
        category: "expiry",
        title: `Driving licence expires in ${days} ${days === 1 ? "day" : "days"} · ${driver.full_name}`,
        body: "Upload the renewed licence and update its expiry date, or this driver stops taking bookings when it lapses.",
        ref: driver.full_name,
        subjectType: "driver",
        subjectId: driver.id,
      }),
    );
    writtenByMerchant.set(driver.merchant_id, [...(writtenByMerchant.get(driver.merchant_id) ?? []), id]);
  }

  // Enqueue after the writes are committed, per lib/notifications.ts.
  // Imported lazily to keep the job module out of this file's import graph
  // for tests that only exercise the pure sweep.
  if (writtenByMerchant.size > 0) {
    const { enqueueNotificationDelivery } = await import("../../jobs/notification-delivery.js");
    for (const [merchantId, ids] of writtenByMerchant) {
      await enqueueNotificationDelivery(merchantId, ids);
    }
  }

  return [...writtenByMerchant.values()].reduce((sum, ids) => sum + ids.length, 0);
}

export { RETENTION_DAYS };
