import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import type { VehicleSummary } from "../../lib/vehicles-api.js";
import { docsWords, plateWords, rateWords, vehicleMeta, vehicleStatus } from "../../lib/vehicle-view.js";
import "./vehicles.css";

/**
 * The merchant's vehicle rows (Phase 7 M3a), props only so they render in
 * a node test. Each row is a link. "Verified" only from the API's
 * `verification_badge`; rates in shillings, never a percentage. Not from a
 * canvas file: v2 tokens.
 */
export function VehicleRows({ rows }: { rows: VehicleSummary[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((v) => {
        const s = vehicleStatus(v.status);
        return (
          <li key={v.id}>
            <Link to={`/vehicles/${v.id}`} className="m-vh__row">
              <span className="m-vh__row-title">
                {v.make} {v.model} - {plateWords(v)}
              </span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                {v.verification_badge === "active" && <StatusBadge tone="verified" label="Verified" />}
              </span>
              <span className="m-vh__row-line">{vehicleMeta(v)}</span>
              <span className="m-vh__row-line">{rateWords(v)}</span>
              <span className={v.doc_has_issue ? "m-vh__row-line m-vh__row-line--warn" : "m-vh__row-line"}>{docsWords(v)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
