import { Link } from "react-router-dom";
import { ProfileMenu } from "./ProfileMenu.js";
import { NotificationBell } from "./NotificationBell.js";
import { whatsappLink } from "../../lib/support.js";

/**
 * The top bar, right of the side menu (the admin Portal's masthead): Help,
 * the bell and the account menu. On a phone the logo stands in for the
 * side menu's brand block and Help lives under More.
 */
export function AppHeader({
  name,
  company,
  email,
  approved,
  rating,
  unread,
}: {
  name: string;
  company: string | null;
  email: string;
  approved: boolean;
  rating: { average: number; count: number } | null;
  /** Unread notifications. */
  unread: number;
}): JSX.Element {
  return (
    <header className="mp-top">
      <Link to="/" className="mp-top__brand">
        <img src="/logo.png" alt="Cruz Ride Auto Limited" />
        <span>Merchant</span>
      </Link>
      <div className="mp-top__right">
        <a href={whatsappLink()} target="_blank" rel="noreferrer" className="mp-top__help">
          Help
        </a>
        <NotificationBell unread={unread} />
        <ProfileMenu name={name} company={company} email={email} approved={approved} rating={rating} />
      </div>
    </header>
  );
}
