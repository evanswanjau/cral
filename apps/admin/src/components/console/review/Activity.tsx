import type { CaseEvent } from "../../../lib/vehicles-api.js";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Nairobi",
});

/**
 * The case / file timeline - newest first. Phase 7 O2a on v2 tokens, not
 * from a canvas or preview screen. Times in Nairobi (display only).
 */
export function ActivityPanel({ events }: { events: CaseEvent[] }): JSX.Element {
  return (
    <section className="ops-panel ops-activity" aria-label="Activity">
      <h2 className="ops-panel__title">Activity</h2>
      {events.length === 0 ? (
        <p className="ops-panel__sub">Nothing yet.</p>
      ) : (
        <ol className="ops-activity__list">
          {events.map((e, i) => (
            <li key={i} className="ops-activity__item">
              <span className={`ops-dot ops-dot--${e.tone}`} aria-hidden="true" />
              <div>
                <p className="ops-activity__label">{e.label}</p>
                {e.body && <p className="ops-activity__body">{e.body}</p>}
                <p className="ops-activity__when">
                  <time dateTime={e.occurred_at}>{WHEN.format(new Date(e.occurred_at))}</time>
                  {e.actor_name ? `, ${e.actor_name}` : ""}
                </p>
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
