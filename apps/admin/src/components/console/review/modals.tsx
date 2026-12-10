import { useEffect, useId, useState, type ReactNode } from "react";
import { Button, Icon, IconButton, Sheet, useDialog, useOnline } from "@cral/ui/v2";
import { canConfirm, closeUnlessBusy, OFFLINE_ACTION_WORDS } from "../../../lib/review-view.js";
import { ChecklistRow, type SetCheck } from "./ChecklistRow.js";
import { SECTION_VIEW, needsDecision, sectionStatus, type SectionModel } from "./model.js";

/**
 * The review kit's confirm sheets and scan viewer (Phase 7 O2a). The
 * sheets are the v2 `Sheet` (focus trapped and returned, Esc and the scrim
 * close); the scan viewer keeps its own full-size dialog on `useDialog`.
 * Not from a canvas or preview screen. Each sheet
 * reads the browser's online flag itself: its main button is off offline.
 */

/**
 * The v1 modal frame, now a v2 Sheet. `width` is kept for callers and
 * ignored: the Sheet sizes itself. While `busy`, Esc, the scrim and the x
 * do nothing, so the sheet stays until the action ends.
 */
export function Shell({
  title,
  sub,
  busy = false,
  children,
  footer,
  onClose,
}: {
  title: string;
  sub?: string | undefined;
  width?: number;
  busy?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  onClose: () => void;
}): JSX.Element | null {
  return (
    <Sheet open onClose={closeUnlessBusy(busy, onClose)} title={title} description={sub} footer={footer}>
      {children}
    </Sheet>
  );
}

function Footer({ offline, children }: { offline: boolean; children: ReactNode }): JSX.Element {
  return (
    <div className="ops-sheet-foot">
      {offline && <p className="ops-sheet-foot__offline">{OFFLINE_ACTION_WORDS}</p>}
      <div className="ops-sheet-foot__acts">{children}</div>
    </div>
  );
}

/** Approve confirmation - a summary of what happens, and an optional note. */
export function ApproveModal({
  title,
  sub,
  points,
  cta,
  withNote,
  warn = false,
  busy,
  onConfirm,
  onClose,
}: {
  title: string;
  /** Left out where there is nothing to add (the tow quote sheet with no figure). */
  sub?: string | undefined;
  points: string[];
  cta: string;
  withNote?: boolean;
  /** The points are consequences to weigh, not checks passed (Reopen review). */
  warn?: boolean;
  busy: boolean;
  onConfirm: (note?: string) => void;
  onClose: () => void;
}): JSX.Element | null {
  const [note, setNote] = useState("");
  const online = useOnline();
  const noteId = useId();
  const ok = canConfirm({ pending: busy, online, note, noteRequired: false });
  return (
    <Shell
      title={title}
      sub={sub}
      width={540}
      busy={busy}
      onClose={onClose}
      footer={
        <Footer offline={!online}>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={warn ? "danger" : "primary"}
            disabled={!ok}
            loading={busy}
            data-autofocus={withNote ? undefined : true}
            onClick={() => onConfirm(note.trim() || undefined)}
          >
            {cta}
          </Button>
        </Footer>
      }
    >
      <div className="ops-sheet-body">
        <ul className="ops-points">
          {points.map((t) => (
            <li key={t}>
              <Icon name={warn ? "alert" : "check"} size={16} />
              <span>{t}</span>
            </li>
          ))}
        </ul>
        {withNote && (
          <div>
            <label className="ops-label" htmlFor={noteId}>
              Note for the merchant (optional)
            </label>
            <textarea id={noteId} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} placeholder="Anything they should know." className="ops-textarea" />
          </div>
        )}
      </div>
    </Shell>
  );
}

/**
 * Request changes / reject. Opens pre-filled from the flagged checklist
 * items; the canned templates stay as quick-adds that append.
 */
export function ReasonModal({
  mode,
  subject,
  suggestedNote,
  templates,
  hint,
  busy,
  initialNote,
  onNoteChange,
  onConfirm,
  onClose,
}: {
  mode: "changes" | "reject";
  subject: string;
  suggestedNote: string;
  templates?: [string, string][];
  hint: string;
  busy: boolean;
  /** A note kept from a failed send (O2d review): the sheet reopens with it instead of the suggestion. */
  initialNote?: string | undefined;
  /** Every edit, so the page can keep the words if a failure closes the sheet. */
  onNoteChange?: ((note: string) => void) | undefined;
  onConfirm: (note: string) => void;
  onClose: () => void;
}): JSX.Element | null {
  const [note, setNoteState] = useState(initialNote ?? suggestedNote);
  const setNote = (v: string) => {
    setNoteState(v);
    onNoteChange?.(v);
  };
  const online = useOnline();
  const noteId = useId();
  const reject = mode === "reject";
  const ok = canConfirm({ pending: busy, online, note, noteRequired: true });
  return (
    <Shell
      title={reject ? `Reject ${subject}` : `Request changes: ${subject}`}
      sub={
        reject
          ? "A rejection closes the case. The merchant must start a fresh submission."
          : "Nothing is published. The merchant fixes what you list and comes back to you."
      }
      width={580}
      busy={busy}
      onClose={onClose}
      footer={
        <Footer offline={!online}>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant={reject ? "danger" : "primary"} disabled={!ok} loading={busy} onClick={() => onConfirm(note.trim())}>
            {reject ? "Reject and close" : "Send to merchant"}
          </Button>
        </Footer>
      }
    >
      <div className="ops-sheet-body">
        <div>
          <label className="ops-label" htmlFor={noteId}>
            What the merchant reads
          </label>
          <textarea
            id={noteId}
            data-autofocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={suggestedNote ? undefined : "Say what needs to change, plainly."}
            className="ops-textarea ops-textarea--tall"
            aria-describedby={`${noteId}-hint`}
          />
          <p id={`${noteId}-hint`} className="ops-hintline">
            {suggestedNote ? "Written from the checks you flagged. Edit freely." : "Nothing was flagged - write the reason yourself, or add one below."}
          </p>
        </div>
        {templates && templates.length > 0 && (
          <div>
            <p className="ops-label">Add a common reason</p>
            <div className="ops-quickadds">
              {templates.map(([label, body]) => (
                <Button
                  key={label}
                  variant="secondary"
                  size="sm"
                  onClick={() => setNote(note.trim() ? `${note.trimEnd()}\n- ${body}` : body)}
                >
                  + {label}
                </Button>
              ))}
            </div>
          </div>
        )}
        <p className={reject ? "ops-callout ops-tone--rejected" : "ops-callout ops-tone--pending"}>{hint}</p>
      </div>
    </Shell>
  );
}

/**
 * A one-note confirm sheet (O2c2: parts take down and the seller pause).
 * The note is required and the reader gets it as written.
 */
export function NoteModal({
  title,
  sub,
  label,
  cta,
  busy,
  initialNote,
  onNoteChange,
  maxLength,
  onConfirm,
  onClose,
}: {
  title: string;
  sub: string;
  /** "What the seller reads" */
  label: string;
  cta: string;
  busy: boolean;
  /** The API's own cap on the note, when it has one (tow decline: 1000). */
  maxLength?: number | undefined;
  /** A note kept from a failed send (O2d review): the sheet reopens with it. */
  initialNote?: string | undefined;
  /** Every edit, so the page can keep the words if a failure closes the sheet. */
  onNoteChange?: ((note: string) => void) | undefined;
  onConfirm: (note: string) => void;
  onClose: () => void;
}): JSX.Element | null {
  const [note, setNoteState] = useState(initialNote ?? "");
  const setNote = (v: string) => {
    setNoteState(v);
    onNoteChange?.(v);
  };
  const online = useOnline();
  const noteId = useId();
  const ok = canConfirm({ pending: busy, online, note, noteRequired: true });
  return (
    <Shell
      title={title}
      sub={sub}
      busy={busy}
      onClose={onClose}
      footer={
        <Footer offline={!online}>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={() => onConfirm(note.trim())}>
            {cta}
          </Button>
        </Footer>
      }
    >
      <div className="ops-sheet-body">
        <div>
          <label className="ops-label" htmlFor={noteId}>
            {label}
          </label>
          <textarea id={noteId} data-autofocus value={note} onChange={(e) => setNote(e.target.value)} maxLength={maxLength} className="ops-textarea" />
        </div>
      </div>
    </Shell>
  );
}

/** "Ask for a new upload" on one document - the merchant reads the note verbatim. */
export function UploadRequestModal({
  docLabel,
  flaggedNote,
  busy,
  initialNote,
  onNoteChange,
  onConfirm,
  onClose,
}: {
  docLabel: string;
  flaggedNote: string;
  busy: boolean;
  /** A note kept from a failed send, as in `ReasonModal`. */
  initialNote?: string | undefined;
  onNoteChange?: ((note: string) => void) | undefined;
  onConfirm: (note: string) => void;
  onClose: () => void;
}): JSX.Element | null {
  const [note, setNoteState] = useState(initialNote ?? flaggedNote);
  const setNote = (v: string) => {
    setNoteState(v);
    onNoteChange?.(v);
  };
  const online = useOnline();
  const noteId = useId();
  const ok = canConfirm({ pending: busy, online, note, noteRequired: true });
  return (
    <Shell
      title={`Ask for a new ${docLabel.toLowerCase()}`}
      sub="The merchant is told straight away and uploads a replacement. Its checks are skipped until the new file arrives."
      width={520}
      busy={busy}
      onClose={onClose}
      footer={
        <Footer offline={!online}>
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button variant="danger" disabled={!ok} loading={busy} onClick={() => onConfirm(note.trim())}>
            Send request
          </Button>
        </Footer>
      }
    >
      <div className="ops-sheet-body">
        <div>
          <label className="ops-label" htmlFor={noteId}>
            What the merchant reads
          </label>
          <textarea
            id={noteId}
            data-autofocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. The scan is cut off at the top - photograph the whole page."
            className="ops-textarea"
          />
        </div>
      </div>
    </Shell>
  );
}

/**
 * The scan beside its checklist, so the reviewer ticks lines while looking
 * at the document instead of flipping between a modal and the page. Its
 * own full-size dialog (a Sheet is too narrow for a scan), with focus
 * trapped and returned by `useDialog`. `locked` turns the answers and
 * Accept off; looking and moving on stay open.
 */
export function ScanViewer({
  section,
  loadUrl,
  savingItemId,
  locked = false,
  answersLocked,
  onSetCheck,
  onNext,
  nextLabel,
  onAccept,
  onClose,
}: {
  section: SectionModel;
  loadUrl: () => Promise<string>;
  /** For a document with no checks of its own - accept it from the viewer. */
  onAccept?: (() => void) | undefined;
  savingItemId: string | null;
  locked?: boolean;
  /** Locks the answers only; defaults to `locked`. */
  answersLocked?: boolean;
  onSetCheck: SetCheck;
  onNext?: (() => void) | undefined;
  nextLabel?: string | undefined;
  onClose: () => void;
}): JSX.Element {
  const [url, setUrl] = useState<string | null>(null);
  const [isImage, setIsImage] = useState(false);
  const [failed, setFailed] = useState(false);
  const panel = useDialog<HTMLDivElement>(true, onClose);
  const titleId = useId();
  const docId = section.doc?.document_id;
  useEffect(() => {
    let made: string | null = null;
    let live = true;
    setUrl(null);
    setFailed(false);
    loadUrl()
      .then((u) => {
        made = u;
        if (!live) return URL.revokeObjectURL(u);
        // An image fits the pane; a PDF needs the browser's own viewer.
        return fetch(u)
          .then((r) => r.blob())
          .then((b) => {
            if (!live) return;
            setIsImage(b.type.startsWith("image/"));
            setUrl(u);
          });
      })
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
    // loadUrl is recreated each render; the document id is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docId]);

  const view = SECTION_VIEW[sectionStatus(section)];
  const cl = section.checklist;
  const sub = [section.doc?.original_name, section.doc?.expires_at ? `expires ${section.doc.expires_at}` : null].filter(Boolean).join(", ");
  return (
    <div className="ops-scan-root">
      <div className="ops-scan-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={panel} className="ops-scan" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="ops-scan__head">
          <div>
            <h2 id={titleId} className="ops-scan__title">
              {section.label}
            </h2>
            {sub && <p className="ops-panel__sub">{sub}</p>}
          </div>
          <IconButton icon="x" label="Close" onClick={onClose} />
        </div>
        <div className="ops-scan__body">
          <div className="ops-scan__file">
            {failed ? (
              <p className="ops-scan__msg is-red">This file is no longer stored.</p>
            ) : url ? (
              isImage ? (
                <a href={url} target="_blank" rel="noreferrer" title="Open full size" className="ops-scan__imglink">
                  <img src={url} alt={`${section.label} scan`} className="ops-scan__img" />
                </a>
              ) : (
                <iframe title={`${section.label} scan`} src={url} className="ops-scan__frame" />
              )
            ) : (
              <p className="ops-scan__msg" role="status">
                Loading the file
              </p>
            )}
          </div>
          <div className="ops-scan__side">
            <div className="ops-scan__sidehead">
              <span className={`ops-chip ops-tone--${view.tone}`}>
                <Icon name={view.icon} size={14} />
                {view.label}
              </span>
              <span className="ops-mono cr-muted">
                {cl.checked}/{cl.total}
              </span>
            </div>
            <div className="ops-scan__checks">
              {needsDecision(section) && (
                <div className="ops-scan__hand">
                  <p>No checks apply to this document here. Look the scan over and accept it - or close this and ask for a new upload.</p>
                  {onAccept && (
                    <Button variant="primary" icon="check" disabled={locked} onClick={onAccept}>
                      Accept
                    </Button>
                  )}
                </div>
              )}
              {cl.items.map((it, i) => (
                <ChecklistRow key={it.id} item={it} index={i} saving={savingItemId === it.id} locked={answersLocked ?? locked} onSet={onSetCheck} />
              ))}
            </div>
            <div className="ops-scan__foot">
              {onNext ? (
                <Button variant="primary" trailingIcon="arrow-right" onClick={onNext} disabled={!cl.complete}>
                  {nextLabel ?? "Next"}
                </Button>
              ) : (
                <Button variant="primary" onClick={onClose}>
                  Done
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
