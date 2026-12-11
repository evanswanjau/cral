import type { ReactNode } from "react";
import { Field, StatusBadge } from "@cral/ui/v2";
import type { MerchantProfile } from "../../lib/settings-api.js";
import { FIELD_LABEL, type ProfileDraft, type ProfileField } from "../../lib/settings-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * The profile's fields on v2 (Phase 7 M9a), props only: the eleven
 * onboarding "Your details" fields, read-only unless `canEdit`. The phone
 * card takes the verify control as `phoneExtra`. Not from a canvas file:
 * v2 tokens.
 */
export function ProfileFields({
  profile,
  draft,
  canEdit,
  onChange,
  phoneExtra,
}: {
  profile: Pick<MerchantProfile, "owner_type" | "email" | "phone" | "phone_verified">;
  draft: ProfileDraft;
  canEdit: boolean;
  onChange: (k: ProfileField, v: string) => void;
  phoneExtra?: ReactNode;
}): JSX.Element {
  const isCompany = profile.owner_type === "company";
  const field = (k: ProfileField, extra: { placeholder?: string; inputMode?: "numeric" | "tel" | "email"; type?: string; map?: (v: string) => string } = {}) => (
    <Field
      label={FIELD_LABEL[k]}
      value={draft[k]}
      readOnly={!canEdit}
      placeholder={canEdit ? extra.placeholder : undefined}
      inputMode={extra.inputMode}
      type={extra.type}
      onChange={(e) => onChange(k, extra.map ? extra.map(e.target.value) : e.target.value)}
    />
  );
  return (
    <>
      {isCompany && (
        <section className="m-vh-card" aria-labelledby="m-set-company">
          <div>
            <h2 className="m-vh-card__title" id="m-set-company">
              Company details
            </h2>
            <p className="m-vh__muted">As registered with the Registrar of Companies.</p>
          </div>
          <div className="m-set-grid">
            {field("company_name")}
            {field("company_cert_no", { placeholder: "CPR/2020/123456" })}
            {field("company_kra", { placeholder: "P051234567X", map: (v) => v.toUpperCase() })}
            {field("company_email", { type: "email", inputMode: "email" })}
            {field("company_address", { placeholder: "Enterprise Road, Industrial Area, Nairobi" })}
          </div>
        </section>
      )}

      <section className="m-vh-card" aria-labelledby="m-set-owner">
        <div>
          <h2 className="m-vh-card__title" id="m-set-owner">
            {isCompany ? "Contact person" : "Owner details"}
          </h2>
          <p className="m-vh__muted">{isCompany ? "The person CRAL deals with - their own ID and PIN." : "Exactly as written on your National ID."}</p>
        </div>
        <div className="m-set-grid">
          {field("first_name")}
          {field("middle_name", { placeholder: "Only if it appears on the ID" })}
          {field("surname")}
          {field("national_id", { inputMode: "numeric", map: (v) => v.replace(/\D/g, "") })}
          {field("kra_pin", { placeholder: "A012345678Z", map: (v) => v.toUpperCase() })}
          <Field label="Account email" value={profile.email} readOnly />
        </div>
      </section>

      <section className="m-vh-card" aria-labelledby="m-set-phone">
        <div className="m-vh-card__head">
          <h2 className="m-vh-card__title" id="m-set-phone">
            How CRAL reaches you
          </h2>
          {profile.phone && <StatusBadge tone={profile.phone_verified ? "verified" : "pending"} label={profile.phone_verified ? "Verified" : "Not verified"} />}
        </div>
        <p className="m-vh__muted">CRAL's texts and M-Pesa payouts use this number once it is verified.</p>
        <div className="m-set-grid">{field("phone", { inputMode: "tel", type: "tel", placeholder: "+254..." })}</div>
        {phoneExtra}
      </section>
    </>
  );
}
