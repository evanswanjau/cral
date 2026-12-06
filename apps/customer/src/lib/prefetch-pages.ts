/**
 * Fetch the next pages of the hire flow (search, then a listing) once Home
 * is idle, so the first tap on a slow phone doesn't wait for their code
 * (R1). Skipped on Data Saver. A failure is ignored: the real navigation
 * loads the page again and shows its own error. `isPrefetching()` tells
 * main.tsx's stale-build reload not to fire for a failed prefetch.
 */
let inFlight = false;

export function isPrefetching(): boolean {
  return inFlight;
}

export function prefetchHireFlow(): void {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  const run = (): void => {
    inFlight = true;
    void Promise.allSettled([import("../pages/hire/HireSearch.js"), import("../pages/CarDetail.js")]).then(() => {
      inFlight = false;
    });
  };
  if ("requestIdleCallback" in window) window.requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 2000);
}
