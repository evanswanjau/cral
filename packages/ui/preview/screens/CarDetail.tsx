import { useState } from "react";
import { Button } from "../../src/v2/Button.js";
import { Chip } from "../../src/v2/Chip.js";
import { DateField } from "../../src/v2/Field.js";
import { Icon } from "../../src/v2/icons.js";
import { formatKes } from "../../src/v2/money.js";
import { PhotoStrip } from "../../src/v2/PhotoStrip.js";
import { PriceSlip, type SlipLine } from "../../src/v2/PriceSlip.js";
import { SiteHeader } from "../bits.js";
import { SampleTag } from "../frame.js";
import { booking } from "../sample-data.js";

const DRIVER_DAY_CENTS = 250_000; // sample driver day rate

function daysBetween(a: string, b: string): number {
  const ms = Date.parse(b) - Date.parse(a);
  return Number.isFinite(ms) ? Math.max(0, Math.round(ms / 86_400_000)) : 0;
}

export function CarDetail(): JSX.Element {
  const l = booking.listing;
  const [from, setFrom] = useState("2026-12-12");
  const [until, setUntil] = useState("2026-12-15");
  const [driver, setDriver] = useState(false);
  const days = daysBetween(from, until);

  const lines: SlipLine[] = [];
  if (days > 0) {
    lines.push({ id: "hire", label: `${days} ${days === 1 ? "day" : "days"} hire`, detail: `${formatKes(l.priceCents)} x ${days}`, cents: l.priceCents * days });
    if (driver) lines.push({ id: "driver", label: "Driver", detail: `${formatKes(DRIVER_DAY_CENTS)} x ${days}`, cents: DRIVER_DAY_CENTS * days });
  }
  const total = lines.reduce((s, x) => s + x.cents, 0);

  const share = `https://wa.me/?text=${encodeURIComponent(`${l.title} on CRAL - https://cral.co.ke/cars/sample`)}`;

  return (
    <div className="pv-detail">
      <SiteHeader back="#/search" />
      <SampleTag />
      <div className="pv-detail__hero">
        <PhotoStrip photos={l.photos} label={`${l.title} photos`} priority ratio="4 / 3" size="hero" />
      </div>
      <div className="pv-detail__grid">
        <div className="pv-detail__main">
          <p className="pv-ref cr-money">{l.ref}</p>
          <h1 className="cr-title pv-detail__h">{l.title}</h1>
          <p className="cr-muted pv-detail__place">
            <Icon name="pin" size={16} /> {l.town}, {l.county}
          </p>
          <ul className="pv-facts">
            <li><Icon name="settings" size={18} />{l.facts[0]}</li>
            <li><Icon name="users" size={18} />{l.facts[1]}</li>
            <li><Icon name="car" size={18} />{l.facts[2]}</li>
            {/* True only while every live listing passes Ops review: R6/C2 must bind this to the real review status. */}
            <li><Icon name="shield" size={18} />Listing reviewed by CRAL</li>
          </ul>
          <a className="cr-btn cr-btn--secondary cr-btn--md pv-share" href={share} target="_blank" rel="noreferrer">
            <span className="cr-btn__face">
              <Icon name="whatsapp" size={18} /> Share on WhatsApp
            </span>
          </a>
          <section className="pv-owner" aria-labelledby="owner-h">
            <h2 id="owner-h" className="cr-overline">Listed by</h2>
            <p className="pv-owner__name">{l.ownerName}</p>
            <p className="cr-muted">On CRAL since {l.ownerSince}</p>
          </section>
        </div>

        <aside className="pv-detail__book" aria-labelledby="book-h">
          <h2 id="book-h" className="pv-book__h">
            <span className="cr-money">{formatKes(l.priceCents)}</span> <span className="cr-muted">/ day</span>
          </h2>
          <div className="pv-dates">
            <DateField
              label="Pickup"
              value={from}
              onChange={(e) => {
                const v = e.target.value;
                setFrom(v);
                // Never a dead end: a pickup on or after return pushes return a day on.
                if (v && daysBetween(v, until) === 0) setUntil(new Date(Date.parse(v) + 86_400_000).toISOString().slice(0, 10));
              }}
            />
            <DateField label="Return" value={until} min={from} onChange={(e) => setUntil(e.target.value)} />
          </div>
          <Chip icon="driver" selected={driver} onClick={() => setDriver((d) => !d)}>
            Add a driver
          </Chip>
          <PriceSlip
            lines={lines}
            footnote={
              <>
                Pay by M-Pesa once the owner says yes. <a href="#/car">Terms</a>
              </>
            }
          />
          <div className="pv-book__cta">
            <Button size="lg" block disabled={days === 0} onClick={() => (location.hash = "#/pay")}>
              Request to book
            </Button>
          </div>
        </aside>
      </div>

      <div className="pv-stickybar">
        <span>
          <span className="cr-money pv-stickybar__sum">{formatKes(total)}</span>
          <span className="cr-muted"> {days} {days === 1 ? "day" : "days"}</span>
        </span>
        <Button disabled={days === 0} onClick={() => (location.hash = "#/pay")}>Request to book</Button>
      </div>
    </div>
  );
}
