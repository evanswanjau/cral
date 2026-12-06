import { apiGet, apiPost, apiPut } from "./api.js";

/**
 * CRAL's fee on a sold car (Phase 6 CS3e) - openapi/admin-sales.yaml
 * "Sales money" and the fee bands. Always shillings, never a percentage.
 */

export interface Money {
  amount: number;
  currency: "KES";
}

export type InvoiceStatus = "open" | "overdue" | "paid" | "waived";
export type InvoiceFilter = InvoiceStatus | "all";

export interface AdminInvoice {
  id: string;
  kind: "sale_fee";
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

export interface FeeBands {
  agreed: boolean;
  bands: Array<{ up_to: Money | null; fee: Money }>;
}

export const fetchInvoices = (status: InvoiceFilter, cursor?: string) =>
  apiGet<InvoicePage>(`/admin/sale-invoices?status=${status}&limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);

export const waiveInvoice = (id: string, reason: string) =>
  apiPost<AdminInvoice>(`/admin/sale-invoices/${id}/waive`, { reason }, { headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

export const fetchFeeBands = () => apiGet<FeeBands>("/admin/settings/sale-fee-bands");

/** The API takes cents in `up_to_amount` / `fee_amount`. */
export const saveFeeBands = (b: { agreed: boolean; bands: Array<{ up_to_amount: number | null; fee_amount: number }> }) =>
  apiPut<FeeBands>("/admin/settings/sale-fee-bands", b);
