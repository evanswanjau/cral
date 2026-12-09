import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import { SERVICE_LABELS } from "../../lib/garage-api.js";
import type { GarageOrder } from "../../lib/garage-orders-api.js";
import { orderStatusView, rowMoney } from "../../lib/garage-jobs-view.js";
import { nairobiDay } from "../../lib/garage-view.js";
import "../vehicles/vehicles.css";
import "./garage.css";

/**
 * Garage jobs and parts orders as rows (Phase 7 M6c), props only. Each
 * row is a link. Money by status only (`rowMoney`): what you keep once
 * paid, the price while unpaid, nothing once cancelled or refunded.
 * Not from a canvas file: v2 tokens.
 */
export function OrderRows({ rows }: { rows: GarageOrder[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((o) => {
        const s = orderStatusView(o);
        const money = rowMoney(o);
        const what = o.kind === "part" ? o.part_name : o.service_type ? (SERVICE_LABELS[o.service_type] ?? o.service_type) : null;
        return (
          <li key={o.id}>
            <Link to={`/garage/orders/${o.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{o.car ? `${o.car.year} ${o.car.make} ${o.car.model}` : "A car"}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                {money && <span className="m-gq__money">{money}</span>}
              </span>
              <span className="m-vh__row-line">{[o.ref, what, o.outlet?.name].filter(Boolean).join(" - ")}</span>
              <span className="m-vh__row-line">Accepted {nairobiDay(o.created_at)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
