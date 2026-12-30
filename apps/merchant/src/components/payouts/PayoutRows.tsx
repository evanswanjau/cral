import { formatKes } from "@cral/ui/v2";
import { ListTable, StatusPill, type ListColumn } from "@/components/list/ListTable";
import type { PayoutRunSummary, PayoutTile } from "../../lib/payouts-api.js";
import { itemsWords, payoutStatus, runDate, tileView } from "../../lib/payout-view.js";
import "../vehicles/vehicles.css";
import "./payouts.css";

/**
 * The Payouts list's parts on v2 (Phase 7 M8), props only: the three
 * tiles (API amounts and notes) and the history as the list table. Every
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

const items = (run: PayoutRunSummary) => itemsWords(run.line_count);
const pill = (run: PayoutRunSummary) => <StatusPill {...payoutStatus(run.status)} />;

const COLUMNS: ListColumn<PayoutRunSummary>[] = [
  { id: "ref", header: "Payout", width: 22, cell: (run) => run.ref },
  { id: "date", header: "Run date", width: 24, cell: (run) => runDate(run.run_date) },
  { id: "items", header: "Items", width: 14, quiet: true, cell: items },
  { id: "status", header: "Status", width: 20, cell: pill },
  { id: "net", header: "To you", width: 20, right: true, strong: true, cell: (run) => formatKes(run.net.amount) },
];

export function PayoutRows({ runs }: { runs: PayoutRunSummary[] }): JSX.Element {
  return (
    <ListTable
      label="Payout history"
      columns={COLUMNS}
      rows={runs}
      rowKey={(run) => run.id}
      href={(run) => `/payouts/${run.id}`}
      phone={(run) => ({
        title: `${formatKes(run.net.amount)} to you`,
        sub: `${runDate(run.run_date)} - ${items(run)}`,
        extra: run.ref,
        badge: pill(run),
      })}
    />
  );
}
