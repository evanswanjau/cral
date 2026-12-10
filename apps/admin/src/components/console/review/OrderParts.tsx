import type { FactRow } from "../../../lib/orders-view.js";

/**
 * The Orders group's shared pieces (Phase 7 O3a), on `@cral/ui/v2` tokens
 * in the review cases' idiom. Not from a canvas or preview screen. Props
 * only, no data hooks, so each renders in a test. Garage and parts pieces
 * join in O3b / O3c with their screens.
 */

/** One panel of facts: an h2 and a `dl`, each value as the rules wrote it. */
export function FactSection({
  id,
  title,
  rows,
  foot,
}: {
  id: string;
  title: string;
  rows: FactRow[];
  /** A line under the facts (what the page can't show). */
  foot?: string | undefined;
}): JSX.Element {
  return (
    <section className="ops-panel" aria-labelledby={`${id}-h`}>
      <div className="ops-panel__head">
        <h2 id={`${id}-h`} className="ops-panel__title">
          {title}
        </h2>
      </div>
      <dl className="ops-kv ops-panel__pad ops-kv--wrap">
        {rows.map((r) => (
          <div key={r.label}>
            <dt>{r.label}</dt>
            <dd className="ops-prewrap">{r.value}</dd>
          </div>
        ))}
      </dl>
      {foot && <p className="ops-panel__foot">{foot}</p>}
    </section>
  );
}
