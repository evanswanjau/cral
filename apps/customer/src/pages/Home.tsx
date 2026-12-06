import { useEffect } from "react";
import { useSeo } from "../lib/use-seo.js";
import { prefetchHireFlow } from "../lib/prefetch-pages.js";
import { useServices } from "../lib/launch.js";
import { ServiceDoors } from "../components/subsite/ServiceDoors.js";
import { TrustStrip } from "../components/subsite/TrustStrip.js";
import { Section } from "../components/subsite/Section.js";
import { HireSearchBox } from "../components/hire/HireSearchBox.js";
import { BuyHomeSection } from "../components/buy/BuyHomeSection.js";
import { useAccessToken } from "../lib/auth.js";
import { merchantLandingUrl } from "../lib/merchant-app.js";

/**
 * The front door. Since PR H4 (docs/plans/hire-search-first.md, owner's
 * call 2026-11-26: "I don't want to read content, I immediately want to
 * hire") it opens with the hire search - Type, County, dates, Search -
 * and submitting lands on `/hire` results with those filled in. Below it,
 * only the trust strip and the other live services as doors. "How CRAL
 * works", "Coming to CRAL" and the earn band were cut.
 *
 * "Buy and sell cars" sits above the hire search (CS3b, owner's call in
 * docs/plans/buy-and-sell-cars.md), on the same ink so the transparent
 * masthead reads over it; the hero's top padding moved to it. It is not
 * also a door below.
 *
 * Fewer words (client feedback, 2026-12-06): one short line per section,
 * trust points as titles with a one-line body, and a "Register as a
 * merchant" link for signed-out visitors (from the closed PR #66).
 *
 * Not from a canvas; built from tokens.ts. The doors and the trust points
 * follow the Website canvas's `doors` and `trustCols` (see ServiceDoors.tsx
 * and TrustStrip.tsx).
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

export function Home(): JSX.Element {
  // Every live service but Hire (its search opens the page) and Buy and
  // sell; garage, parts and towing only while the launch switch has them on.
  const otherServices = useServices().live.filter((s) => !s.menu && s.key !== "selling");
  const signedIn = useAccessToken() !== null;
  useEffect(prefetchHireFlow, []);
  useSeo({
    title: null,
    description:
      "Buy and sell cars, and hire a car, a truck or machinery in Kenya from owners CRAL has checked. Also hire a driver, get a car fixed, buy a part or call a tow.",
    path: "/",
    jsonLd: ORG_JSON_LD,
  });

  return (
    <div>
      <section
        className="cral-front-hero"
        style={{
          position: "relative",
          background: "#0B0F1A",
          // Top padding is `.cral-front-hero` in index.css: it clears the
          // fixed masthead, whose height changes at 960px.
          paddingLeft: "clamp(16px,4vw,40px)",
          paddingRight: "clamp(16px,4vw,40px)",
          paddingBottom: "clamp(32px,5vw,64px)",
        }}
      >
        <BuyHomeSection />
        <div style={{ maxWidth: 1040, margin: "clamp(28px,4vw,44px) auto 0", minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 16 }}>
            <span
              aria-hidden="true"
              style={{
                display: "block",
                width: 24,
                height: 6,
                background: "#D81E32",
                transform: "skewX(-14deg)",
                flex: "none",
              }}
            />
            <span
              style={{
                font: "500 10px/1.3 'IBM Plex Mono',monospace",
                letterSpacing: ".13em",
                color: "#A7B0BE",
              }}
            >
              CARS · TRUCKS · MACHINERY
            </span>
          </div>
          <h1
            style={{
              margin: "0 0 10px",
              font: "700 clamp(30px,4.6vw,52px)/1.04 Archivo,sans-serif",
              fontVariationSettings: "'wdth' 112",
              letterSpacing: "-.032em",
              color: "#FFFFFF",
              textWrap: "balance",
            }}
          >
            What do you want to hire?
          </h1>
          <p
            style={{
              margin: "0 0 clamp(20px,3vw,28px)",
              font: "400 clamp(15px,1.7vw,17px)/1.55 'Instrument Sans',sans-serif",
              color: "#C7CEDA",
              maxWidth: 560,
              textWrap: "pretty",
            }}
          >
            Free to ask. Pay by M-Pesa once the owner says yes.
          </p>
          <HireSearchBox />
          {!signedIn && (
            <a
              href={merchantLandingUrl()}
              style={{
                display: "inline-block",
                marginTop: 16,
                font: "500 14px/1.4 'Instrument Sans',sans-serif",
                color: "#FFFFFF",
                textDecoration: "underline",
                textUnderlineOffset: 3,
              }}
            >
              Own a car or drive for hire? Register as a merchant, free
            </a>
          )}
        </div>
      </section>

      <TrustStrip />
      {otherServices.length > 0 && (
        <Section overline="ALSO ON CRAL" heading="More for your vehicle.">
          <ServiceDoors services={otherServices} tone="light" heading={null} columns />
        </Section>
      )}
    </div>
  );
}
