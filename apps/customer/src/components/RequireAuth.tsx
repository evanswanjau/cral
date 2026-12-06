import { Navigate, Outlet, useLocation } from "react-router-dom";
import { useIsAuthenticated, useSessionState } from "../lib/auth.js";

export function RequireAuth(): JSX.Element | null {
  const isAuthenticated = useIsAuthenticated();
  const state = useSessionState();
  const location = useLocation();
  // Not yet asked the API (the cookie may be from the merchant portal):
  // wait rather than bounce a signed-in visitor to the sign-in page.
  if (!isAuthenticated && state === "unknown") return null;
  if (!isAuthenticated) {
    const next = encodeURIComponent(`${location.pathname}${location.search}`);
    return <Navigate to={`/sign-in?next=${next}`} replace />;
  }
  return <Outlet />;
}
