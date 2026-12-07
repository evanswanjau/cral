import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import { DriverAvatar } from "../driver/DriverPhoto.js";
import type { Driver } from "../../lib/drivers-api.js";
import { driverRateWords, driverStatus, licenceWords } from "../../lib/driver-view.js";
import "./drivers.css";

/**
 * The merchant's driver rows (Phase 7 M4), props only. Each row is a link.
 * Rates in shillings, never a percentage; the photo is not reviewed, so
 * nothing here calls it verified. Not from a canvas file: v2 tokens.
 */
export function DriverRows({ rows }: { rows: Driver[] }): JSX.Element {
  return (
    <ul className="m-dr__rows">
      {rows.map((d) => {
        const s = driverStatus(d);
        return (
          <li key={d.id}>
            <Link to={`/drivers/${d.id}`} className="m-dr__row">
              <DriverAvatar driverId={d.id} photoId={d.photo_id} name={d.full_name} size={44} />
              <span className="m-dr__row-main">
                <span className="m-dr__row-title">
                  {d.full_name}
                  {d.is_account_holder ? " - you" : ""}
                </span>
                <span className="m-dr__row-line">
                  {d.county} - licence {d.licence_number}
                </span>
                <span className="m-dr__row-line">{driverRateWords(d)}</span>
                <span className={d.licence_expired || d.doc_count < 3 ? "m-dr__row-line m-dr__row-line--warn" : "m-dr__row-line"}>
                  {d.doc_count} of 3 documents - {licenceWords(d)}
                </span>
              </span>
              <StatusBadge tone={s.tone} label={s.label} />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
