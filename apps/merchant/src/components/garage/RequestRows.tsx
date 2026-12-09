import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import { requestTitle, type GarageRequest } from "../../lib/garage-api.js";
import { nairobiDay, requestStatus, rowMoney } from "../../lib/garage-view.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * Quote requests as rows (Phase 7 M6b), props only. Each row is a link.
 * Money is the total quoted, only while the quote is out or accepted.
 * Not from a canvas file: v2 tokens.
 */
export function RequestRows({ rows }: { rows: GarageRequest[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((r) => {
        const s = requestStatus(r);
        const money = rowMoney(r);
        return (
          <li key={r.id}>
            <Link to={`/garage/requests/${r.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{r.car ? `${r.car.year} ${r.car.make} ${r.car.model}` : "A car"}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                {money && <span className="m-gq__money">{money}</span>}
              </span>
              <span className="m-vh__row-line m-gq__clip">
                {requestTitle(r)} - {r.description}
              </span>
              <span className="m-vh__row-line">
                {[r.outlet?.name, r.county, `Asked ${nairobiDay(r.created_at)}`].filter(Boolean).join(" - ")}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
