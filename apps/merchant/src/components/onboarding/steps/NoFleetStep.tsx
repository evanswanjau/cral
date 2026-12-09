import { Button } from "@cral/ui/v2";
import "../onboarding.css";

/**
 * The shared body of the three short step-3 screens on v2 (Phase 7
 * M10b): Drivers, Premises and Cars for sale, where nothing is added
 * until after submitting. Props only. Not from a canvas or preview
 * screen: v2 tokens.
 */
export function NoFleetStep({
  title,
  lede,
  needsTitle,
  needs,
  note,
  other,
  onBack,
  onContinue,
}: {
  title: string;
  lede: string;
  needsTitle: string;
  needs: string[];
  note: string;
  /** "Have a vehicle to list as well?" and the like. */
  other: string;
  onBack: () => void;
  onContinue: () => void;
}): JSX.Element {
  return (
    <div className="m-ob__step">
      <p className="m-ob__eyebrow">Step 3 of 5</p>
      <h1 className="m-ob__h1">{title}</h1>
      <p className="m-ob__lede">{lede}</p>

      <section className="m-ob__card" aria-labelledby="m-ob-needs">
        <h2 className="m-ob__card-title" id="m-ob-needs">
          {needsTitle}
        </h2>
        <ul className="m-ob__docs">
          {needs.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
        <p className="m-ob__note">{note}</p>
      </section>

      <p className="m-ob__hint">{other} Go back to step 1 and pick it.</p>

      <div className="m-ob__actions">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" trailingIcon="arrow-right" onClick={onContinue}>
          Continue to documents
        </Button>
      </div>
    </div>
  );
}
