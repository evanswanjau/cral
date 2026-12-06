import { useState } from "react";
import { Button } from "../../src/v2/Button.js";
import { Chip, ChipRow } from "../../src/v2/Chip.js";
import { Icon } from "../../src/v2/icons.js";
import { ListingCard } from "../../src/v2/ListingCard.js";
import { Sheet } from "../../src/v2/Sheet.js";
import { EmptyState } from "../../src/v2/States.js";
import { CardSkeletons, DataRegion, SiteHeader } from "../bits.js";
import { SampleTag, useFrame } from "../frame.js";
import { allCounties, counties, hireTypes, listings, towns, type HireType } from "../sample-data.js";

export function HireSearch(): JSX.Element {
  const { host, state } = useFrame();
  const [county, setCounty] = useState<string | null>("Nairobi");
  const [town, setTown] = useState<string | null>(null);
  const [types, setTypes] = useState<HireType[]>([]);
  const [pickCounty, setPickCounty] = useState(false);

  const toggleType = (t: HireType) => setTypes((cur) => (cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]));
  const chooseCounty = (c: string | null) => {
    setCounty(c);
    setTown(null);
  };

  const forcedEmpty = state === "empty";
  const results = forcedEmpty
    ? []
    : listings.filter((l) => (!county || l.county === county) && (!town || l.town === town) && (types.length === 0 || types.includes(l.type)));
  // Boosted first, then the rest in list order.
  const sorted = [...results].sort((a, b) => Number(!!b.boosted) - Number(!!a.boosted));
  const otherTypes = hireTypes.filter((t) => !types.includes(t.id));
  const visibleCounties = county && !counties.includes(county) ? [county, ...counties] : counties;

  return (
    <div className="pv-search-page">
      <SiteHeader back="#/home" />
      <SampleTag />
      <div className="pv-filters">
        <h1 className="cr-title pv-page-h">Hire</h1>
        <ChipRow label="County">
          {visibleCounties.map((c) => (
            <Chip key={c} icon="pin" selected={county === c} onClick={() => chooseCounty(county === c ? null : c)}>
              {c}
            </Chip>
          ))}
          <button type="button" className="cr-chip" onClick={() => setPickCounty(true)}>
            <Icon name="list" size={16} />
            All counties
          </button>
        </ChipRow>
        {county && towns[county] && (
          <ChipRow label={`Towns in ${county}`}>
            {towns[county]!.map((t) => (
              <Chip key={t} selected={town === t} onClick={() => setTown(town === t ? null : t)}>
                {t}
              </Chip>
            ))}
          </ChipRow>
        )}
        <ChipRow label="Type">
          {hireTypes.map((t) => (
            <Chip key={t.id} selected={types.includes(t.id)} onClick={() => toggleType(t.id)}>
              {t.label}
            </Chip>
          ))}
        </ChipRow>
      </div>

      <DataRegion skeleton={<CardSkeletons n={3} />}>
        {sorted.length > 0 ? (
          <>
            <p className="pv-count cr-muted">
              {sorted.length} {sorted.length === 1 ? "listing" : "listings"}
              {county ? ` in ${town ?? county}` : ""}
            </p>
            <div className="pv-grid">
              {sorted.map((l, i) => (
                <ListingCard
                  key={l.id}
                  href="#/car"
                  photos={l.photos}
                  title={l.title}
                  place={`${l.town}, ${l.county}`}
                  facts={l.facts}
                  priceCents={l.priceCents}
                  priceUnit={l.unit}
                  boosted={!!l.boosted}
                  priority={i < 2}
                />
              ))}
            </div>
          </>
        ) : (
          <EmptyState
            title={`Nothing listed in ${town ?? county ?? "Kenya"} yet`}
            action={
              <>
                {types.length > 0 && (
                  <Button variant="secondary" onClick={() => setTypes([])}>
                    Show all types
                  </Button>
                )}
                {county && (
                  <Button variant="ghost" onClick={() => chooseCounty(null)}>
                    Search all counties
                  </Button>
                )}
              </>
            }
          >
            {otherTypes.length > 0 && types.length > 0
              ? `Try ${otherTypes.slice(0, 2).map((t) => t.label.toLowerCase()).join(" or ")} instead.`
              : "Try another county or type."}
          </EmptyState>
        )}
      </DataRegion>

      <Sheet open={pickCounty} onClose={() => setPickCounty(false)} title="Choose a county" container={host}>
        <ul className="pv-picklist">
          {allCounties.map((c) => (
            <li key={c}>
              <button
                type="button"
                aria-pressed={county === c}
                onClick={() => {
                  chooseCounty(c);
                  setPickCounty(false);
                }}
              >
                {c}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </div>
  );
}
