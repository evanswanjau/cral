import { useId, useRef, useState, type ReactNode } from "react";
import { Button, Icon } from "@cral/ui/v2";
import { usePhotoPreview } from "../../../lib/use-photo-preview.js";
import { customerLegalUrl } from "../../../lib/customer-site.js";
import type { DraftPhoto, OnboardingDraft } from "../../../lib/onboarding-draft.js";
import { FLEET_WORDS, type FleetKind } from "../../../lib/onboarding-offer.js";
import {
  attachedWords,
  docGroups,
  fleetLine,
  fleetRate,
  paysByBank,
  stepsFor,
  submitBlockers,
} from "../../../lib/onboarding-view.js";
import { formWords } from "../vehicle-form-words.js";
import { VerifyEmailCard } from "../VerifyEmailCard.js";
import "../../form/form.css";
import "../onboarding.css";

/**
 * Onboarding step 5 on v2 (Phase 7 M10c2): one last look, the merchant
 * terms, Submit. Same calls as v1: none of its own besides the email card
 * (`/auth/otp/*`); the page syncs the draft and then `POST
 * /merchant/onboarding/submit`.
 *
 * Submit checks everything the API checks, in the API's order
 * (`submitBlockers`) and shows the first thing missing in one alert, with
 * a way to the step that fixes it; v1 checked only the email, the phone
 * and the terms. A failed submit's words come in as `submitError` (the
 * same alert). Under an agent's assist there is no email card, no terms
 * and no Submit: those are the owner's (`/auth/otp/*` and
 * `terms_accepted` are refused under assist). Submit is off offline, Back
 * and Edit never.
 *
 * Copy: v1's "Usually within two working days" and "Nothing to pay to
 * list - our fee applies only to completed bookings" are gone (no review
 * time is promised, and listing fees and boosts exist); the papers list
 * says what is attached, not "Everything we need is attached" whatever
 * the state. Not from a canvas or preview screen: v2 tokens.
 */
export function Review({
  draft,
  fleet,
  assist,
  online,
  submitting,
  submitError,
  onChange,
  onEditStep,
  onBack,
  onSubmit,
}: {
  draft: OnboardingDraft;
  fleet: FleetKind;
  assist: boolean;
  online: boolean;
  submitting: boolean;
  /** The submit call's own failure, from the page. */
  submitError: string | null;
  onChange: (patch: Partial<OnboardingDraft>) => void;
  onEditStep: (step: number) => void;
  onBack: () => void;
  onSubmit: () => void;
}): JSX.Element {
  const [attempted, setAttempted] = useState(false);
  const alertRef = useRef<HTMLDivElement>(null);
  const steps = stepsFor(fleet);
  const blockers = submitBlockers(draft);
  const first = attempted ? blockers[0] : undefined;
  const fullName = [draft.firstName, draft.middleName, draft.surname].filter(Boolean).join(" ");
  const company = draft.ownerType === "company";
  const groups = docGroups(draft);
  const termsMissing = attempted && !draft.termsAccepted;

  function handleSubmit() {
    if (blockers.length > 0) {
      setAttempted(true);
      window.setTimeout(() => alertRef.current?.focus(), 0);
      return;
    }
    onSubmit();
  }

  const payout = paysByBank(draft)
    ? {
        label: "Bank payout",
        value: draft.bankName && draft.bankAccountNumber ? `${draft.bankName}, ${draft.bankAccountNumber}` : "-",
      }
    : {
        label: "M-Pesa payout",
        value: (draft.payoutSame ? draft.phone : draft.payoutDetail) ? `+254 ${draft.payoutSame ? draft.phone : draft.payoutDetail}` : "-",
      };

  return (
    <div className="m-ob__step">
      <p className="m-ob__eyebrow">Step 5 of 5</p>
      <h1 className="m-ob__h1">Review and submit</h1>
      <p className="m-ob__lede">One last look before you send it to us. You can still change anything.</p>

      {!assist && !draft.emailVerified && (
        <VerifyEmailCard
          email={draft.email}
          showError={attempted}
          online={online}
          onVerified={() => onChange({ emailVerified: true })}
        />
      )}

      <section className="m-ob__card" aria-labelledby="m-ob-after">
        <h2 className="m-ob__card-title" id="m-ob-after">
          After you submit
        </h2>
        <p className="m-ob__card-body">
          CRAL checks everything before anything goes live. We let you know when it is approved, or what needs a change.
        </p>
      </section>

      <div className="m-ob-review">
        <ReviewCard title="Your details" editLabel="Edit your details" onEdit={() => onEditStep(2)}>
          <dl className="m-ob-review__rows">
            {company && (
              <>
                <Row label="Company" value={draft.companyName} />
                <Row label="Company email" value={draft.companyEmail} />
                <Row label="Company location" value={draft.companyAddress} />
              </>
            )}
            <Row label={company ? "Contact person" : "Name"} value={fullName} />
            <Row label="National ID" value={draft.nationalId} />
            <Row label="KRA PIN" value={draft.kraPin} />
            <Row
              label="Phone"
              value={draft.phone ? `+254 ${draft.phone}, ${draft.phoneVerified ? "verified" : "not verified"}` : ""}
            />
            <Row label="Email" value={draft.email} />
            <Row label={payout.label} value={payout.value} />
          </dl>
        </ReviewCard>

        <ReviewCard title="Documents" editLabel="Edit documents" onEdit={() => onEditStep(4)}>
          <ul className="m-ob-review__docs">
            {groups.map((g) => (
              <li key={g.id}>
                <span>{g.vehicle ? `${g.vehicle.registration || g.title} papers` : g.title}</span>
                <span className={`m-ob__count${g.complete ? " is-ok" : ""}`}>
                  {!g.complete && g.slots.every((s) => s.doc) ? "Check the insurance date" : attachedWords(g.slots)}
                </span>
              </li>
            ))}
          </ul>
        </ReviewCard>
      </div>

      {draft.vehicles.length === 0 && (draft.garageOnly || draft.sellsOnly || draft.driversOnly) ? (
        <ReviewCard title={FLEET_WORDS[fleet].step} editLabel="Edit what you offer" onEdit={() => onEditStep(1)}>
          <p className="m-ob__card-body">
            {draft.garageOnly
              ? "You offer garage services or spare parts. You add your premises straight after you submit, and CRAL visits each one."
              : draft.sellsOnly
                ? "You sell cars. You list each car straight after you submit, and CRAL checks each listing before it goes up."
                : "You offer driving only. You add yourself or your drivers straight after you submit."}
          </p>
        </ReviewCard>
      ) : (
        <ReviewCard
          title={`${FLEET_WORDS[fleet].step}, ${draft.vehicles.length}`}
          editLabel={`Edit ${FLEET_WORDS[fleet].many}`}
          onEdit={() => onEditStep(3)}
        >
          <ul className="m-ob-fleet">
            {draft.vehicles.map((v) => {
              const name = [v.make, v.model].filter(Boolean).join(" ") || `This ${formWords(v).noun}`;
              return (
                <li key={v.id} className="m-ob-fleet__row">
                  <div className="m-ob-fleet__main">
                    <span className="m-ob-fleet__name">
                      {name}
                      {v.registration && <span className="m-ob-fleet__reg"> - {v.registration}</span>}
                    </span>
                    <span className="m-ob-fleet__line">{fleetLine(v, formWords(v))}</span>
                    <span className="m-ob-fleet__line">
                      {fleetRate(v)}, {v.photos.length} {v.photos.length === 1 ? "photo" : "photos"}
                    </span>
                    {v.photos.length > 0 && (
                      <ul className="m-ob-review__thumbs" aria-label={`Photos of ${name}`}>
                        {v.photos.map((p) => (
                          <Thumb key={p.id} photo={p} />
                        ))}
                      </ul>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </ReviewCard>
      )}

      {assist ? (
        <section className="m-ob__card" aria-labelledby="m-ob-owner">
          <h2 className="m-ob__card-title" id="m-ob-owner">
            The owner finishes this part
          </h2>
          <p className="m-ob__card-body">
            The owner verifies their email, adds their payout details, reads and accepts the merchant terms, and sends this
            for review from their own account. You can&apos;t do those for them.
          </p>
        </section>
      ) : (
        <section className={`m-ob__card m-ob__card--stack${termsMissing ? " m-ob-terms--invalid" : ""}`} aria-labelledby="m-ob-terms">
          <h2 className="m-ob__card-title" id="m-ob-terms">
            Merchant terms and conditions
          </h2>
          <p className="m-ob__card-body" id="m-ob-terms-body">
            The merchant terms are the agreement between you and CRAL. Please read them in full before you submit. They apply
            to everything you list on this account, and to every booking, for as long as you list with us.
          </p>
          <p className="m-ob-terms__links">
            <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
              Read the merchant terms
            </a>
            <a href={customerLegalUrl()} target="_blank" rel="noreferrer">
              Privacy notice
            </a>
          </p>
          <label className="m-form__check m-ob-terms__check" htmlFor="m-ob-terms-accept">
            <input
              id="m-ob-terms-accept"
              type="checkbox"
              checked={draft.termsAccepted}
              aria-required
              aria-invalid={termsMissing ? true : undefined}
              aria-describedby="m-ob-terms-body"
              onChange={() => onChange({ termsAccepted: !draft.termsAccepted })}
            />
            I have read and accept the CRAL merchant terms and conditions, and I confirm the details on this page are true.
          </label>
        </section>
      )}

      <div role="alert" ref={alertRef} tabIndex={-1} className="m-ob-review__alert">
        {first ? (
          <div className="m-ob__error">
            {first.words}
            {first.step !== 5 && (
              <div className="m-ob-review__go">
                <Button variant="secondary" size="sm" onClick={() => onEditStep(first.step)}>
                  Go to {steps[first.step - 1]}
                </Button>
              </div>
            )}
          </div>
        ) : submitError ? (
          <p className="m-ob__error">{submitError}</p>
        ) : null}
      </div>
      {!assist && !online && <p className="m-ob__hint">Submitting needs a connection.</p>}

      <div className="m-ob__actions">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>
          Back
        </Button>
        {!assist && (
          <Button size="lg" loading={submitting} disabled={!online} onClick={handleSubmit}>
            {submitting ? "Submitting" : "Submit for review"}
          </Button>
        )}
      </div>
    </div>
  );
}

function ReviewCard({
  title,
  editLabel,
  onEdit,
  children,
}: {
  title: string;
  editLabel: string;
  onEdit: () => void;
  children: ReactNode;
}): JSX.Element {
  const id = useId();
  return (
    <section className="m-ob__card m-ob__card--stack" aria-labelledby={id}>
      <div className="m-ob__card-head">
        <h2 className="m-ob__card-title" id={id}>
          {title}
        </h2>
        <Button variant="ghost" size="sm" aria-label={editLabel} onClick={onEdit}>
          Edit
        </Button>
      </div>
      {children}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }): JSX.Element {
  return (
    <div className="m-ob-review__row">
      <dt>{label}</dt>
      <dd>{value || "-"}</dd>
    </div>
  );
}

/** A photo thumbnail that re-fetches its bytes if the page was reloaded. */
function Thumb({ photo }: { photo: DraftPhoto }): JSX.Element {
  const preview = usePhotoPreview(photo.documentId);
  return (
    <li className="m-ob-review__thumb">
      {preview ? <img src={preview} alt={photo.name} /> : <Icon name="camera" size={16} />}
    </li>
  );
}
