import { ListTable, StatusPill, type ListColumn } from "@/components/list/ListTable";
import { SERVICE_LABELS } from "../../lib/garage-api.js";
import type { GarageOrder } from "../../lib/garage-orders-api.js";
import { orderStatusView, rowMoney } from "../../lib/garage-jobs-view.js";
import { nairobiDay } from "../../lib/garage-view.js";

/**
 * Garage jobs and parts orders as the list table, props only. Money by
 * status only (`rowMoney`): what you keep once paid, the price while
 * unpaid, nothing once cancelled or refunded.
 */
const car = (o: GarageOrder) => (o.car ? `${o.car.year} ${o.car.make} ${o.car.model}` : "A car");
const what = (o: GarageOrder) => (o.kind === "part" ? o.part_name : o.service_type ? (SERVICE_LABELS[o.service_type] ?? o.service_type) : null) ?? "";
const pill = (o: GarageOrder) => <StatusPill {...orderStatusView(o)} />;

const COLUMNS: ListColumn<GarageOrder>[] = [
  { id: "car", header: "Car", width: 19, title: car, cell: car },
  { id: "what", header: "For", width: 16, title: what, cell: what },
  { id: "where", header: "Premises", width: 14, quiet: true, title: (o) => o.outlet?.name ?? "", cell: (o) => o.outlet?.name },
  { id: "ref", header: "Ref", width: 10, quiet: true, cell: (o) => o.ref },
  { id: "accepted", header: "Accepted", width: 9, quiet: true, cell: (o) => nairobiDay(o.created_at) },
  { id: "status", header: "Status", width: 14, cell: pill },
  { id: "money", header: "Amount", width: 18, right: true, strong: true, title: (o) => rowMoney(o) ?? "", cell: rowMoney },
];

export function OrderRows({ rows }: { rows: GarageOrder[] }): JSX.Element {
  return (
    <ListTable
      label="Accepted quotes"
      columns={COLUMNS}
      rows={rows}
      rowKey={(o) => o.id}
      href={(o) => `/garage/orders/${o.id}`}
      phone={(o) => ({
        title: car(o),
        sub: [o.ref, what(o), o.outlet?.name].filter(Boolean).join(" - "),
        extra: `Accepted ${nairobiDay(o.created_at)}`,
        money: rowMoney(o),
        badge: pill(o),
      })}
    />
  );
}
