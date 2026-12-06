import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useLaunchState } from "../../lib/launch.js";

/**
 * A join page for garage or parts shows only while that service is open
 * (R2, `lib/launch.ts`); otherwise it goes to the landing page.
 */
export function LaunchedOnly({ service, children }: { service: "garage" | "parts"; children: ReactNode }): JSX.Element | null {
  const { services, ready } = useLaunchState();
  if (!ready) return null;
  if (!services[service]) return <Navigate to="/" replace />;
  return <>{children}</>;
}
