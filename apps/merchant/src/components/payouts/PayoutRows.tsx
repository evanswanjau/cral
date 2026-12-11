import { Link } from "react-router-dom";
import { StatusBadge, formatKes } from "@cral/ui/v2";
import type { PayoutRunSummary, PayoutTile } from "../../lib/payouts-api.js";
import { itemsWords, payoutStatus, runDate, tileView } from "../../lib/payout-view.js";
import "../vehicles/vehicles.css";
import "./payouts.css";

/**
 * The Payouts list's parts on v2 (Phase 7 M8), props only: the three
 * tiles (API amounts and notes) and the history rows, each a link. Every
 * figure is an API field through `formatKes`; nothing is summed here.
 * Not from a canvas file: v2 tokens.
 */

export function PayoutTiles({ tiles }: { tiles: PayoutTile[] }): JSX.Element {
  return (
    <dl className="m-pay-tiles">
      {tiles.map((t) => {
        const v = tileView(t);
        return (
          <div key={v.key} className="m-pay-tile">
            <dt>{v.label}</dt>
            <dd>
              <span className="m-pay-tile__amount">{v.amount}</span>
              {v.note && <span className="m-pay-tile__note">{v.note}</span>}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

export function PayoutRows({ runs }: { runs: PayoutRunSummary[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {runs.map((run) => {
        const s = payoutStatus(run.status);
        return (
          <li key={run.id}>
            <Link to={`/payouts/${run.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{run.ref}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                <span className="m-pay__net">{formatKes(run.net.amount)} to you</span>
              </span>
              <span className="m-vh__row-line">
                {runDate(run.run_date)} - {itemsWords(run.line_count)}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
