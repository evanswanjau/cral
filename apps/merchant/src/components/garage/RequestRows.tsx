import { ListTable, StatusPill, type ListColumn } from "@/components/list/ListTable";
import { requestTitle, type GarageRequest } from "../../lib/garage-api.js";
import { nairobiDay, requestStatus, rowMoney } from "../../lib/garage-view.js";

/**
 * Quote requests as the list table, props only. Money is the total quoted,
 * only while the quote is out or accepted.
 */
const car = (r: GarageRequest) => (r.car ? `${r.car.year} ${r.car.make} ${r.car.model}` : "A car");
const what = (r: GarageRequest) => `${requestTitle(r)} - ${r.description}`;
const pill = (r: GarageRequest) => <StatusPill {...requestStatus(r)} />;

const COLUMNS: ListColumn<GarageRequest>[] = [
  { id: "car", header: "Car", width: 19, title: car, cell: car },
  { id: "what", header: "Asked for", width: 27, title: what, cell: what },
  { id: "where", header: "Premises", width: 15, quiet: true, title: (r) => r.outlet?.name ?? r.county, cell: (r) => r.outlet?.name ?? r.county },
  { id: "asked", header: "Asked on", width: 9, quiet: true, cell: (r) => nairobiDay(r.created_at) },
  { id: "status", header: "Status", width: 14, cell: pill },
  { id: "money", header: "Amount", width: 16, right: true, strong: true, title: (r) => rowMoney(r) ?? "", cell: rowMoney },
];

export function RequestRows({ rows }: { rows: GarageRequest[] }): JSX.Element {
  return (
    <ListTable
      label="Quote requests"
      columns={COLUMNS}
      rows={rows}
      rowKey={(r) => r.id}
      href={(r) => `/garage/requests/${r.id}`}
      phone={(r) => ({
        title: car(r),
        sub: what(r),
        extra: [r.outlet?.name, r.county, `Asked ${nairobiDay(r.created_at)}`].filter(Boolean).join(" - "),
        money: rowMoney(r),
        badge: pill(r),
      })}
    />
  );
}
