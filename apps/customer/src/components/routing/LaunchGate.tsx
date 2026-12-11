import { lazy, Suspense, type ReactNode } from "react";
import { useLaunch, type LaunchKey } from "../../lib/launch.js";
import { gateView } from "../../lib/service-routes.js";

// Lazy, so the eager route table doesn't pull the Coming soon page (and
// the request lists it shows) into the Home chunk.
const ComingSoon = lazy(() => import("../../pages/ComingSoon.js").then((m) => ({ default: m.ComingSoon })));

const HOLD = <div role="status" aria-live="polite" style={{ minHeight: "60vh" }} />;

/**
 * Shows a garage, parts or towing page only while that service is open
 * (R2, `lib/launch.ts`), else the Coming soon page. Wraps only public
 * browse and start-something pages: a customer's own requests and orders
 * are never behind it.
 */
export function LaunchGate({ service, children }: { service: LaunchKey; children: ReactNode }): JSX.Element {
  const { services, ready } = useLaunch();
  const view = gateView({ ready, open: services[service] });
  if (view === "hold") return HOLD;
  if (view === "coming-soon")
    return (
      <Suspense fallback={HOLD}>
        <ComingSoon service={service} />
      </Suspense>
    );
  return <>{children}</>;
}
