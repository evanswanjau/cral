import { formatKes } from "@cral/ui/v2";
import { ListTable, StatusPill, WARN, type ListColumn } from "@/components/list/ListTable";
import { MIN_SALE_PHOTOS, type SaleListing } from "../../lib/sales-api.js";
import { saleMeta, saleStatus } from "../../lib/sale-view.js";

/** The merchant's cars for sale as the list table, props only. Shilling prices only. */
const car = (l: SaleListing) => `${l.year} ${l.make} ${l.model}`;
const fewPhotos = (l: SaleListing) => l.photos.length < MIN_SALE_PHOTOS;
const photos = (l: SaleListing) => `${l.photos.length} ${l.photos.length === 1 ? "photo" : "photos"}`;
const pill = (l: SaleListing) => <StatusPill {...saleStatus(l.status)} />;

const COLUMNS: ListColumn<SaleListing>[] = [
  { id: "car", header: "Car", width: 26, title: car, cell: car },
  { id: "meta", header: "Where and mileage", width: 23, quiet: true, title: saleMeta, cell: saleMeta },
  { id: "photos", header: "Photos", width: 11, cell: (l) => <span className={fewPhotos(l) ? WARN : "text-muted-foreground"}>{photos(l)}</span> },
  { id: "ref", header: "Ref", width: 11, quiet: true, cell: (l) => l.ref },
  { id: "status", header: "Status", width: 14, cell: pill },
  { id: "price", header: "Price", width: 15, right: true, strong: true, cell: (l) => formatKes(l.asking_price.amount) },
];

export function SaleRows({ rows }: { rows: SaleListing[] }): JSX.Element {
  return (
    <ListTable
      label="Cars for sale"
      columns={COLUMNS}
      rows={rows}
      rowKey={(l) => l.id}
      href={(l) => `/sales/${l.id}`}
      phone={(l) => ({
        title: car(l),
        sub: `${saleMeta(l)} - ${l.ref}`,
        warn: fewPhotos(l) ? photos(l) : null,
        money: formatKes(l.asking_price.amount),
        badge: pill(l),
      })}
    />
  );
}
