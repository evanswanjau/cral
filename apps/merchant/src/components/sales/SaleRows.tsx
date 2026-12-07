import { Link } from "react-router-dom";
import { StatusBadge, formatKes } from "@cral/ui/v2";
import { MIN_SALE_PHOTOS, type SaleListing } from "../../lib/sales-api.js";
import { saleMeta, saleStatus } from "../../lib/sale-view.js";
import "../vehicles/vehicles.css";

/**
 * The merchant's cars for sale as rows (Phase 7 M5a), props only. Each row
 * is a link. Shilling prices only. Not from a canvas file: v2 tokens.
 */
export function SaleRows({ rows }: { rows: SaleListing[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((l) => {
        const s = saleStatus(l.status);
        const fewPhotos = l.photos.length < MIN_SALE_PHOTOS;
        return (
          <li key={l.id}>
            <Link to={`/sales/${l.id}`} className="m-vh__row">
              <span className="m-vh__row-title">
                {l.year} {l.make} {l.model} - {formatKes(l.asking_price.amount)}
              </span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
              </span>
              {l.viewings_waiting > 0 && (
                <span className="m-vh__row-line m-vh__row-line--warn">
                  {l.viewings_waiting} viewing {l.viewings_waiting === 1 ? "request" : "requests"} waiting
                </span>
              )}
              <span className="m-vh__row-line">{saleMeta(l)}</span>
              <span className={fewPhotos ? "m-vh__row-line m-vh__row-line--warn" : "m-vh__row-line"}>
                {l.photos.length} {l.photos.length === 1 ? "photo" : "photos"} - {l.ref}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
