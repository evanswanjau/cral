import { Icon } from "@cral/ui/v2";
import type { ComingSoonItem } from "../../lib/coming-soon.js";

/**
 * The Coming soon row's markup (Phase 7 C1): a heading and one button per
 * switched-off service. Buttons, never links, so nothing coming soon is
 * reachable from Home; each opens the Notify me sheet. Kept apart from
 * `ComingSoonRow` so a test can render it without the API.
 */
export function ComingSoonButtons({ items, onOpen }: { items: ComingSoonItem[]; onOpen: (item: ComingSoonItem) => void }): JSX.Element {
  return (
    <>
      <h2 id="cral-soon-h" className="cr-overline">
        Coming soon
      </h2>
      <p className="cral-soon__line">On the way. We'll tell you when they open.</p>
      <div className="cral-soon__row">
        {items.map((x) => (
          <button key={x.key} type="button" className="cral-soon__item" aria-haspopup="dialog" onClick={() => onOpen(x)}>
            <Icon name={x.icon} size={18} />
            {x.label} <span className="cral-soon__notify">Notify me</span>
          </button>
        ))}
      </div>
    </>
  );
}
