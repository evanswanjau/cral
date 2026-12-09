import type { StatusTone } from "@cral/ui/v2";
import { clean, nairobiDate } from "./payout-view.js";
import type {
  MerchantProfile,
  MerchantProfilePatch,
  OwnerType,
  PayoutMethod,
  PayoutSchedule,
  PayoutSettingsInput,
  ProfileDocument,
} from "./settings-api.js";

/**
 * The words and rules of Settings' Business / My profile and Payouts tabs
 * (Phase 7 M9a), kept pure so they are tested. Same calls and payloads as
 * v1; each sentence is backed by `apps/api`:
 * `modules/merchant/service.ts` (`getProfile`, `patchProfile`,
 * `requestProfileChange`, `updatePayoutSettings`),
 * `modules/payouts/schedule.ts` (`payoutDueOn`,
 * `merchantPayoutDestination`), `modules/auth/service.ts`
 * (`startPhoneVerification`, `account_suspended`, the deletion sweep).
 * Merchant copy is "-" only, never a "%", commission terms or a deposit.
 */

// ---------------------------------------------------------------------
// The frame
// ---------------------------------------------------------------------

export const SETTINGS_TABS = ["business", "payouts", "notifications", "security"] as const;
export type SettingsTab = (typeof SETTINGS_TABS)[number];

/** `?tab=` as a tab; anything else is the first tab (notifications and Today link by key). */
export function settingsTab(raw: string | null): SettingsTab {
  return (SETTINGS_TABS as readonly string[]).includes(raw ?? "") ? (raw as SettingsTab) : "business";
}

/** An individual has no business: the first tab is their own profile (same key and URL). */
export function tabLabel(key: SettingsTab, ownerType: OwnerType | undefined): string {
  switch (key) {
    case "business":
      return ownerType === "company" ? "Business" : "My profile";
    case "payouts":
      return "Payouts";
    case "notifications":
      return "Notifications";
    case "security":
      return "Security";
  }
}

export const SETTINGS_LEDE = "Your details, where your payouts go, and how CRAL reaches you.";

/** The account's name: the company's, else the person's. */
export function accountName(p: Pick<MerchantProfile, "owner_type" | "company_name" | "first_name" | "surname">): string {
  if (p.owner_type === "company") return clean(p.company_name).trim() || "Your business";
  return [p.first_name, p.surname].map((s) => clean(s).trim()).filter(Boolean).join(" ") || "Your account";
}

/**
 * The account line. "Approved by CRAL" only from `approved_at` (a change
 * approval clears it and the account is reviewed again). `member_since`
 * is `merchants.created_at`, the sign-up day, not an approval day.
 */
export function accountWords(
  p: Pick<MerchantProfile, "approved_at" | "profile_locked" | "member_since">,
): { tone: StatusTone; label: string; since: string } {
  const since = `Signed up ${nairobiDate(p.member_since)}`;
  if (p.approved_at) return { tone: "verified", label: "Approved by CRAL", since };
  if (p.profile_locked) return { tone: "review", label: "In review", since };
  return { tone: "pending", label: "Not sent for review", since };
}

/** The API's own sentence (`account_suspended`): nothing else is said about a suspension. */
export const SUSPENDED_WORDS = "This account is suspended. Contact CRAL support.";

/**
 * A banner for a suspended or closing account, else null. Closing: the
 * deletion sweep scrubs the sign-in, email and phone on the user row and
 * keeps the merchant, its listings and bookings; payout runs are cut only
 * for active users (`cutDuePayoutRuns`), so no new run is scheduled while
 * it closes (Finance's cut-now in Ops has no status check: no stronger claim).
 */
export function statusBanner(
  p: Pick<MerchantProfile, "account_status" | "deletion_scheduled_at">,
): { title: string; body: string | null; link: boolean } | null {
  if (p.account_status === "suspended") return { title: SUSPENDED_WORDS, body: null, link: false };
  if (p.account_status !== "pending_deletion") return null;
  const when = p.deletion_scheduled_at ? `on ${nairobiDate(p.deletion_scheduled_at)}` : "30 days after you asked";
  return {
    title: "This account is closing",
    body: `Your sign-in, email and phone number are removed ${when} unless you keep the account. No new payout runs are scheduled while it is closing.`,
    link: true,
  };
}

// ---------------------------------------------------------------------
// Business / My profile
// ---------------------------------------------------------------------

/** The eleven fields onboarding's "Your details" asks for, the only ones a patch or change request sends. */
export const PROFILE_FIELDS = [
  "first_name",
  "middle_name",
  "surname",
  "national_id",
  "kra_pin",
  "phone",
  "company_name",
  "company_cert_no",
  "company_kra",
  "company_email",
  "company_address",
] as const;
export type ProfileField = (typeof PROFILE_FIELDS)[number];
export type ProfileDraft = Record<ProfileField, string>;

export const FIELD_LABEL: Record<ProfileField, string> = {
  first_name: "First name",
  middle_name: "Middle name",
  surname: "Surname",
  national_id: "National ID number",
  kra_pin: "KRA PIN",
  phone: "Phone number",
  company_name: "Company name",
  company_cert_no: "Certificate of incorporation",
  company_kra: "Company KRA PIN",
  company_email: "Company email",
  company_address: "Company physical location",
};

export function profileDraft(p: MerchantProfile): ProfileDraft {
  const d = {} as ProfileDraft;
  for (const k of PROFILE_FIELDS) d[k] = (p[k] as string | null) ?? "";
  return d;
}

/** Only the fields that differ from what was loaded (v1's `diffPatch`). */
export function profilePatch(base: ProfileDraft, draft: ProfileDraft): MerchantProfilePatch {
  const patch: Record<string, string> = {};
  for (const k of PROFILE_FIELDS) if (draft[k] !== base[k]) patch[k] = draft[k];
  return patch as MerchantProfilePatch;
}

/** "Phone number, KRA PIN": the fields a pending change touches. */
export function changeFieldsWords(changes: Record<string, string>): string {
  return Object.keys(changes)
    .map((k) => FIELD_LABEL[k as ProfileField] ?? k.replace(/_/g, " "))
    .join(", ");
}

export type ProfileMode = "open" | "locked" | "requesting" | "pending";

/**
 * open: before onboarding is submitted, saves apply (`PATCH`). locked:
 * submitted, read-only (`PATCH` is 409 `profile_locked`). requesting: the
 * merchant pressed "Request a change", saves go to review. pending: a
 * change waits for review (it can be withdrawn).
 */
export function profileMode(p: Pick<MerchantProfile, "profile_locked" | "pending_change">, editing: boolean): ProfileMode {
  if (!p.profile_locked) return "open";
  if (editing) return "requesting";
  return p.pending_change ? "pending" : "locked";
}

export const canEditProfile = (mode: ProfileMode): boolean => mode === "open" || mode === "requesting";

export const LOCKED_WORDS = "These details are locked once onboarding is sent. A change goes to CRAL for review, and the account is checked again once it is approved.";

/** The save bar's words for each editable mode. */
export function profileSaveWords(mode: ProfileMode): { label: string; message: string } {
  if (mode === "requesting") return { label: "Send for review", message: "This change goes to CRAL for review" };
  return { label: "Save changes", message: "Unsaved changes on this page" };
}

/**
 * The verify control shows with no unsaved phone edit, whatever the lock:
 * an approved phone change clears `phone_verified` on a locked profile,
 * and the start call texts the number on the account (`users.phone`).
 * v1 hid it on a locked profile (Phase 7 M9a, `identity-auth.md`).
 */
export function canVerifyPhone(p: Pick<MerchantProfile, "phone" | "phone_verified">, dirty: boolean): boolean {
  return Boolean(p.phone) && !p.phone_verified && !dirty;
}

export const PHONE_UNVERIFIED_WORDS = "This number isn't verified yet. CRAL texts and M-Pesa payouts need a verified number.";

/** The code step's label: the masked number from the start call, never a typed or requested number. */
export function codeSentWords(masked: string): string {
  return `Enter the 6-digit code texted to ${clean(masked).trim() || "your phone"}`;
}

export type DocState = "ok" | "pending" | "expiring" | "rejected" | "missing";

/** The API reads a document never uploaded as "pending": with no file it is "missing". */
export function docState(doc: Pick<ProfileDocument, "review_state" | "document_id">): DocState {
  return doc.document_id ? doc.review_state : "missing";
}

/** The line under a document: Ops's reason when sent back, else when it was uploaded. */
export function docLine(doc: Pick<ProfileDocument, "review_state" | "review_note" | "uploaded_at" | "document_id">): string {
  if (doc.review_state === "rejected" && doc.document_id) {
    const note = clean(doc.review_note).trim();
    return note ? `Sent back: ${note}` : "Sent back by the reviewer";
  }
  if (doc.document_id && doc.uploaded_at) return `Uploaded ${nairobiDate(doc.uploaded_at)}`;
  return "Not uploaded yet";
}

/**
 * The upload button's words, or null for view only. A rejected or
 * expiring document can always be replaced, even on a locked account (the
 * file goes back to a reviewer, no change request); others only while the
 * fields are editable.
 */
export function docAction(doc: Pick<ProfileDocument, "review_state" | "document_id">, canEdit: boolean): string | null {
  if (doc.document_id && (doc.review_state === "rejected" || doc.review_state === "expiring")) return "Upload a new one";
  if (!canEdit) return null;
  return doc.document_id ? "Replace" : "Upload";
}

/**
 * The line under the documents. Any upload shown (editable, or a rejected
 * or expiring file): it goes to a reviewer. Otherwise how to replace one;
 * "above" only when the "Request a change" button is there (not while a
 * change is pending).
 */
export function docsFoot(canUpload: boolean, pending: boolean): string {
  if (canUpload) return "A new file goes to a CRAL reviewer.";
  return pending ? "To replace a document, request a change." : "To replace a document, request a change above.";
}

// ---------------------------------------------------------------------
// Payouts
// ---------------------------------------------------------------------

export interface PayoutDraft {
  method: PayoutMethod;
  schedule: PayoutSchedule;
  mpesa_name: string;
  bank_name: string;
  bank_branch: string;
  bank_account_name: string;
  bank_account_number: string;
}

export function payoutDraft(p: Pick<MerchantProfile, "payout">): PayoutDraft {
  const py = p.payout;
  return {
    method: py.method,
    schedule: py.schedule,
    mpesa_name: py.mpesa_name ?? "",
    bank_name: py.bank_name ?? "",
    bank_branch: py.bank_branch ?? "",
    bank_account_name: py.bank_account_name ?? "",
    bank_account_number: py.bank_account_number ?? "",
  };
}

/** The `PUT /merchant/payout-settings` body, exactly v1's `toPayload` (bank is always monthly). */
export function payoutBody(d: PayoutDraft): PayoutSettingsInput {
  if (d.method === "bank") {
    return {
      method: "bank",
      schedule: "monthly",
      bank_name: d.bank_name,
      bank_branch: d.bank_branch,
      bank_account_name: d.bank_account_name,
      bank_account_number: d.bank_account_number,
    };
  }
  return { method: "mpesa", schedule: d.schedule, mpesa_name: d.mpesa_name };
}

export function payoutDirty(base: PayoutDraft, draft: PayoutDraft): boolean {
  return (Object.keys(base) as Array<keyof PayoutDraft>).some((k) => base[k] !== draft[k]);
}

/**
 * What stops a bank payout run from being cut (`merchantPayoutDestination`,
 * 422 `bank_details_missing`): a hint, not a save block. Read from the
 * draft, which is the saved profile when nothing is unsaved.
 */
export function bankGaps(d: Pick<PayoutDraft, "method" | "bank_name" | "bank_account_number">): string | null {
  if (d.method !== "bank") return null;
  const missing = [!d.bank_name.trim() && "the bank", !d.bank_account_number.trim() && "the account number"].filter(Boolean);
  if (missing.length === 0) return null;
  return `Add ${missing.join(" and ")}. A bank payout can't be sent without ${missing.length === 1 ? "it" : "them"}.`;
}

/** The M-Pesa line's gap (422 `payout_phone_unverified`): a hint, not a save block. */
export function mpesaGap(d: Pick<PayoutDraft, "method">, p: Pick<MerchantProfile, "phone" | "phone_verified">): string | null {
  if (d.method !== "mpesa") return null;
  if (!p.phone) return "Add a phone number on the My profile tab. M-Pesa payouts go to it.";
  if (!p.phone_verified) return "Verify your phone number on the My profile tab. M-Pesa payouts need a verified number.";
  return null;
}

/** Companies are paid by bank only (422 `mpesa_not_allowed_for_company`, the API's sentence). */
export function methodReason(ownerType: OwnerType): string {
  return ownerType === "company"
    ? "Registered companies are paid by bank transfer only."
    : "M-Pesa goes to your account phone number. A bank account must be in your own name.";
}

export const METHOD_CHOICES: Array<{ key: PayoutMethod; label: string }> = [
  { key: "mpesa", label: "M-Pesa" },
  { key: "bank", label: "Bank account" },
];

export const SCHEDULE_CHOICES: Array<{ key: PayoutSchedule; label: string }> = [
  { key: "weekly", label: "Mondays" },
  { key: "monthly", label: "The 1st of the month" },
];

/**
 * When money is added to a run (`payoutDueOn`: bank and M-Pesa monthly on
 * the 1st, M-Pesa weekly on Mondays, Nairobi). A run is cut that day and
 * Finance sends it from Ops, so no "paid on" day is promised.
 */
export function scheduleWords(method: PayoutMethod, schedule: PayoutSchedule): string {
  const day = method === "bank" || schedule === "monthly" ? "on the 1st of each month" : "on Mondays";
  return `Money ready for you is added to a payout run ${day}.`;
}

/** The bank account's owner, for the hint under the bank fields. */
export function bankNameRule(p: Pick<MerchantProfile, "owner_type" | "company_name">): string {
  if (p.owner_type === "company") return `The account must be in the name of ${clean(p.company_name).trim() || "your company"}.`;
  return "The account must be in your own name.";
}

/** The bank picker's options: a blank first, the saved bank kept even when it is not on the list. */
export function bankOptions(banks: readonly string[], current: string): Array<{ value: string; label: string }> {
  const list = current && !banks.includes(current) ? [current, ...banks] : [...banks];
  return [{ value: "", label: "Select a bank" }, ...list.map((b) => ({ value: b, label: b }))];
}

export const STATEMENTS_EMPTY = {
  title: "No statements yet",
  body: "A month shows here once a payout run is made in it.",
};
