import { countsTowardInboxTotal, inboxQueuesFor, type AdminRole, type InboxQueueKey } from "@cral/types";
import type { InboxCount } from "../../lib/inbox-count.js";
import { countOpenVehicles } from "../admin-vehicles/service.js";
import { countOpenDrivers } from "../admin-drivers/service.js";
import { countOpenOutlets } from "../admin-outlets/service.js";
import { countOpenSaleListings, countOpenSaleReports } from "../admin-sale-listings/service.js";
import { countDisputedSaleRecords } from "../sale-records/service.js";
import { countOpenParts, countOpenPartsReports } from "../admin-parts/service.js";
import { countPending as countPendingRenters } from "../admin-renters/service.js";
import { countOpenServiceRequests } from "../admin-service-requests/service.js";
import { countProblemGarageOrders } from "../garage/orders.js";
import { countProblemStoreOrders } from "../parts-orders/orders.js";
import { countOpenPayoutRuns } from "../admin-payouts/service.js";
import { countMerchantsWaiting } from "../admin-merchants/service.js";
import { countStillOnboarding } from "../admin-agents/service.js";

/**
 * The Ops Inbox (Phase 7 O1, `openapi/admin-inbox.yaml`): one count and
 * one oldest time per queue the admin can open. Read-only, no audit row.
 *
 * Scoping happens before any query: `inboxQueuesFor` (the shared table in
 * `packages/types/src/ops-access.ts`, the same role and queue each page's
 * route requires) picks the queues, and only those are counted. A queue
 * the admin can't open is never queried, so its size can't leak.
 *
 * Each count is its module's own "open" rule; nothing is re-derived here.
 */

export interface InboxViewer {
  id: string;
  role: AdminRole;
  queues: string[];
}

export interface InboxRow {
  key: InboxQueueKey;
  count: number;
  oldest_at: string | null;
}

const COUNTERS: Record<InboxQueueKey, (me: InboxViewer) => Promise<InboxCount>> = {
  vehicles: () => countOpenVehicles(),
  drivers: () => countOpenDrivers(),
  outlets: () => countOpenOutlets(),
  sales: () => countOpenSaleListings(),
  sale_reports: () => countOpenSaleReports(),
  sale_disputes: () => countDisputedSaleRecords(),
  parts: () => countOpenParts(),
  parts_reports: () => countOpenPartsReports(),
  renters: () => countPendingRenters(),
  services: () => countOpenServiceRequests(),
  garage_orders: () => countProblemGarageOrders(),
  parts_orders: () => countProblemStoreOrders(),
  payouts: () => countOpenPayoutRuns(),
  merchants: () => countMerchantsWaiting(),
  // An agent counts only the merchants they brought in; the owner, every agent's.
  my_merchants: (me) => countStillOnboarding({ adminId: me.id, role: me.role }),
};

export async function adminInbox(me: InboxViewer): Promise<{ data: InboxRow[]; total: number }> {
  const viewer = { role: me.role, assigned_queues: me.queues };
  const queues = inboxQueuesFor(viewer);
  const counts = await Promise.all(queues.map((q) => COUNTERS[q.key](me)));
  const data = queues.map((q, i) => {
    const c = counts[i]!;
    return { key: q.key, count: c.count, oldest_at: c.count > 0 && c.oldest_at ? c.oldest_at.toISOString() : null };
  });
  const total = data.reduce((sum, r) => (countsTowardInboxTotal(viewer, r.key) ? sum + r.count : sum), 0);
  return { data, total };
}
