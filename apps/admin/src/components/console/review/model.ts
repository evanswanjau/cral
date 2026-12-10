import type { IconName } from "@cral/ui/v2";
import type { ChecklistBlock, DocState } from "../../../lib/vehicles-api.js";

/**
 * One reviewable section of a case or a merchant file: a document with the
 * checklist that hangs under it, or a checks-only block (photos, the
 * account-wide business checks). Shared by the vehicle case and the
 * merchant file so both screens read the same way.
 *
 * Checklist-first (owner's call, 2026-09-25): every item needs an answer,
 * a document is accepted once every item under it passes, and the case's
 * decisions unlock only when every section is complete.
 */
export interface SectionDoc {
  state: DocState;
  document_id: string | null;
  review_note: string | null;
  original_name: string | null;
  expires_at: string | null;
  /** PR AG3: shown as "uploaded by agent <name>". */
  uploaded_by_agent?: string | null;
}

export interface SectionModel {
  key: string;
  label: string;
  /** Short line under the label, e.g. what the section is for. */
  hint?: string;
  doc: SectionDoc | null;
  checklist: ChecklistBlock;
}

export type SectionStatus =
  | "todo"
  | "working"
  | "accepted"
  | "done"
  | "flagged"
  | "sent_back"
  | "missing"
  | "expiring";

export function sectionStatus(s: SectionModel): SectionStatus {
  const cl = s.checklist;
  if (s.doc?.state === "rejected") return "sent_back";
  if (s.doc?.state === "ok") return "accepted";
  if (cl.total > 0 && cl.complete) {
    if (cl.flagged) return "flagged";
    if (s.doc?.state === "expiring") return "expiring";
    return s.doc ? "accepted" : "done";
  }
  if (s.doc?.state === "missing" && cl.checked === 0) return "missing";
  return cl.checked > 0 ? "working" : "todo";
}

/**
 * An uploaded document with no checks of its own (e.g. the tracker on a car
 * under the rate line) that nobody has decided - it is accepted by hand, and
 * counts as one open check until then. Mirrors `undecidedUncheckedDocs`.
 */
export function needsDecision(s: SectionModel): boolean {
  return !!s.doc?.document_id && s.checklist.total === 0 && s.doc.state === "pending";
}

/** Whether a section still needs the reviewer - drives "jump to the next one". */
export function sectionOpen(s: SectionModel): boolean {
  return !s.checklist.complete || needsDecision(s);
}

/** The v2 tone a section's chip is drawn in: the four status tints, or plain grey. */
export type SectionTone = "neutral" | "review" | "verified" | "pending" | "rejected";

/**
 * Icon + word + tone, never colour alone (Phase 7 O2a: v2 icons replace
 * the v1 glyphs, which were not in the brand fonts).
 */
export const SECTION_VIEW: Record<SectionStatus, { label: string; icon: IconName; tone: SectionTone }> = {
  todo: { label: "To review", icon: "clock", tone: "neutral" },
  working: { label: "In progress", icon: "eye", tone: "review" },
  accepted: { label: "Accepted", icon: "check", tone: "verified" },
  done: { label: "Checked", icon: "check", tone: "verified" },
  flagged: { label: "Needs changes", icon: "alert", tone: "pending" },
  expiring: { label: "Expiring soon", icon: "clock", tone: "pending" },
  sent_back: { label: "New upload requested", icon: "refresh", tone: "rejected" },
  missing: { label: "Not uploaded", icon: "doc", tone: "neutral" },
};

export function sectionAnchor(key: string): string {
  return `review-section-${key}`;
}

export function scrollToSection(key: string): void {
  const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  document.getElementById(sectionAnchor(key))?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
}

/** Totals across every section - the dock's progress. */
export function reviewProgress(sections: SectionModel[]): { checked: number; total: number; flagged: number } {
  return sections.reduce(
    (acc, s) => {
      const handDecided = !!s.doc?.document_id && s.checklist.total === 0;
      return {
        checked: acc.checked + s.checklist.checked + (handDecided && !needsDecision(s) ? 1 : 0),
        total: acc.total + s.checklist.total + (handDecided ? 1 : 0),
        flagged: acc.flagged + s.checklist.flagged,
      };
    },
    { checked: 0, total: 0, flagged: 0 },
  );
}
