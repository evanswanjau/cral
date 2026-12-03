import { Link } from "react-router-dom";
import { HowItWorksSteps, type Step } from "../../components/subsite/HowItWorksSteps.js";
import { PriceExplainer, type PriceRow } from "../../components/subsite/PriceExplainer.js";
import { FaqList, type Faq } from "../../components/subsite/FaqList.js";
import { EarnBand } from "../../components/subsite/EarnBand.js";

/**
 * The parts sub-site's explainer, under the store's results on `/parts`
 * (Phase 5 PT6; PT2 wrote it as the whole landing). Since PT6 the store is
 * the main way to buy a part; this explains the other way in, still built:
 * ask up to 5 dealers in the county to quote against your chassis number
 * (`/my-parts`, signed in). Then the FAQ and the merchant band.
 *
 * Copy holds to how the quote flow works today (docs/decisions/parts.md,
 * "The quote fallback"). Not from a canvas; built from tokens.ts and
 * docs/plans/ui-services-proposal.md section 4.3.
 */

const STEPS: Step[] = [
  {
    title: "Name the part and the car",
    body: "Pick the car from My cars, say which part you need and where it should go. The car needs its chassis number from the logbook. Asking is free.",
  },
  {
    title: "Dealers quote against your chassis",
    body: "Up to 5 parts dealers in your county that CRAL has checked get your request. Each one says the condition, the price and how it reaches you.",
  },
  {
    title: "Accept one and pay CRAL",
    body: "Pick the quote that suits you and pay by M-Pesa. CRAL holds the money; the dealer gets the part ready once it has landed.",
  },
  {
    title: "Check it's the right part",
    body: "When it is delivered or fitted, tell CRAL it's the right part. Only then is the dealer paid. Wrong part? Say so and the money stays put.",
  },
];

const PRICES: PriceRow[] = [
  {
    label: "Quoted against your car",
    body: "Dealers see your car's chassis number, not just the make and year, so the price is for the part that fits your exact car.",
  },
  {
    label: "Genuine, OEM or used",
    body: "Genuine is the carmaker's own part. OEM is made to the same specification by another maker. Used is a second-hand part. Every quote says which one you are getting.",
  },
  {
    label: "Delivery on the quote",
    body: "A dealer that delivers adds the delivery as its own priced line. A dealer that fits the part at its premises says so instead. Either way, the total is the total.",
  },
  {
    label: "Paid upfront, held by CRAL",
    body: "You pay the quote you accepted, and not a shilling more. CRAL keeps the money until you confirm it is the right part.",
  },
];

const FAQS: Faq[] = [
  {
    q: "Why do dealers need my chassis number?",
    a: "The same model can carry different parts from one year, engine or market to the next. The chassis number tells a dealer exactly which car it is, so they quote for the part that fits instead of guessing.",
  },
  {
    q: "Which dealers see my request?",
    a: "Up to 5 parts dealers in the county you pick. Before a dealer can quote, CRAL has approved the business and someone from CRAL has visited its premises.",
  },
  {
    q: "Who sees my chassis number and address?",
    a: "Only the dealers asked to quote on that request. Neither is ever shown publicly.",
  },
  {
    q: "What do genuine, OEM and used mean?",
    a: "Genuine is made by or for the carmaker and carries its branding. OEM is made to the carmaker's specification by another company, usually for less. Used is a second-hand part taken from another car. The quote tells you which, before you pay.",
  },
  {
    q: "How does the part reach me?",
    a: "Each quote says either delivered, with the delivery priced as its own line, or fitted at the dealer's premises. CRAL does not send riders: the dealer delivers or fits it.",
  },
  {
    q: "When do I pay, and when is the dealer paid?",
    a: "You pay CRAL by M-Pesa when you accept a quote. CRAL holds the money and pays the dealer only after you confirm it is the right part.",
  },
  {
    q: "What if it's the wrong part?",
    a: "Report it on the order before you confirm. The money stays with CRAL, and CRAL support looks into it and either pays the dealer or refunds you in full.",
  },
  {
    q: "What if I don't confirm?",
    a: "Once the dealer marks the part delivered or fitted, you have 72 hours to confirm it or report a wrong part. If you say nothing, the order confirms itself and the dealer is paid.",
  },
  {
    q: "Can I browse parts and prices?",
    a: "Yes: search the parts above by name or part number and see which cars each one fits. For a part nobody lists, ask dealers to quote for your car instead.",
  },
];

export function PartsAbout(): JSX.Element {
  return (
    <div>
      <HowItWorksSteps heading="Can't find it listed? Dealers quote for your exact car." steps={STEPS} />
      <div style={{ display: "flex", justifyContent: "center", margin: "-8px 0 24px" }}>
        <Link
          to="/my-parts"
          style={{
            display: "inline-flex",
            alignItems: "center",
            height: 48,
            padding: "0 22px",
            borderRadius: 8,
            background: "#0F23A8",
            color: "#FFFFFF",
            font: "600 15px/1 'Instrument Sans',sans-serif",
            textDecoration: "none",
          }}
        >
          Ask dealers for a price
        </Link>
      </div>
      <PriceExplainer heading="You know what you're buying before you pay." rows={PRICES} />
      <FaqList heading="Spare parts with CRAL" items={FAQS} />
      <EarnBand
        heading="Sell spare parts?"
        body="List your stock with the cars each part fits, answer drivers' requests in your county, and be paid to M-Pesa or your bank once the driver confirms the part."
        cta="Join as a parts dealer"
        joinPath="/join/parts"
      />
    </div>
  );
}
