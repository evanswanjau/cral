import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "@cral/ui/v2";
import { ChecklistRow, type SetCheck } from "./ChecklistRow.js";
import { SECTION_VIEW, needsDecision, sectionAnchor, sectionStatus, type SectionModel } from "./model.js";

/**
 * A document (or a checks-only block) with its checklist underneath.
 *
 * The document's state follows the checklist: every line passed ->
 * Accepted, anything flagged -> Needs changes. Once a section is decided
 * its answer buttons fold away behind a status chip and a "Change" menu
 * (ask for a new upload / undo) - the reviewer isn't left looking at live
 * Accept/Reject buttons on a finished line.
 *
 * Phase 7 O2a: on `@cral/ui/v2`, not from a canvas or preview screen. Same
 * props as v1 plus an optional `locked` (offline, or an action is on its
 * way): answers, Accept and the menu go off; Open scan and the fold stay.
 */
export function ReviewSection({
  section,
  savingItemId,
  docBusy,
  locked = false,
  answersLocked,
  onSetCheck,
  onOpenScan,
  onRequestUpload,
  onUndo,
  onAccept,
  onComplete,
  children,
}: {
  section: SectionModel;
  savingItemId: string | null;
  docBusy?: boolean;
  locked?: boolean;
  /** Locks the answers only (a row being saved locks itself); defaults to `locked`. */
  answersLocked?: boolean;
  onSetCheck: SetCheck;
  onOpenScan?: () => void;
  onRequestUpload?: () => void;
  onUndo?: () => void;
  /** Only for a document with no checks of its own - it is accepted by hand. */
  onAccept?: () => void;
  /** Fired when the checklist goes from incomplete to complete - the parent moves the reviewer on. */
  onComplete?: () => void;
  children?: ReactNode;
}): JSX.Element {
  const status = sectionStatus(section);
  const view = SECTION_VIEW[status];
  const cl = section.checklist;
  const doc = section.doc;
  const [open, setOpen] = useState(!cl.complete);
  const titleId = useId();
  const listId = useId();

  // Fold a section away the moment its last line is answered.
  const wasComplete = useRef(cl.complete);
  useEffect(() => {
    if (cl.complete && !wasComplete.current) {
      setOpen(false);
      onComplete?.();
    }
    if (!cl.complete && wasComplete.current) setOpen(true);
    wasComplete.current = cl.complete;
  }, [cl.complete, onComplete]);

  const decided = status !== "todo" && status !== "working" && status !== "missing";
  const menuItems: { label: string; tone?: "danger"; onClick: () => void }[] = [];
  if (doc?.document_id && status !== "sent_back" && onRequestUpload) {
    menuItems.push({ label: "Ask for a new upload", tone: "danger", onClick: onRequestUpload });
  }
  if (doc && onUndo && (doc.state === "ok" || doc.state === "rejected" || cl.checked > 0)) {
    menuItems.push({ label: "Undo and start this document again", onClick: onUndo });
  }

  const pct = cl.total ? Math.round((cl.checked / cl.total) * 100) : 0;
  const sub =
    status === "sent_back" && doc?.review_note
      ? doc.review_note
      : doc
        ? [
            doc.original_name ?? (doc.state === "missing" ? "Nothing uploaded yet" : null),
            doc.expires_at ? `expires ${doc.expires_at}` : null,
            doc.uploaded_by_agent ? `uploaded by agent ${doc.uploaded_by_agent}` : null,
          ]
            .filter(Boolean)
            .join(", ")
        : section.hint ?? "";

  return (
    <section
      id={sectionAnchor(section.key)}
      aria-labelledby={titleId}
      className={open && !cl.complete ? "ops-panel ops-section is-active" : "ops-panel ops-section"}
    >
      <div className="ops-section__head">
        <span className={`ops-section__glyph ops-tone--${view.tone}`} aria-hidden="true">
          <Icon name={view.icon} size={16} />
        </span>
        <div className="ops-section__title">
          <h2 id={titleId} className="ops-panel__title">
            {section.label}
          </h2>
          {sub && <p className={status === "sent_back" ? "ops-panel__sub is-red" : "ops-panel__sub"}>{sub}</p>}
        </div>
        <span className={`ops-chip ops-tone--${view.tone}`}>
          <Icon name={view.icon} size={14} />
          {status === "working" ? `${cl.checked} of ${cl.total}` : view.label}
        </span>
        {onOpenScan && (
          <Button variant="secondary" size="sm" icon="doc" onClick={onOpenScan} disabled={!doc?.document_id}>
            Open scan
          </Button>
        )}
        {menuItems.length > 0 && (
          <Menu label={decided ? "Change" : "More"} subject={section.label} busy={!!docBusy || locked} items={menuItems} />
        )}
      </div>

      {children}

      {needsDecision(section) && onAccept && (
        <div className="ops-section__hand">
          <p>
            No checks apply to this document for this {section.key === "tracker_certificate" ? "car" : "case"}. Open the
            scan, look it over, and accept it - or ask for a new upload.
          </p>
          <Button variant="secondary" size="sm" icon="check" disabled={docBusy || locked} onClick={onAccept}>
            Accept
          </Button>
        </div>
      )}

      {cl.total > 0 && (
        <>
          <button type="button" onClick={() => setOpen((v) => !v)} className="ops-section__toggle" aria-expanded={open} aria-controls={listId}>
            <span className="ops-section__toggle-label">
              <Icon name={open ? "chevron-down" : "chevron-right"} size={16} />
              {cl.complete ? "Checklist complete" : "Checklist"}
            </span>
            <span className="ops-section__toggle-count">
              <span className="ops-bar ops-bar--short" aria-hidden="true">
                <span className={cl.flagged ? "ops-bar__fill is-flag" : "ops-bar__fill"} style={{ width: `${pct}%` }} />
              </span>
              <span className="ops-mono">
                {cl.checked}/{cl.total}
                {cl.flagged ? `, ${cl.flagged} flagged` : ""}
              </span>
            </span>
          </button>
          {open && (
            <div id={listId}>
              {cl.items.map((it, i) => (
                <ChecklistRow key={it.id} item={it} index={i} saving={savingItemId === it.id} locked={answersLocked ?? locked} onSet={onSetCheck} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function Menu({
  label,
  subject,
  busy,
  items,
}: {
  label: string;
  subject: string;
  busy: boolean;
  items: { label: string; tone?: "danger"; onClick: () => void }[];
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  // Button takes no ref, so reach the trigger through the wrapper.
  const focusTrigger = () => ref.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        ref.current?.querySelector<HTMLButtonElement>("button[aria-haspopup]")?.focus();
      }
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);
  return (
    <div ref={ref} className="ops-menu">
      <Button
        variant="secondary"
        size="sm"
        trailingIcon="chevron-down"
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${label}: ${subject}`}
      >
        {label}
      </Button>
      {open && (
        <div role="menu" className="ops-menu__list">
          {items.map((it) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                focusTrigger();
                it.onClick();
              }}
              className={it.tone === "danger" ? "ops-menu__item is-danger" : "ops-menu__item"}
            >
              {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
