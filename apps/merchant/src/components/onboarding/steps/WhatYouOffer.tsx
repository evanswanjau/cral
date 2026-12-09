import { useState } from "react";
import { Button, Icon } from "@cral/ui/v2";
import { whatsappLink } from "../../../lib/support.js";
import { COMING_SUPPLIERS } from "../../../lib/supplier-types.js";
import { isNoFleetOffer, isPremisesOffer, type Offer } from "../../../lib/onboarding-offer.js";
import { offerCards } from "../../../lib/onboarding-view.js";
import "../onboarding.css";

/**
 * Onboarding step 1, "What will you offer on CRAL?", on v2 (Phase 7
 * M10b). Multi-select cards (toggle buttons, `aria-pressed`); an offer
 * with a vehicle already added stays ticked, and one the launch switch
 * has closed is hidden unless ticked (R2, `offerCards`). The aside says
 * how garage jobs and car sales work, and what to have ready.
 *
 * Dropped as unbacked (recorded in merchant-portal.md): the monthly
 * earnings example (an owner item), "nothing is charged while you're not
 * working", "It's free", "About 10 minutes", "Free to list" and "CRAL
 * takes no cut of the sale" (there is a sale fee). Not from a canvas or
 * preview screen: v2 tokens.
 */

/**
 * Not open to join yet (garages left this list in GS4, parts dealers in PT2).
 * Car sellers are pickable here from CS1 ("Cars for sale"); the public
 * landing keeps them as coming until their join page exists.
 */
const STILL_COMING: readonly string[] = COMING_SUPPLIERS.filter((c) => c !== "Car sellers");

const ASK_URL = whatsappLink("Hi CRAL, a question about joining");

export function WhatYouOffer({
  offers,
  locked,
  closed,
  resuming,
  onChange,
  onContinue,
}: {
  offers: Offer[];
  /** Offers with a vehicle already added; they stay ticked. */
  locked: Set<Offer>;
  /** Switched off by the launch switch (R2): hidden unless already ticked, so it can be unticked. */
  closed: ReadonlySet<Offer>;
  resuming: boolean;
  onChange: (offers: Offer[]) => void;
  onContinue: () => void;
}): JSX.Element {
  const [showError, setShowError] = useState(false);

  function toggle(o: Offer) {
    if (locked.has(o)) return;
    setShowError(false);
    onChange(offers.includes(o) ? offers.filter((x) => x !== o) : [...offers, o]);
  }

  function handleContinue() {
    if (offers.length === 0) {
      setShowError(true);
      return;
    }
    onContinue();
  }

  return (
    <div className="m-ob__two">
      <div>
        <p className="m-ob__eyebrow">Step 1 of 5 - What you offer</p>
        <h1 className="m-ob__h1">What will you offer on CRAL?</h1>
        <p className="m-ob__lede" id="m-ob-offer-lede">
          Pick all that apply. You can add more later.
        </p>

        <div
          className="m-ob__offers"
          role="group"
          aria-label="What you offer"
          aria-describedby={showError ? "m-ob-offer-lede m-ob-offer-error" : "m-ob-offer-lede"}
        >
          {offerCards(offers, closed, locked).map((c) => (
            <button
              key={c.offer}
              type="button"
              aria-pressed={c.on}
              aria-disabled={c.locked || undefined}
              className={["m-ob-offer", c.on && "is-on", c.locked && "is-locked"].filter(Boolean).join(" ")}
              onClick={() => toggle(c.offer)}
            >
              <span className="m-ob-offer__box" aria-hidden="true">
                {c.on && <Icon name="check" size={14} />}
              </span>
              <span className="m-ob-offer__icon" aria-hidden="true">
                <Icon name={c.icon} size={22} />
              </span>
              <span className="m-ob-offer__text">
                <span className="m-ob-offer__title">{c.title}</span>
                <span className="m-ob-offer__body">{c.body}</span>
                {c.locked && <span className="m-ob-offer__lock">Added in step 3</span>}
              </span>
            </button>
          ))}
        </div>

        {STILL_COMING.length > 0 && (
          <div className="m-ob__group" style={{ marginTop: 20 }}>
            <p className="m-ob__group-label">Coming to CRAL</p>
            <p className="m-ob__hint" style={{ margin: 0 }}>
              Not open to join yet. Each one appears here when it opens.
            </p>
            <ul className="m-ob__docs m-ob__docs--quiet">
              {STILL_COMING.map((c) => (
                <li key={c}>{c}</li>
              ))}
            </ul>
          </div>
        )}

        {showError && (
          <p className="m-ob__error" id="m-ob-offer-error" role="alert">
            Pick at least one to continue.
          </p>
        )}

        <div className="m-ob__actions m-ob__actions--start">
          <Button size="lg" trailingIcon="arrow-right" onClick={handleContinue}>
            {resuming ? "Continue where you left off" : "Continue"}
          </Button>
          <a href={ASK_URL} target="_blank" rel="noopener noreferrer" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <Icon name="whatsapp" size={18} />
              <span className="cr-btn__label">Ask us first</span>
            </span>
          </a>
        </div>

        <ul className="m-ob__pills" aria-label="Joining">
          <li>Free to join</li>
          <li>No monthly fee</li>
          <li>You set the rate</li>
        </ul>
      </div>

      <div className="m-ob__aside">
        {offers.some(isPremisesOffer) && <GarageExample />}
        {offers.includes("selling") && <SellingExample />}
        <HaveReady offers={offers} />
      </div>
    </div>
  );
}

/** Garage services or parts: jobs are quoted one by one, so there is no figure to show. How it works instead. */
function GarageExample(): JSX.Element {
  return (
    <section className="m-ob__card" aria-labelledby="m-ob-garage-how">
      <h2 className="m-ob__card-title" id="m-ob-garage-how">
        How garage jobs and parts orders work
      </h2>
      <p className="m-ob__card-body">
        Customers describe what their car needs, or the part they want for it, and you send an itemised price. They pay
        CRAL when they accept, so the money is there before you start or hand over the part. You&rsquo;re paid after
        they confirm the job is done or that it&rsquo;s the right part, after CRAL&rsquo;s service fee. Someone from
        CRAL visits your premises first.
      </p>
    </section>
  );
}

/** Selling cars: classifieds, so there is no earnings figure. How it works instead (Phase 6 CS1). */
function SellingExample(): JSX.Element {
  return (
    <section className="m-ob__card" aria-labelledby="m-ob-selling-how">
      <h2 className="m-ob__card-title" id="m-ob-selling-how">
        How selling a car works
      </h2>
      <p className="m-ob__card-body">
        You list the car with photos and the logbook. CRAL checks the listing against the logbook before it goes up.
        Buyers contact you through CRAL, and you and the buyer agree the price and pay each other directly.
      </p>
    </section>
  );
}

function HaveReady({ offers }: { offers: Offer[] }): JSX.Element {
  const vehicleOffers = offers.filter((o) => o !== "drivers" && !isNoFleetOffer(o));
  const vehicleLabel =
    vehicleOffers.length === 1 && vehicleOffers[0] === "trucks"
      ? "For each truck"
      : vehicleOffers.length === 1 && vehicleOffers[0] === "machinery"
        ? "For each machine"
        : "For each vehicle";
  return (
    <section className="m-ob__card" aria-labelledby="m-ob-ready">
      <h2 className="m-ob__card-title" id="m-ob-ready">
        Have these ready
      </h2>
      <Group label="From you, once" docs={["National ID", "KRA PIN certificate"]} />
      {offers.some(isPremisesOffer) && (
        <Group
          label={`${offers.includes("garage") ? "For each garage" : "For each parts shop"}, after you submit`}
          docs={["Address", "Opening hours", "2 or more photos"]}
        />
      )}
      {(vehicleOffers.length > 0 || offers.length === 0) && (
        <Group label={vehicleLabel} docs={["Logbook", "Comprehensive insurance", "Tracker certificate"]} />
      )}
      {offers.includes("selling") && (
        <Group label="For each car for sale, after you submit" docs={["Logbook", "4 or more photos"]} />
      )}
      {offers.includes("drivers") && (
        <Group label="For each driver, after you submit" docs={["Driving licence", "National ID", "KRA PIN"]} />
      )}
      <p className="m-ob__note">We review every document before you go live.</p>
    </section>
  );
}

function Group({ label, docs }: { label: string; docs: string[] }): JSX.Element {
  return (
    <div className="m-ob__group">
      <p className="m-ob__group-label">{label}</p>
      <ul className="m-ob__docs">
        {docs.map((d) => (
          <li key={d}>{d}</li>
        ))}
      </ul>
    </div>
  );
}
