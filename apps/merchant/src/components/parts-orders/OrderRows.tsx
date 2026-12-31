import { ListTable, StatusPill, type ListColumn } from "@/components/list/ListTable";
import type { ShopOrder } from "../../lib/parts-products-api.js";
import { itemsLine, orderStatus, rowMoney } from "../../lib/parts-orders-view.js";
import { nairobiDay } from "../../lib/garage-view.js";

/**
 * A parts shop's store orders as the list table, props only. Money by
 * status only (`rowMoney`): what you keep while it counts, what was paid
 * while a problem is open, nothing once refunded.
 */
const how = (o: ShopOrder) => (o.fulfilment === "delivery" ? "You deliver" : "Customer collects");
const pill = (o: ShopOrder) => <StatusPill {...orderStatus(o)} />;

const COLUMNS: ListColumn<ShopOrder>[] = [
  { id: "ref", header: "Order", width: 11, cell: (o) => o.ref },
  { id: "items", header: "Items", width: 28, title: itemsLine, cell: itemsLine },
  { id: "how", header: "Handover", width: 14, quiet: true, cell: how },
  { id: "paid", header: "Paid on", width: 11, quiet: true, cell: (o) => (o.paid_at ? nairobiDay(o.paid_at) : "") },
  { id: "status", header: "Status", width: 16, cell: pill },
  { id: "money", header: "Amount", width: 20, right: true, strong: true, title: (o) => rowMoney(o) ?? "", cell: rowMoney },
];

export function OrderRows({ rows }: { rows: ShopOrder[] }): JSX.Element {
  return (
    <ListTable
      label="Parts orders"
      columns={COLUMNS}
      rows={rows}
      rowKey={(o) => o.id}
      href={(o) => `/parts-orders/${o.id}`}
      phone={(o) => ({
        title: o.ref,
        sub: itemsLine(o),
        extra: [how(o), o.paid_at ? `Paid ${nairobiDay(o.paid_at)}` : null].filter(Boolean).join(" - "),
        money: rowMoney(o),
        badge: pill(o),
      })}
    />
  );
}
