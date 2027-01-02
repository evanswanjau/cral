import { ApiError } from "@cral/types";
import { db } from "../../db/client.js";
import { encodeCursor, decodeCursor } from "../../lib/pagination.js";
import type { InboxCount } from "../../lib/inbox-count.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { emailAdapter } from "../../lib/adapters.js";
import { returnToPapers, startPayClockIfCleared } from "../../lib/booking-hold.js";
import { noticePayNow } from "../../lib/booking-notices.js";
import { enqueueRenterNotificationDelivery } from "../../jobs/notification-delivery.js";
import { emailHeading, emailLayout, emailMuted, emailParagraph } from "../../lib/email-templates.js";
import { createStorageAdapter } from "../../adapters/storage/index.js";
import { RENTER_DOC_KINDS, type RenterDocKind } from "../customer-account/schemas.js";
import { renterVerificationOf } from "../customer-account/service.js";
import type { DocumentRow } from "../merchant/db-types.js";

/**
 * The renter document review queue. Unlike the Merchants lens (a
 * directory over decisions made in admin-vehicles), this module IS the
 * decision path - `decideRenterDocument` is what `customer-bookings`'
 * `documents_required` gate and `completeHandover`'s pickup gate both
 * ultimately key off, and what `getHirerHistory`'s `id_verified` reads.
 */

export interface AdminCtx {
  adminId: string;
  adminName: string;
  ip: string | null;
  requestId: string | null;
}

const DOC_LABEL: Record<RenterDocKind, string> = {
  national_id: "National ID",
  driving_licence: "Driving licence",
};

let storageAdapter: ReturnType<typeof createStorageAdapter> | null = null;
function getStorageAdapter(): ReturnType<typeof createStorageAdapter> {
  storageAdapter ??= createStorageAdapter();
  return storageAdapter;
}

interface RenterAggregate {
  userId: string;
  name: string;
  email: string;
  phone: string | null;
  createdAt: Date;
  docs: DocumentRow[];
  latestUploadAt: Date;
  /** The soonest deadline of a hire waiting on this renter's papers. */
  holdingUntil: Date | null;
}

/**
 * Where a renter sits in the queue. Since H5 (owner's decision 3) a renter
 * who only ever hires with a driver or operator never uploads a licence,
 * so a missing licence is not work for Ops: `pending` means a document is
 * waiting to be read (or the ID itself is missing), `verified` means the
 * ID is cleared and nothing uploaded is waiting or rejected.
 */
function statusOf(docs: DocumentRow[]): "pending" | "verified" | "rejected" {
  const byKind = new Map(docs.map((d) => [d.kind, d]));
  const states = RENTER_DOC_KINDS.map((k) => byKind.get(k)?.review_state ?? "missing");
  if (states.some((s) => s === "pending")) return "pending";
  if (states.some((s) => s === "rejected" || s === "expiring")) return "rejected";
  if (byKind.get("national_id")?.review_state === "ok") return "verified";
  return "pending";
}

/**
 * Ops Inbox (O1) and the nav count: renters `statusOf` calls `pending`,
 * counted in SQL rather than by loading every renter. Same rule, per
 * renter, over one paper per kind (the latest, as `statusOf`'s by-kind
 * map keeps one; a re-upload replaces the old row anyway): a paper is
 * waiting, or (nothing waiting, nothing rejected or expiring) the national
 * ID is not cleared. Oldest: the oldest waiting paper, else the first
 * upload. Parity with `listRenters({ filter: "pending" }).total` is tested.
 */
export async function countPending(): Promise<InboxCount> {
  const latest = db("documents as d")
    .join("users as u", "u.id", "d.user_id")
    .whereIn("d.kind", RENTER_DOC_KINDS)
    .whereNotNull("d.user_id")
    .distinctOn("d.user_id", "d.kind")
    .select("d.user_id", "d.kind", "d.review_state", "d.created_at")
    .orderBy([
      { column: "d.user_id" },
      { column: "d.kind" },
      { column: "d.created_at", order: "desc" },
      { column: "d.id", order: "desc" },
    ]);
  const perRenter = db
    .from(latest.as("l"))
    .groupBy("l.user_id")
    .select(
      db.raw("bool_or(l.review_state = 'pending') as any_pending"),
      db.raw("bool_or(l.review_state in ('rejected', 'expiring')) as any_rejected"),
      db.raw("bool_or(l.kind = 'national_id' and l.review_state = 'ok') as id_ok"),
      db.raw("coalesce(min(l.created_at) filter (where l.review_state = 'pending'), min(l.created_at)) as waiting_since"),
    );
  const row = (await db
    .from(perRenter.as("r"))
    .where((w) => w.where("r.any_pending", true).orWhere((o) => o.where("r.any_rejected", false).andWhere("r.id_ok", false)))
    .select(db.raw("count(*)::int as count"), db.raw("min(r.waiting_since) as oldest_at"))
    .first()) as
    | { count: number | string; oldest_at: Date | null }
    | undefined;
  return { count: Number(row?.count ?? 0), oldest_at: row?.oldest_at ?? null };
}

/**
 * Every renter with at least one identity document on file, loaded and
 * sorted in the service - bounded and small, the same shape the Merchants
 * lens uses, not offset paging over `documents` itself.
 */
async function loadAggregates(): Promise<RenterAggregate[]> {
  const docs = await db<DocumentRow>("documents")
    .whereIn("kind", RENTER_DOC_KINDS)
    .whereNotNull("user_id");
  if (docs.length === 0) return [];

  const userIds = [...new Set(docs.map((d) => d.user_id as string))];
  const users = await db("users").whereIn("id", userIds);
  const byUser = new Map<string, DocumentRow[]>();
  for (const d of docs) {
    const list = byUser.get(d.user_id as string) ?? [];
    list.push(d);
    byUser.set(d.user_id as string, list);
  }

  // Accepted hires whose dates are held while Ops reads these papers (HS5).
  const holds = (await db("bookings")
    .whereIn("hirer_id", userIds)
    .where({ status: "confirmed", hold_step: "papers" })
    .whereNotNull("hold_due_at")
    .groupBy("hirer_id")
    .select("hirer_id", db.raw("min(hold_due_at) as due"))) as unknown as Array<{ hirer_id: string; due: Date }>;
  const holdingUntil = new Map(holds.map((h) => [h.hirer_id, h.due]));

  return users.map((u) => {
    const userDocs = byUser.get(u.id) ?? [];
    return {
      userId: u.id,
      name: u.full_name ?? "(no name on file)",
      email: u.email,
      phone: u.phone,
      createdAt: u.created_at,
      docs: userDocs,
      latestUploadAt: new Date(Math.max(...userDocs.map((d) => d.created_at.getTime()))),
      holdingUntil: holdingUntil.get(u.id) ?? null,
    };
  });
}

// ---------------------------------------------------------------------
// Queue
// ---------------------------------------------------------------------

export type RenterListSort = "waiting" | "uploaded" | "name" | "joined";

export interface ListRentersQuery {
  filter: "all" | "pending" | "verified" | "rejected";
  cursor?: string;
  limit: number;
  /** The Portal list (2026-12-16): search over name, email and phone, and the order. */
  q?: string;
  sort?: RenterListSort;
  dir?: "asc" | "desc";
}

type Ranked = RenterAggregate & { status: "pending" | "verified" | "rejected" };
const RANK = { pending: 2, rejected: 1, verified: 0 } as const;
/** Above every `RANK`: waiting on Ops, and a car's dates are running out. */
const HOLDING_RANK = 3;
const MAX_15_DIGITS = 999_999_999_999_999;

/**
 * The sort key's value for a row; the cursor carries it as `v`. "waiting"
 * is the queue's own order: pending, then rejected, then verified, each
 * group newest upload first, as one string that sorts the same way.
 * Before them all, pending renters whose papers hold a car (HS5), soonest
 * deadline first: the deadline is inverted, since this sorts downwards.
 */
function sortValue(a: Ranked, sort: RenterListSort): number | string {
  if (sort === "uploaded") return a.latestUploadAt.getTime();
  if (sort === "name") return a.name.toLowerCase();
  if (sort === "joined") return a.createdAt.getTime();
  if (a.status === "pending" && a.holdingUntil) {
    return `${HOLDING_RANK}:${String(MAX_15_DIGITS - a.holdingUntil.getTime()).padStart(15, "0")}`;
  }
  return `${RANK[a.status]}:${String(a.latestUploadAt.getTime()).padStart(15, "0")}`;
}

export async function listRenters(query: ListRentersQuery) {
  const all = await loadAggregates();
  let rows: Ranked[] = all.map((a) => ({ ...a, status: statusOf(a.docs) }));
  if (query.q) {
    const needle = query.q.toLowerCase();
    rows = rows.filter((a) => a.name.toLowerCase().includes(needle) || a.email.toLowerCase().includes(needle) || (a.phone ?? "").includes(needle));
  }
  // Counts per status under the search, not the status filter.
  const counts = { all: rows.length, pending: 0, verified: 0, rejected: 0 };
  for (const r of rows) counts[r.status] += 1;
  const filtered = query.filter === "all" ? rows : rows.filter((a) => a.status === query.filter);

  // Keyset over a sorted array, as the Merchants lens: ties break on the
  // user id the same way whatever the direction, so a cursor never skips
  // or repeats a row.
  const sort = query.sort ?? "waiting";
  const sign = (query.dir ?? "desc") === "asc" ? 1 : -1;
  const cmp = (x: number | string, y: number | string) => (x < y ? -1 : x > y ? 1 : 0);
  filtered.sort((a, b) => sign * cmp(sortValue(a, sort), sortValue(b, sort)) || (a.userId < b.userId ? 1 : -1));

  let start = 0;
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (decoded && (typeof decoded.v === "string" || typeof decoded.v === "number")) {
      const w = decoded.v;
      const afterId = decoded.id;
      const idx = filtered.findIndex((a) => {
        const c = sign * cmp(sortValue(a, sort), w);
        return c > 0 || (c === 0 && a.userId < afterId);
      });
      start = idx === -1 ? filtered.length : idx;
    }
  }

  const slice = filtered.slice(start, start + query.limit + 1);
  const hasMore = slice.length > query.limit;
  const page = hasMore ? slice.slice(0, query.limit) : slice;
  const last = page[page.length - 1];
  const nextCursor = hasMore && last ? encodeCursor({ v: sortValue(last, sort), id: last.userId }) : null;

  return {
    data: page.map((a) => ({
      user_id: a.userId,
      name: a.name,
      email: a.email,
      phone: a.phone,
      status: a.status,
      uploaded_at: a.latestUploadAt.toISOString(),
      member_since: a.createdAt.toISOString(),
      holding_until: a.holdingUntil ? a.holdingUntil.toISOString() : null,
    })),
    next_cursor: nextCursor,
    has_more: hasMore,
    total: filtered.length,
    counts,
  };
}

// ---------------------------------------------------------------------
// File
// ---------------------------------------------------------------------

async function requireRenter(userId: string): Promise<{
  user: { id: string; full_name: string | null; email: string; phone: string | null; created_at: Date };
  docs: DocumentRow[];
}> {
  const docs = await db<DocumentRow>("documents")
    .where({ user_id: userId })
    .whereIn("kind", RENTER_DOC_KINDS);
  if (docs.length === 0) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "renter_not_found",
      message: "No identity documents on file for that account.",
    });
  }
  const user = await db("users").where({ id: userId }).first();
  if (!user) {
    throw new ApiError({ status: 404, type: "not_found", code: "renter_not_found", message: "No such account." });
  }
  return { user, docs };
}

async function serializeFile(userId: string) {
  const { user, docs } = await requireRenter(userId);
  const verification = renterVerificationOf(docs);
  const bookingCount = await db("bookings").where({ hirer_id: userId }).count<{ count: string }[]>("* as count");

  return {
    user_id: user.id,
    name: user.full_name ?? "(no name on file)",
    email: user.email,
    phone: user.phone,
    verified: verification.verified,
    documents: RENTER_DOC_KINDS.map((kind) => {
      const doc = docs.find((d) => d.kind === kind);
      return {
        document_id: doc?.id ?? null,
        kind,
        state: doc?.review_state ?? "missing",
        original_name: doc?.original_name ?? null,
        // Only a licence carries one - it is what the reviewer checks the
        // card's printed date against (there is no OCR here).
        expires_at: doc?.expires_at ?? null,
        review_note: doc?.review_note ?? null,
        reviewed_at: doc?.reviewed_at ? doc.reviewed_at.toISOString() : null,
      };
    }),
    booking_count: Number(bookingCount[0]?.count ?? 0),
    member_since: user.created_at.toISOString(),
  };
}

export async function getRenterFile(userId: string) {
  return serializeFile(userId);
}

export async function readRenterDocument(userId: string, documentId: string) {
  const doc = await db<DocumentRow>("documents")
    .where({ id: documentId, user_id: userId })
    .whereIn("kind", RENTER_DOC_KINDS)
    .first();
  if (!doc) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "document_not_found",
      message: "That document doesn't exist on this renter's account.",
    });
  }
  const body = await getStorageAdapter()
    .getObject(doc.storage_key)
    .catch(() => {
      throw new ApiError({
        status: 404,
        type: "not_found",
        code: "document_bytes_missing",
        message: "That file is no longer stored.",
      });
    });
  return {
    body,
    contentType: doc.content_type,
    originalName: doc.original_name,
  };
}

// ---------------------------------------------------------------------
// Decision
// ---------------------------------------------------------------------

export async function decideRenterDocument(
  userId: string,
  kind: string,
  decision: "accept" | "reject",
  note: string | null,
  admin: AdminCtx,
) {
  if (!(RENTER_DOC_KINDS as readonly string[]).includes(kind)) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "not_a_reviewable_document",
      message: `"${kind}" is not a renter document.`,
      field: "kind",
    });
  }
  if (decision === "reject" && !note?.trim()) {
    throw new ApiError({
      status: 422,
      type: "validation_error",
      code: "reason_required",
      message: "Write what the renter should read before rejecting a document.",
      field: "note",
    });
  }

  const { user, docs } = await requireRenter(userId);
  const doc = docs.find((d) => d.kind === kind);
  if (!doc) {
    throw new ApiError({
      status: 404,
      type: "not_found",
      code: "document_not_uploaded",
      message: "Nothing is uploaded on that line yet.",
    });
  }

  const nextState = decision === "accept" ? "ok" : "rejected";
  const renterNotices: string[] = [];
  await db.transaction(async (trx) => {
    await trx<DocumentRow>("documents")
      .where({ id: doc.id })
      .update({
        review_state: nextState,
        review_note: decision === "reject" ? note!.trim() : null,
        reviewed_by: admin.adminId,
        reviewed_at: new Date(),
      });
    await writeAuditEntry(trx, {
      actorId: admin.adminId,
      actorType: "admin",
      action: decision === "accept" ? "renter.document_accepted" : "renter.document_rejected",
      entityType: "document",
      entityId: doc.id,
      before: { review_state: doc.review_state },
      after: { review_state: nextState, kind, user_id: userId },
      requestId: admin.requestId,
      ip: admin.ip,
    });

    // Accepted hires waiting on this renter (hire safety HS3): clearing the
    // last paper starts the clock to pay; withdrawing a cleared one sends
    // the hire back to waiting. Rejecting one that wasn't cleared moves
    // nothing, so the deadline stands.
    const now = new Date();
    if (decision === "reject" && doc.review_state !== "ok") return;
    const waiting = (await trx("bookings")
      .where({ hirer_id: userId, status: "confirmed" })
      .whereNotNull("hold_step")
      .orderBy("id")
      .pluck("id")) as string[];
    for (const bookingId of waiting) {
      if (decision === "reject") {
        await returnToPapers(trx, bookingId, now);
        continue;
      }
      const started = await startPayClockIfCleared(trx, bookingId, now);
      if (started) renterNotices.push(await noticePayNow(trx, started));
    }
  });
  await enqueueRenterNotificationDelivery(renterNotices);

  // After the commit, deliberately - a renter has no in-app notification
  // channel yet (notifications.merchant_id is NOT NULL; that's Migration B
  // in docs/plans/customer-portal.md, still open), so email is the only
  // real channel. A bounced email must not lose the review decision - the
  // document row is the record, the mail is a courtesy. Same pattern the
  // payout-query email uses.
  try {
    await emailAdapter.send({
      to: user.email,
      subject:
        decision === "accept"
          ? `${DOC_LABEL[kind as RenterDocKind]} accepted`
          : `${DOC_LABEL[kind as RenterDocKind]} needs another look`,
      html: emailLayout({
        preheader:
          decision === "accept"
            ? `Your ${DOC_LABEL[kind as RenterDocKind]} is cleared.`
            : `Your ${DOC_LABEL[kind as RenterDocKind]} was not accepted.`,
        bodyHtml: [
          emailHeading(decision === "accept" ? "Document accepted" : "Document needs another look"),
          emailParagraph(
            decision === "accept"
              ? `Your ${DOC_LABEL[kind as RenterDocKind]} has been read and accepted by CRAL.`
              : `Your ${DOC_LABEL[kind as RenterDocKind]} wasn't accepted: ${note!.trim()}. Upload a new copy from your documents page.`,
          ),
          emailMuted(`Account ${user.id}`),
        ].join(""),
      }),
      text:
        decision === "accept"
          ? `Your ${DOC_LABEL[kind as RenterDocKind]} has been read and accepted by CRAL.`
          : `Your ${DOC_LABEL[kind as RenterDocKind]} wasn't accepted: ${note!.trim()}. Upload a new copy from your documents page.`,
    });
  } catch {
    // The decision already committed; a delivery failure here is not the
    // renter's problem and must not surface as one.
  }

  return serializeFile(userId);
}
