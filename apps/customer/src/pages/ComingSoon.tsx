import { Link } from "react-router-dom";
import { useSeo } from "../lib/use-seo.js";
import { useIsAuthenticated } from "../lib/auth.js";
import { getService } from "../lib/services.js";
import type { LaunchKey } from "../lib/launch.js";
import { PageHero, Section } from "../components/site/marketing.js";
import { YourTowRequests } from "../components/towing/YourTowRequests.js";
import { YourGarageRequests } from "../components/garage/YourGarageRequests.js";
import { NotifyMeForm } from "../components/launch/NotifyMeForm.js";

/**
 * What a switched-off service's public pages show (R2,
 * `components/routing/LaunchGate.tsx`). Not from a canvas; built from
 * tokens.ts with the marketing page parts. "Notify me" (R3) leaves a
 * phone or email for the one launch message.
 *
 * A signed-in customer still sees their own requests here: the towing
 * quote email links to `/towing`, and garage requests were listed on
 * `/garage`. Parts requests and orders have their own pages.
 */
export function ComingSoon({ service }: { service: LaunchKey }): JSX.Element {
  const entry = getService(service);
  const label = entry?.label ?? "This service";
  const signedIn = useIsAuthenticated();

  useSeo({ title: `${label} - coming soon`, path: `/${service}` });

  return (
    <div>
      <PageHero kicker={entry?.kicker ?? "COMING SOON"} title="Coming soon" sub="We're getting it ready." />
      <Section>
        <div style={{ maxWidth: 760, margin: "0 auto", display: "flex", flexDirection: "column", gap: 16 }}>
          <NotifyMeForm service={service} />
          {signedIn && service === "towing" && <YourTowRequests framed={false} />}
          {signedIn && service === "garage" && <YourGarageRequests framed={false} />}
          {signedIn && service === "parts" && (
            <p style={S.p}>
              <Link to="/my-parts" style={S.link}>
                Your part requests
              </Link>
              {" · "}
              <Link to="/parts-orders" style={S.link}>
                Your parts orders
              </Link>
            </p>
          )}
          <p style={S.p}>
            <Link to="/" style={S.link}>
              Back to home
            </Link>
          </p>
        </div>
      </Section>
    </div>
  );
}

const S = {
  p: { margin: 0, font: "400 15px/1.5 'Instrument Sans',sans-serif", color: "#333B4A" },
  link: { color: "#0F23A8", fontWeight: 600 },
} as const;
