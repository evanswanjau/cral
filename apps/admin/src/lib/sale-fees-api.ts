import { apiGet, apiPost, apiPut } from "./api.js";

/**
 * What sellers pay CRAL for car sales - openapi/admin-sales.yaml "Sales
 * money". The fee on a sold car is gone (owner, 2026-12-10); invoices
 * raised before that stay listed. Always shillings, never a percentage.
 */

export interface Money {
  amount: number;
  currency: "KES";
}

export type InvoiceStatus = "open" | "overdue" | "paid" | "waived";
export type InvoiceFilter = InvoiceStatus | "all";

export interface AdminInvoice {
  id: string;
  kind: "sale_fee" | "listing_fee" | "boost";
  boost_days: number | null;
  status: InvoiceStatus;
  amount: Money;
  description: string;
  ref: string;
  sale_listing_id: string | null;
  due_at: string;
  paid_at: string | null;
  waived_at: string | null;
  waive_reason: string | null;
  created_at: string;
  merchant: { id: string; name: string };
}

export interface MoneyCount {
  count: number;
  total: Money;
}

export interface InvoicePage {
  data: AdminInvoice[];
  summary: Record<InvoiceStatus, MoneyCount>;
  next_cursor: string | null;
  has_more: boolean;
}

export const fetchInvoices = (status: InvoiceFilter, cursor?: string) =>
  apiGet<InvoicePage>(`/admin/sale-invoices?status=${status}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);

export const waiveInvoice = (id: string, reason: string) =>
  apiPost<AdminInvoice>(`/admin/sale-invoices/${id}/waive`, { reason }, { headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

// CS4: boost packages and the listing fee.

export interface BoostPackages {
  agreed: boolean;
  packages: Array<{ days: number; price: Money }>;
}

export const fetchBoostPackages = () => apiGet<BoostPackages>("/admin/settings/sale-boost-packages");

/** Prices in cents. */
export const saveBoostPackages = (b: { agreed: boolean; packages: Array<{ days: number; price_amount: number }> }) =>
  apiPut<BoostPackages>("/admin/settings/sale-boost-packages", b);

export const fetchListingFee = () => apiGet<{ amount: Money }>("/admin/settings/sale-listing-fee");

/** Cents; 0 turns it off. */
export const saveListingFee = (amount: number) => apiPut<{ amount: Money }>("/admin/settings/sale-listing-fee", { amount });
