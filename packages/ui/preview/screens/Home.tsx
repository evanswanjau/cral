import { useState, type FormEvent } from "react";
import { Button } from "../../src/v2/Button.js";
import { DateField, Field, Select } from "../../src/v2/Field.js";
import { Icon, type IconName } from "../../src/v2/icons.js";
import { ListingCard } from "../../src/v2/ListingCard.js";
import { Sheet } from "../../src/v2/Sheet.js";
import { Tabs } from "../../src/v2/Tabs.js";
import { RollText, SiteHeader } from "../bits.js";
import { SampleTag, useFrame } from "../frame.js";
import { listings } from "../sample-data.js";

type Svc = "cars" | "trucks" | "machinery" | "drivers" | "buy" | "sell";

interface FieldSpec {
  /** Stable key: a field shared by two tabs keeps its key and stays put. */
  key: string;
  kind: "text" | "date" | "select";
  label: string;
  icon?: IconName;
  placeholder?: string;
  options?: { value: string; label: string }[];
}

const where: FieldSpec = { key: "where", kind: "text", label: "Where", icon: "pin", placeholder: "Town or area" };
const from: FieldSpec = { key: "from", kind: "date", label: "From" };
const until: FieldSpec = { key: "until", kind: "date", label: "Until" };

const SERVICES: Record<Svc, { tab: string; icon: IconName; lead: string; word: string; cta: string; fields: FieldSpec[] }> = {
  cars: { tab: "Cars", icon: "car", lead: "Hire a", word: "car", cta: "Search cars", fields: [where, from, until] },
  trucks: {
    tab: "Trucks", icon: "truck", lead: "Hire a", word: "truck", cta: "Get truck quotes",
    fields: [
      { key: "pickup", kind: "text", label: "Load from", icon: "pin", placeholder: "Town or area" },
      { key: "drop", kind: "text", label: "Deliver to", icon: "pin", placeholder: "Town or area" },
      from,
    ],
  },
  machinery: {
    tab: "Machinery", icon: "machinery", lead: "Hire a", word: "machine", cta: "Search machinery",
    fields: [
      where,
      { key: "mtype", kind: "select", label: "Machine", options: [
        { value: "any", label: "Any machine" }, { value: "exc", label: "Excavator" }, { value: "back", label: "Backhoe" },
        { value: "roll", label: "Roller" }, { value: "fork", label: "Forklift" }] },
      from,
    ],
  },
  drivers: {
    tab: "Drivers", icon: "driver", lead: "Hire a", word: "driver", cta: "Find drivers",
    fields: [where, from, { key: "days", kind: "select", label: "For", options: [
      { value: "1", label: "1 day" }, { value: "3", label: "3 days" }, { value: "7", label: "A week" }] }],
  },
  buy: {
    tab: "Buy a car", icon: "tag", lead: "Buy a", word: "car", cta: "See cars for sale",
    fields: [
      { key: "make", kind: "select", label: "Make", options: [
        { value: "any", label: "Any make" }, { value: "toyota", label: "Toyota" }, { value: "mazda", label: "Mazda" },
        { value: "subaru", label: "Subaru" }, { value: "nissan", label: "Nissan" }] },
      { key: "budget", kind: "select", label: "Budget", options: [
        { value: "any", label: "Any budget" }, { value: "1", label: "Up to KES 1M" }, { value: "2", label: "Up to KES 2M" },
        { value: "3", label: "Up to KES 3.5M" }] },
    ],
  },
  sell: { tab: "Sell your car", icon: "key", lead: "Sell your", word: "car", cta: "List your car", fields: [] },
};

// The row under the hero follows the tab, so it never shows cars under "Machinery".
const SHOWN: Partial<Record<Svc, string[]>> = {
  cars: ["cars", "suvs", "pickups"],
  trucks: ["trucks"],
  machinery: ["machinery"],
};

const ORDER: Svc[] = ["cars", "trucks", "machinery", "drivers", "buy", "sell"];
const SOON: { id: string; label: string; icon: IconName; line: string }[] = [
  { id: "garage", label: "Garage", icon: "wrench", line: "Book a checked garage, price agreed first." },
  { id: "parts", label: "Parts", icon: "box", line: "The right part, from a checked shop." },
  { id: "towing", label: "Towing", icon: "tow", line: "A tow when you need one." },
];

export function Home(): JSX.Element {
  const [svc, setSvc] = useState<Svc>("cars");
  const [soon, setSoon] = useState<(typeof SOON)[number] | null>(null);
  const [sent, setSent] = useState(false);
  const { host } = useFrame();
  const s = SERVICES[svc];

  const submit = (e: FormEvent) => {
    e.preventDefault();
    location.hash = svc === "buy" ? "#/buy" : "#/search";
  };

  return (
    <div className="pv-home">
      <SiteHeader />
      <SampleTag />
      <section className="pv-hero">
        <div className="pv-hero__tabs">
          <Tabs
            label="Services"
            idBase="home"
            items={ORDER.map((id) => ({ id, label: SERVICES[id].tab, icon: SERVICES[id].icon }))}
            value={svc}
            onChange={(id) => setSvc(id as Svc)}
          />
        </div>
        <h1 className="cr-display pv-hero__h">
          <RollText text={s.lead} /> <RollText text={s.word} className="pv-hero__word" />
        </h1>
        <form className="pv-search" id={`home-panel-${svc}`} role="tabpanel" aria-labelledby={`home-tab-${svc}`} onSubmit={submit}>
          <div className="pv-search__fields" data-count={s.fields.length}>
            {s.fields.map((f) => (
              <div key={f.key} className="pv-search__field">
                {f.kind === "date" ? (
                  <DateField label={f.label} />
                ) : f.kind === "select" ? (
                  <Select label={f.label} options={f.options ?? []} />
                ) : (
                  <Field label={f.label} placeholder={f.placeholder} {...(f.icon ? { icon: f.icon } : {})} />
                )}
              </div>
            ))}
            {svc === "sell" && (
              <p key="sell" className="pv-search__field pv-search__note">
                List it in the merchant portal. Same login.
              </p>
            )}
          </div>
          <Button type="submit" size="lg" block icon={svc === "sell" ? undefined : "search"} trailingIcon={svc === "sell" ? "arrow-right" : undefined}>
            {s.cta}
          </Button>
        </form>
      </section>

      <section className="pv-section">
        <div className="pv-section__head">
          <h2 className="cr-title pv-section__h">Ready this week</h2>
          <a href="#/search" className="pv-link">See all</a>
        </div>
        <div className="pv-grid">
          {listings.filter((l) => (SHOWN[svc] ?? SHOWN.cars!).includes(l.type)).slice(0, 3).map((l, i) => (
            <ListingCard
              key={l.id}
              href="#/car"
              photos={l.photos}
              title={l.title}
              place={`${l.town}, ${l.county}`}
              facts={l.facts}
              priceCents={l.priceCents}
              priceUnit={l.unit}
              priority={i === 0}
            />
          ))}
        </div>
      </section>

      <section className="pv-soon" aria-labelledby="soon-h">
        <h2 id="soon-h" className="cr-overline">Coming soon</h2>
        <div className="pv-soon__row">
          {SOON.map((x) => (
            <button key={x.id} type="button" className="pv-soon__item" onClick={() => { setSent(false); setSoon(x); }}>
              <Icon name={x.icon} size={18} />
              {x.label}
            </button>
          ))}
        </div>
      </section>

      <footer className="pv-foot">
        <a href="#/home">How it works</a>
        <a href="#/home">Help</a>
        <a href="#/home">Terms</a>
        <a href="#/home">Privacy</a>
      </footer>

      <Sheet
        open={soon != null}
        onClose={() => setSoon(null)}
        title={soon ? `${soon.label} is coming` : ""}
        description={soon?.line}
        container={host}
        footer={
          sent ? (
            <Button block variant="secondary" onClick={() => setSoon(null)}>Done</Button>
          ) : (
            <Button block type="submit" form="notify">Notify me</Button>
          )
        }
      >
        {sent ? (
          <p className="pv-done"><Icon name="check" size={20} /> We'll message you once when it launches.</p>
        ) : (
          <form id="notify" className="pv-stack" onSubmit={(e) => { e.preventDefault(); setSent(true); }}>
            <Field label="Phone or email" placeholder="0700 000 000" data-autofocus inputMode="email" required />
            <p className="pv-small">We'll message you once when it launches.</p>
          </form>
        )}
      </Sheet>
    </div>
  );
}
