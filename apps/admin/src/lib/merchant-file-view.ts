import { formatKes } from "@cral/ui/v2";
import { canOpenOps, type OpsViewer } from "@cral/types/src/ops-access";
import { entityWord } from "../components/console/status.js";
import { sectionStatus, type SectionModel } from "../components/console/review/model.js";
import type { DriverStatus } from "./drivers-api.js";
import type { MerchantFile, MerchantFleetRow } from "./merchants-api.js";
import type { FactRow } from "./orders-view.js";
import { listOf } from "./people-view.js";
import { DRIVER_STATUS_VIEW, finishItem, vehicleStatusView, type QueueItem, type StatusView } from "./queue-view.js";
import { nairobiDate } from "./review-cases.js";
import { explainedWords } from "./review-view.js";

/**
 * The merchant file's rules (Phase 7 O5b), pure so they are tested without
 * a DOM. No API call lives here: every count and state is the API's own,
 * and "verified" is said only where it says so.
 */

export const fileKey = (id: string) => ["admin", "merchants", "file", id];

/** An action is never parked while offline to be sent by itself later, and always ends. */
export const FILE_MUTATION = { networkMode: "always", retry: false } as const;
export const ACTION_TIMEOUT_MS = 45_000;

const vehicles = (n: number) => `${n} ${n === 1 ? "vehicle" : "vehicles"}`;
const isAre = (n: number) => (n === 1 ? "is" : "are");

// ---------------------------------------------------------------------
// Who may go where
// ---------------------------------------------------------------------

/** Compose is the owner's page (`admin-comms`); anyone else would land on a 403. v1's link. */
export function messageHref(me: OpsViewer | undefined, m: Pick<MerchantFile, "id" | "name">): string | null {
  return me && canOpenOps(me, { roles: [] }) ? `/communications?merchant=${m.id}&name=${encodeURIComponent(m.name)}` : null;
}

/** The way back: to the vehicle case `?from=` names when this person can open it, else to the list. */
export function backLink(vehicleHref: string | null, registration: string | undefined): { to: string; label: string } {
  return vehicleHref ? { to: vehicleHref, label: `Back to ${registration ?? "the vehicle"}` } : { to: "/merchants", label: "All merchants" };
}

// ---------------------------------------------------------------------
// The review
// ---------------------------------------------------------------------

/** Each account document with its checks, then the checks on the account as a whole. */
export function fileSections(m: Pick<MerchantFile, "owner_type" | "business_documents" | "business_checklist">): SectionModel[] {
  const business = entityWord(m.owner_type) === "business";
  return [
    ...m.business_documents.map((d) => ({
      key: d.kind,
      label: d.label,
      doc: {
        state: d.state,
        document_id: d.document_id,
        review_note: d.review_note,
        original_name: d.original_name,
        expires_at: d.expires_at,
      },
      checklist: d.checklist,
    })),
    ...(m.business_checklist.items.length
      ? [
          {
            key: "business",
            label: business ? "The business as a whole" : "Consistency and payout",
            hint: business
              ? "Address, consistency across documents, payout name - compare with the declared details."
              : "The documents agree on who this is, none look edited, and the payout name is theirs.",
            doc: null,
            checklist: m.business_checklist,
          },
        ]
      : []),
  ];
}

/** A section's last check was answered. */
export function sectionDone(s: SectionModel): { words: string; flagged: boolean } {
  const n = s.checklist.flagged;
  if (n) return { words: `${s.label}: ${n} flagged - it'll go in the request-changes note.`, flagged: true };
  return { words: s.doc && sectionStatus(s) === "accepted" ? `${s.label} accepted - checklist complete.` : `${s.label} checked.`, flagged: false };
}

/**
 * What the dock offers, from the API's own `approved`, `can_approve` and
 * `approve_blockers`. `DecisionDock` holds it back until `can_decide`.
 */
export type FileDock = "approved" | "approve" | "flagged" | "documents";

export function fileDock(m: Pick<MerchantFile, "approved" | "can_approve" | "approve_blockers">): FileDock {
  if (m.approved) return "approved";
  if (m.can_approve) return "approve";
  return m.approve_blockers.flagged > 0 ? "flagged" : "documents";
}

export type FileSheet = "approve" | "changes" | "reopen";

/** Whether a sheet still applies: a read under it can find the file decided by someone else. */
export function sheetOpen(kind: FileSheet, m: Pick<MerchantFile, "approved" | "can_approve" | "can_decide">): boolean {
  if (kind === "reopen") return m.approved;
  return !m.approved && (kind === "approve" ? m.can_approve : m.can_decide);
}

/** A document as it stood when its scan or upload sheet opened. */
export interface DocMark {
  document_id: string | null;
  state: string;
}

export function docMark(s: SectionModel | undefined): DocMark | null {
  return s?.doc ? { document_id: s.doc.document_id, state: s.doc.state } : null;
}

/** The document under an open sheet was replaced, decided or removed since. */
export function docChanged(mark: DocMark | null, s: SectionModel | undefined): boolean {
  const now = docMark(s);
  return !mark || !now || now.document_id !== mark.document_id || now.state !== mark.state;
}

/** Answering a check in the scan viewer may move the document's own state; a new file is still a change. */
export function markAnswered(mark: DocMark | null, s: SectionModel | undefined): DocMark | null {
  const now = docMark(s);
  return mark && now ? { document_id: mark.document_id, state: now.state } : mark;
}

export const CHANGED_WORDS = "This file changed while you had that open. Read it again.";

/** `notify` writes the in-app row with the decision; texts and emails are queued after, and may not go. */
export const TOLD_WORDS = "They see this in the app. We also try SMS and email.";
export const CHANGES_HINT = `${TOLD_WORDS} The file reads Changes sent until you approve it.`;

export interface SheetWords {
  title: string;
  sub?: string;
  points: string[];
  cta: string;
}

export function approveSheet(m: Pick<MerchantFile, "name" | "owner_type" | "stats">): SheetWords {
  const entity = entityWord(m.owner_type);
  const n = m.stats.waiting;
  return {
    title: `Approve ${m.name}?`,
    sub: `Their ${entity} is marked verified, and their listings can go live once each passes its own review. ${TOLD_WORDS}`,
    points: [
      "Every check on every document passed.",
      n > 0 ? `${vehicles(n)} ${isAre(n)} waiting for review.` : "No vehicles are waiting for review.",
    ],
    cta: `Approve ${entity}`,
  };
}

/**
 * Reopening clears `approved_at` and sends nothing (`reopenMerchantReview`):
 * every public list and the daily payout cut need it set.
 */
export function reopenSheet(m: Pick<MerchantFile, "name">): SheetWords {
  return {
    title: `Reopen ${m.name}'s approval?`,
    points: [
      "Their listings come off the customer site until you approve again.",
      "The daily payout run skips them until then.",
      "They aren't told.",
    ],
    cta: "Reopen review",
  };
}

/** Words for a failed press. An unexplained one may have gone through, so it never says "failed". */
export function failedWords(err: unknown, read: "reading" | "read" | "unread"): string {
  const lead = explainedWords(err, "We couldn't confirm that.");
  if (read === "unread") return `${lead} We couldn't read the file again either. Check it before you try again.`;
  if (explainedWords(err, "") !== "") return lead;
  return read === "reading" ? `${lead} Reading the file again.` : `${lead} This is the file as it stands now.`;
}

/**
 * After a failed press: the note is kept, the sheet closes, the alert says
 * so, and the file is read once before anything unlocks (the caller awaits
 * this). `read` never rejects.
 */
export async function recover<T>(
  err: unknown,
  io: {
    keepNote?: (() => void) | undefined;
    closeSheet: () => void;
    setError: (words: string) => void;
    read: () => Promise<T | null>;
    onFile: (file: T) => void | Promise<void>;
    onUnread: () => void;
  },
): Promise<void> {
  io.keepNote?.();
  io.closeSheet();
  io.setError(failedWords(err, "reading"));
  const now = await io.read();
  if (now) await io.onFile(now);
  else io.onUnread();
  io.setError(failedWords(err, now ? "read" : "unread"));
}

// ---------------------------------------------------------------------
// What the page says
// ---------------------------------------------------------------------

/** "Verified on 3 Dec 2026", for an approved file only. */
export const verifiedWords = (m: Pick<MerchantFile, "approved_at">): string =>
  m.approved_at ? `Verified on ${nairobiDate(m.approved_at)}` : "Verified";

/** What waits here. The API's count is vehicles only, so it never says nothing waits. */
export function waitingVehicles(m: Pick<MerchantFile, "stats">): string {
  const n = m.stats.waiting;
  return n > 0 ? `${n} of their ${vehicles(m.stats.submitted)} ${isAre(n)} waiting for review.` : "No vehicle of theirs is waiting for review.";
}

export function fileStats(m: Pick<MerchantFile, "stats">): FactRow[] {
  return [
    { label: "Vehicles sent in", value: String(m.stats.submitted) },
    { label: "Vehicles live", value: String(m.stats.live) },
    { label: "Vehicles waiting on us", value: String(m.stats.waiting) },
    { label: "Vehicles rejected", value: String(m.stats.rejected) },
  ];
}

/** What the merchant typed, to compare with the scans. v1's fields, unmasked as it showed them. */
export function declaredGroups(m: Pick<MerchantFile, "declared">): { title: string; rows: { label: string; value: string | null }[] }[] {
  const { company, person, contact, payout } = m.declared;
  const phone = contact.phone ? `${contact.phone}, ${contact.phone_verified ? "verified" : "not verified"}` : null;
  return [
    ...(company
      ? [
          {
            title: "Company",
            rows: [
              { label: "Registered name", value: company.name },
              { label: "Incorporation no.", value: company.cert_no },
              { label: "Company KRA PIN", value: company.kra_pin },
              { label: "Company email", value: company.email },
              { label: "Physical address", value: company.address },
            ],
          },
        ]
      : []),
    {
      title: company ? "Contact person" : "Owner",
      rows: [
        { label: "Full name", value: person.full_name },
        { label: "National ID no.", value: person.national_id },
        { label: "KRA PIN", value: person.kra_pin },
        { label: "Email", value: contact.email },
        { label: "Phone", value: phone },
      ],
    },
    {
      title: "Payout",
      rows:
        payout.method === "bank"
          ? [
              { label: "Method", value: "Bank" },
              { label: "Bank", value: payout.bank_name },
              { label: "Account name", value: payout.bank_account_name },
              { label: "Account no.", value: payout.bank_account_number },
            ]
          : [
              { label: "Method", value: "M-Pesa" },
              { label: "Name on the line", value: payout.mpesa_name },
              { label: "Number", value: contact.phone },
            ],
    },
  ];
}

// ---------------------------------------------------------------------
// The fleet and the drivers
// ---------------------------------------------------------------------

/** The API joins a vehicle's facts with a middle dot, and a long dash for no county. */
const specWords = (spec: string): string => listOf(spec.split(" \u00b7 ").filter((p) => p !== "\u2014"));

export function fleetItem(v: MerchantFleetRow): QueueItem {
  return finishItem(
    {
      id: v.id,
      to: `/vehicles/${v.id}`,
      title: v.title,
      reg: v.registration,
      sub: specWords(v.spec),
      side: v.daily_rate ? `${formatKes(v.daily_rate.amount)} a day` : "No daily rate",
      sideNote: `${v.docs_accepted} of ${v.docs_total} documents accepted`,
      flags: v.docs_has_issue ? [{ words: "Document missing or sent back", tone: "rejected" }] : [],
      status: vehicleStatusView(v.status, false),
    },
    `${v.registration} ${v.title}`,
  );
}

export function driverRow(d: NonNullable<MerchantFile["drivers"]>[number]): QueueItem {
  const status: StatusView | undefined = DRIVER_STATUS_VIEW[d.status as DriverStatus];
  return finishItem({
    id: d.id,
    to: `/drivers/${d.id}`,
    title: d.full_name,
    sub: d.county,
    flags: [],
    status: status ?? { tone: "neutral", label: "Status not known" },
  });
}
