import { lazy, Suspense, useState } from "react";
import { comingSoonRow, type ComingSoonItem } from "../../lib/coming-soon.js";
import { useLaunch } from "../../lib/launch.js";
import { ComingSoonButtons } from "./ComingSoonButtons.js";

const NotifySheet = lazy(() => import("./NotifySheet.js").then((m) => ({ default: m.NotifySheet })));

/**
 * Garage, parts and towing while the launch switch (R2) has them off: one
 * quiet row below the fold (spec 5.1), from the approved preview's Home.
 * Each is a button opening a sheet with Notify me (R3); none links to its
 * page, so nothing coming soon is reachable from here. Nothing renders
 * until `GET /launch` (or the last answer this browser saw) is known, and
 * nothing renders once all three are live.
 */
export function ComingSoonRow(): JSX.Element | null {
  const { services, ready } = useLaunch();
  const [open, setOpen] = useState(false);
  // Kept after closing, so the sheet keeps its title while it slides away.
  const [item, setItem] = useState<ComingSoonItem | null>(null);
  const items = ready ? comingSoonRow(services) : [];
  if (items.length === 0 && !open) return null;

  return (
    <section className="cral-soon" aria-labelledby="cral-soon-h">
      <ComingSoonButtons
        items={items}
        onOpen={(x) => {
          setItem(x);
          setOpen(true);
        }}
      />
      {item && (
        <Suspense fallback={null}>
          <NotifySheet open={open} item={item} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </section>
  );
}
