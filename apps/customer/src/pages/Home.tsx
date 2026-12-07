import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Button, DateField, Icon, ListingCard, RollText, Select, Tabs, prefersReducedMotion } from "@cral/ui/v2";
import { useSeo } from "../lib/use-seo.js";
import { MARKETING_PAGES } from "../lib/seo-pages.js";
import { prefetchHireFlow } from "../lib/prefetch-pages.js";
import { getGroupCounties, searchCatalog } from "../lib/catalog-api.js";
import { getDriverCounties } from "../lib/drivers-api.js";
import { getSaleFacets, PRICE_BANDS } from "../lib/sales-api.js";
import { COUNTIES } from "../lib/kenya.js";
import { earliestPickupDay } from "../lib/hire-dates.js";
import { listingBase, MACHINE_TYPES, type HireGroup } from "../lib/vehicle-categories.js";
import {
  DAYS_OPTIONS,
  HOME_ORDER,
  HOME_SERVICES,
  homeSearchHref,
  type FieldKey,
  type HomeService,
  type HomeValues,
} from "../lib/home-search.js";
import { listingCardProps } from "../components/hire/listing-card-props.js";
import { SampleTag } from "../components/site/SampleTag.js";
import { CardSkeleton } from "../components/site/CardSkeleton.js";
import { ComingSoonRow } from "../components/home/ComingSoonRow.js";
import "./home.css";

/**
 * The front door (Phase 7 C1), from the approved R5 preview's Home
 * (`packages/ui/preview/screens/Home.tsx`; approach B, owner 2026-12-07).
 * It stays a search ("I immediately want to hire", 2026-11-26): six
 * service tabs morph the search in place. The headline word rolls, and
 * only the fields that change slide in; a field two tabs share keeps its
 * place and its value. Below: the newest listings for the tab's kind, and
 * one quiet Coming soon row driven by the launch switch (R2).
 *
 * Where the preview's fields didn't match what the search pages read, the
 * pages win (`lib/home-search.ts`). Deviations from the preview are listed
 * in docs/superpowers/plans/2026-12-07-c1-home-search.md, "Decisions".
 */

const ORG_JSON_LD = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Cruz Ride Auto Limited",
  alternateName: "CRAL",
  url: "https://cral.co.ke",
  email: "hello@cral.co.ke",
  telephone: "+254735656066",
  address: { "@type": "PostalAddress", addressLocality: "Nairobi", addressCountry: "KE" },
};

type Option = { value: string; label: string };

/**
 * The listing row follows the tab, so it never shows cars under
 * "Machinery"; on Drivers, Buy and Sell there is no row (hire cars priced
 * per day would read as drivers or cars for sale).
 */
const ROW_GROUP: Partial<Record<HomeService, HireGroup>> = {
  cars: "cars",
  trucks: "trucks",
  machinery: "machinery",
};

const MACHINE_OPTIONS: Option[] = [{ value: "", label: "Any machine" }, ...MACHINE_TYPES.map((t) => ({ value: t.value, label: t.label }))];
const BUDGET_OPTIONS: Option[] = [{ value: "", label: "Any budget" }, ...PRICE_BANDS.map((b) => ({ value: b.key, label: b.label }))];
const DROP_OPTIONS: Option[] = [{ value: "", label: "Anywhere" }, ...COUNTIES.map((c) => ({ value: c, label: c }))];

const counties = (rows: Array<{ county: string }> | undefined): string[] => (rows ?? []).map((r) => r.county);

/**
 * A field that mounts after the first paint slides in (220 ms); one there
 * from the start doesn't, so the first load never moves. Reduced motion
 * turns the slide off (home.css).
 */
function FieldSlot({ animate, wide, children }: { animate: boolean; wide?: boolean; children: ReactNode }): JSX.Element {
  const [enter] = useState(animate);
  return <div className={["cral-home__field", enter && "is-entering", wide && "is-wide"].filter(Boolean).join(" ")}>{children}</div>;
}

export function Home(): JSX.Element {
  const navigate = useNavigate();
  const [svc, setSvc] = useState<HomeService>("cars");
  const [values, setValues] = useState<HomeValues>({});
  const settled = useRef(false);
  useEffect(() => {
    settled.current = true;
  }, []);
  useEffect(prefetchHireFlow, []);
  useSeo({ ...MARKETING_PAGES["/"], path: "/", jsonLd: ORG_JSON_LD });

  const s = HOME_SERVICES[svc];
  const rowGroup = ROW_GROUP[svc];
  const has = (k: FieldKey) => s.fields.includes(k);
  const set = (k: FieldKey, v: string) => setValues((cur) => ({ ...cur, [k]: v }));

  // Each list is asked for only while a field on screen needs it, and
  // offers only counties with something live (busiest first, from the API).
  const whereGroup = svc === "cars" || svc === "machinery" ? svc : null;
  const groupCounties = useQuery({
    queryKey: ["catalog", "counties", whereGroup],
    queryFn: () => getGroupCounties(whereGroup as HireGroup),
    enabled: whereGroup !== null,
    staleTime: 60_000,
  });
  const driverCounties = useQuery({
    queryKey: ["catalog", "driver-counties"],
    queryFn: getDriverCounties,
    enabled: svc === "drivers",
    staleTime: 60_000,
  });
  const truckCounties = useQuery({
    queryKey: ["catalog", "counties", "trucks"],
    queryFn: () => getGroupCounties("trucks"),
    enabled: svc === "trucks",
    staleTime: 60_000,
  });
  const facets = useQuery({ queryKey: ["sales", "facets"], queryFn: getSaleFacets, enabled: svc === "buy", staleTime: 60_000 });

  const whereList = svc === "drivers" ? driverCounties : groupCounties;
  const whereNames = counties(whereList.data?.counties);
  const pickupNames = counties(truckCounties.data?.counties);
  const makes = (facets.data?.makes ?? []).map((m) => m.make);

  // A county the new tab has nothing in is dropped once its list arrives
  // (an unknown value would show as "Anywhere" yet still be sent).
  const known = (value: string | undefined, list: string[], loaded: boolean) => (value && loaded && !list.includes(value) ? "" : (value ?? ""));
  const effective: HomeValues = {
    ...values,
    where: known(values.where, whereNames, !!whereList.data),
    pickup: known(values.pickup, pickupNames, !!truckCounties.data),
    make: known(values.make, makes, !!facets.data),
  };

  const minDay = earliestPickupDay();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Sell has no fields and its CTA is a link, so it never submits.
    if (svc !== "sell") navigate(homeSearchHref(svc, effective));
  };

  const options = (first: string, list: string[]): Option[] => [{ value: "", label: first }, ...list.map((c) => ({ value: c, label: c }))];

  const fieldFor = (k: FieldKey): JSX.Element => {
    switch (k) {
      case "where":
        return (
          <Select
            label="Where"
            icon="pin"
            value={effective.where}
            disabled={whereNames.length === 0}
            options={options("Anywhere", whereNames)}
            onChange={(e) => set("where", e.target.value)}
          />
        );
      case "pickup":
        return (
          <Select
            label="Load from"
            icon="pin"
            value={effective.pickup}
            disabled={pickupNames.length === 0}
            options={options("Anywhere", pickupNames)}
            onChange={(e) => set("pickup", e.target.value)}
          />
        );
      case "drop":
        return <Select label="Deliver to" icon="pin" value={values.drop ?? ""} options={DROP_OPTIONS} onChange={(e) => set("drop", e.target.value)} />;
      case "from":
        return (
          <DateField
            label="From"
            min={minDay}
            value={values.from ?? ""}
            onChange={(e) => {
              const v = e.target.value;
              // A pick-up after the return date is not a window anyone meant.
              setValues((cur) => ({ ...cur, from: v, ...(v && cur.until && cur.until < v ? { until: "" } : {}) }));
            }}
          />
        );
      case "until":
        return <DateField label="Until" min={values.from || minDay} value={values.until ?? ""} onChange={(e) => set("until", e.target.value)} />;
      case "machine":
        return <Select label="Machine" value={values.machine ?? ""} options={MACHINE_OPTIONS} onChange={(e) => set("machine", e.target.value)} />;
      case "days":
        return <Select label="For" value={values.days ?? "1"} options={DAYS_OPTIONS} onChange={(e) => set("days", e.target.value)} />;
      case "make":
        return (
          <Select
            label="Make"
            value={effective.make}
            disabled={makes.length === 0}
            options={options("Any make", makes)}
            onChange={(e) => set("make", e.target.value)}
          />
        );
      case "budget":
        return <Select label="Budget" value={values.budget ?? ""} options={BUDGET_OPTIONS} onChange={(e) => set("budget", e.target.value)} />;
    }
  };

  return (
    <div className="cral-home">
      <section className="cral-home__hero">
        <div className="cral-home__in">
          <div className="cral-home__tabs">
            <Tabs
              label="Services"
              idBase="home"
              items={HOME_ORDER.map((id) => ({ id, label: HOME_SERVICES[id].tab, icon: HOME_SERVICES[id].icon }))}
              value={svc}
              onChange={(id) => {
                setSvc(id as HomeService);
                // Six tabs overflow a small phone: bring the picked one into view.
                document
                  .getElementById(`home-tab-${id}`)
                  ?.scrollIntoView({ inline: "nearest", block: "nearest", behavior: prefersReducedMotion() ? "auto" : "smooth" });
              }}
            />
          </div>
          <h1 className="cr-display cral-home__h">
            <RollText text={s.lead} /> <RollText text={s.word} className="cral-home__word" />
          </h1>
          <form className="cral-home__search" id={`home-panel-${svc}`} role="tabpanel" aria-labelledby={`home-tab-${svc}`} onSubmit={submit}>
            <div className="cral-home__fields" data-count={s.fields.length}>
              {s.fields.map((k) => (
                <FieldSlot key={k} animate={settled.current} wide={k === "where" && s.fields.length === 3}>
                  {fieldFor(k)}
                </FieldSlot>
              ))}
              {svc === "sell" && (
                <FieldSlot key="sell" animate={settled.current} wide>
                  <p className="cral-home__note">List it in the merchant portal. Same login.</p>
                </FieldSlot>
              )}
            </div>
            {svc === "sell" ? (
              // A real link: it leaves for the merchant portal, and can open in a new tab.
              <a className="cr-btn cr-btn--primary cr-btn--lg cr-btn--block cral-home__cta-link" href={homeSearchHref("sell", {})}>
                <span className="cr-btn__face">
                  <span className="cr-btn__label">{s.cta}</span>
                  <Icon name="arrow-right" size={20} />
                </span>
              </a>
            ) : (
              <Button type="submit" size="lg" block icon="search">
                {s.cta}
              </Button>
            )}
          </form>
          {/* A lone date isn't sent: say so rather than drop it quietly. */}
          {has("until") && !!values.from !== !!values.until && <p className="cral-home__hint">Pick both dates to see what's free.</p>}
        </div>
      </section>

      <div className="cral-home__in">
        {rowGroup && <NewListings group={rowGroup} />}
        <ComingSoonRow />
      </div>
    </div>
  );
}

/**
 * The newest three live listings of the tab's kind. The preview called
 * this row "Ready this week"; the catalog can't back that, so it says what
 * it is. Loading shows card skeletons; an error or nothing listed hides
 * the row (the search above still works). On a phone the first card is in
 * view under the hero, so its photo is fetched first; the rest are lazy.
 */
function NewListings({ group }: { group: HireGroup }): JSX.Element | null {
  const navigate = useNavigate();
  const list = useQuery({
    queryKey: ["catalog", "search", { group, sort: "newest", limit: 3 }],
    queryFn: () => searchCatalog({ group, sort: "newest", limit: 3 }),
    staleTime: 60_000,
    // A tab change keeps the last row up until the next arrives.
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.data ?? [];
  if (list.isError || (list.data && rows.length === 0)) return null;

  return (
    <section className="cral-home__section" aria-labelledby="cral-new-h" aria-busy={list.isLoading || undefined}>
      <div className="cral-home__section-head">
        <h2 id="cral-new-h" className="cr-title cral-home__section-h">
          New on CRAL
        </h2>
        <Link to={`/hire?type=${group}`} className="cral-home__link">
          See all
        </Link>
      </div>
      <div className="cral-grid">
        {list.isLoading
          ? Array.from({ length: 3 }, (_, i) => <CardSkeleton key={i} />)
          : rows.map((v, i) => {
              const href = `${listingBase(v.category)}/${v.id}`;
              const { sample, ...card } = listingCardProps(v);
              return (
                <ListingCard
                  key={v.id}
                  href={href}
                  {...card}
                  // On a phone the first card is in view under the hero.
                  priority={i === 0}
                  badge={sample ? <SampleTag /> : undefined}
                  onOpen={(e) => {
                    // Leave a new-tab or new-window click to the browser.
                    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                    e.preventDefault();
                    navigate(href);
                  }}
                />
              );
            })}
      </div>
    </section>
  );
}
