import { ListTable, StatusPill, WARN, type ListColumn } from "@/components/list/ListTable";
import type { VehicleSummary } from "../../lib/vehicles-api.js";
import { docsWords, plateWords, rateWords, vehicleMeta, vehicleStatus } from "../../lib/vehicle-view.js";

/**
 * The merchant's vehicles as the list table, props only so they render in
 * a node test. "Verified" only from the API's `verification_badge`; rates
 * in shillings, never a percentage.
 */
const name = (v: VehicleSummary) => `${v.make} ${v.model}`;
const pills = (v: VehicleSummary) => (
  <span className="flex flex-wrap justify-end gap-1 min-[1280px]:flex-nowrap min-[1280px]:justify-start">
    <StatusPill {...vehicleStatus(v.status)} />
    {v.verification_badge === "active" && <StatusPill tone="verified" label="Verified" />}
  </span>
);

const COLUMNS: ListColumn<VehicleSummary>[] = [
  { id: "name", header: "Vehicle", width: 18, title: name, cell: name },
  { id: "plate", header: "Plate", width: 11, title: plateWords, cell: plateWords },
  { id: "meta", header: "Details", width: 29, quiet: true, title: vehicleMeta, cell: vehicleMeta },
  { id: "docs", header: "Documents", width: 14, title: docsWords, cell: (v) => <span className={v.doc_has_issue ? WARN : "text-muted-foreground"}>{docsWords(v)}</span> },
  { id: "status", header: "Status", width: 13, cell: pills },
  { id: "rate", header: "Rate", width: 15, right: true, strong: true, title: rateWords, cell: rateWords },
];

export function VehicleRows({ rows, label = "Vehicles" }: { rows: VehicleSummary[]; label?: string }): JSX.Element {
  return (
    <ListTable
      label={label}
      columns={COLUMNS}
      rows={rows}
      rowKey={(v) => v.id}
      href={(v) => `/vehicles/${v.id}`}
      phone={(v) => ({
        title: name(v),
        sub: `${plateWords(v)} - ${rateWords(v)}`,
        extra: vehicleMeta(v),
        warn: v.doc_has_issue ? docsWords(v) : null,
        badge: pills(v),
      })}
    />
  );
}
