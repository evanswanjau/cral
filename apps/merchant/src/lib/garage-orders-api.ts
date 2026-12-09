import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiGet, apiPost } from "./api.js";
import type { Money } from "./vehicles-api.js";
import type { Fulfilment, LineKind, PartCondition, QuoteLineInput, RequestKind } from "./garage-api.js";

/**
 * Garage jobs (Phase 4 GS3, openapi/merchant-garage.yaml). The customer
 * pays CRAL; the garage starts once paid, may send one extra-work quote at
 * a time, marks the car ready, and is paid in its payout run once the
 * customer confirms. Shilling amounts only: what the customer paid and
 * what the garage keeps. CRAL's fee rate never reaches this app.
 */

export type OrderStatus =
  | "awaiting_payment"
  | "paid"
  | "in_progress"
  | "ready"
  | "completed"
  | "problem"
  | "cancelled"
  | "refunded";

export type OrderFilter = "active" | "done" | "all";

export interface OrderQuote {
  id: string;
  kind: "original" | "extra";
  status: "sent" | "withdrawn" | "accepted" | "superseded" | "declined";
  lines: Array<{ kind: LineKind; description: string; amount: Money }>;
  total: Money;
  take_home: Money;
  days_needed: number;
  part_condition: PartCondition | null;
  fulfilment: Fulfilment | null;
  note: string | null;
  sent_at: string;
  valid_until: string;
  expired: boolean;
  accepted_at: string | null;
  paid_at: string | null;
}

export interface GarageOrder {
  id: string;
  ref: string;
  status: OrderStatus;
  kind: RequestKind;
  request_id: string;
  service_type: string | null;
  /** Parts orders (PT1): the part, its condition, fitted or delivered, and where. */
  part_name: string | null;
  part_condition: PartCondition | null;
  fulfilment: Fulfilment | null;
  delivery_address: string | null;
  description: string | null;
  car: { make: string; model: string; year: number; plate: string } | null;
  outlet: { id: string; name: string; address: string; county: string } | null;
  customer_first_name: string | null;
  quotes: OrderQuote[];
  total: Money;
  take_home: Money;
  amount_due: Money | null;
  due_quote_id: string | null;
  paid_at: string | null;
  started_at: string | null;
  ready_at: string | null;
  auto_confirm_at: string | null;
  completed_at: string | null;
  confirmed_by: "customer" | "auto" | "ops" | null;
  problem_raised_at: string | null;
  problem_note: string | null;
  resolution_note: string | null;
  created_at: string;
}

export function useGarageOrders(filter: OrderFilter, enabled = true) {
  return useQuery({
    queryKey: ["garage-orders", filter],
    queryFn: () => apiGet<GarageOrderPage>(`/merchant/garage-orders?filter=${filter}&limit=100`),
    enabled,
  });
}

export interface GarageOrderPage {
  data: GarageOrder[];
  next_cursor: string | null;
  has_more: boolean;
  /** The whole set's count, on every page. */
  counts: { to_start: number };
}

/** One page of jobs and orders through the API's cursor (Phase 7 M6c). */
export const listGarageOrderPage = (filter: OrderFilter, cursor?: string) =>
  apiGet<GarageOrderPage>(`/merchant/garage-orders?filter=${filter}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);

/**
 * Every page of jobs and orders (Phase 7 M6c): the old list stopped at the
 * first 100. Under the "garage-orders" key, so every order move's prefix
 * invalidation refreshes it. `useGarageOrders` stays for the nav badge
 * and Today.
 */
export function useGarageOrderPages(filter: OrderFilter) {
  return useInfiniteQuery({
    queryKey: ["garage-orders", filter, "pages"],
    queryFn: ({ pageParam }) => listGarageOrderPage(filter, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more && last.next_cursor ? last.next_cursor : undefined),
  });
}

export function useGarageOrder(id: string | undefined) {
  return useQuery({
    queryKey: ["garage-order", id],
    queryFn: () => apiGet<GarageOrder>(`/merchant/garage-orders/${id}`),
    enabled: !!id,
  });
}

/** One of this garage's own completed jobs on a car (GS4's service record, garage side). */
export interface ServiceRecordEntry {
  order_id: string;
  ref: string;
  service_type: string | null;
  part_name: string | null;
  description: string | null;
  outlet_name: string | null;
  lines: Array<{ kind: LineKind; description: string; amount: Money }>;
  total: Money;
  take_home: Money;
  completed_at: string;
}

/** Your own finished jobs on this job's car, latest first. Never another garage's. */
export function useServiceRecord(orderId: string | undefined) {
  return useInfiniteQuery({
    queryKey: ["garage-order", orderId, "service-record"],
    queryFn: ({ pageParam }) =>
      apiGet<{ data: ServiceRecordEntry[]; next_cursor: string | null; has_more: boolean }>(
        `/merchant/garage-orders/${orderId}/service-record?limit=10${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`,
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => (last.has_more ? last.next_cursor : null),
    enabled: !!orderId,
  });
}

function useOrderAction<T>(id: string, fn: (input: T) => Promise<GarageOrder>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSuccess: (o) => {
      qc.setQueryData(["garage-order", id], o);
      void qc.invalidateQueries({ queryKey: ["garage-orders"] });
    },
  });
}

export const useStartOrder = (id: string) => useOrderAction(id, () => apiPost<GarageOrder>(`/merchant/garage-orders/${id}/start`));
export const useMarkReady = (id: string) => useOrderAction(id, () => apiPost<GarageOrder>(`/merchant/garage-orders/${id}/ready`));
export const useSendExtra = (id: string) =>
  useOrderAction(id, (input: { lines: QuoteLineInput[]; days_needed: number; note: string | null }) =>
    apiPost<GarageOrder>(`/merchant/garage-orders/${id}/extras`, input),
  );
export const useWithdrawExtra = (id: string) =>
  useOrderAction(id, (quoteId: string) => apiPost<GarageOrder>(`/merchant/garage-orders/${id}/extras/${quoteId}/withdraw`));
