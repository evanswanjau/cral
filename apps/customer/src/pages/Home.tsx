import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigationType } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Icon, type IconName } from "@cral/ui/v2";
import { useSeo } from "../lib/use-seo.js";
import { MARKETING_PAGES } from "../lib/seo-pages.js";
import { prefetchHireFlow } from "../lib/prefetch-pages.js";
import { getCounties } from "../lib/catalog-api.js";
import { useLaunch, useServices } from "../lib/launch.js";
import { merchantLandingUrl, sellYourCarHref } from "../lib/merchant-app.js";
import { launchedItems } from "../components/site/header-tabs.js";
import { AskSentence } from "../components/home/AskSentence.js";
import { NewOnCral } from "../components/home/NewOnCral.js";
import { ComingSoonRow } from "../components/home/ComingSoonRow.js";
import collageCar from "../assets/home/collage-car.webp";
import collageTruck from "../assets/home/collage-truck.webp";
import collageMachine from "../assets/home/collage-machine.webp";
import buySellPhoto from "../assets/home/buy-sell.webp";
import hirePhoto from "../assets/home/hire.webp";
import driversPhoto from "../assets/home/drivers.webp";
import "./home.css";

/**
 * The front door (Home v3, approved by the owner on screen 2026-12-10):
 * what CRAL is, and a way into every service, in the owner's menu order.
 * Ported from the preview (`packages/ui/preview/screens/Home.tsx`); the
 * brief, and where its words differ, is
 * `docs/superpowers/plans/2026-12-10-home-v3-customer.md`.
 *
 * Every claim is something the product does. No count, rating or badge,
 * and no payment method is named: the page says "pay".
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

const HIRE_KINDS: Array<{ icon: IconName; title: string; line: string; href: string }> = [
  { icon: "car", title: "Cars", line: "Self-drive, or with a driver.", href: "/hire?type=cars" },
  { icon: "truck", title: "Trucks", line: "Tell us the route, get quotes.", href: "/hire?type=trucks" },
  { icon: "machinery", title: "Machinery", line: "Excavators, rollers, forklifts and more.", href: "/hire?type=machinery" },
];

const WHY: Array<{ icon: IconName; title: string; line: string }> = [
  { icon: "eye", title: "Checked first", line: "Owners, drivers and listings are checked by our team before anyone can book them." },
  { icon: "receipt", title: "Price agreed up front", line: "You see the price before you pay. No haggling at the gate." },
  // A car buyer pays the seller directly, so this line is about hiring.
  { icon: "wallet", title: "Pay through CRAL", line: "When you hire, no cash in hand. You pay CRAL, and CRAL pays the owner." },
  { icon: "phone", title: "People to talk to", line: "A real team in Nairobi, on the phone and on email." },
];

const STEPS: Array<{ title: string; line: string }> = [
  { title: "Pick", line: "Choose a vehicle or a driver, and your dates." },
  { title: "The owner says yes", line: "They confirm it's free. You see the price." },
  { title: "Pay", line: "Through CRAL, on your phone." },
  { title: "Hand over with a code", line: "The keys change hands when you both confirm." },
];

const FAQ: Array<{ q: string; a: ReactNode }> = [
  { q: "How do I pay?", a: "For a hire, online, through CRAL, once the owner confirms. You see the price before you pay." },
  { q: "Who are the owners?", a: "People and businesses CRAL has checked before they could list." },
  { q: "Can I get a car with a driver?", a: "Yes. Some cars come with one, or you can hire a driver for your own car." },
  { q: "How does buying a car work?", a: "Book a viewing, see the car, and agree with the seller." },
  {
    q: "Can I list on CRAL?",
    a: (
      <>
        Yes, if you own vehicles, drive for a living or sell cars.{" "}
        <a href="#business" className="cral-f-inline">
          Earn with CRAL
        </a>
      </>
    ),
  },
];

const QUICK: Array<{ href: string; icon: IconName; label: string }> = [
  { href: "#buy-sell", icon: "tag", label: "Buy and sell" },
  { href: "#hire", icon: "car", label: "Hire" },
  { href: "#drivers", icon: "driver", label: "Drivers" },
];

function Arrow(): JSX.Element {
  return <Icon name="arrow-right" size={18} />;
}

function IconTile({ name, large }: { name: IconName; large?: boolean }): JSX.Element {
  return (
    <span className={large ? "cral-f-ic cral-f-ic--lg" : "cral-f-ic"}>
      <Icon name={name} size={large ? 22 : 20} />
    </span>
  );
}

/** Below the fold (or desktop only), so each loads only when it's near the screen. */
function Photo({ src, w, h }: { src: string; w: number; h: number }): JSX.Element {
  return <img src={src} alt="" width={w} height={h} loading="lazy" decoding="async" />;
}

/** True until Home first draws. React Router can't say: a plain `#hire` link leaves no key in history. */
let firstLoad = true;

export function Home(): JSX.Element {
  const { hash } = useLocation();
  const how = useNavigationType();
  useEffect(prefetchHireFlow, []);
  useSeo({ ...MARKETING_PAGES["/"], path: "/", jsonLd: ORG_JSON_LD });

  // A link straight to a section: the browser looked for it before it was
  // drawn. Coming back (a POP after the first load) keeps its place.
  useEffect(() => {
    const first = firstLoad;
    firstLoad = false;
    if (hash && (first || how !== "POP")) document.getElementById(hash.slice(1))?.scrollIntoView();
    // Only on arrival; after that the browser follows the links itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="cral-front">
      <section className="cral-f-hero">
        <div className="cral-f-in cral-f-hero__grid">
          <div>
            <h1 className="cr-display cral-f-hero__h">
              Everything a vehicle <em>needs.</em>
            </h1>
            <p className="cral-f-lead">
              Hire a car, a truck, a machine or a driver. Buy a car, or sell yours. Every owner is checked, and every price is agreed before you pay.
            </p>
            <AskSentence />
            <nav className="cral-f-quick" aria-label="On this page">
              {QUICK.map((x) => (
                <a key={x.href} href={x.href}>
                  <IconTile name={x.icon} />
                  {x.label}
                </a>
              ))}
            </nav>
          </div>
          <div className="cral-f-art" aria-hidden="true">
            <figure className="cral-f-art__a">
              <Photo src={collageCar} w={800} h={489} />
            </figure>
            <figure className="cral-f-art__b">
              <Photo src={collageTruck} w={560} h={358} />
            </figure>
            <figure className="cral-f-art__c">
              <Photo src={collageMachine} w={640} h={409} />
            </figure>
          </div>
        </div>
      </section>

      <section className="cral-f-story" id="buy-sell">
        <div className="cral-f-in cral-f-story__grid">
          <div>
            <p className="cral-f-kicker">Buy and sell</p>
            <h2 className="cr-display cral-f-story__h">Your next car, or a buyer for this one.</h2>
            <p className="cral-f-lead">Every car for sale on CRAL is checked before it goes live. See it in person before you decide.</p>
            <div className="cral-f-two">
              <div className="cral-f-box">
                <h3>
                  <IconTile name="tag" />
                  Buying
                </h3>
                <p>Browse by make and budget, then book a viewing with the seller.</p>
                <Link to="/buy" className="cral-f-link">
                  Browse cars for sale <Arrow />
                </Link>
              </div>
              <div className="cral-f-box">
                <h3>
                  <IconTile name="key" />
                  Selling
                </h3>
                <p>List your car with photos and a price. We check it, then buyers can book a viewing.</p>
                <a href={sellYourCarHref()} className="cral-f-link">
                  Sell your car <Arrow />
                </a>
              </div>
            </div>
          </div>
          <div className="cral-f-photo">
            <Photo src={buySellPhoto} w={960} h={520} />
          </div>
        </div>
      </section>

      <section className="cral-f-story cral-f-story--flip" id="hire">
        <div className="cral-f-in cral-f-story__grid">
          <div>
            <p className="cral-f-kicker">Hire</p>
            <h2 className="cr-display cral-f-story__h">The right vehicle for the job.</h2>
            <p className="cral-f-lead">
              From a car for the weekend to an excavator for the site. Pick your dates, see the price, and book from owners CRAL has checked.
            </p>
            <div className="cral-f-types">
              {HIRE_KINDS.map((k) => (
                <Link key={k.title} to={k.href} className="cral-f-type">
                  <IconTile name={k.icon} large />
                  <b>{k.title}</b>
                  <small>{k.line}</small>
                  <Icon name="chevron-right" size={20} />
                </Link>
              ))}
            </div>
          </div>
          <div className="cral-f-photo">
            <Photo src={hirePhoto} w={720} h={460} />
          </div>
        </div>
      </section>

      <section className="cral-f-story" id="drivers">
        <div className="cral-f-in cral-f-story__grid">
          <div>
            <p className="cral-f-kicker">Drivers</p>
            <h2 className="cr-display cral-f-story__h">Someone you can trust behind the wheel.</h2>
            <p className="cral-f-lead">
              Hire a driver for your own car, by the day or for a trip. Every driver's licence and papers are checked by CRAL before they can be booked.
            </p>
            <div className="cral-f-btns">
              <Link to="/drivers" className="cral-f-btn cral-f-btn--blue">
                Find a driver <Arrow />
              </Link>
            </div>
            <p className="cral-f-aside">
              Drive for a living? <a href="#business">Get booked on CRAL</a>
            </p>
          </div>
          <div className="cral-f-photo">
            <Photo src={driversPhoto} w={626} h={417} />
          </div>
        </div>
      </section>

      <NewOnCral />

      <section className="cral-f-why">
        <div className="cral-f-in">
          <p className="cral-f-kicker">Why CRAL</p>
          <h2 className="cr-display cral-f-why__h">One place you can count on.</h2>
          <div className="cral-f-why__grid">
            {WHY.map((x) => (
              <div key={x.title} className="cral-f-why__item">
                <IconTile name={x.icon} large />
                <h3>{x.title}</h3>
                <p>{x.line}</p>
              </div>
            ))}
          </div>

          <h3 className="cr-title cral-f-road__h">How a booking goes</h3>
          <div className="cral-f-roadbox">
            <span className="cral-f-road__car" aria-hidden="true">
              <Icon name="car" size={18} />
            </span>
            <ol className="cral-f-road">
              {STEPS.map((x) => (
                <li key={x.title}>
                  <h4>{x.title}</h4>
                  <p>{x.line}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <ForBusiness />
      <NearYou />

      <section className="cral-f-sec">
        <div className="cral-f-in cral-f-faqwrap">
          <div>
            <p className="cral-f-kicker">Questions</p>
            <h2 className="cr-title cral-f-sec__h">Good to know</h2>
            <Link to="/help" className="cral-f-link">
              All questions <Arrow />
            </Link>
          </div>
          <div className="cral-f-faq">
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
        <div className="cral-f-in">
          <AlsoOnCral />
          <ComingSoonRow />
        </div>
      </section>

      <section className="cral-f-final">
        <div className="cral-f-in cral-f-final__grid">
          <div>
            <h2 className="cr-display cral-f-final__h">Ready when you are.</h2>
            <p>Find what you need, or start earning.</p>
          </div>
          <div className="cral-f-btns">
            <Link to="/hire" className="cral-f-btn cral-f-btn--white">
              Find a vehicle <Arrow />
            </Link>
            <a href="#business" className="cral-f-btn cral-f-btn--ghost">
              Earn with CRAL
            </a>
          </div>
        </div>
      </section>

      <section className="cral-f-in cral-f-help">
        <p>Questions? Talk to us.</p>
        <p>
          <a href="tel:+254735656066">+254 735 656066</a> · <a href="mailto:hello@cral.co.ke">hello@cral.co.ke</a> · <Link to="/help">Help</Link>
        </p>
      </section>
    </main>
  );
}

/**
 * The merchant door. Garages and parts shops can only join once the launch
 * switch opens them, so until then their card says so and goes nowhere.
 */
function ForBusiness(): JSX.Element {
  const { services } = useLaunch();
  const landing = merchantLandingUrl();
  const doors: Array<{ icon: IconName; title: string; line: string; href: string | null }> = [
    { icon: "car", title: "Rent out your vehicles", line: "Cars, trucks and machinery, one or a fleet.", href: landing },
    { icon: "driver", title: "Drive for hire", line: "Get booked by the day or the trip.", href: `${landing}/join/drivers` },
    { icon: "tag", title: "Sell cars", line: "One car or a whole yard.", href: sellYourCarHref() },
    services.garage && services.parts
      ? { icon: "wrench", title: "Garages and parts shops", line: "Get jobs and orders through CRAL.", href: landing }
      : services.garage
        ? { icon: "wrench", title: "Garages", line: "Get jobs through CRAL.", href: `${landing}/join/garages` }
        : services.parts
          ? { icon: "box", title: "Parts shops", line: "Get orders through CRAL.", href: `${landing}/join/parts` }
          : { icon: "wrench", title: "Garages and parts shops", line: "Opening soon.", href: null },
  ];

  return (
    <section className="cral-f-biz" id="business">
      <div className="cral-f-in cral-f-biz__grid">
        <div>
          <p className="cral-f-kicker cral-f-kicker--light">For business</p>
          <h2 className="cr-display cral-f-biz__h">Earn with CRAL.</h2>
          <p className="cral-f-lead cral-f-lead--light">
            Put your cars, trucks, machines or driving to work. You set your price, CRAL brings the customers and handles the payment.
          </p>
          <ul className="cral-f-perks">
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
          <div className="cral-f-btns">
            <a href={landing} className="cral-f-btn cral-f-btn--white">
              Start earning <Arrow />
            </a>
            <a href={`${landing}/sign-in`} className="cral-f-btn cral-f-btn--ghost">
              Sign in to your business
            </a>
          </div>
        </div>
        <div className="cral-f-bcards">
          {doors.map((d) => {
            const body = (
              <>
                <span className="cral-f-bcard__ic">
                  <Icon name={d.icon} size={22} />
                </span>
                <b>{d.title}</b>
                <small>{d.line}</small>
                {d.href ? <Icon name="chevron-right" size={20} /> : <em>Soon</em>}
              </>
            );
            return d.href ? (
              <a key={d.title} href={d.href} className="cral-f-bcard">
                {body}
              </a>
            ) : (
              <div key={d.title} className="cral-f-bcard cral-f-bcard--soon">
                {body}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

/** The busiest counties with a vehicle live now. None, or no answer: no section. */
function NearYou(): JSX.Element | null {
  const { data } = useQuery({ queryKey: ["catalog", "counties"], queryFn: getCounties, staleTime: 60_000 });
  const counties = (data?.counties ?? []).slice(0, 6);
  if (counties.length === 0) return null;
  return (
    <section className="cral-f-sec" aria-labelledby="cral-near-h">
      <div className="cral-f-in">
        <h2 id="cral-near-h" className="cr-title cral-f-sec__h">
          Find a vehicle near you
        </h2>
        <div className="cral-f-places">
          {counties.map((c) => (
            <Link key={c.county} to={`/hire?county=${encodeURIComponent(c.county)}`} className="cral-f-place">
              <Icon name="pin" size={16} />
              {c.county}
            </Link>
          ))}
          <Link to="/hire" className="cral-f-place">
            All counties
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Towing, garage and parts once launched: Home's phone view has no menu row to carry them. */
function AlsoOnCral(): JSX.Element | null {
  const { live } = useServices();
  const items = launchedItems(live);
  if (items.length === 0) return null;
  return (
    <section className="cral-soon" aria-labelledby="cral-also-h">
      <h2 id="cral-also-h" className="cr-overline">
        Also on CRAL
      </h2>
      <div className="cral-soon__row">
        {items.map((x) => (
          <Link key={x.id} to={x.href} className="cral-soon__item">
            <Icon name={x.icon} size={18} />
            {x.label}
          </Link>
        ))}
      </div>
    </section>
  );
}
