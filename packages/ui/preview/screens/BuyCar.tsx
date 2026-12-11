import { useEffect, useRef, useState } from "react";
import { Button } from "../../src/v2/Button.js";
import { Chip, ChipRow } from "../../src/v2/Chip.js";
import { DateField, Field } from "../../src/v2/Field.js";
import { Icon } from "../../src/v2/icons.js";
import { formatKes } from "../../src/v2/money.js";
import { PhotoStrip } from "../../src/v2/PhotoStrip.js";
import { Plate } from "../../src/v2/Plate.js";
import { Stepper } from "../../src/v2/Stepper.js";
import { SiteHeader } from "../bits.js";
import { SampleTag } from "../frame.js";
import { saleCar } from "../sample-data.js";

const STEPS = ["Look it over", "Ask", "Book a viewing"];
const QUESTIONS = ["Is the price open to offers?", "Any accidents?", "Is the logbook ready?", "Can I bring a mechanic?"];
const SLOTS = ["Morning", "Midday", "Afternoon"];

/** Carvana-style buying, ending at "Book a viewing" - never a checkout. */
export function BuyCar(): JSX.Element {
  const [step, setStep] = useState(0);
  const [asked, setAsked] = useState<string[]>([]);
  const [slot, setSlot] = useState("Morning");
  const [booked, setBooked] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const first = useRef(true);
  // The step's panel remounts, so move focus to its heading (not the page top).
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    heading.current?.focus();
  }, [step, booked]);

  return (
    <div className="pv-buy">
      <SiteHeader back="#/home" />
      <SampleTag />
      <div className="pv-buy__car">
        <PhotoStrip photos={saleCar.photos} label={`${saleCar.title} photos`} priority ratio="16 / 10" />
        <div className="pv-buy__sum">
          <Plate value={saleCar.ref} kind="Sale" />
          <h1 className="cr-title pv-detail__h">{saleCar.title}</h1>
          <p className="cr-money pv-buy__price">{formatKes(saleCar.priceCents)}</p>
          <p className="cr-muted">
            <Icon name="pin" size={16} /> {saleCar.place}
          </p>
          <a className="cr-btn cr-btn--secondary cr-btn--md pv-share" href={`https://wa.me/?text=${encodeURIComponent(`${saleCar.title} on CRAL - https://cral.co.ke/buy/sample`)}`} target="_blank" rel="noreferrer">
            <span className="cr-btn__face">
              <Icon name="whatsapp" size={18} /> Share on WhatsApp
            </span>
          </a>
        </div>
      </div>

      {booked ? (
        <section className="pv-buy__done" aria-live="polite">
          <span className="pv-buy__tick" aria-hidden="true">
            <Icon name="check" size={28} />
          </span>
          <h2 ref={heading} tabIndex={-1} className="cr-title">Viewing requested</h2>
          <p className="cr-muted">{saleCar.seller} will confirm the time.</p>
          <Button variant="secondary" icon="whatsapp">Share with a friend</Button>
        </section>
      ) : (
        <section className="pv-buy__flow">
          <Stepper label="Buying steps" steps={STEPS} current={step} onStep={setStep} />
          <div className="pv-buy__panel" key={step}>
            {step === 0 && (
              <>
                <h2 ref={heading} tabIndex={-1} className="pv-buy__h">The facts</h2>
                <ul className="pv-facts">
                  {saleCar.facts.map((f) => (
                    <li key={f}>
                      <span className="pv-dot" aria-hidden="true" />
                      {f}
                    </li>
                  ))}
                  <li>
                    <Icon name="shield" size={18} />
                    Listing reviewed by CRAL
                  </li>
                </ul>
                <Button size="lg" block trailingIcon="arrow-right" onClick={() => setStep(1)}>
                  Next: ask the seller
                </Button>
              </>
            )}
            {step === 1 && (
              <>
                <h2 ref={heading} tabIndex={-1} className="pv-buy__h">Ask before you go</h2>
                <ChipRow label="Common questions">
                  {QUESTIONS.map((q) => (
                    <Chip key={q} selected={asked.includes(q)} onClick={() => setAsked((a) => (a.includes(q) ? a.filter((x) => x !== q) : [...a, q]))}>
                      {q}
                    </Chip>
                  ))}
                </ChipRow>
                <Field label="Anything else (optional)" placeholder="Your question" />
                <Button size="lg" block trailingIcon="arrow-right" onClick={() => setStep(2)}>
                  Next: pick a time
                </Button>
              </>
            )}
            {step === 2 && (
              <form
                className="pv-stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  setBooked(true);
                }}
              >
                <h2 ref={heading} tabIndex={-1} className="pv-buy__h">When can you come?</h2>
                <DateField label="Day" defaultValue="2026-12-12" />
                <ChipRow label="Time of day">
                  {SLOTS.map((s) => (
                    <Chip key={s} icon="clock" selected={slot === s} onClick={() => setSlot(s)}>
                      {s}
                    </Chip>
                  ))}
                </ChipRow>
                <Field label="Your phone" type="tel" placeholder="0700 000 000" autoComplete="tel" />
                <Button size="lg" block type="submit" icon="calendar">
                  Book a viewing
                </Button>
              </form>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
