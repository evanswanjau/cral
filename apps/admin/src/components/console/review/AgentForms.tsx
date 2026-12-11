import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CodeInput } from "@cral/ui";
import { Button, EmptyState, Field, Icon } from "@cral/ui/v2";
import {
  ADD_MAX,
  OFFLINE_FORM_WORDS,
  addReady,
  addedWords,
  type AddField,
  type AddOutcome,
  type OwnerType,
} from "../../../lib/agent-forms-view.js";
import type { AssistState } from "../../../lib/assist-panel-state.js";

/**
 * Props-only pieces of Add merchant and the "Fill in onboarding" panel
 * (Phase 7 O5c), so they render in a test. Not from a canvas or preview
 * screen: `@cral/ui/v2` and its tokens, classes `ops-agent*` in
 * `apps/admin/src/index.css`. Phone first: an agent uses both in the field.
 */

/** The one alert, keyed by the attempt, so each failure is its own mount: announced, and focused unless told not to. */
function FormAlert({ takeFocus = true, children }: { takeFocus?: boolean; children: string }): JSX.Element {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (takeFocus) ref.current?.focus();
    // On mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <p className="ops-agent__alert" role="alert" ref={ref} tabIndex={-1}>
      <Icon name="alert" size={18} />
      <span>{children}</span>
    </p>
  );
}

function OfflineNote({ online }: { online: boolean }): JSX.Element | null {
  if (online) return null;
  return (
    <p className="ops-agent__note" role="status">
      {OFFLINE_FORM_WORDS}
    </p>
  );
}

/** The page's frame. `focusHeading`: this view replaced another one, so its heading takes focus. */
function AddPage({
  title,
  focusHeading = false,
  children,
}: {
  title: string;
  focusHeading?: boolean;
  children: ReactNode;
}): JSX.Element {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) ref.current?.focus();
    // On mount only: each view is its own mount (keyed).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="ops-list ops-agent">
      <h1 className="cr-title ops-list__h" ref={ref} tabIndex={-1}>
        {title}
      </h1>
      {children}
    </div>
  );
}

export function AddForbidden(): JSX.Element {
  return (
    <AddPage title="Add merchant">
      <div className="ops-list__card">
        <EmptyState title="Your account can't open this">Ask the owner if you need it.</EmptyState>
      </div>
    </AddPage>
  );
}

export interface AddFormProps {
  ownerType: OwnerType;
  name: string;
  email: string;
  phone: string;
  busy: boolean;
  checking: boolean;
  online: boolean;
  /** The last press's refusal or doubt; never an added merchant. */
  problem: Extract<AddOutcome, { kind: "refused" | "unclear" }> | null;
  /** New with each answer, so the same words twice are announced twice. */
  attempt: number;
  /** The list's name, for the way back to it. */
  list: string;
  /** Back from a finished one. */
  returned: boolean;
  onOwnerType: (v: OwnerType) => void;
  onChange: (field: AddField, v: string) => void;
  onSubmit: () => void;
  onCheck: () => void;
  /** Out of a doubt: an empty form. */
  onStartAgain: () => void;
}

const OWNER_TYPES: Array<{ key: OwnerType; label: string }> = [
  { key: "individual", label: "A person" },
  { key: "company", label: "A company" },
];

export function AddForm(p: AddFormProps): JSX.Element {
  const company = p.ownerType === "company";
  const locked = p.problem?.kind === "unclear" && p.problem.locked;
  const errorOn = (f: AddField) =>
    p.problem?.kind === "refused" && p.problem.field === f ? (p.problem.fieldWords ?? undefined) : undefined;
  return (
    <AddPage title="Add merchant" focusHeading={p.returned}>
      <p className="cr-muted ops-list__lede">
        Start an owner&apos;s account. We email them a link to set their own password and finish setting up - you never
        see or set it.
      </p>
      <form
        className="ops-agent__card"
        aria-label="Add merchant"
        onSubmit={(e) => {
          e.preventDefault();
          p.onSubmit();
        }}
      >
        {p.problem && <FormAlert key={p.attempt}>{p.problem.words}</FormAlert>}
        <fieldset className="ops-choice ops-agent__types" disabled={locked}>
          <legend className="ops-label">Who are you signing up?</legend>
          {OWNER_TYPES.map((o) => (
            <label key={o.key} className={o.key === p.ownerType ? "ops-choice__opt is-on" : "ops-choice__opt"}>
              <input
                type="radio"
                name="owner-type"
                value={o.key}
                checked={o.key === p.ownerType}
                onChange={() => p.onOwnerType(o.key)}
              />
              <span>{o.label}</span>
            </label>
          ))}
        </fieldset>
        <Field
          id="am-name"
          label={company ? "Company name" : "Owner's full name"}
          value={p.name}
          onChange={(e) => p.onChange("name", e.target.value)}
          placeholder={company ? "Kamau Haulage Ltd" : "Jane Wanjiru Kamau"}
          autoComplete="off"
          autoCapitalize="words"
          maxLength={ADD_MAX.name}
          readOnly={locked}
          error={errorOn("name")}
          quietError
        />
        <Field
          id="am-email"
          label="Email"
          type="email"
          inputMode="email"
          value={p.email}
          onChange={(e) => p.onChange("email", e.target.value)}
          placeholder="jane@example.com"
          autoComplete="off"
          autoCapitalize="none"
          maxLength={ADD_MAX.email}
          readOnly={locked}
          hint="Their sign-in. The invite goes here, so check it with them."
          error={errorOn("email")}
          quietError
        />
        <Field
          id="am-phone"
          label="Phone"
          type="tel"
          inputMode="tel"
          value={p.phone}
          onChange={(e) => p.onChange("phone", e.target.value)}
          placeholder="0712 345 678"
          autoComplete="off"
          maxLength={ADD_MAX.phone}
          readOnly={locked}
          hint="They'll confirm it with an SMS code when they finish onboarding."
          error={errorOn("phone")}
          quietError
        />
        <OfflineNote online={p.online} />
        <div className="ops-agent__acts">
          {locked ? (
            <Button icon="refresh" loading={p.checking} onClick={p.onCheck}>
              Check again
            </Button>
          ) : (
            <Button type="submit" loading={p.busy} disabled={!addReady(p)}>
              Add and send invite
            </Button>
          )}
          <Link to="/my-merchants" className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn">
            {locked ? `Go to ${p.list}` : "Cancel"}
          </Link>
          {locked && (
            <Button variant="ghost" onClick={p.onStartAgain}>
              Start again
            </Button>
          )}
        </div>
      </form>
    </AddPage>
  );
}

export function AddDone({
  outcome,
  list,
  onAnother,
}: {
  outcome: Extract<AddOutcome, { kind: "added" | "listed" }>;
  list: string;
  onAnother: () => void;
}): JSX.Element {
  const words = addedWords(outcome, list);
  return (
    <AddPage title={words.title} focusHeading>
      <div className="ops-agent__card">
        <p>{words.body}</p>
        {outcome.kind === "added" && (
          <p className="cr-muted">
            They&apos;ll confirm their phone with an SMS code when they finish onboarding, then a CRAL reviewer checks
            the account and each vehicle before anything goes live.
          </p>
        )}
      </div>
      <div className="ops-agent__acts">
        <Button onClick={onAnother}>Add another</Button>
        <Link to="/my-merchants" className="cr-btn cr-btn--secondary cr-btn--md ops-people__btn">
          Go to {list}
        </Link>
      </div>
    </AddPage>
  );
}

// ---------------------------------------------------------------------
// Fill in onboarding
// ---------------------------------------------------------------------

export interface AssistStepsProps {
  id: string;
  name: string;
  step: "start" | "code" | "ready";
  /** Where the code went, masked by the API. */
  sentTo: string;
  /** This code replaced an earlier one. */
  resent: boolean;
  code: string;
  wrongCode: boolean;
  /** The link, for as long as the panel is open on it. */
  portalUrl: string | null;
  busy: "send" | "confirm" | null;
  online: boolean;
  alert: AssistState["alert"];
  onSend: () => void;
  onCode: (v: string) => void;
  onConfirm: () => void;
  onClose: () => void;
}

/** The page keys this by the code's id, so each step (and each new code) is its own mount. */
export function AssistSteps(p: AssistStepsProps): JSX.Element {
  const heading = useRef<HTMLHeadingElement>(null);
  const boxes = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // An alert and the code boxes take focus themselves.
    if (p.step !== "code" && !p.alert) heading.current?.focus();
    // On each step only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.step]);
  useEffect(() => {
    if (p.wrongCode) boxes.current?.querySelector("input")?.focus();
  }, [p.wrongCode]);
  const label = `assist-${p.id}`;
  return (
    <section className="ops-agent__panel" aria-labelledby={label}>
      <h3 id={label} ref={heading} tabIndex={-1}>
        Fill in onboarding
      </h3>
      {p.alert && (
        <FormAlert key={p.alert.id} takeFocus={p.alert.takeFocus}>
          {p.alert.words}
        </FormAlert>
      )}
      {p.step === "ready" && p.portalUrl ? (
        <>
          <p>
            Code accepted. Open onboarding to fill it in with {p.name}. Your access ends in an hour, and the owner can
            end it sooner.
          </p>
          <div className="ops-agent__acts">
            <a
              href={p.portalUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="cr-btn cr-btn--primary cr-btn--md ops-people__btn"
              onClick={p.onClose}
              aria-label="Open onboarding (opens in a new tab)"
            >
              Open onboarding
            </a>
            <Button variant="secondary" onClick={p.onClose}>
              Close
            </Button>
          </div>
        </>
      ) : p.step === "code" ? (
        <>
          <p>
            We texted {p.resent ? "a new code" : "a code"} to the owner&apos;s phone ({p.sentTo}).
            {p.resent && " The old one no longer works."} Ask them to read it to you. Only take it from them in person.
          </p>
          <form
            aria-label="Owner's code"
            onSubmit={(e) => {
              e.preventDefault();
              p.onConfirm();
            }}
          >
            <label className="cr-field__label" htmlFor={`${label}-code`}>
              Owner&apos;s code
            </label>
            <div className="ops-signin__code ops-agent__code" ref={boxes}>
              <CodeInput
                id={`${label}-code`}
                label="Owner's code"
                value={p.code}
                onChange={p.onCode}
                invalid={p.wrongCode}
                autoFocus
              />
            </div>
            <div className="ops-agent__acts">
              <Button type="submit" loading={p.busy === "confirm"} disabled={p.busy === "send" || p.code.length !== 6}>
                Start
              </Button>
              <Button variant="secondary" loading={p.busy === "send"} disabled={p.busy === "confirm"} onClick={p.onSend}>
                Send a new code
              </Button>
              <Button variant="ghost" onClick={p.onClose}>
                Cancel
              </Button>
            </div>
          </form>
        </>
      ) : (
        <>
          <p>
            Fill in details, vehicles and documents with the owner beside you. We&apos;ll text them a code to read out to
            you; that&apos;s their consent. They still add the payout details, accept the terms and send it for review
            themselves.
          </p>
          <div className="ops-agent__acts">
            <Button loading={p.busy === "send"} onClick={p.onSend}>
              Text the owner a code
            </Button>
            <Button variant="secondary" onClick={p.onClose}>
              Cancel
            </Button>
          </div>
        </>
      )}
      <OfflineNote online={p.online} />
    </section>
  );
}
