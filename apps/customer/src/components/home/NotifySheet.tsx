import { Sheet } from "@cral/ui/v2";
import type { ComingSoonItem } from "../../lib/coming-soon.js";
import { NotifyMeForm } from "../launch/NotifyMeForm.js";

/**
 * The Coming soon sheet: what the service is and Notify me (R3). Bundled
 * with Home, not loaded on tap: a few KB, and a lazy chunk failing on a
 * flaky connection would have taken Home down with it.
 */
export function NotifySheet({ open, item, onClose }: { open: boolean; item: ComingSoonItem; onClose: () => void }): JSX.Element {
  return (
    <Sheet open={open} onClose={onClose} title={`${item.label} is coming`} description={item.line}>
      {/* Keyed, so each service starts its own form (not "Thanks" from the last one). */}
      <NotifyMeForm key={item.key} service={item.key} />
    </Sheet>
  );
}
