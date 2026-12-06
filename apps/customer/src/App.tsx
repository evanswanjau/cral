import { Suspense } from "react";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import { routes } from "./routes.js";

/** Route map: see routes.tsx. */
const router = createBrowserRouter(routes);

export function App(): JSX.Element {
  // v7_startTransition: a navigation to a page whose code hasn't loaded
  // keeps the current page up until it has, instead of flashing the
  // Suspense fallback (R1). The outer Suspense is for the four auth
  // screens, which sit outside SiteShell (and its own Suspense); being
  // mounted already, it lets the transition hold the old page too.
  return (
    <Suspense fallback={null}>
      <RouterProvider router={router} future={{ v7_startTransition: true }} />
    </Suspense>
  );
}
