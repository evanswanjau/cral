import type { MouseEvent } from "react";
import { ListingCard } from "@cral/ui/v2";
import type { DriverUnit, PublicDriver } from "../../lib/drivers-api.js";
import { SampleTag } from "../site/SampleTag.js";
import { driverCardProps } from "./driver-card-props.js";
import "./drivers.css";

/**
 * The driver cards on `/drivers` (Phase 7 C4): v2 `ListingCard`s in the
 * `/hire` grid, each opening `/drivers/:id` with the search's rate and
 * dates (`hrefFor`). The words are `driverCardProps`'s. Only a sample gets
 * a tag; no badge says the driver or the photo was checked.
 */
export function DriverList({
  drivers,
  hrefFor,
  unit,
  onOpen,
}: {
  drivers: PublicDriver[];
  hrefFor: (driver: PublicDriver) => string;
  unit?: DriverUnit | "";
  /** In-app navigation for a plain click; a new-tab click is left to the browser. */
  onOpen?: (driver: PublicDriver) => void;
}): JSX.Element {
  return (
    <>
      {drivers.map((d, i) => {
        const { sample, ...card } = driverCardProps(d, unit);
        return (
          <div
            key={d.id}
            className="cral-drv-card"
            data-initial={card.photos.length ? undefined : d.display_name.trim().charAt(0).toUpperCase()}
          >
            <ListingCard
              href={hrefFor(d)}
              {...card}
              fallbackIcon="driver"
              priority={i < 2}
              badge={sample ? <SampleTag /> : undefined}
              onOpen={(e: MouseEvent<HTMLAnchorElement>) => {
                if (!onOpen || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                onOpen(d);
              }}
            />
          </div>
        );
      })}
    </>
  );
}
