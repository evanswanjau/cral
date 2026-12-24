import { ListTable, StatusPill, WARN, type ListColumn } from "@/components/list/ListTable";
import { DriverAvatar } from "../driver/DriverPhoto.js";
import type { Driver } from "../../lib/drivers-api.js";
import { driverRateWords, driverStatus, licenceWords } from "../../lib/driver-view.js";
import "./drivers.css";

/**
 * The merchant's drivers as the list table, props only. Rates in
 * shillings, never a percentage; the photo is not reviewed, so nothing
 * here calls it verified.
 */
const name = (d: Driver) => `${d.full_name}${d.is_account_holder ? " - you" : ""}`;
const docs = (d: Driver) => `${d.doc_count} of 3 documents`;
const pill = (d: Driver) => <StatusPill {...driverStatus(d)} />;
const avatar = (d: Driver, size: number) => <DriverAvatar driverId={d.id} photoId={d.photo_id} name={d.full_name} size={size} />;

const COLUMNS: ListColumn<Driver>[] = [
  {
    id: "name",
    header: "Driver",
    width: 21,
    title: name,
    cell: (d) => (
      <span className="flex items-center gap-2.5">
        {avatar(d, 28)}
        <span className="min-w-0 truncate">{name(d)}</span>
      </span>
    ),
  },
  { id: "county", header: "County", width: 9, cell: (d) => d.county },
  { id: "licence", header: "Licence", width: 15, title: (d) => `${d.licence_number} - ${licenceWords(d)}`, cell: (d) => <span className={d.licence_expired ? WARN : undefined}>{licenceWords(d)}</span> },
  { id: "docs", header: "Documents", width: 12, cell: (d) => <span className={d.doc_count < 3 ? WARN : "text-muted-foreground"}>{docs(d)}</span> },
  { id: "status", header: "Status", width: 13, cell: pill },
  { id: "rate", header: "Rate", width: 30, right: true, strong: true, title: driverRateWords, cell: driverRateWords },
];

export function DriverRows({ rows }: { rows: Driver[] }): JSX.Element {
  return (
    <ListTable
      label="Drivers"
      columns={COLUMNS}
      rows={rows}
      rowKey={(d) => d.id}
      href={(d) => `/drivers/${d.id}`}
      phone={(d) => ({
        lead: avatar(d, 44),
        title: name(d),
        sub: driverRateWords(d),
        extra: `${d.county} - licence ${d.licence_number}`,
        warn: [d.doc_count < 3 ? docs(d) : null, d.licence_expired ? licenceWords(d) : null].filter(Boolean).join(" - ") || null,
        badge: pill(d),
      })}
    />
  );
}
