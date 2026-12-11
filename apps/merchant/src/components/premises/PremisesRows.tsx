import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import { MIN_PHOTOS, type Outlet } from "../../lib/outlets-api.js";
import { outletStatus, servicesWords, visitWords } from "../../lib/premises-view.js";
import "../vehicles/vehicles.css";

/**
 * The merchant's premises as rows (Phase 7 M6a), props only. Each row is a
 * link. The visit line reads only a visit CRAL recorded; no tick, no
 * "verified". Not from a canvas file: v2 tokens.
 */
export function PremisesRows({ rows }: { rows: Outlet[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((o) => {
        const s = outletStatus(o);
        const fewPhotos = o.photos.length < MIN_PHOTOS;
        return (
          <li key={o.id}>
            <Link to={`/premises/${o.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{o.name}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
              </span>
              <span className="m-vh__row-line">
                {o.county} - {o.address}
              </span>
              <span className={o.kind === "garage" && o.service_types.length === 0 ? "m-vh__row-line m-vh__row-line--warn" : "m-vh__row-line"}>
                {servicesWords(o)}
              </span>
              <span className={fewPhotos ? "m-vh__row-line m-vh__row-line--warn" : "m-vh__row-line"}>
                {o.photos.length} {o.photos.length === 1 ? "photo" : "photos"} - {visitWords(o)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
