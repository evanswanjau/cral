import { Icon, formatKes } from "@cral/ui/v2";
import { UNIT_WORD, type DriverUnit, type PublicDriver } from "../../lib/drivers-api.js";
import { DriverPhoto } from "./DriverPhoto.js";
import "./drivers.css";

const UNITS: DriverUnit[] = ["day", "hour", "trip"];

/** The rates a driver offers, in their order: what the panel's rate chips offer. */
export function offeredUnits(d: Pick<PublicDriver, "rates">): DriverUnit[] {
  return UNITS.filter((u) => d.rates[u]);
}

/** Which panel the driver's page shows: a sample is never bookable. */
export function driverView(d: Pick<PublicDriver, "sample">): { panel: "sample" | "request" } {
  return { panel: d.sample ? "sample" : "request" };
}

/**
 * The top of `/drivers/:id` (Phase 7 C4): the driver's photo as a portrait
 * beside the name, county and owner, the rates they offer, and three lines
 * on how it works. Props only, so its words are tested as markup.
 *
 * Only the public projection (drivers.md) and only claims the gates back:
 * a live driver's licence, ID and KRA PIN were read by CRAL and their
 * owner was approved. The photo is the owner's upload - a picture, not a
 * check - so nothing by it says verified, and there is no rating.
 */
export function DriverIntro({ driver: d }: { driver: PublicDriver }): JSX.Element {
  return (
    <>
      <div className="cral-drv-intro">
        <div className="cral-drv-portrait">
          <DriverPhoto name={d.display_name} photoUrl={d.photo_url} fill />
        </div>
        <div className="cral-drv-intro__text">
          <h1 className="cr-title cral-detail__h">{d.display_name}</h1>
          <p className="cr-muted cral-detail__place">
            <Icon name="pin" size={16} /> {d.county} · drives for {d.merchant_name}
          </p>
        </div>
      </div>

      <ul className="cral-facts" aria-label="Rates">
        {offeredUnits(d).map((u) => (
          <li key={u}>
            <Icon name="tag" size={18} />
            <span>
              <span className="cr-money">{formatKes(d.rates[u]!.amount)}</span> / {UNIT_WORD[u]}
            </span>
          </li>
        ))}
      </ul>

      <section className="cral-drv-how" aria-labelledby="drv-how">
        <h2 id="drv-how">How it works</h2>
        {d.sample ? (
          <p>This is a sample. It shows how hiring a driver works and can't be booked.</p>
        ) : (
          <p>
            {d.display_name} drives your own car. CRAL read their licence, ID and KRA PIN before they could take bookings. You pay
            nothing until {d.merchant_name} says yes.
          </p>
        )}
      </section>
    </>
  );
}
