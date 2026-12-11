import { useState, type FormEvent, type ReactNode } from "react";
import { Button } from "../../src/v2/Button.js";
import { Field } from "../../src/v2/Field.js";
import { Icon, type IconName } from "../../src/v2/icons.js";
import { ListingCard } from "../../src/v2/ListingCard.js";
import { Sheet } from "../../src/v2/Sheet.js";
import { SampleTag, useFrame } from "../frame.js";
import { counties, listings, logoUrl, saleCar } from "../sample-data.js";
import collageA from "../../../../apps/customer/src/assets/hero/land-cruiser.jpg";
import collageB from "../../../../apps/customer/src/assets/category-tiles/truck.jpg";
import collageC from "../../../../apps/customer/src/assets/category-tiles/machinery.jpg";
import buySellPhoto from "../../../../apps/customer/src/assets/hero/xtrail.jpg";
import hirePhoto from "../../../../apps/customer/src/assets/category-tiles/sedan.jpg";
import driverPhoto from "../../../../apps/customer/src/assets/trust-driver.jpg";
import "./home.css";

/**
 * Home v3: the general front door (owner, 2026-12-10). Replaces R5's
 * search-first Home. Home introduces CRAL and links to every service, in
 * the owner's menu order: Buy and sell, Hire (Cars, Trucks, Machinery),
 * Drivers. Short paragraphs, calls to action for customers and merchants.
 * No payment method is named (more are coming): the page says "pay".
 *
 * Design: docs/superpowers/specs/2026-12-10-home-general-design.md (v3).
 * Every claim is something the product does: Ops checks owners, drivers
 * and listings; the price shows before paying; payment goes through
 * CRAL; handover uses a code. No counts, ratings or badges.
 */

type Verb = "hire" | "buy" | "sell";
const OBJECTS: Record<Verb, { value: string; label: string; cta: string }[]> = {
  hire: [
    { value: "car", label: "a car", cta: "Show cars" },
    { value: "truck", label: "a truck", cta: "Get truck quotes" },
    { value: "machine", label: "a machine", cta: "Show machinery" },
    { value: "driver", label: "a driver", cta: "Find drivers" },
  ],
  buy: [{ value: "car", label: "a car", cta: "See cars for sale" }],
  sell: [{ value: "car", label: "my car", cta: "List my car" }],
};

const SOON: { id: string; label: string; icon: IconName; line: string }[] = [
  { id: "garage", label: "Garage", icon: "wrench", line: "Book a checked garage, price agreed first." },
  { id: "parts", label: "Parts", icon: "box", line: "The right part, from a checked shop." },
  { id: "towing", label: "Towing", icon: "tow", line: "A tow when you need one." },
];

const FAQ: { q: string; a: ReactNode }[] = [
  { q: "How do I pay?", a: "Online, through CRAL, once the owner confirms. You see the price before you pay." },
  { q: "Who are the owners?", a: "People and businesses CRAL has checked before they could list." },
  { q: "Can I get a car with a driver?", a: "Yes. Some cars come with one, or you can hire a driver for your own car." },
  { q: "How does buying a car work?", a: "Book a viewing, see the car, and agree with the seller." },
  {
    q: "Can I list on CRAL?",
    a: (
      <>
        Yes, if you own vehicles, drive for a living or sell cars.{" "}
        <Jump to="business" className="pv-h-inline">
          Earn with CRAL
        </Jump>
      </>
    ),
  },
];

/** A select drawn as underlined words in the sentence. Native, so any phone handles it. */
function Pick({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }): JSX.Element {
  return (
    <label className="pv-h-pick">
      <span className="cr-visually-hidden">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={18} />
    </label>
  );
}

/** In-page jump. The preview routes on the hash, so a plain `#id` link would leave the screen. */
function Jump({ to, className, children }: { to: string; className?: string; children: ReactNode }): JSX.Element {
  return (
    <a
      href="#/home"
      className={className}
      onClick={(e) => {
        e.preventDefault();
        const reduce = document.documentElement.classList.contains("cr-reduce");
        document.getElementById(`pv-h-${to}`)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }}
    >
      {children}
    </a>
  );
}

function Arrow(): JSX.Element {
  return <Icon name="arrow-right" size={18} />;
}

export function Home(): JSX.Element {
  const { host } = useFrame();
  const [verb, setVerb] = useState<Verb>("hire");
  const [obj, setObj] = useState("car");
  const [where, setWhere] = useState(counties[0]!);
  const [filter, setFilter] = useState<"all" | "hire" | "sale">("all");
  const [soon, setSoon] = useState<(typeof SOON)[number] | null>(null);
  const [sent, setSent] = useState(false);

  const objects = OBJECTS[verb];
  const current = objects.find((o) => o.value === obj) ?? objects[0]!;

  const changeVerb = (v: string) => {
    const next = v as Verb;
    setVerb(next);
    // Keep the object if the new verb offers it; otherwise its first.
    if (!OBJECTS[next].some((o) => o.value === obj)) setObj(OBJECTS[next][0]!.value);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    location.hash = verb === "buy" ? "#/buy" : "#/search";
  };

  // The newest four, hire and sale mixed. The real page reads them from the API.
  const hireRows = listings.filter((l) => ["cx5", "frr", "fielder"].includes(l.id));
  const cards = [
    ...hireRows.slice(0, 1).map((l) => ({ kind: "hire" as const, l })),
    { kind: "sale" as const, l: null },
    ...hireRows.slice(1).map((l) => ({ kind: "hire" as const, l })),
  ];

  return (
    <div className="pv-h">
      <header className="pv-h-mast">
        <a href="#/home" className="pv-h-logo" aria-label="CRAL home">
          <img src={logoUrl} alt="" width={58} height={30} />
        </a>
        <nav className="pv-h-menu" aria-label="Services">
          <Jump to="buysell" className="pv-h-tlink">
            <Icon name="tag" size={18} />
            Buy and sell
          </Jump>
          <div className="pv-h-dd">
            <Jump to="hire" className="pv-h-tlink">
              <Icon name="car" size={18} />
              Hire
              <Icon name="chevron-down" size={14} />
            </Jump>
            <div className="pv-h-dd__panel">
              <a href="#/search">
                <Icon name="car" size={20} />
                Cars
              </a>
              <a href="#/search">
                <Icon name="truck" size={20} />
                Trucks
              </a>
              <a href="#/search">
                <Icon name="machinery" size={20} />
                Machinery
              </a>
            </div>
          </div>
          <Jump to="drivers" className="pv-h-tlink">
            <Icon name="driver" size={18} />
            Drivers
          </Jump>
        </nav>
        <span className="pv-h-gap" />
        <Jump to="business" className="pv-h-tlink pv-h-tlink--quiet">
          Earn with CRAL
        </Jump>
        <a href="#/home" className="pv-h-tlink pv-h-tlink--blue">
          Sign in
        </a>
      </header>
      <SampleTag />

      {/* 1. Hero: the promise, a short paragraph, a search you read as a sentence. */}
      <section className="pv-h-hero">
        <div className="pv-h-in pv-h-hero__grid">
          <div>
            <h1 className="cr-display pv-h-hero__h">
              Everything a vehicle <em>needs.</em>
            </h1>
            <p className="pv-h-lead">
              Hire a car, a truck, a machine or a driver. Buy a car, or sell yours. Every owner is checked, and every price is agreed before you pay.
            </p>
            <form className="pv-h-ask" onSubmit={submit}>
              <p className="pv-h-ask__line">
                I want to{" "}
                <Pick
                  label="What do you want to do"
                  value={verb}
                  onChange={changeVerb}
                  options={[
                    { value: "hire", label: "hire" },
                    { value: "buy", label: "buy" },
                    { value: "sell", label: "sell" },
                  ]}
                />{" "}
                <Pick label="What" value={current.value} onChange={setObj} options={objects} />
                {verb !== "sell" && (
                  <>
                    {" "}
                    in{" "}
                    <Pick
                      label="Where"
                      value={where}
                      onChange={setWhere}
                      options={[...counties.map((c) => ({ value: c, label: c })), { value: "any", label: "any county" }]}
                    />
                  </>
                )}
              </p>
              <Button type="submit" size="lg" trailingIcon="arrow-right" className="pv-h-ask__go">
                {current.cta}
              </Button>
            </form>
            <nav className="pv-h-quick" aria-label="Jump to">
              <Jump to="buysell">
                <span className="pv-h-ic">
                  <Icon name="tag" size={20} />
                </span>
                Buy and sell
              </Jump>
              <Jump to="hire">
                <span className="pv-h-ic">
                  <Icon name="car" size={20} />
                </span>
                Hire
              </Jump>
              <Jump to="drivers">
                <span className="pv-h-ic">
                  <Icon name="driver" size={20} />
                </span>
                Drivers
              </Jump>
            </nav>
          </div>
          <div className="pv-h-art" aria-hidden="true">
            <figure className="pv-h-art__a">
              <img src={collageA} alt="" />
            </figure>
            <figure className="pv-h-art__b">
              <img src={collageB} alt="" />
            </figure>
            <figure className="pv-h-art__c">
              <img src={collageC} alt="" />
            </figure>
          </div>
        </div>
      </section>

      {/* 2. Buy and sell */}
      <section className="pv-h-story" id="pv-h-buysell">
        <div className="pv-h-in pv-h-story__grid">
          <div>
            <p className="pv-h-kicker">Buy and sell</p>
            <h2 className="cr-display pv-h-story__h">Your next car, or a buyer for this one.</h2>
            <p className="pv-h-lead">Every car for sale on CRAL is checked before it goes live. See it in person before you decide.</p>
            <div className="pv-h-two">
              <div className="pv-h-box">
                <h3>
                  <span className="pv-h-ic">
                    <Icon name="tag" size={20} />
                  </span>
                  Buying
                </h3>
                <p>Browse by make and budget, then book a viewing with the seller.</p>
                <a href="#/buy" className="pv-h-link">
                  Browse cars for sale <Arrow />
                </a>
              </div>
              <div className="pv-h-box">
                <h3>
                  <span className="pv-h-ic">
                    <Icon name="key" size={20} />
                  </span>
                  Selling
                </h3>
                <p>List your car with photos and a price. We check it, then buyers can book a viewing.</p>
                <a href="#/merchant" className="pv-h-link">
                  Sell your car <Arrow />
                </a>
              </div>
            </div>
          </div>
          <div className="pv-h-photo">
            <img src={buySellPhoto} alt="" loading="lazy" />
          </div>
        </div>
      </section>

      {/* 3. Hire */}
      <section className="pv-h-story pv-h-story--flip" id="pv-h-hire">
        <div className="pv-h-in pv-h-story__grid">
          <div>
            <p className="pv-h-kicker">Hire</p>
            <h2 className="cr-display pv-h-story__h">The right vehicle for the job.</h2>
            <p className="pv-h-lead">
              From a car for the weekend to an excavator for the site. Pick your dates, see the price, and book from owners CRAL has checked.
            </p>
            <div className="pv-h-types">
              {(
                [
                  ["car", "Cars", "Self-drive, or with a driver."],
                  ["truck", "Trucks", "Tell us the route, get quotes."],
                  ["machinery", "Machinery", "Excavators, rollers, forklifts and more."],
                ] as const
              ).map(([icon, title, line]) => (
                <a key={title} href="#/search" className="pv-h-type">
                  <span className="pv-h-ic pv-h-ic--lg">
                    <Icon name={icon} size={22} />
                  </span>
                  <b>{title}</b>
                  <small>{line}</small>
                  <Icon name="chevron-right" size={20} />
                </a>
              ))}
            </div>
          </div>
          <div className="pv-h-photo">
            <img src={hirePhoto} alt="" loading="lazy" />
          </div>
        </div>
      </section>

      {/* 4. Drivers */}
      <section className="pv-h-story" id="pv-h-drivers">
        <div className="pv-h-in pv-h-story__grid">
          <div>
            <p className="pv-h-kicker">Drivers</p>
            <h2 className="cr-display pv-h-story__h">Someone you can trust behind the wheel.</h2>
            <p className="pv-h-lead">
              Hire a driver for your own car, by the day or for a trip. Every driver's licence and papers are checked by CRAL before they can be booked.
            </p>
            <div className="pv-h-btns">
              <a href="#/search" className="pv-h-btn pv-h-btn--blue">
                Find a driver <Arrow />
              </a>
            </div>
            <p className="pv-h-aside">
              Drive for a living? <Jump to="business">Get booked on CRAL</Jump>
            </p>
          </div>
          <div className="pv-h-photo">
            <img src={driverPhoto} alt="" loading="lazy" />
          </div>
        </div>
      </section>

      {/* 5. New on CRAL: hire and sale mixed, a facts line, no listing ref. */}
      <section className="pv-h-sec">
        <div className="pv-h-in">
          <div className="pv-h-sec__head">
            <h2 className="cr-title pv-h-sec__h">New on CRAL</h2>
            <a href="#/search" className="pv-h-link">
              See all <Arrow />
            </a>
          </div>
          <div className="pv-h-filters" role="group" aria-label="Show">
            {(
              [
                ["all", "All"],
                ["hire", "For hire"],
                ["sale", "For sale"],
              ] as const
            ).map(([id, label]) => (
              <button key={id} type="button" className="pv-h-fchip" aria-pressed={filter === id} onClick={() => setFilter(id)}>
                {label}
              </button>
            ))}
          </div>
          <div className="pv-h-row">
            {cards
              .filter((c) => filter === "all" || c.kind === filter)
              .map((c, i) =>
                c.l ? (
                  <ListingCard
                    key={c.l.id}
                    href="#/car"
                    photos={c.l.photos.slice(0, 1)}
                    title={c.l.title}
                    place={c.l.county}
                    facts={c.l.facts}
                    priceCents={c.l.priceCents}
                    priceUnit={c.l.unit}
                    badge={<span className="pv-h-kind">For hire</span>}
                    priority={i === 0}
                  />
                ) : (
                  <ListingCard
                    key="sale"
                    href="#/buy"
                    photos={saleCar.photos.slice(0, 1)}
                    title={saleCar.title}
                    place={saleCar.place.split(",")[0]!}
                    facts={saleCar.facts.slice(0, 3)}
                    priceCents={saleCar.priceCents}
                    badge={<span className="pv-h-kind">For sale</span>}
                  />
                ),
              )}
          </div>
        </div>
      </section>

      {/* 6. Why CRAL, then how a booking goes, drawn as the road. */}
      <section className="pv-h-why">
        <div className="pv-h-in">
          <p className="pv-h-kicker">Why CRAL</p>
          <h2 className="cr-display pv-h-why__h">One place you can count on.</h2>
          <div className="pv-h-why__grid">
            {(
              [
                ["eye", "Checked first", "Owners, drivers and listings are checked by our team before anyone can book them."],
                ["receipt", "Price agreed up front", "You see the price before you pay. No haggling at the gate."],
                ["wallet", "Pay through CRAL", "No cash in hand. You pay CRAL, and CRAL pays the owner."],
                ["phone", "People to talk to", "A real team in Nairobi, on the phone and on email."],
              ] as const
            ).map(([icon, title, line]) => (
              <div key={title} className="pv-h-why__item">
                <span className="pv-h-ic pv-h-ic--lg">
                  <Icon name={icon} size={22} />
                </span>
                <h3>{title}</h3>
                <p>{line}</p>
              </div>
            ))}
          </div>

          <h3 className="cr-title pv-h-road__h">How a booking goes</h3>
          <div className="pv-h-roadbox">
            <span className="pv-h-road__car" aria-hidden="true">
              <Icon name="car" size={18} />
            </span>
            <ol className="pv-h-road">
              <li>
                <h4>Pick</h4>
                <p>Choose a vehicle or a driver, and your dates.</p>
              </li>
              <li>
                <h4>The owner says yes</h4>
                <p>They confirm it's free. You see the price.</p>
              </li>
              <li>
                <h4>Pay</h4>
                <p>Through CRAL, on your phone.</p>
              </li>
              <li>
                <h4>Hand over with a code</h4>
                <p>The keys change hands when you both confirm.</p>
              </li>
            </ol>
          </div>
        </div>
      </section>

      {/* 7. For business: the merchant door, with its own calls to action. */}
      <section className="pv-h-biz" id="pv-h-business">
        <div className="pv-h-in pv-h-biz__grid">
          <div>
            <p className="pv-h-kicker pv-h-kicker--light">For business</p>
            <h2 className="cr-display pv-h-biz__h">Earn with CRAL.</h2>
            <p className="pv-h-lead pv-h-lead--light">
              Put your cars, trucks, machines or driving to work. You set your price, CRAL brings the customers and handles the payment.
            </p>
            <ul className="pv-h-perks">
              <li>
                <b>Your own dashboard</b> for bookings, listings and payouts.
              </li>
              <li>
                <b>Paid out on a schedule,</b> straight to your account.
              </li>
              <li>
                <b>Simple to start:</b> sign up, add what you offer, we check it, you go live.
              </li>
            </ul>
            <div className="pv-h-btns">
              <a href="#/merchant" className="pv-h-btn pv-h-btn--white">
                Start earning <Arrow />
              </a>
              <a href="#/merchant" className="pv-h-btn pv-h-btn--ghost">
                Sign in to your business
              </a>
            </div>
          </div>
          <div className="pv-h-bcards">
            {(
              [
                ["car", "Rent out your vehicles", "Cars, trucks and machinery, one or a fleet."],
                ["driver", "Drive for hire", "Get booked by the day or the trip."],
                ["tag", "Sell cars", "One car or a whole yard."],
              ] as const
            ).map(([icon, title, line]) => (
              <a key={title} href="#/merchant" className="pv-h-bcard">
                <span className="pv-h-bcard__ic">
                  <Icon name={icon} size={22} />
                </span>
                <b>{title}</b>
                <small>{line}</small>
                <Icon name="chevron-right" size={20} />
              </a>
            ))}
            <div className="pv-h-bcard pv-h-bcard--soon">
              <span className="pv-h-bcard__ic">
                <Icon name="wrench" size={22} />
              </span>
              <b>Garages and parts shops</b>
              <small>Opening soon.</small>
              <em>Soon</em>
            </div>
          </div>
        </div>
      </section>

      {/* 8. Places with something live, questions, coming soon. */}
      <section className="pv-h-sec">
        <div className="pv-h-in">
          <h2 className="cr-title pv-h-sec__h">Find a vehicle near you</h2>
          <div className="pv-h-places">
            {counties.map((c) => (
              <a key={c} href="#/search" className="pv-h-place">
                <Icon name="pin" size={16} />
                {c}
              </a>
            ))}
            <a href="#/search" className="pv-h-place">
              All counties
            </a>
          </div>
        </div>
      </section>

      <section className="pv-h-sec">
        <div className="pv-h-in pv-h-faqwrap">
          <div>
            <p className="pv-h-kicker">Questions</p>
            <h2 className="cr-title pv-h-sec__h">Good to know</h2>
            <a href="#/home" className="pv-h-link">
              All questions <Arrow />
            </a>
          </div>
          <div className="pv-h-faq">
            {FAQ.map((f, i) => (
              <details key={f.q} open={i === 0}>
                <summary>
                  {f.q}
                  <Icon name="chevron-down" size={20} />
                </summary>
                <p>{f.a}</p>
              </details>
            ))}
          </div>
        </div>
        <div className="pv-h-in">
          <div className="pv-h-soon" aria-labelledby="pv-h-soon-h">
            <h2 id="pv-h-soon-h" className="cr-overline">
              Coming soon
            </h2>
            <p>Garages, parts and towing are on the way. We'll tell you when they open.</p>
            {SOON.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => {
                  setSent(false);
                  setSoon(x);
                }}
              >
                <Icon name={x.icon} size={18} />
                {x.label} <span>Notify me</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* 9. Final band */}
      <section className="pv-h-final">
        <div className="pv-h-in pv-h-final__grid">
          <div>
            <h2 className="cr-display pv-h-final__h">Ready when you are.</h2>
            <p>Find what you need, or start earning.</p>
          </div>
          <div className="pv-h-btns">
            <a href="#/search" className="pv-h-btn pv-h-btn--white">
              Find a vehicle <Arrow />
            </a>
            <Jump to="business" className="pv-h-btn pv-h-btn--ghost">
              Earn with CRAL
            </Jump>
          </div>
        </div>
      </section>

      <section className="pv-h-in pv-h-help">
        <p>Questions? Talk to us.</p>
        <p>
          <a href="#/home">0700 000 000</a> · <a href="#/home">hello@example.com</a> · <a href="#/home">Help</a>
        </p>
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
            <Button block variant="secondary" onClick={() => setSoon(null)}>
              Done
            </Button>
          ) : (
            <Button block type="submit" form="notify">
              Notify me
            </Button>
          )
        }
      >
        {sent ? (
          <p className="pv-done">
            <Icon name="check" size={20} /> We'll message you once when it launches.
          </p>
        ) : (
          <form
            id="notify"
            className="pv-stack"
            onSubmit={(e) => {
              e.preventDefault();
              setSent(true);
            }}
          >
            <Field label="Phone or email" placeholder="0700 000 000" data-autofocus inputMode="email" required />
            <p className="pv-small">We'll message you once when it launches.</p>
          </form>
        )}
      </Sheet>
    </div>
  );
}
