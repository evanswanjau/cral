import { Link } from "react-router-dom";
import { merchantLandingUrl } from "../../lib/merchant-app.js";
import { useServices } from "../../lib/launch.js";
import { headerTabs } from "./header-tabs.js";

/**
 * Public footer, laid out from the "Cruz Ride Auto - Website" canvas.
 * Phase 7 R6 (redesign spec, global copy rule): English only, short and
 * vague - the action and the place, never terms detail (no deposit, fee,
 * cancellation or claims rules; those live behind "Terms and privacy").
 * The deposit is never mentioned here, same rule the merchant portal
 * follows.
 *
 * SERVICES are the masthead's tabs (`headerTabs`), so a service the
 * launch switch has off (R2) drops out here too.
 */

const OTHER_COLUMNS: Array<{ head: string; links: Array<[string, string]> }> = [
  {
    head: "HIRING WITH CRAL",
    links: [
      ["How it works", "/how-it-works"],
      ["How we protect you", "/how-we-protect-you"],
      ["Corporate hire", "/corporate"],
    ],
  },
  {
    head: "HELP",
    links: [
      ["Questions and answers", "/help"],
      ["Contact us", "/contact"],
      ["Terms and privacy", "/legal"],
    ],
  },
  {
    head: "CRAL",
    links: [
      ["About us", "/about"],
      ["Earn with CRAL", merchantLandingUrl()],
    ],
  },
];

export function Footer(): JSX.Element {
  const { live } = useServices();
  const services = headerTabs(live).map((t): [string, string] => [t.label, t.href]);
  const columns = [{ head: "SERVICES", links: services }, ...OTHER_COLUMNS];
  return (
    <div
      style={{
        background: "#0B0F1A",
        padding: "clamp(36px,5vw,60px) clamp(16px,4vw,40px) clamp(24px,3vw,34px)",
        marginTop: "auto",
      }}
    >
      <div style={{ maxWidth: 1240, margin: "0 auto" }}>
        <div
          style={{
            display: "flex",
            gap: "clamp(24px,4vw,60px)",
            flexWrap: "wrap",
            paddingBottom: "clamp(26px,3.4vw,38px)",
            borderBottom: "1px solid #252B3A",
          }}
        >
          <div style={{ flex: "1 1 260px", minWidth: 230 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 14 }}>
              <span
                style={{
                  display: "block",
                  width: 26,
                  height: 7,
                  background: "#D81E32",
                  transform: "skewX(-14deg)",
                }}
              />
              <span
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "flex-start",
                  gap: 3,
                }}
              >
                <span
                  style={{
                    font: "700 22px/1 Archivo,sans-serif",
                    fontVariationSettings: "'wdth' 112",
                    letterSpacing: "-.01em",
                    color: "#FFFFFF",
                  }}
                >
                  CRAL
                </span>
                <span
                  style={{
                    font: "500 8px/1 'IBM Plex Mono',monospace",
                    letterSpacing: ".11em",
                    color: "#8C97A8",
                  }}
                >
                  CRUZ RIDE AUTO LIMITED
                </span>
              </span>
            </div>
            <p
              style={{
                margin: "0 0 16px",
                font: "400 14px/1.6 'Instrument Sans',sans-serif",
                color: "#8C97A8",
                maxWidth: 280,
              }}
            >
              One place for everything a vehicle needs in Kenya.
            </p>
            {/* tel: and mailto: links (UI7), each a 44px tap target. */}
            <div
              style={{
                display: "grid",
                justifyItems: "start",
                font: "500 14px/1.6 'IBM Plex Mono',monospace",
              }}
            >
              <a
                href="tel:+254735656066"
                style={{
                  color: "#A7B0BE",
                  textDecoration: "none",
                  minHeight: 44,
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                +254 735 656066
              </a>
              <a
                href="mailto:hello@cral.co.ke"
                style={{
                  color: "#A7B0BE",
                  textDecoration: "none",
                  minHeight: 44,
                  display: "inline-flex",
                  alignItems: "center",
                }}
              >
                hello@cral.co.ke
              </a>
            </div>
          </div>

          {columns.map((col) => (
            <div key={col.head} style={{ flex: "0 1 170px", minWidth: 140 }}>
              <div
                style={{
                  font: "500 10px/1 'IBM Plex Mono',monospace",
                  letterSpacing: ".11em",
                  color: "#8C97A8",
                  marginBottom: 15,
                }}
              >
                {col.head}
              </div>
              <div style={{ display: "grid", gap: 10, justifyItems: "start" }}>
                {col.links.map(([label, to]) => {
                  const linkStyle = {
                    font: "400 14px/1.4 'Instrument Sans',sans-serif",
                    color: "#A7B0BE",
                    textDecoration: "none",
                  } as const;
                  return to.startsWith("http") ? (
                    <a key={to} href={to} style={linkStyle}>
                      {label}
                    </a>
                  ) : (
                    <Link key={to} to={to} style={linkStyle}>
                      {label}
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div
          style={{
            paddingTop: 20,
            display: "flex",
            justifyContent: "space-between",
            gap: 14,
            flexWrap: "wrap",
          }}
        >
          <span
            style={{
              font: "400 12.5px/1.5 'Instrument Sans',sans-serif",
              color: "#8C97A8",
            }}
          >
            © 2026 Cruz Ride Auto Limited, Nairobi
          </span>
          {/* The one public line saying who a hire agreement is between (kept in R6). */}
          <span
            style={{
              font: "400 12.5px/1.5 'Instrument Sans',sans-serif",
              color: "#8C97A8",
            }}
          >
            CRAL is a marketplace. Hire agreements are between renter and owner.
          </span>
        </div>
      </div>
    </div>
  );
}
