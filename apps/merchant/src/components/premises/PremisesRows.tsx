import { ListTable, StatusPill, WARN, type ListColumn } from "@/components/list/ListTable";
import { MIN_PHOTOS, type Outlet } from "../../lib/outlets-api.js";
import { outletStatus, servicesWords, visitWords } from "../../lib/premises-view.js";

/**
 * The merchant's premises as the list table, props only. The visit words
 * read only a visit CRAL recorded; no tick, no "verified".
 */
const fewPhotos = (o: Outlet) => o.photos.length < MIN_PHOTOS;
const photos = (o: Outlet) => `${o.photos.length} ${o.photos.length === 1 ? "photo" : "photos"}`;
const noServices = (o: Outlet) => o.kind === "garage" && o.service_types.length === 0;
const where = (o: Outlet) => `${o.county} - ${o.address}`;
const pill = (o: Outlet) => <StatusPill {...outletStatus(o)} />;

const COLUMNS: ListColumn<Outlet>[] = [
  { id: "name", header: "Name", width: 20, title: (o) => o.name, cell: (o) => o.name },
  { id: "where", header: "Where", width: 22, title: where, cell: where },
  { id: "services", header: "Offers", width: 18, title: servicesWords, cell: (o) => <span className={noServices(o) ? WARN : "text-muted-foreground"}>{servicesWords(o)}</span> },
  { id: "photos", header: "Photos", width: 10, cell: (o) => <span className={fewPhotos(o) ? WARN : "text-muted-foreground"}>{photos(o)}</span> },
  { id: "visit", header: "CRAL visit", width: 16, quiet: true, title: visitWords, cell: visitWords },
  { id: "status", header: "Status", width: 14, cell: pill },
];

export function PremisesRows({ rows }: { rows: Outlet[] }): JSX.Element {
  return (
    <ListTable
      label="Your premises"
      columns={COLUMNS}
      rows={rows}
      rowKey={(o) => o.id}
      href={(o) => `/premises/${o.id}`}
      phone={(o) => ({
        title: o.name,
        sub: where(o),
        extra: [noServices(o) ? null : servicesWords(o), visitWords(o)].filter(Boolean).join(" - "),
        warn: [noServices(o) ? servicesWords(o) : null, fewPhotos(o) ? photos(o) : null].filter(Boolean).join(" - ") || null,
        badge: pill(o),
      })}
    />
  );
}
