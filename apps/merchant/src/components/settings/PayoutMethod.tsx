import { useId, type ReactNode } from "react";
import { Chip, Field, Select } from "@cral/ui/v2";
import { BANKS } from "../../lib/kenya.js";
import type { MerchantProfile } from "../../lib/settings-api.js";
import {
  METHOD_CHOICES,
  SCHEDULE_CHOICES,
  bankGaps,
  bankNameRule,
  bankOptions,
  methodReason,
  mpesaGap,
  scheduleWords,
  tabLabel,
  type PayoutDraft,
} from "../../lib/settings-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * Where a merchant's payouts go, on v2 (Phase 7 M9a), props only. The
 * M-Pesa number is always the account phone (read-only here). Companies
 * are bank only. Bank runs are on the 1st; M-Pesa picks Mondays or the
 * 1st. What a payout still needs shows as a hint, from the draft (the
 * saved profile when nothing is unsaved), never as a save block. No
 * timing, fee or commission claim. Not from a canvas file: v2 tokens.
 */
export function PayoutMethod({
  profile,
  draft,
  onChange,
}: {
  profile: Pick<MerchantProfile, "owner_type" | "company_name" | "phone" | "phone_verified">;
  draft: PayoutDraft;
  onChange: <K extends keyof PayoutDraft>(k: K, v: PayoutDraft[K]) => void;
}): JSX.Element {
  const isCompany = profile.owner_type === "company";
  const byBank = draft.method === "bank";
  const gap = bankGaps(draft) ?? mpesaGap(draft, profile);
  return (
    <section className="m-vh-card" aria-labelledby="m-set-where">
      <h2 className="m-vh-card__title" id="m-set-where">
        Where your payouts go
      </h2>
      <Picker label="Payout method" reason={methodReason(profile.owner_type)}>
        {METHOD_CHOICES.map((c) => (
          <Chip key={c.key} selected={draft.method === c.key} disabled={c.key === "mpesa" && isCompany} onClick={() => onChange("method", c.key)}>
            {c.label}
          </Chip>
        ))}
      </Picker>

      {byBank ? (
        <>
          <div className="m-set-grid">
            <Select label="Bank" value={draft.bank_name} options={bankOptions(BANKS, draft.bank_name)} onChange={(e) => onChange("bank_name", e.target.value)} />
            <Field label="Branch" value={draft.bank_branch} placeholder="Westlands" onChange={(e) => onChange("bank_branch", e.target.value)} />
            <Field
              label="Name on the account"
              value={draft.bank_account_name}
              placeholder={isCompany ? profile.company_name || "Company name" : "Your name"}
              onChange={(e) => onChange("bank_account_name", e.target.value)}
            />
            <Field
              label="Account number"
              value={draft.bank_account_number}
              inputMode="numeric"
              onChange={(e) => onChange("bank_account_number", e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <p className="m-vh__muted">{bankNameRule(profile)}</p>
        </>
      ) : (
        <div className="m-set-grid">
          <Field
            label="M-Pesa number"
            value={profile.phone ?? "-"}
            readOnly
            hint={`Your account phone number. Change it on the ${tabLabel("business", profile.owner_type)} tab.`}
          />
          <Field label="Name on the M-Pesa line" value={draft.mpesa_name} placeholder="As registered on the line" onChange={(e) => onChange("mpesa_name", e.target.value)} />
        </div>
      )}

      {byBank ? (
        <p className="m-vh__muted">{scheduleWords("bank", "monthly")}</p>
      ) : (
        <Picker label="Payout run" reason={scheduleWords("mpesa", draft.schedule)}>
          {SCHEDULE_CHOICES.map((c) => (
            <Chip key={c.key} selected={draft.schedule === c.key} onClick={() => onChange("schedule", c.key)}>
              {c.label}
            </Chip>
          ))}
        </Picker>
      )}

      {gap && (
        <p className="m-set-hint" role="status">
          {gap}
        </p>
      )}
    </section>
  );
}

/** A chip picker: a visible group label, exactly one chip pressed, the reason line tied by aria-describedby. */
export function Picker({ label, reason, children }: { label: string; reason: string; children: ReactNode }): JSX.Element {
  const id = useId();
  return (
    <div className="m-set-pick" role="group" aria-labelledby={`${id}-label`} aria-describedby={`${id}-reason`}>
      <span className="m-set-pick__label" id={`${id}-label`}>
        {label}
      </span>
      <div className="m-set-pick__chips">{children}</div>
      <p className="m-set-pick__reason" id={`${id}-reason`}>
        {reason}
      </p>
    </div>
  );
}
