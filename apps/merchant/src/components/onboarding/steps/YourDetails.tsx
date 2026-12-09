import { useEffect, useRef, useState, type ReactNode } from "react";
// v2 has no code field: the v1 one stays, as in M2 and the customer's C6.
import { CodeInput } from "@cral/ui";
import { Button, Field, Icon, Select, type FieldProps, type IconName } from "@cral/ui/v2";
import { FormRow, rowAria } from "../../form/FormRow.js";
import { BANKS } from "../../../lib/kenya.js";
import { confirmPhoneVerification, startPhoneVerification, type OnboardingDraft } from "../../../lib/onboarding-draft.js";
import { FLEET_WORDS, type FleetKind } from "../../../lib/onboarding-offer.js";
import {
  companyPayoutFix,
  detailsBlockers,
  idCheckedAgainstLogbook,
  ownerTypePatch,
  paysByBank,
  phoneCodeControls,
  payoutWords,
  type DetailsField,
} from "../../../lib/onboarding-view.js";
import "../../form/form.css";
import "../onboarding.css";

const BANK_OPTIONS = [{ value: "", label: "Select a bank" }, ...BANKS.map((b) => ({ value: b, label: b }))];

/**
 * Onboarding step 2, "Your details", on v2 (Phase 7 M10b2). Same fields,
 * same sanitisers, the same `onChange` patches and the same calls as v1;
 * the gate is `detailsBlockers` (v1's `requiredFilled`, fixture-tested),
 * and a failed Continue lists what is missing in the API's words.
 *
 * In an agent's assist session the phone is read-only, there is no Send
 * code, and the payout is the owner's (no payout inputs): the server
 * refuses those keys anyway (`ASSIST_FORBIDDEN_PATCH_KEYS`), and this
 * screen then makes no call. Offline, only Send, Confirm and Resend are
 * disabled.
 *
 * Copy changes (recorded in merchant-portal.md): payout timing as
 * Settings says it ("added to a payout run on Mondays / on the 1st of
 * each month"; v1's "same-day" and "1 - 2 working days" are gone); the
 * logbook is named only when there are vehicles; the "most common reason"
 * claim, the company and account email's "receipts and statements"
 * lines, the payout number's "where your earnings are sent" (M-Pesa runs
 * go to the account phone, `merchantPayoutDestination`) and "we cannot
 * pay ... someone else's account" are gone. Not from a canvas or preview
 * screen: v2 tokens.
 */
export function YourDetails({
  draft,
  fleet,
  assist,
  online,
  onChange,
  onBack,
  onContinue,
}: {
  draft: OnboardingDraft;
  fleet: FleetKind;
  /** An agent's assist session (`isAssistSession()`). */
  assist: boolean;
  online: boolean;
  onChange: (patch: Partial<OnboardingDraft>) => void;
  onBack: () => void;
  onContinue: () => void;
}): JSX.Element {
  const [showErrors, setShowErrors] = useState(false);
  // Bumped on each failed Continue, so the summary takes focus every time.
  const [tries, setTries] = useState(0);
  const summaryRef = useRef<HTMLDivElement>(null);
  const isCompany = draft.ownerType === "company";
  const payByBank = paysByBank(draft);
  const blockers = detailsBlockers(draft, assist);
  const missing = new Set<DetailsField>(showErrors ? blockers.map((b) => b.field) : []);
  const req = (f: DetailsField) => (missing.has(f) ? "Required." : undefined);
  const logbook = idCheckedAgainstLogbook(fleet);
  const words = payoutWords(draft.ownerType, draft.payoutMethod);

  // A company left on M-Pesa by an assist gets bank sent once (v1's card click did it).
  const fix = companyPayoutFix(draft, assist);
  useEffect(() => {
    if (fix) onChange(fix);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per change of the flag, not per onChange identity
  }, [fix?.payoutMethod]);

  useEffect(() => {
    if (tries > 0) summaryRef.current?.focus();
  }, [tries]);

  function handleContinue() {
    if (blockers.length > 0) {
      setShowErrors(true);
      setTries((n) => n + 1);
      return;
    }
    onContinue();
  }

  const text = (id: string, label: string, field: DetailsField | null, value: string, set: (v: string) => void, more: Partial<FieldProps> = {}) => (
    <Field
      id={id}
      label={label}
      value={value}
      onChange={(e) => set(e.target.value)}
      error={field ? req(field) : undefined}
      quietError
      {...(field ? { "aria-required": true } : {})}
      {...more}
    />
  );

  return (
    <div className="m-ob__step">
      <p className="m-ob__eyebrow">Step 2 of 5</p>
      <h1 className="m-ob__h1">Your details</h1>
      <p className="m-ob__lede">
        {logbook ? "These must match your National ID and logbook exactly." : "These must match your National ID exactly."}
      </p>

      <fieldset className="m-ob__choices">
        <legend>Who's listing?</legend>
        <Choice
          name="ob-owner"
          title="Individual owner"
          body="In your own name"
          checked={!isCompany}
          onPick={() => onChange(ownerTypePatch("individual"))}
        />
        <Choice
          name="ob-owner"
          title="Registered company"
          body="In the company's registered name"
          checked={isCompany}
          onPick={() => onChange(ownerTypePatch("company"))}
        />
      </fieldset>

      {isCompany && (
        <Section icon="home" title="Company details" sub="As registered with the Registrar of Companies">
          <div className="m-form">
            {text("ob-company-name", "Company name", "companyName", draft.companyName, (v) => onChange({ companyName: v }), {
              placeholder: "Barabara Fleet Ltd",
            })}
            {text("ob-cert", "Certificate of incorporation", "certNo", draft.certNo, (v) => onChange({ certNo: v }), {
              placeholder: "CPR/2020/123456",
              hint: "From the certificate of incorporation.",
            })}
            {text("ob-company-kra", "Company KRA PIN", "companyKra", draft.companyKra, (v) => onChange({ companyKra: v.toUpperCase() }), {
              placeholder: "P051234567X",
              hint: "The company PIN, not your personal one.",
            })}
            {text("ob-company-email", "Company email", "companyEmail", draft.companyEmail, (v) => onChange({ companyEmail: v }), {
              placeholder: "accounts@barabarafleet.co.ke",
              inputMode: "email",
            })}
            <div className="m-form__full">
              {text(
                "ob-company-address",
                "Company physical location",
                "companyAddress",
                draft.companyAddress,
                (v) => onChange({ companyAddress: v }),
                {
                  placeholder: "Enterprise Road, Industrial Area, Nairobi",
                  hint: "Street or building, plus town - where the company operates from.",
                },
              )}
            </div>
          </div>
        </Section>
      )}

      <Section
        icon="users"
        title={isCompany ? "Contact person" : "Owner details"}
        sub={isCompany ? "The person we deal with - their own ID and PIN" : "Exactly as written on your National ID"}
      >
        <div className="m-form">
          {text("ob-first", "First name", "firstName", draft.firstName, (v) => onChange({ firstName: v }), { placeholder: "John" })}
          {text("ob-middle", "Middle name", null, draft.middleName, (v) => onChange({ middleName: v }), {
            placeholder: "Baraka",
            hint: "Only if it appears on the ID.",
          })}
          {text("ob-surname", "Surname", "surname", draft.surname, (v) => onChange({ surname: v }), { placeholder: "Amani" })}
          {text(
            "ob-national-id",
            "National ID number",
            "nationalId",
            draft.nationalId,
            (v) => onChange({ nationalId: v.replace(/\D/g, "") }),
            { placeholder: "12345678", inputMode: "numeric", ...(logbook ? { hint: "Checked against the logbook." } : {}) },
          )}
          {text("ob-kra", "KRA PIN", "kraPin", draft.kraPin, (v) => onChange({ kraPin: v.toUpperCase() }), {
            placeholder: "A012345678Z",
            hint: "From your KRA PIN certificate.",
          })}
          <Field id="ob-email" label="Email" value={draft.email || "Loading"} readOnly hint="Your sign-in email." />
        </div>

        <PhoneRow
          id="ob-phone"
          label="Phone number"
          required
          value={draft.phone}
          disabled={assist}
          hint={assist ? "The owner's own number. Only they can change it." : "How we reach you about your account. We text a code to confirm it."}
          error={req("phone")}
          onChange={(v) => onChange(draft.phoneVerified ? { phone: v, phoneVerified: false } : { phone: v })}
        />

        {!assist && (
          <PhoneVerification
            phone={draft.phone}
            verified={draft.phoneVerified}
            showError={missing.has("phoneVerified")}
            online={online}
            onVerified={() => onChange({ phoneVerified: true })}
          />
        )}
      </Section>

      {assist ? (
        <Section icon="wallet" title="Payout account" sub="The owner adds this from their own account">
          <p className="m-ob__box">
            {"Where the money goes is the owner's call, so an agent can't set it. They add it before they send this for review."}
          </p>
        </Section>
      ) : (
        <Section
          icon="wallet"
          title="Payout account"
          sub={isCompany ? "Companies are paid to a bank account in the company name" : "Where your money goes"}
        >
          <fieldset className="m-ob__choices" aria-describedby="ob-payout-when">
            <legend>How should we pay you?</legend>
            <Choice
              name="ob-payout"
              title="M-Pesa"
              body={words.mpesa}
              checked={!payByBank}
              disabled={isCompany}
              onPick={() => onChange({ payoutMethod: "mpesa" })}
            />
            <Choice
              name="ob-payout"
              title="Bank account"
              body={words.bank}
              checked={payByBank}
              onPick={() => onChange({ payoutMethod: "bank" })}
            />
          </fieldset>
          <p className="m-ob__hint m-ob__hint--flush" id="ob-payout-when">
            {words.helper}
          </p>

          {payByBank ? (
            <>
              <div className="m-form">
                <Select
                  id="ob-bank"
                  label="Bank"
                  options={BANK_OPTIONS}
                  value={draft.bankName}
                  onChange={(e) => onChange({ bankName: e.target.value })}
                  error={missing.has("payout") && !draft.bankName.trim() ? "Required." : undefined}
                  quietError
                  aria-required
                />
                {text("ob-branch", "Branch", null, draft.bankBranch, (v) => onChange({ bankBranch: v }), {
                  placeholder: "Westlands",
                  "aria-required": true,
                  error: missing.has("payout") && !draft.bankBranch.trim() ? "Required." : undefined,
                })}
                {text("ob-account-name", "Name on the account", null, draft.bankAccountName, (v) => onChange({ bankAccountName: v }), {
                  placeholder: isCompany ? draft.companyName || "Barabara Fleet Ltd" : "John Amani",
                  "aria-required": true,
                  error: missing.has("payout") && !draft.bankAccountName.trim() ? "Required." : undefined,
                })}
                {text(
                  "ob-account-number",
                  "Account number",
                  null,
                  draft.bankAccountNumber,
                  (v) => onChange({ bankAccountNumber: v.replace(/\D/g, "") }),
                  {
                    placeholder: "1234567890",
                    inputMode: "numeric",
                    hint: "Digits only, as printed on your statement.",
                    "aria-required": true,
                    error: missing.has("payout") && !draft.bankAccountNumber.trim() ? "Required." : undefined,
                  },
                )}
              </div>
              <p className="m-ob__box">{words.bankRule(draft.companyName)}</p>
            </>
          ) : (
            <>
              <label className="m-form__check" htmlFor="ob-payout-same">
                <input
                  id="ob-payout-same"
                  type="checkbox"
                  checked={draft.payoutSame}
                  onChange={() => onChange({ payoutSame: !draft.payoutSame })}
                />
                Same as my phone number
              </label>
              <PhoneRow
                id="ob-payout-number"
                label="M-Pesa payout number"
                required
                value={draft.payoutSame ? draft.phone : draft.payoutDetail}
                disabled={draft.payoutSame}
                hint="M-Pesa payouts go to your phone number above."
                autoComplete="off"
                error={missing.has("payout") ? "Required." : undefined}
                onChange={(v) => onChange({ payoutDetail: v })}
              />
            </>
          )}
        </Section>
      )}

      {showErrors && blockers.length > 0 && (
        <div className="m-ob__error" role="alert" tabIndex={-1} ref={summaryRef}>
          Check these before you go on:
          <ul>
            {blockers.map((b) => (
              <li key={b.field}>{b.words}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="m-ob__actions">
        <Button variant="ghost" icon="chevron-left" onClick={onBack}>
          Back
        </Button>
        <Button size="lg" trailingIcon="arrow-right" onClick={handleContinue}>
          Continue to {FLEET_WORDS[fleet].step.toLowerCase()}
        </Button>
      </div>
    </div>
  );
}

function Section({ icon, title, sub, children }: { icon: IconName; title: string; sub: string; children: ReactNode }): JSX.Element {
  const id = `ob-sec-${title.toLowerCase().replace(/\W+/g, "-")}`;
  return (
    <section className="m-ob__section" aria-labelledby={id}>
      <div className="m-ob__section-head">
        <span className="m-ob__section-badge" aria-hidden="true">
          <Icon name={icon} size={20} />
        </span>
        <div>
          <h2 className="m-ob__section-title" id={id}>
            {title}
          </h2>
          <p className="m-ob__section-sub">{sub}</p>
        </div>
      </div>
      <div className="m-ob__section-body">{children}</div>
    </section>
  );
}

/** A radio card: the native radio inside its label, 44 px and up. */
function Choice({
  name,
  title,
  body,
  checked,
  disabled = false,
  onPick,
}: {
  name: string;
  title: string;
  body: string;
  checked: boolean;
  disabled?: boolean;
  onPick: () => void;
}): JSX.Element {
  return (
    <label className="m-ob__choice">
      <input type="radio" name={name} checked={checked} disabled={disabled} onChange={onPick} />
      <span className="m-ob__choice-text">
        <span className="m-ob__choice-title">{title}</span>
        <span className="m-ob__choice-body">{body}</span>
      </span>
    </label>
  );
}

/** A Kenyan number after a fixed +254, digits only (v1's `PhoneInput`). */
function PhoneRow({
  id,
  label,
  required,
  value,
  disabled,
  hint,
  error,
  autoComplete = "tel-national",
  onChange,
}: {
  id: string;
  label: string;
  required: boolean;
  value: string;
  disabled: boolean;
  hint: string;
  error: string | undefined;
  autoComplete?: string;
  onChange: (v: string) => void;
}): JSX.Element {
  return (
    <div className="m-ob__phone">
      <FormRow id={id} label={label} required={required} hint={hint} error={error} quietError>
        <div className="cr-field__box">
          <span className="m-form__prefix" aria-hidden="true">
            +254
          </span>
          <input
            className="cr-field__input"
            type="tel"
            inputMode="tel"
            autoComplete={autoComplete}
            placeholder="712 345 678"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(e.target.value.replace(/\D/g, ""))}
            {...rowAria(id, { required, error, hint })}
          />
        </div>
      </FormRow>
    </div>
  );
}

/**
 * The SMS proof-of-ownership check on the phone (owner's call,
 * 2026-08-31), required before submitting (`assertCompleteForSubmission`).
 * `startPhoneVerification` sends the number first (PATCH, which can be 409
 * `phone_taken`), then texts the code (`/auth/phone/verification/start`);
 * Confirm is `/auth/phone/verification/confirm`. Send, Confirm and
 * Resend need the network, so they are disabled offline.
 */
function PhoneVerification({
  phone,
  verified,
  showError,
  online,
  onVerified,
}: {
  phone: string;
  verified: boolean;
  showError: boolean;
  online: boolean;
  onVerified: () => void;
}): JSX.Element {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  // Which call is in flight, so only its button spins.
  const [busy, setBusy] = useState<"send" | "confirm" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [masked, setMasked] = useState("");

  if (verified) {
    return (
      <p className="m-ob__verified">
        <Icon name="check" size={18} /> Phone number verified
      </p>
    );
  }

  const off = phoneCodeControls({ phone, code, online, busy: busy !== null });

  async function send(): Promise<void> {
    setBusy("send");
    setError(null);
    try {
      const res = await startPhoneVerification(phone);
      setMasked(res.masked_destination);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't send the code. Try again.");
    } finally {
      setBusy(null);
    }
  }

  async function confirm(): Promise<void> {
    setBusy("confirm");
    setError(null);
    try {
      await confirmPhoneVerification(code.trim());
      onVerified();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That code didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className={`m-ob__verify${showError ? " is-invalid" : ""}`}>
      {!sent ? (
        <div className="m-ob__verify-row">
          <p>We confirm this number by text before you can submit.</p>
          <Button variant="secondary" size="sm" loading={busy === "send"} disabled={off.send} onClick={() => void send()}>
            Send code
          </Button>
        </div>
      ) : (
        <>
          <p>Enter the 6-digit code we texted to {masked}.</p>
          <div className="m-ob__verify-row">
            <div className="m-ob__verify-code">
              <CodeInput label="Verification code" value={code} onChange={setCode} autoFocus />
            </div>
            <Button size="sm" loading={busy === "confirm"} disabled={off.confirm || busy === "send"} onClick={() => void confirm()}>
              Confirm
            </Button>
            <Button variant="secondary" size="sm" loading={busy === "send"} disabled={off.resend && busy !== "send"} onClick={() => void send()}>
              Resend
            </Button>
          </div>
        </>
      )}
      {!online && <p className="m-ob__verify-off">Sending or checking a code needs a connection.</p>}
      {showError && !error && (
        // Not its own alert: the summary under the form is (one alert per failed Continue).
        <p className="m-ob__verify-msg">
          Verify your phone number.
        </p>
      )}
      {error && (
        <p className="m-ob__verify-msg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
