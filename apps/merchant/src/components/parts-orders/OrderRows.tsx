import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import type { ShopOrder } from "../../lib/parts-products-api.js";
import { itemsLine, orderStatus, rowMoney } from "../../lib/parts-orders-view.js";
import { nairobiDay } from "../../lib/garage-view.js";
import "../vehicles/vehicles.css";
import "./parts-orders.css";

/**
 * A parts shop's store orders as rows (Phase 7 M7b), props only. Each row
 * is a link. Money by status only (`rowMoney`): what you keep while it
 * counts, what was paid while a problem is open, nothing once refunded.
 * Not from a canvas file: v2 tokens.
 */
export function OrderRows({ rows }: { rows: ShopOrder[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((o) => {
        const s = orderStatus(o);
        const money = rowMoney(o);
        return (
          <li key={o.id}>
            <Link to={`/parts-orders/${o.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{o.ref}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                {money && <span className="m-po__money">{money}</span>}
              </span>
              <span className="m-vh__row-line">{itemsLine(o)}</span>
              <span className="m-vh__row-line">
                {[o.fulfilment === "delivery" ? "You deliver" : "Customer collects", o.paid_at ? `Paid ${nairobiDay(o.paid_at)}` : null].filter(Boolean).join(" - ")}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
