import type { ReactNode } from "react";
import { Button, Icon } from "@cral/ui/v2";
import { progressWords } from "../../../lib/review-view.js";
import { SECTION_VIEW, reviewProgress, scrollToSection, sectionOpen, sectionStatus, type SectionModel } from "./model.js";

/**
 * The review kit's progress pieces (Phase 7 O2a, on `@cral/ui/v2`; not
 * from a canvas or preview screen). Same exports and props as v1, so the
 * merchant file renders them unchanged until the People PR.
 */

/** The row of section chips in the header - where the review stands, one click to each part. */
export function ProgressStrip({ sections }: { sections: SectionModel[] }): JSX.Element {
  return (
    <nav aria-label="Review sections" className="ops-strip">
      <ol className="ops-strip__list">
        {sections.map((s) => {
          const view = SECTION_VIEW[sectionStatus(s)];
          const count = s.checklist.total > 0 && !s.checklist.complete ? `${s.checklist.checked}/${s.checklist.total}` : null;
          return (
            <li key={s.key}>
              <button
                type="button"
                onClick={() => scrollToSection(s.key)}
                className={`ops-strip__step ops-tone--${view.tone}`}
                aria-label={`${s.label}: ${view.label}${count ? `, ${s.checklist.checked} of ${s.checklist.total} answered` : ""}`}
              >
                <Icon name={view.icon} size={14} />
                <span aria-hidden="true">{s.label}</span>
                {count && (
                  <span className="ops-mono" aria-hidden="true">
                    {count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/**
 * The decision dock - sticks to the bottom of the viewport while the
 * reviewer works. Until every check is answered it shows only progress and
 * a "continue" jump; the decisions appear once the checklist is complete
 * (checklist-first, owner's call 2026-09-25).
 */
export function DecisionDock({
  sections,
  canDecide,
  notice,
  actions,
  outcome,
  alert,
}: {
  sections: SectionModel[];
  canDecide: boolean;
  /** A line above the actions - e.g. "verify the business first". */
  notice?: ReactNode;
  actions: ReactNode;
  /** When the case is already decided, shown instead of progress. */
  outcome?: ReactNode;
  /**
   * The page's one `role="alert"` region, sticky with the dock so a failed
   * action is seen wherever the reviewer is. Left out (undefined), no
   * region is drawn: the page keeps its own (the merchant file).
   */
  alert?: ReactNode;
}): JSX.Element {
  const p = reviewProgress(sections);
  const pct = p.total ? Math.round((p.checked / p.total) * 100) : 100;
  const next = sections.find(sectionOpen);
  return (
    <div className="ops-dock-wrap">
      {alert !== undefined && (
        <div className="ops-review__alert" role="alert">
          {alert}
        </div>
      )}
      <section className="ops-dock" aria-label="Decision">
        {/* A notice explains the decisions, so it waits for them. */}
        {notice && (canDecide || outcome) && <div className="ops-dock__notice">{notice}</div>}
        <div className="ops-dock__row">
          <div className="ops-dock__status">
            {outcome ?? (
              <>
                <p className="ops-dock__words">{progressWords(p, canDecide)}</p>
                <div className="ops-dock__bar">
                  <span className="ops-bar" aria-hidden="true">
                    <span className={p.flagged ? "ops-bar__fill is-flag" : "ops-bar__fill"} style={{ width: `${pct}%` }} />
                  </span>
                  <span className="ops-mono cr-muted">
                    {p.checked}/{p.total}
                  </span>
                </div>
              </>
            )}
          </div>
          <div className="ops-dock__acts">
            {canDecide || outcome ? (
              actions
            ) : (
              <>
                <span className="ops-dock__wait">Decisions unlock once every check is answered.</span>
                {next && (
                  <Button variant="primary" size="md" trailingIcon="arrow-right" onClick={() => scrollToSection(next.key)}>
                    Continue: {next.label}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

const NEXT_TONE = { blue: "review", green: "verified", amber: "pending" } as const;

/** A prompt that points the reviewer at the next thing to do - the other gate, or the next case. */
export function NextStep({
  tone = "blue",
  title,
  body,
  actions,
}: {
  tone?: "blue" | "green" | "amber";
  title: string;
  body?: ReactNode;
  actions: ReactNode;
}): JSX.Element {
  return (
    <div className={`ops-next ops-tone--${NEXT_TONE[tone]}`}>
      <span className="ops-next__dot" aria-hidden="true" />
      <div className="ops-next__text">
        <p className="ops-next__title">{title}</p>
        {body && <div className="ops-next__body">{body}</div>}
      </div>
      {actions && <div className="ops-next__acts">{actions}</div>}
    </div>
  );
}

/**
 * A short confirmation after an action. The `role="status"` region is
 * always in the page, so a screen reader hears each new line; errors go
 * to the page's one `role="alert"` line instead.
 */
export function Toast({ toast }: { toast: { text: string; dot: string } | null }): JSX.Element {
  return (
    <div className="ops-toast-region" role="status" aria-live="polite">
      {toast && (
        <div className="ops-toast">
          <span className="ops-toast__dot" style={{ background: toast.dot }} aria-hidden="true" />
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
