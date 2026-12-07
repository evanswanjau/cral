import { Icon } from "@cral/ui/v2";
import { color } from "@cral/ui";
import { sellYourCarHref } from "../../lib/merchant-app.js";
import { Section, bodyText } from "../subsite/Section.js";
import { FaqList, type Faq } from "../subsite/FaqList.js";

/**
 * Shared pieces of the buy pages (Phase 6 CS3b): the "Sell your car"
 * button, the "Before you buy" advice and the short text kept below the
 * results for search engines.
 *
 * Copy rules (docs/plans/buy-and-sell-cars.md): never "verified" or
 * "inspected" (Ops compares the listing with the logbook by eye, and the
 * page says exactly that); nothing that suggests paying to hold a car.
 * Not from a canvas; built from tokens.ts.
 */

export { sellYourCarHref };

/** "Sell your car": into the merchant portal's selling sign-up; there is no selling flow in this app. */
export function SellYourCarLink(): JSX.Element {
  return (
    <a className="cr-btn cr-btn--secondary cr-btn--md" href={sellYourCarHref()}>
      <span className="cr-btn__face">
        <Icon name="tag" size={18} />
        <span className="cr-btn__label">Sell your car</span>
      </span>
    </a>
  );
}

/** The sentence the car page may say about the Ops review, verbatim from the plan. */
export const CHECKED_LINE = "CRAL checked this listing against the logbook before it went live.";

export const BEFORE_YOU_BUY: Array<{ title: string; body: string }> = [
  {
    title: "Do an NTSA search",
    body: "Search the plate on the NTSA portal (eCitizen) and check the owner and any caveat match what the seller tells you.",
  },
  {
    title: "Bring a mechanic",
    body: "Have someone you trust look the car over and drive it before you agree a price.",
  },
  {
    title: "Never pay to hold a car",
    body: "Don't send a deposit or a booking fee to reserve it, to the seller or to anyone else. CRAL never asks for one.",
  },
  {
    title: "Transfer on the NTSA portal",
    body: "Pay the seller directly once you're sure, and do the transfer of ownership together on the NTSA portal.",
  },
];

const FAQS: Faq[] = [
  {
    q: "What does CRAL check before a car is listed?",
    a: "A person at CRAL compares the listing with the car's logbook: that the logbook is in the seller's name, that the make, model and plate match, and that any bank on the logbook is shown on the listing. It is not an inspection of the car, so bring a mechanic.",
  },
  {
    q: "Do I pay CRAL anything to buy a car?",
    a: "No. The price is agreed between you and the seller, and you pay the seller directly. CRAL never holds the money for a car and never asks you for a deposit.",
  },
  {
    q: "Who sells on CRAL?",
    a: "Private owners and dealers who have an account CRAL has approved. Each listing says which.",
  },
];

export function BuyAbout(): JSX.Element {
  return (
    <div style={{ borderTop: `1px solid ${color.neutral[200]}`, background: color.neutral[50] }}>
      <Section overline="ABOUT BUYING ON CRAL" heading="Buy a used car in Kenya" style={{ paddingBottom: 0 }}>
        <p style={{ ...bodyText, maxWidth: 720 }}>
          Cars from private owners and dealers, each checked against its logbook by CRAL before it went live. Filter
          by make, price, year, county, gearbox and body, see everything the seller declared, then see the car with a
          mechanic and pay the seller directly. Selling? <a href={sellYourCarHref()}>List your car</a> from a CRAL account.
        </p>
      </Section>
      <FaqList heading="Questions" items={FAQS} />
    </div>
  );
}
