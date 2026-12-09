import { Button, StatusBadge } from "@cral/ui/v2";
import { SERVICE_LABELS, type Outlet } from "../../lib/outlets-api.js";
import { outletStatus, pauseWords, premisesActions, premisesSendBlockers, visitWords } from "../../lib/premises-view.js";
import "../vehicles/vehicles.css";

/**
 * The premises page's parts on v2 (Phase 7 M6a), props only: the mast with
 * its actions, the facts, the services and the reviewer's note. Same rules
 * as the API (`lib/premises-view.ts`). Not from a canvas file: v2 tokens.
 */

export function PremisesMast({
  o,
  online,
  sending,
  pausing,
  onSend,
  onPause,
  onEdit,
  onRemove,
}: {
  o: Outlet;
  /** Offline: nothing that moves the premises can be sent. */
  online: boolean;
  sending: boolean;
  pausing: boolean;
  onSend: () => void;
  onPause: () => void;
  onEdit: () => void;
  onRemove: () => void;
}): JSX.Element {
  const s = outletStatus(o);
  const a = premisesActions(o);
  const blockers = premisesSendBlockers(o);
  return (
    <header className="m-vh-mast">
      <div className="m-vh-mast__top">
        <StatusBadge tone={s.tone} label={s.label} />
        <span className="m-vh-mast__ref">{o.kind === "parts" ? "Parts shop" : "Garage"}</span>
      </div>
      <h1 className="cr-title m-vh__h">{o.name}</h1>
      <p className="m-vh__muted">
        {o.county} - {o.address}
      </p>
      <div className="m-vh-mast__acts">
        {a.send && (
          <Button loading={sending} disabled={blockers.length > 0 || !online} onClick={onSend}>
            {a.send}
          </Button>
        )}
        <Button variant="secondary" size="sm" onClick={onEdit}>
          {a.edit}
        </Button>
        {a.pause && (
          <Button variant="secondary" size="sm" loading={pausing} disabled={!online} onClick={onPause}>
            {a.pause}
          </Button>
        )}
        {a.remove && (
          <Button variant="ghost" size="sm" className="m-vh-mast__delete" onClick={onRemove}>
            Remove premises
          </Button>
        )}
      </div>
      {blockers.length > 0 && (
        <p className="m-vh__muted" role="status">
          To send, add {blockers.join(" and ")}.
        </p>
      )}
      {o.status === "paused" && <p className="m-vh__muted">Paused. {pauseWords(o.kind)}</p>}
    </header>
  );
}

export function PremisesFacts({ o }: { o: Outlet }): JSX.Element {
  const facts: [string, string][] = [
    ["Address", o.address],
    ["County", o.county],
    ["Opening hours", o.opening_hours],
    ["Phone", o.phone ?? "Not given"],
    ["CRAL visit", visitWords(o)],
  ];
  return (
    <section className="m-vh-card">
      <h2 className="m-vh-card__title">The premises</h2>
      <dl className="m-vh-spec">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** A garage's services; a parts shop has none, and says where its requests come from. */
export function PremisesServices({ o }: { o: Outlet }): JSX.Element {
  if (o.kind === "parts") {
    return (
      <section className="m-vh-card">
        <h2 className="m-vh-card__title">Spare parts shop</h2>
        <p className="m-vh__muted">
          Parts requests from customers in {o.county} can come here
          {o.status === "live" ? "." : o.status === "paused" ? " once you take requests again." : " once CRAL approves it."}
        </p>
      </section>
    );
  }
  return (
    <section className="m-vh-card">
      <h2 className="m-vh-card__title">Services</h2>
      {o.service_types.length === 0 ? (
        <p className="m-vh__muted m-vh__row-line--warn">None ticked yet. Add the services you do here.</p>
      ) : (
        <ul className="m-pr-services">
          {o.service_types.map((t) => (
            <li key={t}>{SERVICE_LABELS[t]}</li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The reviewer's note, while it still asks for something. */
export function PremisesNote({ o }: { o: Outlet }): JSX.Element | null {
  if (!o.reviewer_note || (o.status !== "action" && o.status !== "rejected")) return null;
  return (
    <section className="m-vh-note" aria-label="Note from the reviewer">
      <span className="m-vh-card__label">Note from the reviewer</span>
      <p>{o.reviewer_note}</p>
    </section>
  );
}
