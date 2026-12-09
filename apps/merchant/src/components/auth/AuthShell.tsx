import { useEffect, useRef, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Icon } from "@cral/ui/v2";
import { BrandPanel, type BrandPanelVariant } from "../BrandPanel.js";
import { whatsappLink } from "../../lib/support.js";
import { OFFLINE_WORDS } from "../../lib/auth-view.js";
import "./auth.css";

export interface AuthShellProps {
  heading: string;
  subheading: string;
  children?: ReactNode;
  /** The page's one alert; null or empty shows none. */
  error?: string | null | undefined;
  /** Offline: a neutral line under the form (the page turns its network buttons off). */
  offline?: boolean | undefined;
  /** The link row at the bottom ("New to CRAL? Register instead"). Never disabled. */
  footer?: { text: string; linkLabel: string; to: string } | undefined;
  /** Which pitch the brand panel shows beside the form. */
  panel?: BrandPanelVariant;
  /** A step change (2FA shown, sent, done): focus moves to the heading on mount. Not on a first load. */
  focusHeading?: boolean | undefined;
}

/**
 * The merchant auth layout on v2 (Phase 7 M10d): the dark brand panel
 * beside the form panel. The form comes first in the DOM, so a phone and
 * the tab order reach it first; on a wide screen CSS puts the panel on
 * the left. A view shown after a step change takes focus on its heading. Props
 * only. v1's "Continue with Google" button and its OR rule are gone:
 * Google sign-in was never connected (`identity-auth.md`). Not from a
 * canvas or preview screen: v2 tokens.
 */
export function AuthShell({
  heading,
  subheading,
  children,
  error,
  offline = false,
  footer,
  panel = "signin",
  focusHeading = false,
}: AuthShellProps): JSX.Element {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focusHeading) headingRef.current?.focus();
    // On mount only: each view is its own mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="m-auth">
      <main className="m-auth__panel">
        <div className="m-auth__inner">
          <div className="m-auth__head">
            <h2 className="m-auth__title" ref={headingRef} tabIndex={-1}>
              {heading}
            </h2>
            <p className="m-auth__sub">{subheading}</p>
          </div>

          {children}

          {error ? (
            <p className="m-auth__alert" role="alert">
              <Icon name="alert" size={18} />
              <span>{error}</span>
            </p>
          ) : null}
          {offline ? <p className="m-auth__offline">{OFFLINE_WORDS}</p> : null}

          {footer ? (
            <div className="m-auth__foot">
              <span>{footer.text}</span>
              <Link to={footer.to} className="m-auth__link">
                {footer.linkLabel}
              </Link>
            </div>
          ) : null}

          <a
            className="m-auth__help"
            href={whatsappLink("Hi CRAL - I need help signing in or signing up")}
            target="_blank"
            rel="noreferrer"
          >
            <Icon name="whatsapp" size={18} />
            <span>
              Need a hand? <strong>Chat with us on WhatsApp</strong>
            </span>
          </a>
        </div>
      </main>

      <BrandPanel variant={panel} />
    </div>
  );
}
