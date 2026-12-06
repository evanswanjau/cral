import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "react-router-dom";
import { Icon, SidePanel, Skeleton, StatusBadge, useDialog, useOnline, type StatusTone } from "@cral/ui/v2";
import { hitPath, KIND_LABEL, OPENS_FULL_PAGE, searchAdmin, type SearchHit } from "../../lib/search-api.js";

/**
 * Ctrl-K search for the Ops console (Phase 7 R6, spec 5.3), over
 * `GET /admin/search` (ref, phone or name). Reviews (a listing, a car for
 * sale) open their full page; lookups (a booking, a merchant, a person)
 * open the side panel over whatever list was showing, so staff keep their
 * place. Follows the R5 preview, which the owner has not approved yet.
 */

const DEBOUNCE_MS = 250;

/** Status words to the five brand tones; anything else shows as plain text. */
const TONE: Record<string, StatusTone> = {
  requested: "pending",
  quote_requested: "pending",
  quoted: "pending",
  pending: "pending",
  draft: "pending",
  submitted: "review",
  in_review: "review",
  changes_requested: "pending",
  suspended: "rejected",
  confirmed: "verified",
  active: "verified",
  completed: "verified",
  live: "verified",
  approved: "verified",
  declined: "rejected",
  rejected: "rejected",
  cancelled: "rejected",
  expired: "rejected",
};

const word = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, " ");

export function HitStatus({ status }: { status: string | null }): JSX.Element | null {
  if (!status) return null;
  const tone = TONE[status];
  return tone ? <StatusBadge tone={tone} label={word(status)} /> : <span className="ops-hit__plain">{word(status)}</span>;
}

type Phase = "idle" | "loading" | "done" | "error";

export function CommandPalette({ open, onClose, onLookup }: { open: boolean; onClose: () => void; onLookup: (h: SearchHit) => void }): JSX.Element | null {
  const ref = useDialog<HTMLDivElement>(open, onClose);
  const navigate = useNavigate();
  const online = useOnline();
  const listId = useId();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [phase, setPhase] = useState<Phase>("idle");
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    if (!open) return;
    setQ("");
    setHits([]);
    setPhase("idle");
    setActive(0);
  }, [open]);

  useEffect(() => {
    const term = q.trim();
    const mine = ++seq.current;
    if (term.length < 2) {
      setHits([]);
      setPhase("idle");
      return;
    }
    setPhase("loading");
    const t = window.setTimeout(() => {
      searchAdmin(term)
        .then((r) => {
          // A slower, older answer never replaces a newer one.
          if (mine !== seq.current) return;
          setHits(r.data);
          setActive(0);
          setPhase("done");
        })
        .catch(() => {
          if (mine === seq.current) setPhase("error");
        });
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [q]);

  useEffect(() => {
    if (open && phase === "done") document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [open, phase, active, listId]);

  if (!open) return null;

  const pick = (h: SearchHit) => {
    onClose();
    if (OPENS_FULL_PAGE[h.kind]) navigate(hitPath(h));
    else onLookup(h);
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(hits.length - 1, a + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(0, a - 1));
    } else if (e.key === "Enter" && hits[active]) {
      e.preventDefault();
      pick(hits[active]!);
    }
  };

  let body: JSX.Element;
  if (!online) body = <p className="ops-palette__note" role="status">You're offline. Search comes back when you are.</p>;
  else if (phase === "idle") body = <p className="ops-palette__note">Search by ref (H-, CB-, S-), phone or name.</p>;
  else if (phase === "loading")
    body = (
      <div className="ops-palette__note" aria-busy="true">
        <Skeleton h={14} w="60%" />
        <Skeleton h={14} w="40%" style={{ marginTop: 10 }} />
        <span className="cr-visually-hidden" role="status">Searching</span>
      </div>
    );
  else if (phase === "error") body = <p className="ops-palette__note" role="status">Search didn't load. Try again.</p>;
  else if (hits.length === 0) body = <p className="ops-palette__note" role="status">Nothing you can open matches "{q.trim()}".</p>;
  else
    body = (
      <>
      <span className="cr-visually-hidden" role="status">
        {hits.length} {hits.length === 1 ? "result" : "results"}
      </span>
      <ul id={listId} role="listbox" className="ops-palette__list" aria-label="Results">
        {hits.map((h, i) => (
          <li
            key={`${h.kind}-${h.id}`}
            id={`${listId}-${i}`}
            role="option"
            aria-selected={i === active}
            className={i === active ? "is-active" : undefined}
            onMouseEnter={() => setActive(i)}
            onClick={() => pick(h)}
          >
            <span className="ops-palette__kind">{KIND_LABEL[h.kind]}</span>
            <span className="ops-palette__title">
              {h.ref && <span className="cr-money ops-palette__ref">{h.ref}</span>}
              {h.title}
            </span>
            <span className="ops-palette__detail">{h.detail ?? ""}</span>
          </li>
        ))}
      </ul>
      </>
    );

  return createPortal(
    <div className="ops-palette-root">
      <div className="ops-palette-scrim" onClick={onClose} aria-hidden="true" />
      <div ref={ref} className="ops-palette" role="dialog" aria-modal="true" aria-label="Search">
        <div className="ops-palette__input">
          <Icon name="search" size={18} />
          <input
            data-autofocus
            role="combobox"
            aria-expanded={phase === "done" && hits.length > 0}
            aria-controls={phase === "done" && hits.length > 0 ? listId : undefined}
            aria-activedescendant={phase === "done" && hits[active] ? `${listId}-${active}` : undefined}
            aria-autocomplete="list"
            aria-label="Search by ref, phone or name"
            placeholder="Ref, phone or name"
            maxLength={80}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
          />
          <kbd>Esc</kbd>
        </div>
        {body}
      </div>
    </div>,
    document.body,
  );
}

/** A lookup over the list underneath: what search knows, and the way to the full record. */
export function LookupPanel({ hit: current, onClose }: { hit: SearchHit | null; onClose: () => void }): JSX.Element {
  // Keep the last hit while the panel slides out, so it doesn't go blank.
  const last = useRef<SearchHit | null>(null);
  if (current) last.current = current;
  const hit = last.current;
  return (
    <SidePanel
      open={current !== null}
      onClose={onClose}
      title={hit ? (hit.ref ?? hit.title) : ""}
      footer={
        hit && (
          <Link to={hitPath(hit)} className="ops-panel__open" onClick={onClose}>
            Open full page <Icon name="arrow-right" size={16} />
          </Link>
        )
      }
    >
      {hit && (
        <dl className="ops-panel__dl">
          <dt>Kind</dt>
          <dd>{KIND_LABEL[hit.kind]}</dd>
          {hit.ref && (
            <>
              <dt>Ref</dt>
              <dd className="cr-money">{hit.ref}</dd>
            </>
          )}
          <dt>{hit.kind === "booking" ? "What" : "Name"}</dt>
          <dd>{hit.title}</dd>
          {hit.detail && (
            <>
              <dt>{hit.kind === "booking" ? "Hirer" : "Phone"}</dt>
              <dd>{hit.detail}</dd>
            </>
          )}
          {hit.status && (
            <>
              <dt>Status</dt>
              <dd>
                <HitStatus status={hit.status} />
              </dd>
            </>
          )}
        </dl>
      )}
    </SidePanel>
  );
}
