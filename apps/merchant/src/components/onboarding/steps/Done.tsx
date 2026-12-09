import { Link } from "react-router-dom";
import { Button, Icon, StatusBadge } from "@cral/ui/v2";
import { usePhotoPreview } from "../../../lib/use-photo-preview.js";
import type { DraftPhoto, OnboardingDraft } from "../../../lib/onboarding-draft.js";
import type { Offer } from "../../../lib/onboarding-offer.js";
import { doneNext, fleetCountWords, fleetLine, fleetNoun, fleetRate } from "../../../lib/onboarding-view.js";
import { formWords } from "../vehicle-form-words.js";
import "../onboarding.css";

/**
 * After the submit, on v2 (Phase 7 M10c2): what was sent and what happens
 * next, by what the merchant offers (`doneNext`: each line backed by a
 * real review and its notification). No call of its own: "Add another
 * vehicle" goes back to step 3 through the page. The drivers-only,
 * sells-only and premises-only merchants normally never see this (the
 * page lands them on `/drivers/new`, `/sales/new` or `/premises/new`, with
 * `?kind=parts` for spare parts alone), so their buttons are the same
 * landings.
 *
 * Copy: v1's "We pick this up within two working days", "Document review
 * - free", "add the verified badge once you're approved", its
 * vehicle-only next steps for every offering, and the decorative check
 * glyph are gone. Not from a canvas or preview screen: v2 tokens.
 */
export function Done({
  draft,
  offers,
  onAddAnother,
}: {
  draft: OnboardingDraft;
  offers: readonly Offer[];
  onAddAnother: () => void;
}): JSX.Element {
  const next = doneNext(draft, offers);
  const none = draft.vehicles.length === 0;
  return (
    <div className="m-ob__step">
      <h1 className="m-ob__h1">Submitted for review</h1>
      <p className="m-ob__lede">We have your details and papers. Here is what happens next.</p>

      {!none && (
        <section className="m-ob__card m-ob__card--stack" aria-labelledby="m-ob-done-fleet">
          <div className="m-ob__card-head">
            <h2 className="m-ob__card-title" id="m-ob-done-fleet">
              {fleetCountWords(draft.vehicles)}
            </h2>
            <StatusBadge tone="pending" label="Pending review" />
          </div>
          <ul className="m-ob-fleet">
            {draft.vehicles.map((v) => {
              const name = [v.make, v.model].filter(Boolean).join(" ") || `This ${formWords(v).noun}`;
              return (
                <li key={v.id} className="m-ob-fleet__row m-ob-done__row">
                  <Cover photo={v.photos[0]} />
                  <div className="m-ob-fleet__main">
                    <span className="m-ob-fleet__name">
                      {name}
                      {v.registration && <span className="m-ob-fleet__reg"> - {v.registration}</span>}
                    </span>
                    <span className="m-ob-fleet__line">{fleetLine(v, formWords(v))}</span>
                    <span className="m-ob-fleet__line">{fleetRate(v)}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="m-ob__card m-ob__card--stack" aria-labelledby="m-ob-done-next">
        <h2 className="m-ob__card-title" id="m-ob-done-next">
          What happens next
        </h2>
        <ol className="m-ob-done__next">
          {next.map((s) => (
            <li key={s.key}>
              <span className="m-ob-done__next-title">{s.title}</span>
              <span className="m-ob-done__next-body">{s.body}</span>
            </li>
          ))}
        </ol>
      </section>

      <div className="m-ob__actions m-ob__actions--start">
        {none && draft.garageOnly ? (
          <>
            {/* Spare parts without garage services adds a parts shop, as the submit's own landing. */}
            <LinkButton to={offers.includes("parts") && !offers.includes("garage") ? "/premises/new?kind=parts" : "/premises/new"} primary>
              Add your premises
            </LinkButton>
            <LinkButton to="/">Go to dashboard</LinkButton>
          </>
        ) : none && draft.sellsOnly ? (
          <>
            <LinkButton to="/sales/new" primary>
              List a car for sale
            </LinkButton>
            <LinkButton to="/">Go to dashboard</LinkButton>
          </>
        ) : none && draft.driversOnly ? (
          <>
            <LinkButton to="/drivers/new" primary>
              Add your drivers
            </LinkButton>
            <LinkButton to="/">Go to dashboard</LinkButton>
          </>
        ) : (
          <>
            <LinkButton to="/" primary>
              Go to dashboard
            </LinkButton>
            <Button variant="secondary" onClick={onAddAnother}>
              Add another {fleetNoun(draft.vehicles)}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** A link drawn as a v2 button (a real link: it can open in a new tab). */
function LinkButton({ to, primary, children }: { to: string; primary?: boolean; children: string }): JSX.Element {
  return (
    <Link to={to} className={`cr-btn cr-btn--${primary ? "primary" : "secondary"} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">{children}</span>
      </span>
    </Link>
  );
}

/** The first photo, re-fetched from the server after a reload. */
function Cover({ photo }: { photo: DraftPhoto | undefined }): JSX.Element {
  const cover = usePhotoPreview(photo?.documentId);
  return (
    <span className="m-ob-done__cover" aria-hidden="true">
      {cover ? <img src={cover} alt="" /> : <Icon name="camera" size={18} />}
    </span>
  );
}
