import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiBlob, apiDelete, apiGet, apiPatch, apiPost, apiUpload } from "./api.js";
import type { SaleStatus } from "../components/portal/status.js";

/** Merchant sale listings, "Cars for sale" - openapi/merchant-sales.yaml (Phase 6 CS1). */

export type BodyType = "sedan" | "suv" | "van" | "pickup" | "hatchback" | "wagon" | "truck" | "other";
export type ImportStatus = "locally_used" | "foreign_used" | "new";
export type AccidentHistory = "none" | "minor" | "major";

export const BODY_LABELS: Record<BodyType, string> = {
  sedan: "Saloon",
  suv: "SUV",
  van: "Van",
  pickup: "Pickup",
  hatchback: "Hatchback",
  wagon: "Station wagon",
  truck: "Truck",
  other: "Other",
};
export const IMPORT_LABELS: Record<ImportStatus, string> = {
  locally_used: "Locally used",
  foreign_used: "Foreign used",
  new: "New",
};
export const ACCIDENT_LABELS: Record<AccidentHistory, string> = {
  none: "No accidents",
  minor: "Minor accident, repaired",
  major: "Major accident, repaired",
};

/** Same limits the API enforces. */
export const MIN_SALE_PHOTOS = 4;
export const MAX_SALE_PHOTOS = 12;

export interface Money {
  amount: number;
  currency: "KES";
}

export interface SaleFile {
  id: string;
  kind: "photo" | "logbook";
  original_name: string;
  created_at: string;
}

export interface SaleListingInput {
  body_type: BodyType;
  make: string;
  model: string;
  year: number;
  registration: string;
  mileage_km: number;
  transmission: "automatic" | "manual";
  fuel: "petrol" | "diesel" | "hybrid" | "electric";
  engine_cc: number | null;
  colour: string | null;
  import_status: ImportStatus;
  accident_history: AccidentHistory;
  known_faults: string;
  encumbered: boolean;
  asking_price: Money;
  negotiable: boolean;
  county: string;
  viewing_area: string;
  description: string | null;
}

export interface SaleListing extends SaleListingInput {
  id: string;
  ref: string;
  status: SaleStatus;
  reviewer_note: string | null;
  photos: SaleFile[];
  logbook: SaleFile | null;
  submitted_at: string | null;
  live_at: string | null;
  sold_at: string | null;
  /** CS4: when the paid boost running now ends; null when none. */
  boosted_until: string | null;
  created_at: string;
}

/** Every field can change only here; on live/paused only price, negotiable, viewing area and description. */
export const FULLY_EDITABLE: SaleStatus[] = ["draft", "action", "rejected"];
export const OPEN_EDITABLE: SaleStatus[] = ["live", "paused"];

export const fmtKes = (m: Money): string => `KES ${Math.round(m.amount / 100).toLocaleString("en-KE")}`;

export const listSaleListings = () =>
  apiGet<{ data: SaleListing[]; counts: { all: number; needs_action: number; live: number } }>("/merchant/sale-listings?limit=100");
export const createSaleListing = (input: SaleListingInput) => apiPost<SaleListing>("/merchant/sale-listings", input);
export const saleFileBlob = (listingId: string, fileId: string) => apiBlob(`/merchant/sale-listings/${listingId}/files/${fileId}`);

interface SalePage {
  data: SaleListing[];
  next_cursor: string | null;
  has_more: boolean;
  counts: { all: number; needs_action: number; live: number };
}

/** Every page of the merchant's cars for sale (Phase 7 M5a): the old list stopped at the first 100. Under "sale-listings", so mutations refresh it. */
export function useSalePages() {
  return useInfiniteQuery({
    queryKey: ["sale-listings", "pages"],
    queryFn: ({ pageParam }: { pageParam: string | undefined }) =>
      apiGet<SalePage>(`/merchant/sale-listings?limit=50${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ""}`),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more && last.next_cursor ? last.next_cursor : undefined),
  });
}

export function useSaleListingList(enabled = true) {
  return useQuery({ queryKey: ["sale-listings"], queryFn: listSaleListings, enabled });
}

export function useSaleListing(id: string | undefined) {
  return useQuery({ queryKey: ["sale-listing", id], queryFn: () => apiGet<SaleListing>(`/merchant/sale-listings/${id}`), enabled: !!id });
}

function useInvalidate(id?: string) {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ["sale-listings"] });
    if (id) void qc.invalidateQueries({ queryKey: ["sale-listing", id] });
  };
}

export function useUpdateSaleListing(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (input: Partial<SaleListingInput>) => apiPatch<SaleListing>(`/merchant/sale-listings/${id}`, input),
    onSuccess: invalidate,
  });
}

export function useUploadSaleFile(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: ({ kind, file }: { kind: "photo" | "logbook"; file: File }) => {
      const form = new FormData();
      form.append("kind", kind);
      form.append("file", file);
      return apiUpload<SaleListing>(`/merchant/sale-listings/${id}/files`, form);
    },
    onSuccess: invalidate,
  });
}

export function useDeleteSaleFile(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (fileId: string) => apiDelete<SaleListing>(`/merchant/sale-listings/${id}/files/${fileId}`),
    onSuccess: invalidate,
  });
}

export function useSubmitSaleListing(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({ mutationFn: () => apiPost<SaleListing>(`/merchant/sale-listings/${id}/submit`), onSuccess: invalidate });
}

export function useSetSaleStatus(id: string) {
  const invalidate = useInvalidate(id);
  return useMutation({
    mutationFn: (to: "paused" | "live" | "sold" | "withdrawn") => apiPost<SaleListing>(`/merchant/sale-listings/${id}/status`, { to }),
    onSuccess: invalidate,
  });
}

export function useDeleteSaleListing(id: string) {
  const invalidate = useInvalidate();
  return useMutation({ mutationFn: () => apiDelete<void>(`/merchant/sale-listings/${id}`), onSuccess: invalidate });
}

// ---------------------------------------------------------------------
// CRAL's fee on a sold car (Phase 6 CS3e) - openapi/merchant-sales.yaml "Fees".
// Always a shilling amount, never a percentage.
// ---------------------------------------------------------------------

export type SaleFeeStatus = "open" | "overdue" | "paid" | "waived";
export type SaleFeeKind = "sale_fee" | "listing_fee" | "boost";

export interface SaleFeeInvoice {
  id: string;
  kind: SaleFeeKind;
  boost_days: number | null;
  status: SaleFeeStatus;
  amount: Money;
  description: string;
  ref: string;
  sale_listing_id: string | null;
  due_at: string;
  paid_at: string | null;
  waived_at: string | null;
  waive_reason: string | null;
  created_at: string;
}

export interface SaleFeeBands {
  agreed: boolean;
  bands: Array<{ up_to: Money | null; fee: Money }>;
}

export interface SaleFeePaymentState {
  invoice: SaleFeeInvoice;
  payment: { id: string; status: "pending" | "success" | "failed" | "expired"; failure_reason: string | null } | null;
}

export function useSaleFees(enabled = true) {
  return useQuery({
    enabled,
    queryKey: ["sale-fees"],
    queryFn: () =>
      apiGet<{ data: SaleFeeInvoice[]; fee_bands: SaleFeeBands | null; boost_packages: BoostPackage[] | null; listing_fee: Money | null }>("/merchant/sale-fees"),
  });
}

/** The fee for an asking price in cents, or null while CRAL hasn't set its fees. */
export function feeForAsking(bands: SaleFeeBands | null | undefined, askingCents: number): Money | null {
  if (!bands?.agreed || !Number.isFinite(askingCents) || askingCents <= 0) return null;
  const band = bands.bands.find((b) => b.up_to === null || askingCents <= b.up_to.amount);
  return band?.fee ?? null;
}

const feeKey = () => `fee-${Date.now()}-${Math.random().toString(36).slice(2)}`;

export function usePaySaleFee() {
  return useMutation({
    mutationFn: ({ id, phone }: { id: string; phone: string }) =>
      apiPost<{ payment_request_id: string; status: string }>(`/merchant/sale-fees/${id}/pay`, { phone }, { headers: { "Idempotency-Key": feeKey() } }),
  });
}

export interface BoostPackage {
  days: number;
  price: Money;
}

/** Boost a live car (CS4): raises the boost invoice and sends the M-Pesa prompt. */
export function useBuyBoost(listingId: string) {
  return useMutation({
    mutationFn: ({ days, phone }: { days: number; phone: string }) =>
      apiPost<{ invoice_id: string; payment_request_id: string; status: string }>(
        `/merchant/sale-listings/${listingId}/boost`,
        { days, phone },
        { headers: { "Idempotency-Key": feeKey() } },
      ),
  });
}

export const getSaleFeePayment = (id: string) => apiGet<SaleFeePaymentState>(`/merchant/sale-fees/${id}/payment`);
