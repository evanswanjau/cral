import { apiGet, apiPost } from "./api.js";
import type {
  BackendVehicleStatus,
  CaseEvent,
  ChecklistBlock,
  CheckResult,
  DocDecision,
  DocState,
  ReviewBucket,
} from "./vehicles-api.js";

export type MerchantBadge = "verified" | "changes_requested" | "new_merchant";
export type MerchantReviewState = "verified" | "changes_requested" | "in_review";

export interface MerchantRow {
  id: string;
  name: string;
  initials: string;
  approved: boolean;
  badge: MerchantBadge;
  contact: string;
  joined: string;
  towns: string[];
  fleet: number;
  /** Submitted drivers: a merchant with drivers and no car is listed too. */
  drivers: number;
  live: number;
  waiting: number;
  /** Re-uploaded account documents on an approved merchant, counted into `waiting`. */
  documents_waiting: number;
  /** Owner only (PR AG2): who brought them in, null for a self sign-up. Absent for other roles. */
  agent?: { id: string; name: string; via: "agent_invite" | "agent_link" } | null;
}

export type MerchantListTab = "all" | "waiting" | "new_merchant" | "changes_requested" | "verified";
export type MerchantListSort = "waiting" | "joined" | "name" | "fleet";

export interface MerchantsResponse {
  data: MerchantRow[];
  next_cursor: string | null;
  has_more: boolean;
  total: number;
  counts: Record<MerchantListTab, number>;
}

/** The Portal list's params (2026-12-16). `agent` is the owner's filter (PR AG2). */
export interface MerchantListParams {
  status?: MerchantListTab;
  q?: string;
  agent?: string;
  sort?: MerchantListSort;
  dir?: "asc" | "desc";
  cursor?: string;
  pageSize?: number;
}

export interface MerchantFleetRow {
  id: string;
  registration: string;
  title: string;
  spec: string;
  status: BackendVehicleStatus;
  bucket: ReviewBucket;
  docs_accepted: number;
  docs_total: number;
  docs_has_issue: boolean;
  daily_rate: { amount: number; currency: string } | null;
  submitted_at: string;
}

export interface BusinessDocLine {
  kind: string;
  label: string;
  state: DocState;
  document_id: string | null;
  review_note: string | null;
  original_name: string | null;
  expires_at: string | null;
  reviewed_at: string | null;
  checklist: ChecklistBlock;
}

export interface MerchantDeclared {
  person: { full_name: string | null; national_id: string | null; kra_pin: string | null };
  company: {
    name: string | null;
    cert_no: string | null;
    kra_pin: string | null;
    email: string | null;
    address: string | null;
  } | null;
  contact: { email: string | null; phone: string | null; phone_verified: boolean };
  payout: {
    method: string;
    mpesa_name: string | null;
    bank_name: string | null;
    bank_account_name: string | null;
    bank_account_number: string | null;
  };
}

export interface MerchantFile {
  id: string;
  name: string;
  initials: string;
  approved: boolean;
  approved_at: string | null;
  badge: MerchantBadge;
  review_state: MerchantReviewState;
  review_note: string | null;
  changes_requested_at: string | null;
  owner_type: string;
  contact: string;
  joined: string;
  towns: string[];
  note: string | null;
  can_decide: boolean;
  can_approve: boolean;
  approve_blockers: { checklist_outstanding: number; flagged: number; documents: number };
  outstanding_documents: string[];
  business_documents: BusinessDocLine[];
  /** Items about the account as a whole - no document row. */
  business_checklist: ChecklistBlock;
  checklist: ChecklistBlock;
  declared: MerchantDeclared;
  events: CaseEvent[];
  stats: { submitted: number; live: number; waiting: number; rejected: number };
  review_next: { id: string; registration: string } | null;
  fleet: MerchantFleetRow[];
  fleet_summary: string;
  /** Submitted drivers - each reviewed on its own case (docs/plans/drivers.md). */
  drivers?: Array<{ id: string; full_name: string; status: string; county: string }>;
}

/** `agent` (owner only): an admin id, or `none` for owners who signed up on their own. */
export function fetchMerchants(params: MerchantListParams | string | undefined = {}, agent?: string) {
  const p: MerchantListParams = typeof params === "string" || params === undefined ? { ...(params ? { cursor: params } : {}), ...(agent ? { agent } : {}) } : params;
  const q = new URLSearchParams();
  if (p.status && p.status !== "all") q.set("status", p.status);
  for (const k of ["q", "agent", "sort", "dir", "cursor"] as const) {
    if (p[k]) q.set(k, p[k] as string);
  }
  if (p.pageSize) q.set("pageSize", String(p.pageSize));
  const qs = q.toString();
  return apiGet<MerchantsResponse>(`/admin/merchants${qs ? `?${qs}` : ""}`);
}

export function fetchMerchantFile(merchantId: string) {
  return apiGet<MerchantFile>(`/admin/merchants/${merchantId}`);
}

const idem = () => ({ headers: { "Idempotency-Key": `adm-${crypto.randomUUID()}` } });

export function decideBusinessDocument(
  merchantId: string,
  kind: string,
  decision: DocDecision,
  note?: string,
) {
  return apiPost<MerchantFile>(
    `/admin/merchants/${merchantId}/documents/${kind}/decision`,
    note ? { decision, note } : { decision },
    idem(),
  );
}

export function setMerchantChecklistItem(
  merchantId: string,
  itemId: string,
  result: CheckResult,
  note?: string,
) {
  return apiPost<MerchantFile>(`/admin/merchants/${merchantId}/checklist`, {
    item_id: itemId,
    result,
    ...(note ? { note } : {}),
  });
}

export function approveMerchant(merchantId: string) {
  return apiPost<MerchantFile>(`/admin/merchants/${merchantId}/approve`, undefined, idem());
}

export function requestMerchantChanges(merchantId: string, note: string) {
  return apiPost<MerchantFile>(`/admin/merchants/${merchantId}/request-changes`, { note }, idem());
}

export function reopenMerchantReview(merchantId: string) {
  return apiPost<MerchantFile>(`/admin/merchants/${merchantId}/reopen`, undefined, idem());
}

const API_BASE_URL = import.meta.env.VITE_API_URL ?? "http://localhost:4000";

/** A business document's bytes as an object URL, with the bearer token attached. */
export async function businessDocObjectUrl(merchantId: string, documentId: string): Promise<string> {
  const { getAccessToken } = await import("./auth.js");
  const res = await fetch(`${API_BASE_URL}/admin/merchants/${merchantId}/documents/${documentId}`, {
    headers: { Authorization: `Bearer ${getAccessToken() ?? ""}` },
  });
  if (!res.ok) throw new Error(`document ${res.status}`);
  return URL.createObjectURL(await res.blob());
}
