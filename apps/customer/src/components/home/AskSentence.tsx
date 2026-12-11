import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, Icon } from "@cral/ui/v2";
import { getGroupCounties } from "../../lib/catalog-api.js";
import { getDriverCounties } from "../../lib/drivers-api.js";
import { getSaleFacets } from "../../lib/sales-api.js";
import { OBJECTS, VERBS, objectFor, sentenceHref, type Verb } from "../../lib/home-search.js";
import type { HireGroup } from "../../lib/vehicle-categories.js";
import { countiesByCount } from "../buy/sale-card-props.js";

type Option = { value: string; label: string };

/** A select drawn as underlined words in the sentence. Native, so any phone handles it. */
function Pick({ label, value, options, onChange }: { label: string; value: string; options: Option[]; onChange: (v: string) => void }): JSX.Element {
  return (
    <span className="cral-f-pick">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={18} />
    </span>
  );
}

/**
 * The hero search, read as a sentence. The county list offers only places
 * with something live, busiest first. "Any county" is always there, so the
 * search works while that list loads, or if it never does.
 */
export function AskSentence(): JSX.Element {
  const navigate = useNavigate();
  const [verb, setVerb] = useState<Verb>("hire");
  const [value, setValue] = useState("car");
  const [picked, setPicked] = useState("");

  const object = objectFor(verb, value);
  const place = object.place;
  const group: HireGroup | null = place === "cars" || place === "trucks" || place === "machinery" ? place : null;

  const groupCounties = useQuery({
    queryKey: ["catalog", "counties", group],
    queryFn: () => getGroupCounties(group as HireGroup),
    enabled: group !== null,
    staleTime: 60_000,
  });
  const driverCounties = useQuery({
    queryKey: ["catalog", "driver-counties"],
    queryFn: getDriverCounties,
    enabled: place === "drivers",
    staleTime: 60_000,
  });
  const facets = useQuery({ queryKey: ["sales", "facets"], queryFn: getSaleFacets, enabled: place === "sale", staleTime: 60_000 });

  const counties: string[] | undefined = group
    ? groupCounties.data?.counties.map((c) => c.county)
    : place === "drivers"
      ? driverCounties.data?.counties.map((c) => c.county)
      : place === "sale" && facets.data
        ? countiesByCount(facets.data.counties)
        : undefined;
  // A county this choice has nothing in reads, and is sent, as any county.
  const county = counties?.includes(picked) ? picked : "";

  const href = sentenceHref(object, county);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Selling is a link out, so it never submits.
    if (place !== null) navigate(href);
  };

  return (
    <form className="cral-f-ask" aria-label="Search" onSubmit={submit}>
      <p className="cral-f-ask__line">
        I want to <Pick label="What do you want to do?" value={verb} options={VERBS} onChange={(v) => setVerb(v as Verb)} />{" "}
        <Pick label="What?" value={object.value} options={OBJECTS[verb]} onChange={setValue} />
        {place !== null && (
          <>
            {" "}
            in{" "}
            <Pick
              label="Where?"
              value={county}
              options={[{ value: "", label: "any county" }, ...(counties ?? []).map((c) => ({ value: c, label: c }))]}
              onChange={setPicked}
            />
          </>
        )}
      </p>
      {place === null ? (
        // A real link: it leaves for the merchant app, and can open in a new tab.
        <a className="cr-btn cr-btn--primary cr-btn--lg cral-f-ask__go" href={href}>
          <span className="cr-btn__face">
            <span className="cr-btn__label">{object.cta}</span>
            <Icon name="arrow-right" size={20} />
          </span>
        </a>
      ) : (
        <Button type="submit" size="lg" trailingIcon="arrow-right" className="cral-f-ask__go">
          {object.cta}
        </Button>
      )}
    </form>
  );
}
