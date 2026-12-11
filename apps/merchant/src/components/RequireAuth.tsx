import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useIsAuthenticated, useSessionState } from "../lib/auth.js";
import { Landing } from "../pages/Landing.js";

/**
 * A signed-out visitor to the bare root gets the marketing/sign-up landing
 * page rather than bounced to `/sign-in` - `/` is CRAL's front door for
 * prospective merchants, not just the signed-in dashboard's address. Every
 * other protected path keeps redirecting to sign-in; only the exact `/`
 * path is special-cased, so a deep link to e.g. `/vehicles` behaves exactly
 * as before.
 */
export function RequireAuth(): JSX.Element | null {
  const isAuthenticated = useIsAuthenticated();
  const state = useSessionState();
  const { pathname } = useLocation();
  // Not yet asked the API: a customer signed in on the customer site
  // arrives here with a cookie this tab doesn't know about yet. Wait.
  if (!isAuthenticated && state === "unknown") return null;
  if (!isAuthenticated) {
    if (pathname === "/") return <Landing />;
    return <Navigate to="/sign-in" replace />;
  }
  return <Outlet />;
}
