import { ApiError, kes, type Money, type PaginatedResult } from "@cral/types";
import { db } from "../../db/client.js";
import { writeAuditEntry } from "../../lib/audit.js";
import { applyCursor, toPaginatedResult } from "../../lib/pagination.js";
import { countWaiting, type InboxCount } from "../../lib/inbox-count.js";
import { emailAdapter } from "../../lib/adapters.js";
import { emailButton, emailHeading, emailLayout, emailMuted, emailParagraph } from "../../lib/email-templates.js";
import type { ServiceRequestRow, ServiceRequestStatus } from "../service-requests/db-types.js";
import { transition } from "../service-requests/service.js";
import type { DeclineServiceRequestInput, QueueQuery, QuoteServiceRequestInput } from "./schemas.js";

export interface AdminContextInput {
  adminId: string;
  adminName: string;
  ip: string | null;
  requestId: string | null;
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function notFound(): never {
  throw new ApiError({
    status: 404,
    type: "not_found",
    code: "service_request_not_found",
    message: "That service request doesn't exist.",
  });
}

function badState(message: string, code = "service_request_wrong_state"): never {
  throw new ApiError({ status: 409, type: "conflict", code, message });
}

interface Requester {
  full_name: string | null;
  email: string;
}

export interface ServiceRequestQueueItem {
  id: string;
  reason: string;
  status: ServiceRequestStatus;
  pickup_location: string;
  destination_location: string | null;
  requester_name: string | null;
  requester_email: string;
  distance_km: number | null;
  quoted_amount: Money | null;
  created_at: string;
}

export interface ServiceRequestCase extends ServiceRequestQueueItem {
  contact_phone: string;
  description: string | null;
  quote_note: string | null;
  quoted_at: string | null;
  decline_reason: string | null;
  cancel_reason: string | null;
}

function toQueueItem(row: ServiceRequestRow, requester: Requester): ServiceRequestQueueItem {
  return {
    id: row.id,
    reason: row.reason,
    status: row.status,
    pickup_location: row.pickup_location,
    destination_location: row.destination_location,
    requester_name: requester.full_name,
    requester_email: requester.email,
    distance_km: row.distance_km === null ? null : Number(row.distance_km),
    quoted_amount: row.quoted_amount === null ? null : kes(row.quoted_amount),
    created_at: row.created_at.toISOString(),
  };
}

function toCase(row: ServiceRequestRow, requester: Requester): ServiceRequestCase {
  return {
    ...toQueueItem(row, requester),
    contact_phone: row.contact_phone,
    description: row.description,
    quote_note: row.quote_note,
    quoted_at: row.quoted_at ? row.quoted_at.toISOString() : null,
    decline_reason: row.decline_reason,
    cancel_reason: row.cancel_reason,
  };
}

async function requireRow(id: string): Promise<ServiceRequestRow> {
  const row = await db<ServiceRequestRow>("service_requests").where({ id }).first();
  if (!row) notFound();
  return row;
}

async function requesterOf(userId: string): Promise<Requester> {
  const row = await db("users").where({ id: userId }).first("full_name", "email");
  return { full_name: row?.full_name ?? null, email: row?.email ?? "" };
}

/**
 * "Open" = everything Ops still has to act on: quote it, chase it, or
 * dispatch it. An accepted job is the most urgent of the three. The queue's
 * default view and the Ops Inbox (O1) both read this.
 */
export const OPEN_SERVICE_STATUSES: ServiceRequestStatus[] = ["requested", "quoted", "accepted"];

/** Ops Inbox (O1): open service requests, and the oldest. */
export function countOpenServiceRequests(): Promise<InboxCount> {
  return countWaiting(db("service_requests").whereIn("status", OPEN_SERVICE_STATUSES), "created_at");
}

export const SERVICE_SORTS = { requested: "created_at", quoted: "quoted_amount" } as const;

/** Nairobi (UTC+3) day boundaries, as the bookings list. */
const dayStart = (d: string) => new Date(`${d}T00:00:00+03:00`);
const dayEnd = (d: string) => new Date(`${d}T23:59:59.999+03:00`);

/** Everything but the status: the search, the reason and the requested-day range. */
function narrowed(query: QueueQuery) {
  let qb = db<ServiceRequestRow>("service_requests");
  if (query.q) {
    const like = `%${query.q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    qb = qb.where((w) =>
      w
        .whereILike("pickup_location", like)
        .orWhereILike("destination_location", like)
        .orWhereIn("user_id", db("users").select("id").whereILike("full_name", like).orWhereILike("email", like).orWhereILike("phone", like)),
    );
  }
  if (query.reason) qb = qb.where({ reason: query.reason });
  if (query.requestedFrom) qb = qb.where("created_at", ">=", dayStart(query.requestedFrom));
  if (query.requestedTo) qb = qb.where("created_at", "<=", dayEnd(query.requestedTo));
  return qb;
}

export interface ServiceQueueCounts {
  all: number;
  open: number;
  requested: number;
  quoted: number;
  accepted: number;
  declined: number;
  completed: number;
  cancelled: number;
}

export async function listQueue(
  query: QueueQuery,
): Promise<PaginatedResult<ServiceRequestQueueItem> & { total: number; counts: ServiceQueueCounts }> {
  const base = narrowed(query);
  let q = base.clone();
  if (query.status && query.status !== "all" && query.status !== "open") {
    q = q.where({ status: query.status });
  } else if (!query.status || query.status === "open") {
    q = q.whereIn("status", OPEN_SERVICE_STATUSES);
  }
  const sortColumn = SERVICE_SORTS[query.sort];
  const [rows, totalRow, byStatus] = await Promise.all([
    applyCursor(q.clone(), {
      sortColumn,
      direction: query.dir,
      limit: query.limit,
      ...(query.cursor ? { cursor: query.cursor } : {}),
    }).select("*") as unknown as Promise<ServiceRequestRow[]>,
    q.clone().count<{ count: string }[]>({ count: "*" }).first(),
    base.clone().select("status").count<{ status: ServiceRequestStatus; count: string }[]>({ count: "*" }).groupBy("status"),
  ]);
  const page = toPaginatedResult(rows, query.limit, sortColumn);

  const userIds = [...new Set(page.data.map((r) => r.user_id))];
  const users = userIds.length
    ? await db("users").whereIn("id", userIds).select("id", "full_name", "email")
    : [];
  const requesters = new Map<string, Requester>(
    users.map((u: { id: string; full_name: string | null; email: string }) => [
      u.id,
      { full_name: u.full_name, email: u.email },
    ]),
  );

  const per = new Map(byStatus.map((r) => [r.status, Number(r.count)]));
  const n = (s: ServiceRequestStatus) => per.get(s) ?? 0;
  const counts: ServiceQueueCounts = {
    all: [...per.values()].reduce((t, c) => t + c, 0),
    open: OPEN_SERVICE_STATUSES.reduce((t, s) => t + n(s), 0),
    requested: n("requested"),
    quoted: n("quoted"),
    accepted: n("accepted"),
    declined: n("declined"),
    completed: n("completed"),
    cancelled: n("cancelled"),
  };

  return {
    ...page,
    data: page.data.map((row) => toQueueItem(row, requesters.get(row.user_id) ?? { full_name: null, email: "" })),
    total: Number(totalRow?.count ?? 0),
    counts,
  };
}

export async function getCase(id: string): Promise<ServiceRequestCase> {
  const row = await requireRow(id);
  return toCase(row, await requesterOf(row.user_id));
}

export async function quoteRequest(
  id: string,
  input: QuoteServiceRequestInput,
  ctx: AdminContextInput,
): Promise<ServiceRequestCase> {
  const row = await requireRow(id);
  if (!["requested", "quoted"].includes(row.status)) {
    badState("This request is no longer open for a quote.");
  }

  const amount = input.amount_cents ?? null;
  const updated = await db.transaction(async (trx) => {
    const next = await transition(trx, row, {
        status: "quoted",
        distance_km: input.distance_km == null ? null : String(input.distance_km),
        quoted_amount: amount,
        quoted_currency: amount === null ? null : "KES",
        quote_note: input.note ?? null,
        quoted_by: ctx.adminId,
        quoted_at: new Date(),
      });

    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "service_request.quoted",
      entityType: "service_request",
      entityId: id,
      before: { status: row.status },
      after: { status: "quoted", amount_cents: amount, distance_km: input.distance_km ?? null },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });

    return next;
  });

  const requester = await requesterOf(row.user_id);
  const priceLine =
    amount === null
      ? "The quote is subject to discussion - we'll agree the price on the call."
      : `Quoted price: KES ${(amount / 100).toLocaleString("en-KE")}.`;
  try {
    await emailAdapter.send({
      to: requester.email,
      subject: "Your towing request has been quoted",
      html: emailLayout({
        preheader: "CRAL has a quote for your towing request.",
        bodyHtml: [
          emailHeading("Your towing request has been quoted"),
          emailParagraph(priceLine),
          input.note ? emailParagraph(escapeHtml(input.note)) : "",
          emailMuted(`Request ${id}`),
          emailButton("View request", "https://cral.co.ke/towing"),
        ].join(""),
      }),
    });
  } catch (error) {
    console.error("service request quote email failed", { requestId: id, error });
  }

  return toCase(updated, requester);
}

export async function declineRequest(
  id: string,
  input: DeclineServiceRequestInput,
  ctx: AdminContextInput,
): Promise<ServiceRequestCase> {
  const row = await requireRow(id);
  if (["completed", "cancelled", "declined"].includes(row.status)) {
    badState("This request is already closed.");
  }

  const updated = await db.transaction(async (trx) => {
    const next = await transition(trx, row, {
        status: "declined",
        decline_reason: input.reason,
        decided_by: ctx.adminId,
        decided_at: new Date(),
      });

    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "service_request.declined",
      entityType: "service_request",
      entityId: id,
      before: { status: row.status },
      after: { status: "declined", reason: input.reason },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });

    return next;
  });

  const requester = await requesterOf(row.user_id);
  try {
    await emailAdapter.send({
      to: requester.email,
      subject: "We can't take your towing request",
      html: emailLayout({
        preheader: "An update on your towing request.",
        bodyHtml: [
          emailHeading("We can't take this one"),
          emailParagraph(escapeHtml(input.reason)),
          emailMuted(`Request ${id}`),
        ].join(""),
      }),
    });
  } catch (error) {
    console.error("service request decline email failed", { requestId: id, error });
  }

  return toCase(updated, requester);
}

export async function completeRequest(id: string, ctx: AdminContextInput): Promise<ServiceRequestCase> {
  const row = await requireRow(id);
  if (row.status !== "accepted") {
    badState("Only an accepted request can be marked complete.");
  }

  const updated = await db.transaction(async (trx) => {
    const next = await transition(trx, row, {
        status: "completed", decided_by: ctx.adminId, decided_at: new Date(),
      });

    await writeAuditEntry(trx, {
      actorId: ctx.adminId,
      actorType: "admin",
      action: "service_request.completed",
      entityType: "service_request",
      entityId: id,
      before: { status: row.status },
      after: { status: "completed" },
      requestId: ctx.requestId,
      ip: ctx.ip,
    });

    return next;
  });

  return toCase(updated, await requesterOf(row.user_id));
}
