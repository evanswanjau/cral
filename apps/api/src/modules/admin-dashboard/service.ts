import type { Knex } from "knex";
import { BOOKINGS_ACCESS, canOpenOps, kes, queueAccess, type AdminRole, type Money, type OpsViewer } from "@cral/types";
import { db } from "../../db/client.js";
import { nairobiDay, nairobiDayStart, nairobiWeek } from "../dashboard/service.js";
import { OPEN_RUN_STATUSES } from "../admin-payouts/service.js";
import { merchantDisplayName } from "../../lib/merchant-display.js";
import type { MerchantRow } from "../merchant/db-types.js";
import { RENTER_DOC_KINDS } from "../customer-account/schemas.js";

/**
 * The Portal dashboard (2026-12-17, `openapi/admin-dashboard.yaml`): what
 * needs the signed-in admin now and how the business is doing today.
 * Read-only, no audit row, computed per request from existing tables (no
 * dashboard table, no cache). The "Needs you" counts are `GET /admin/inbox`
 * and are not repeated here.
 *
 * Scoped like the Inbox: each section is present only when the viewer's
 * role and queue can open its pages (`canOpenOps`, the shared table in
 * `packages/types/src/ops-access.ts`), and a section the viewer can't open
 * is never queried.
 *
 * Periods are Nairobi days (the merchant dashboard's `nairobiDay` and
 * `nairobiWeek`): today so far against all of yesterday, and this week so
 * far (from Monday) against last week, whole and up to this same point.
 * Where a count needs the
 * moment a booking changed state and `bookings` keeps no column for it
 * (confirmed, picked up, cancelled), it counts the `audit_log` rows the
 * owning service already writes in the same transaction as the change;
 * read only behind the Ops token, never returned as rows.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
/** How many days the charts may cover; 14 unless the page asks for another. */
export const CHART_DAY_CHOICES = [7, 14, 30] as const;
export type ChartDays = (typeof CHART_DAY_CHOICES)[number];
const CHART_DAYS: ChartDays = 14;
const DUE_WINDOW_MS = DAY_MS;
const LIST_MAX = 8;

export interface DashboardViewer {
  id: string;
  role: AdminRole;
  queues: string[];
}

interface Range {
  key: PeriodKey;
  start: Date;
  end: Date;
}

export type PeriodKey = "today" | "yesterday" | "week" | "last_week" | "last_week_so_far";

export function periodsAt(now: Date): Range[] {
  const today = nairobiDayStart(nairobiDay(now));
  const week = nairobiWeek(now);
  return [
    { key: "today", start: today, end: now },
    { key: "yesterday", start: new Date(today.getTime() - DAY_MS), end: today },
    { key: "week", start: week.start, end: now },
    { key: "last_week", start: new Date(week.start.getTime() - 7 * DAY_MS), end: week.start },
    // Last week up to this same point, so a part-week is compared with the
    // same stretch, not with a whole one.
    { key: "last_week_so_far", start: new Date(week.start.getTime() - 7 * DAY_MS), end: new Date(now.getTime() - 7 * DAY_MS) },
  ];
}

type Per<T> = Record<PeriodKey, T>;

/** `count(*) filter (where col in [start, end))` for each period, in one pass. */
function countsSql(col: string, ranges: Range[]): { sql: string; bindings: Date[] } {
  const parts = ranges.map((r) => `count(*) filter (where ${col} >= ? and ${col} < ?)::int as "${r.key}"`);
  return { sql: parts.join(", "), bindings: ranges.flatMap((r) => [r.start, r.end]) };
}

function sumsSql(col: string, amount: string, ranges: Range[]): { sql: string; bindings: Date[] } {
  const parts = ranges.map((r) => `coalesce(sum(${amount}) filter (where ${col} >= ? and ${col} < ?), 0)::bigint as "${r.key}"`);
  return { sql: parts.join(", "), bindings: ranges.flatMap((r) => [r.start, r.end]) };
}

const toPer = <T>(row: Record<string, unknown> | undefined, f: (v: unknown) => T): Per<T> => ({
  today: f(row?.today),
  yesterday: f(row?.yesterday),
  week: f(row?.week),
  last_week: f(row?.last_week),
  last_week_so_far: f(row?.last_week_so_far),
});
/** One value per period, built from a pick. */
const perPeriod = <T>(pick: (k: PeriodKey) => T): Per<T> => ({
  today: pick("today"),
  yesterday: pick("yesterday"),
  week: pick("week"),
  last_week: pick("last_week"),
  last_week_so_far: pick("last_week_so_far"),
});
const num = (v: unknown) => Number(v ?? 0);
const money = (v: unknown): Money => kes(Number(v ?? 0));

async function countWhere(table: string, col: string, ranges: Range[], where: (q: Knex.QueryBuilder) => Knex.QueryBuilder = (q) => q): Promise<Per<number>> {
  const { sql, bindings } = countsSql(col, ranges);
  const earliest = ranges.reduce((m, r) => (r.start < m ? r.start : m), ranges[0]!.start);
  const row = (await where(db(table)).where(col, ">=", earliest).select(db.raw(sql, bindings)).first()) as Record<string, unknown> | undefined;
  return toPer(row, num);
}

/**
 * Audit rows only count while their booking is still there: a booking that
 * was removed (a cleared seed, a test run's leftovers on a dev database)
 * leaves its audit rows behind for good, and they are not bookings.
 */
const bookingExists = (q: Knex.QueryBuilder): Knex.QueryBuilder => q.whereExists(db("bookings as bk").whereRaw("bk.id = audit_log.entity_id").select(db.raw("1")));

async function auditCount(actions: string[], ranges: Range[]): Promise<Per<number>> {
  return countWhere("audit_log", "created_at", ranges, (q) => bookingExists(q.where("entity_type", "booking").whereIn("action", actions)));
}

// ------------------------------------------------------------- bookings

/** A booking becoming confirmed: a merchant accepting a request, or a renter accepting a quote (PR T3). One list for the period counts and the chart. */
const CONFIRMED_ACTIONS = ["booking.confirmed", "booking.quote_accepted"];

/** Booking moves per period. Requested: created. Returned: `returned_at`. The rest: their audit actions. */
async function bookingNumbers(ranges: Range[]) {
  const [requested, confirmed, picked_up, returned, cancelled] = await Promise.all([
    countWhere("bookings", "created_at", ranges),
    // A merchant accepting a request, or a renter accepting a quote (PR T3).
    auditCount(CONFIRMED_ACTIONS, ranges),
    // The pickup handover completing (`booking.activated`).
    auditCount(["booking.activated"], ranges),
    countWhere("bookings", "returned_at", ranges),
    // By the owner, by the renter after paying, or a request the renter withdrew.
    auditCount(["booking.cancelled", "booking.cancelled_by_hirer", "booking.withdrawn"], ranges),
  ]);
  const per = (k: PeriodKey) => ({ requested: requested[k], confirmed: confirmed[k], picked_up: picked_up[k], returned: returned[k], cancelled: cancelled[k] });
  return perPeriod(per);
}

/** The chart's Nairobi days, oldest first, and the instant the first one starts. */
function chartDays(now: Date, span: ChartDays): { days: string[]; from: Date } {
  const days: string[] = [];
  for (let i = span - 1; i >= 0; i--) days.push(nairobiDay(new Date(now.getTime() - i * DAY_MS)));
  return { days, from: nairobiDayStart(days[0]!) };
}

const nairobiDaySql = (col: string) => `to_char(${col} at time zone 'Africa/Nairobi', 'YYYY-MM-DD') as day`;
const byDayMap = (rows: Array<{ day: string; n: number | string }>) => new Map(rows.map((r) => [r.day, Number(r.n)]));

/**
 * Bookings requested and confirmed per Nairobi day, the last `span` days
 * including today. Confirmed is counted the way `numbers.*.confirmed` is
 * (the same audit actions); the rows are counted, never returned.
 */
async function bookingsPerDay(now: Date, span: ChartDays) {
  const { days, from } = chartDays(now, span);
  const [requested, confirmed] = (await Promise.all([
    db("bookings").where("created_at", ">=", from).select(db.raw(nairobiDaySql("created_at")), db.raw("count(*)::int as n")).groupBy("day"),
    bookingExists(db("audit_log").where("entity_type", "booking").whereIn("action", CONFIRMED_ACTIONS).where("created_at", ">=", from)).select(db.raw(nairobiDaySql("created_at")), db.raw("count(*)::int as n")).groupBy("day"),
  ])) as [Array<{ day: string; n: number }>, Array<{ day: string; n: number }>];
  const req = byDayMap(requested);
  const conf = byDayMap(confirmed);
  return days.map((day) => ({ day, requested: req.get(day) ?? 0, confirmed: conf.get(day) ?? 0 }));
}

interface DueRow {
  id: string;
  ref: string;
  status: string;
  pickup_at: Date;
  dropoff_at: Date;
  pickup_location: string;
  dropoff_location: string;
  renter_name: string | null;
  registration: string | null;
  driver_name: string | null;
}

/**
 * Pickups and returns due in the next 24 hours, and every one already
 * overdue (the Booking detail timeline's rule: a `confirmed` booking past
 * its pickup whose hire window is still open; an `active` one past its
 * drop-off and not returned). Overdue first, then soonest.
 */
async function dueHandovers(now: Date) {
  const until = new Date(now.getTime() + DUE_WINDOW_MS);
  const base = () =>
    db("bookings as b")
      .leftJoin("users as u", "u.id", "b.hirer_id")
      .leftJoin("vehicles as v", "v.id", "b.vehicle_id")
      .leftJoin("drivers as d", "d.id", "b.driver_id")
      .select("b.id", "b.ref", "b.status", "b.pickup_at", "b.dropoff_at", "b.pickup_location", "b.dropoff_location", "u.full_name as renter_name", "v.registration", "d.full_name as driver_name");
  const [pickups, returns] = (await Promise.all([
    base().where("b.status", "confirmed").where("b.pickup_at", "<", until).where("b.dropoff_at", ">", now).orderBy("b.pickup_at", "asc"),
    base().where("b.status", "active").whereNull("b.returned_at").where("b.dropoff_at", "<", until).orderBy("b.dropoff_at", "asc"),
  ])) as [DueRow[], DueRow[]];
  const items = [
    ...pickups.map((b) => ({ b, kind: "pickup" as const, at: b.pickup_at, place: b.pickup_location })),
    ...returns.map((b) => ({ b, kind: "return" as const, at: b.dropoff_at, place: b.dropoff_location })),
  ]
    .map(({ b, kind, at, place }) => ({
      booking_id: b.id,
      ref: b.ref,
      kind,
      at: at.toISOString(),
      overdue: at.getTime() < now.getTime(),
      renter_name: b.renter_name ?? "Renter",
      subject: b.registration ?? (b.driver_name ? `Driver ${b.driver_name}` : ""),
      place,
    }))
    .sort((a, b) => (a.overdue !== b.overdue ? (a.overdue ? -1 : 1) : a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  // Each kind gets its own room in the list, so a backlog of overdue hires never pushes out what is coming up.
  const late = items.filter((i) => i.overdue);
  const coming = items.filter((i) => !i.overdue);
  return { items: [...late.slice(0, LIST_MAX), ...coming.slice(0, LIST_MAX)], total: items.length, overdue: late.length, upcoming: coming.length };
}

async function flaggedBookings() {
  const [rows, total] = await Promise.all([
    db("bookings as b")
      .leftJoin("admin_users as a", "a.id", "b.ops_flagged_by")
      .whereNotNull("b.ops_flagged_at")
      .orderBy("b.ops_flagged_at", "desc")
      .orderBy("b.id", "desc")
      .limit(LIST_MAX)
      .select("b.id", "b.ref", "b.status", "b.ops_flag_reason", "b.ops_flagged_at", "a.full_name as flagged_by") as Promise<
      Array<{ id: string; ref: string; status: string; ops_flag_reason: string | null; ops_flagged_at: Date; flagged_by: string | null }>
    >,
    db("bookings").whereNotNull("ops_flagged_at").count<{ count: string }[]>({ count: "*" }).first(),
  ]);
  return {
    items: rows.map((r) => ({ booking_id: r.id, ref: r.ref, status: r.status, reason: r.ops_flag_reason ?? "", flagged_at: r.ops_flagged_at.toISOString(), flagged_by: r.flagged_by ?? "" })),
    total: Number(total?.count ?? 0),
  };
}

// ------------------------------------------------------------- services

/** Requested: created. Done: marked `completed` (`decided_at`). */
async function serviceNumbers(ranges: Range[]) {
  const [requested, done] = await Promise.all([
    countWhere("service_requests", "created_at", ranges),
    countWhere("service_requests", "decided_at", ranges, (q) => q.where("status", "completed")),
  ]);
  const per = (k: PeriodKey) => ({ requested: requested[k], done: done[k] });
  return perPeriod(per);
}

// ---------------------------------------------------------------- money

/**
 * Taken: every M-Pesa payment that succeeded (hires, garage jobs, parts,
 * sale invoices), dated when its prompt went out (`created_at`: the row
 * keeps no paid time and nothing maintains its `updated_at`; a prompt
 * lapses within minutes, so only a payment across midnight can land a day
 * early). CRAL's fee: the commission on hires whose payment
 * succeeded in the period; the garage and parts fees are not in it yet.
 * Payout runs: cut (created) and sent (`paid_at`), with their net.
 */
async function moneyNumbers(ranges: Range[]) {
  const earliest = ranges.reduce((m, r) => (r.start < m ? r.start : m), ranges[0]!.start);
  const taken = sumsSql("created_at", "amount_amount", ranges);
  const fee = sumsSql("pr.created_at", "b.commission_amount", ranges);
  const cutCount = countsSql("created_at", ranges);
  const cutSum = sumsSql("created_at", "net_amount", ranges);
  const sentCount = countsSql("paid_at", ranges);
  const sentSum = sumsSql("paid_at", "net_amount", ranges);
  const [takenRow, feeRow, cutCountRow, cutSumRow, sentCountRow, sentSumRow] = (await Promise.all([
    db("payment_requests").where("status", "success").where("created_at", ">=", earliest).select(db.raw(taken.sql, taken.bindings)).first(),
    db("bookings as b").join("payment_requests as pr", "pr.id", "b.payment_request_id").where("pr.status", "success").where("pr.created_at", ">=", earliest).select(db.raw(fee.sql, fee.bindings)).first(),
    db("payout_runs").where("created_at", ">=", earliest).select(db.raw(cutCount.sql, cutCount.bindings)).first(),
    db("payout_runs").where("created_at", ">=", earliest).select(db.raw(cutSum.sql, cutSum.bindings)).first(),
    db("payout_runs").whereNotNull("paid_at").where("paid_at", ">=", earliest).select(db.raw(sentCount.sql, sentCount.bindings)).first(),
    db("payout_runs").whereNotNull("paid_at").where("paid_at", ">=", earliest).select(db.raw(sentSum.sql, sentSum.bindings)).first(),
  ])) as Array<Record<string, unknown> | undefined>;
  const t = toPer(takenRow, money);
  const f = toPer(feeRow, money);
  const cc = toPer(cutCountRow, num);
  const cs = toPer(cutSumRow, money);
  const sc = toPer(sentCountRow, num);
  const ss = toPer(sentSumRow, money);
  const per = (k: PeriodKey) => ({ taken: t[k], fee: f[k], payouts_cut: { count: cc[k], net: cs[k] }, payouts_sent: { count: sc[k], net: ss[k] } });
  return perPeriod(per);
}

/**
 * Taken and CRAL's fee on hires per Nairobi day, the last `span` days
 * including today, by the same rules and dates as `moneyNumbers`.
 */
async function moneyPerDay(now: Date, span: ChartDays) {
  const { days, from } = chartDays(now, span);
  const [taken, fee] = (await Promise.all([
    db("payment_requests").where("status", "success").where("created_at", ">=", from).select(db.raw(nairobiDaySql("created_at")), db.raw("coalesce(sum(amount_amount), 0)::bigint as n")).groupBy("day"),
    db("bookings as b")
      .join("payment_requests as pr", "pr.id", "b.payment_request_id")
      .where("pr.status", "success")
      .where("pr.created_at", ">=", from)
      .select(db.raw(nairobiDaySql("pr.created_at")), db.raw("coalesce(sum(b.commission_amount), 0)::bigint as n"))
      .groupBy("day"),
  ])) as [Array<{ day: string; n: string }>, Array<{ day: string; n: string }>];
  const t = byDayMap(taken);
  const f = byDayMap(fee);
  return days.map((day) => ({ day, taken: kes(t.get(day) ?? 0), fee: kes(f.get(day) ?? 0) }));
}

/** Payout runs waiting on Finance: the Payouts queue's own open rule (`OPEN_RUN_STATUSES`). */
async function runsWaiting() {
  const [rows, agg] = await Promise.all([
    db("payout_runs as r")
      .join("merchants as m", "m.id", "r.merchant_id")
      .whereIn("r.status", OPEN_RUN_STATUSES)
      // Failed first (money that didn't arrive), then the oldest.
      .orderByRaw("(r.status = 'failed') desc")
      .orderBy("r.created_at", "asc")
      .orderBy("r.id", "asc")
      .limit(LIST_MAX)
      .select("r.id", "r.ref", "r.status", "r.run_date", "r.net_amount", "r.created_at", "m.owner_type", "m.company_name", "m.first_name", "m.surname") as Promise<Array<Record<string, unknown>>>,
    db("payout_runs").whereIn("status", OPEN_RUN_STATUSES).select(db.raw("count(*)::int as n"), db.raw("coalesce(sum(net_amount), 0)::bigint as net")).first() as Promise<{ n: number; net: string | number } | undefined>,
  ]);
  return {
    total: Number(agg?.n ?? 0),
    net: kes(Number(agg?.net ?? 0)),
    items: rows.map((r) => ({
      id: r.id as string,
      ref: r.ref as string,
      status: r.status as string,
      run_date: typeof r.run_date === "string" ? r.run_date : nairobiDay(r.run_date as Date),
      net: kes(Number(r.net_amount)),
      merchant_name: merchantDisplayName(r as unknown as MerchantRow),
      created_at: (r.created_at as Date).toISOString(),
    })),
  };
}

// -------------------------------------------------------------- sign-ups

/**
 * Merchants who signed up today and are not approved yet, with how far
 * they got (submitted and waiting on review, or still filling it in).
 */
async function merchantsToday(dayStart: Date) {
  const rows = (await db("merchants")
    .where("created_at", ">=", dayStart)
    .whereNull("approved_at")
    .orderBy("onboarding_submitted", "desc")
    .orderBy("created_at", "desc")
    .orderBy("id", "desc")
    .limit(LIST_MAX)
    .select("id", "owner_type", "company_name", "first_name", "surname", "onboarding_submitted", "created_at")) as Array<MerchantRow & { created_at: Date }>;
  const total = await db("merchants").where("created_at", ">=", dayStart).whereNull("approved_at").count<{ count: string }[]>({ count: "*" }).first();
  return {
    total: Number(total?.count ?? 0),
    items: rows.map((m) => ({ id: m.id, name: merchantDisplayName(m), submitted: m.onboarding_submitted, created_at: m.created_at.toISOString() })),
  };
}

/** Renters whose account opened today and who have an identity paper waiting on review. */
async function rentersToday(dayStart: Date) {
  const waiting = db("documents as d").whereRaw("d.user_id = u.id").whereIn("d.kind", RENTER_DOC_KINDS).where("d.review_state", "pending");
  const base = () => db("users as u").where("u.created_at", ">=", dayStart).whereExists(waiting.clone().select(db.raw("1")));
  const [rows, total] = await Promise.all([
    base().orderBy("u.created_at", "desc").orderBy("u.id", "desc").limit(LIST_MAX).select("u.id", "u.full_name", "u.created_at") as Promise<Array<{ id: string; full_name: string | null; created_at: Date }>>,
    base().count<{ count: string }[]>({ count: "*" }).first(),
  ]);
  return {
    total: Number(total?.count ?? 0),
    items: rows.map((u) => ({ user_id: u.id, name: u.full_name ?? "Renter", created_at: u.created_at.toISOString() })),
  };
}

// ------------------------------------------------------------------ read

export async function adminDashboard(me: DashboardViewer, now: Date = new Date(), span: ChartDays = CHART_DAYS) {
  const viewer: OpsViewer = { role: me.role, assigned_queues: me.queues };
  const can = {
    bookings: canOpenOps(viewer, BOOKINGS_ACCESS),
    services: canOpenOps(viewer, queueAccess("services")),
    money: canOpenOps(viewer, queueAccess("payouts")),
    merchants: canOpenOps(viewer, queueAccess("merchants")),
    renters: canOpenOps(viewer, queueAccess("renters")),
  };
  const ranges = periodsAt(now);
  const dayStart = ranges[0]!.start;
  const week = nairobiWeek(now);
  const skip = Promise.resolve(undefined);

  const [bNumbers, bPerDay, due, flagged, sNumbers, mNumbers, mPerDay, runs, merchants, renters] = await Promise.all([
    can.bookings ? bookingNumbers(ranges) : skip,
    can.bookings ? bookingsPerDay(now, span) : skip,
    can.bookings ? dueHandovers(now) : skip,
    can.bookings ? flaggedBookings() : skip,
    can.services ? serviceNumbers(ranges) : skip,
    can.money ? moneyNumbers(ranges) : skip,
    can.money ? moneyPerDay(now, span) : skip,
    can.money ? runsWaiting() : skip,
    can.merchants ? merchantsToday(dayStart) : skip,
    can.renters ? rentersToday(dayStart) : skip,
  ]);

  return {
    generated_at: now.toISOString(),
    today: nairobiDay(now),
    week_from: week.from,
    chart_days: span,
    ...(bNumbers && bPerDay && due && flagged ? { bookings: { numbers: bNumbers, per_day: bPerDay, due, flagged } } : {}),
    ...(sNumbers ? { services: { numbers: sNumbers } } : {}),
    ...(mNumbers && mPerDay && runs ? { money: { numbers: mNumbers, per_day: mPerDay, runs_waiting: runs } } : {}),
    ...(merchants || renters ? { signups: { ...(merchants ? { merchants } : {}), ...(renters ? { renters } : {}) } } : {}),
  };
}
