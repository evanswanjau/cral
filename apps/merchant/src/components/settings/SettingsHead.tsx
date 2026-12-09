import { Link } from "react-router-dom";
import { StatusBadge } from "@cral/ui/v2";
import type { MerchantProfile } from "../../lib/settings-api.js";
import { accountName, accountWords, statusBanner } from "../../lib/settings-view.js";
import "../vehicles/vehicles.css";
import "./settings.css";

/**
 * The account line and the suspended or closing banner on Settings
 * (Phase 7 M9a), props only. "Approved by CRAL" only from `approved_at`.
 * Not from a canvas file: v2 tokens.
 */
export function SettingsHead({ profile }: { profile: MerchantProfile }): JSX.Element {
  const acct = accountWords(profile);
  const banner = statusBanner(profile);
  return (
    <>
      <div className="m-set-acct">
        <span className="m-set-acct__name">{accountName(profile)}</span>
        <StatusBadge tone={acct.tone} label={acct.label} />
        <span className="m-vh__muted">{acct.since}</span>
      </div>
      {banner && (
        <div className="m-set-banner" role="status">
          <p className="m-set-banner__title">{banner.title}</p>
          {banner.body && (
            <p className="m-set-banner__body">
              {banner.body} {banner.link && <>Keep it from the <Link to="/settings?tab=security">Security tab</Link>.</>}
            </p>
          )}
        </div>
      )}
    </>
  );
}
