import type { Ref } from "react";
import { Link } from "react-router-dom";
import { declaredGroups, fileStats } from "../../../lib/merchant-file-view.js";
import type { MerchantFile } from "../../../lib/merchants-api.js";
import { contactWords, joinedWords, listOf, merchantStatusView } from "../../../lib/people-view.js";
import type { QueueItem } from "../../../lib/queue-view.js";
import { StatusChip } from "./CaseParts.js";
import type { SectionModel } from "./model.js";
import { ProgressStrip } from "./Progress.js";
import { Row } from "./QueueList.js";

/**
 * Props-only pieces of the merchant file (Phase 7 O5b), on `@cral/ui/v2`
 * tokens in the review cases' idiom, so each renders in a test. Not from a
 * canvas or preview screen.
 */

/** Who they are, where the review stands, the API's counts and the way to each section. */
export function FileHeader({
  m,
  sections,
  message,
  headingRef,
}: {
  m: MerchantFile;
  sections: SectionModel[];
  /** Where "Message merchant" goes; null for anyone who can't open it. */
  message: string | null;
  headingRef?: Ref<HTMLHeadingElement>;
}): JSX.Element {
  return (
    <header className="ops-review__card ops-case-head">
      <div className="ops-case-head__main">
        <div className="ops-case-head__tags">
          <span className="ops-avatar" aria-hidden="true">
            {m.initials}
          </span>
          <StatusChip view={merchantStatusView(m)} />
        </div>
        <h1 ref={headingRef} tabIndex={-1} className="cr-title ops-review__h">
          {m.name}
        </h1>
        <p className="cr-muted ops-case-head__facts">
          {listOf([m.owner_type === "company" ? "Company" : "Individual", contactWords(m.contact), joinedWords(m.joined), ...m.towns])}
        </p>
        {m.note && <p className="ops-panel__sub">{m.note}</p>}
      </div>
      {message && (
        <div className="ops-case-head__side">
          <Link to={message} className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn">
            Message merchant
          </Link>
        </div>
      )}
      <dl className="ops-facts ops-file__stats">
        {fileStats(m).map((s) => (
          <div key={s.label}>
            <dt>{s.label}</dt>
            <dd>{s.value}</dd>
          </div>
        ))}
      </dl>
      <ProgressStrip sections={sections} />
    </header>
  );
}

/** Their vehicles or drivers, each its own case: a link only where this person can open it. */
export function FleetSection({
  id,
  title,
  sub,
  items,
  canOpen,
  empty,
  foot,
}: {
  id: string;
  title: string;
  sub: string;
  items: QueueItem[];
  canOpen: boolean;
  empty: string;
  foot?: string | undefined;
}): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby={`${id}-h`}>
      <div className="ops-panel__head">
        <h2 id={`${id}-h`} className="ops-panel__title">
          {title}
        </h2>
        <p className="ops-panel__sub">{sub}</p>
      </div>
      {items.length === 0 ? (
        <p className="ops-panel__pad cr-muted">{empty}</p>
      ) : (
        <ul className="ops-fleet">
          {items.map((item) => (
            <li key={item.id}>
              <Row item={item} plain={!canOpen} />
            </li>
          ))}
        </ul>
      )}
      {foot && items.length > 0 && <p className="ops-panel__foot">{foot}</p>}
    </section>
  );
}

/** What the merchant typed: the checklist compares these against the scans. */
export function DeclaredPanel({ m }: { m: Pick<MerchantFile, "declared"> }): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby="declared-h">
      <div className="ops-panel__head">
        <h2 id="declared-h" className="ops-panel__title">
          Declared details
        </h2>
        <p className="ops-panel__sub">Compare against the scans</p>
      </div>
      {declaredGroups(m).map((g) => (
        <div key={g.title}>
          <h3 className="ops-group-h">{g.title}</h3>
          <dl className="ops-kv ops-kv--wrap ops-panel__pad">
            {g.rows.map((r) => (
              <div key={r.label}>
                <dt>{r.label}</dt>
                <dd>{r.value || <span className="cr-muted">Not given</span>}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
    </section>
  );
}
