import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiBlob, apiGet, apiPost } from "./api.js";
import type { Money } from "./bookings-api.js";
import { payoutNextPage, statementIsEmpty } from "./payout-view.js";

export type PayoutStatus = "scheduled" | "processing" | "paid" | "failed";

export interface PayoutDestination {
  method: string;
  detail: string;
  account_name: string;
}

export interface PayoutRunSummary {
  id: string;
  ref: string;
  status: PayoutStatus;
  /** Nairobi calendar day, "YYYY-MM-DD": a banking day, not an instant. */
  run_date: string;
  gross: Money;
  commission: Money;
  net: Money;
  line_count: number;
  provider_code: string | null;
  paid_at: string | null;
}

export interface PayoutRunLine {
  id: string;
  /** Null once a booking has been archived; the line survives it. Null on an order's line. */
  booking_id: string | null;
  /** A garage job's or parts order's line (GS3, PT8); then `booking_ref` is its `G-`/`P-` ref. */
  order_id: string | null;
  booking_ref: string;
  hirer_name: string;
  vehicle_registration: string;
  /** An order's line: when it was paid. */
  pickup_at: string;
  /** An order's line: when it was completed. */
  dropoff_at: string;
  gross: Money;
  commission: Money;
  net: Money;
}

export interface PayoutRunDetail extends PayoutRunSummary {
  destination: PayoutDestination;
  lines: PayoutRunLine[];
  footnote: string;
  open_query_count: number;
}

export type PayoutTileKey = "next_payout" | "clearing" | "paid_this_month";

export interface PayoutTile {
  key: PayoutTileKey;
  amount: Money;
  note: string;
}

export interface PayoutSummary {
  tiles: PayoutTile[];
  run_count: number;
  net_total: Money;
  destination: PayoutDestination;
  next_run_date: string | null;
}

export interface PayoutListResult {
  data: PayoutRunSummary[];
  next_cursor: string | null;
  has_more: boolean;
  summary: PayoutSummary;
}

export interface PayoutQuery {
  id: string;
  payout_run_id: string;
  message: string;
  status: "filed" | "answered";
  response: string | null;
  created_at: string;
}

export function listPayouts(cursor?: string) {
  return apiGet<PayoutListResult>(`/merchant/payouts?limit=25${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
}

export function getPayout(id: string) {
  return apiGet<PayoutRunDetail>(`/merchant/payouts/${id}`);
}

export function listPayoutQueries(id: string) {
  return apiGet<{ data: PayoutQuery[] }>(`/merchant/payouts/${id}/queries`);
}

/** `key` is held by the caller: one per sheet open and message (`queryAttempt`), so a retry is replayed, never filed twice. */
export function createPayoutQuery(id: string, message: string, key: string) {
  return apiPost<PayoutQuery>(`/merchant/payouts/${id}/queries`, { message }, { headers: { "Idempotency-Key": key } });
}

/**
 * Hands the browser a file. Goes through `apiBlob` rather than a bare link
 * because these endpoints need the bearer header (and the shared
 * 401-refresh-and-retry behind it) - an `<a href>` would send neither and
 * get a 401 page saved to the merchant's Downloads folder.
 */
async function saveBlob(blob: Blob, filename: string): Promise<void> {
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  } finally {
    // Deferred: revoking synchronously can cancel the download in Safari
    // before it has read the object URL.
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}

export async function downloadPayoutReceipt(id: string, ref: string): Promise<void> {
  const blob = await apiBlob(`/merchant/payouts/${id}/receipt`);
  await saveBlob(blob, `${ref}-receipt.pdf`);
}

/**
 * `month` is a Nairobi calendar month, "YYYY-MM". Saves the CSV and says
 * whether it has no runs (the API still sends a header and a zero total).
 */
export async function downloadStatement(month: string): Promise<{ empty: boolean }> {
  const blob = await apiBlob(`/merchant/payouts/statement?month=${month}`);
  let empty = false;
  try {
    empty = statementIsEmpty(await blob.text());
  } catch {
    // Unreadable here: still save it, say nothing about its rows.
  }
  await saveBlob(blob, `cral-statement-${month}.csv`);
  return { empty };
}

// ---------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------

/** Every run through the cursor (v1 read the first 25 only). The tiles and footer come from page one. */
export function usePayoutPages() {
  return useInfiniteQuery({
    queryKey: ["payouts", "pages"],
    queryFn: ({ pageParam }) => listPayouts(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: payoutNextPage,
  });
}

export function usePayout(id: string | undefined) {
  return useQuery({
    queryKey: ["payout", id],
    queryFn: () => getPayout(id as string),
    enabled: Boolean(id),
  });
}

export function usePayoutQueries(id: string | undefined) {
  return useQuery({
    queryKey: ["payout-queries", id],
    queryFn: () => listPayoutQueries(id as string),
    enabled: Boolean(id),
  });
}

export function useCreatePayoutQuery(id: string) {
  const queryClient = useQueryClient();
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["payout-queries", id] });
    // open_query_count lives on the detail payload.
    void queryClient.invalidateQueries({ queryKey: ["payout", id] });
  };
  return useMutation({
    mutationFn: ({ message, key }: { message: string; key: string }) => createPayoutQuery(id, message, key),
    onSuccess: refresh,
    // A lost response may have landed: read the queries again.
    onError: refresh,
  });
}
