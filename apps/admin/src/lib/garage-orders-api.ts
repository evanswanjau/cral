import { apiGet, apiPost } from "./api.js";

/**
 * Garage jobs for Ops (Phase 4 GS3 API, GS4 console; status and
 * money words in `lib/garage-view.ts`):
 * openapi/admin-garage-orders.yaml. `admin_support` and `admin_finance`
 * (and `admin_super`) only. Ops sees CRAL's commission and the customer's
 * phone; the merchant portal never does.
 */

export interface Money {
  amount: number;
  currency: string;
}

export type GarageOrderStatus =
  | "awaiting_payment"
  | "paid"
  | "in_progress"
  | "ready"
  | "completed"
  | "problem"
  | "cancelled"
  | "refunded";

export type OrderKind = "service" | "part";

export interface AdminOrderQuote {
  id: string;
  kind: "original" | "extra";
  status: "sent" | "withdrawn" | "accepted" | "superseded" | "declined";
  lines: Array<{ kind: string; description: string; amount: Money }>;
  total: Money;
  commission: Money | null;
  days_needed: number;
  part_condition: "genuine" | "oem" | "used" | null;
  fulfilment: "fitted" | "delivered" | null;
  note: string | null;
  sent_at: string;
  valid_until: string;
  expired: boolean;
  accepted_at: string | null;
  paid_at: string | null;
}

export interface AdminGarageOrder {
  id: string;
  ref: string;
  status: GarageOrderStatus;
  /** `part` is a spare-parts order (PT1); its `problem` is a wrong-part dispute. */
  kind: OrderKind;
  request_id: string;
  service_type: string | null;
  part_name: string | null;
  part_condition: "genuine" | "oem" | "used" | null;
  fulfilment: "fitted" | "delivered" | null;
  delivery_address: string | null;
  description: string | null;
  car: { make: string; model: string; year: number; plate: string } | null;
  outlet: { id: string; name: string; address: string; county: string } | null;
  customer_first_name: string | null;
  customer_phone: string | null;
  merchant_id: string;
  quotes: AdminOrderQuote[];
  total: Money;
  commission: Money;
  merchant_net: Money;
  amount_due: Money | null;
  payment: { status: string; quote_id: string | null; amount: Money; receipt: string | null; failure_reason: string | null } | null;
  paid_at: string | null;
  started_at: string | null;
  ready_at: string | null;
  auto_confirm_at: string | null;
  completed_at: string | null;
  confirmed_by: "customer" | "auto" | "ops" | null;
  cancelled_at: string | null;
  problem_raised_at: string | null;
  problem_note: string | null;
  resolved_at: string | null;
  resolution_note: string | null;
  created_at: string;
}

export interface GarageOrdersPage {
  data: AdminGarageOrder[];
  next_cursor: string | null;
  has_more: boolean;
  total: number;
  /** Per status, plus `all`, under the kind and the search. */
  counts: Record<string, number>;
}

export type GarageListSort = "opened" | "total";
export interface GarageListParams {
  status?: GarageOrderStatus | "all";
  kind?: OrderKind | "all";
  q?: string;
  sort?: GarageListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}

/** The Portal list (2026-12-16); the older `(status, cursor, kind)` form still works. */
export function fetchGarageOrders(params: GarageListParams | GarageOrderStatus | "all", cursor?: string | null, kind: OrderKind | "all" = "all") {
  const p: GarageListParams = typeof params === "string" ? { status: params, kind, ...(cursor ? { cursor } : {}) } : params;
  const q = new URLSearchParams();
  if (p.status && p.status !== "all") q.set("status", p.status);
  if (p.kind && p.kind !== "all") q.set("kind", p.kind);
  for (const k of ["q", "sort", "dir", "cursor"] as const) {
    if (p[k]) q.set(k, p[k] as string);
  }
  if (p.pageSize) q.set("pageSize", String(p.pageSize));
  const qs = q.toString();
  return apiGet<GarageOrdersPage>(`/admin/garage-orders${qs ? `?${qs}` : ""}`);
}

export function fetchGarageOrder(id: string) {
  return apiGet<AdminGarageOrder>(`/admin/garage-orders/${id}`);
}

/** Settle a problem: `release` pays the garage in its next run, `refund` sends every payment back. */
export function resolveGarageOrder(id: string, input: { outcome: "release" | "refund"; note: string }) {
  return apiPost<AdminGarageOrder>(`/admin/garage-orders/${id}/resolve`, input, {
    headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` },
  });
}

export const SERVICE_LABELS: Record<string, string> = {
  service: "Servicing",
  diagnostics: "Diagnostics",
  mechanical: "Mechanical repair",
  bodywork: "Bodywork and paint",
  tyres: "Tyres and alignment",
  electrical: "Electrical",
  ac: "Air conditioning",
};

export const CONDITION_LABELS = { genuine: "Genuine", oem: "OEM", used: "Used" } as const;

/** What an order is for, in words: the garage service or the part. */
export function orderTitle(o: Pick<AdminGarageOrder, "kind" | "service_type" | "part_name">): string {
  if (o.kind === "part") return `Part: ${o.part_name ?? "not named"}`;
  return o.service_type ? (SERVICE_LABELS[o.service_type] ?? o.service_type) : "Garage job";
}
