import { useState, type CSSProperties } from "react";
import { fetchSaleQueue, type SaleQueueFilter, type SaleStatus } from "../../lib/sales-api.js";
import { NOUNS, SALE_FILTERS, saleItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The sale-listing queue (Phase 6 CS2 - docs/decisions/car-sales.md): cars
 * merchants want to sell, waiting for a logbook and photo check. On v2
 * (Phase 7 O2b): the shared Review list frame, same call as v1 plus the
 * cursor for "Show more". Not from a canvas or preview screen.
 *
 * v1 pages still importing from here until O2d: `sales/Case`
 * (`SALE_STATUS`), `sales/Disputes` and `sales/Reports` (`S`,
 * `SALE_STATUS`), `sales/Money` and `sales/Viewings` (`S`).
 */

/** v1 badge map, kept for this queue's v1 pages until they move to v2 (O2c / O2d). */
export const SALE_STATUS: Record<SaleStatus, { label: string; bg: string; border: string; fg: string }> = {
  pending: { label: "NEEDS REVIEW", bg: "#FFF3DB", border: "#F5D9A3", fg: "#8A5200" },
  review: { label: "WITH A REVIEWER", bg: "#E1F1FA", border: "#A9D6EE", fg: "#075D93" },
  action: { label: "CHANGES SENT", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  rejected: { label: "REJECTED", bg: "#FDE7EA", border: "#F7BDC5", fg: "#A50E22" },
  live: { label: "LIVE", bg: "#DDF3E9", border: "#A8DEC7", fg: "#076945" },
  paused: { label: "PAUSED", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  sold: { label: "SOLD", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  withdrawn: { label: "WITHDRAWN", bg: "#F1F3F6", border: "#CDD2DA", fg: "#5A6373" },
  held: { label: "SALE DISPUTED", bg: "#FFF3DB", border: "#F5D9A3", fg: "#8A5200" },
};

export function Queue(): JSX.Element {
  usePageTitle("Car sales");
  const [filter, setFilter] = useState<SaleQueueFilter>("open");
  const list = useQueuePages(["admin", "sales", "list", filter], (cursor) => fetchSaleQueue(filter, cursor));
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Car sales"
      lede="Cars merchants list for sale. Compare the logbook with the listing and the account, and check the photos are of this car, before it goes live."
      links={[
        { to: "/sales/disputes", label: "Sales and disputes" },
        { to: "/sales/money", label: "Sales money" },
        { to: "/sales/viewings", label: "Viewing requests" },
        { to: "/sales/reports", label: "Reported listings" },
      ]}
      filters={SALE_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.sale}
      order="oldest first"
      items={list.rows.map((r) => saleItem(r, now))}
      total={list.first?.total ?? null}
    />
  );
}

/**
 * v1 list styles, kept only because v1 pages still import them (see the
 * file comment). Not used by the list itself; removed with the last importer.
 */
const GRID = "minmax(0,1.4fr) minmax(0,1fr) 120px 150px 14px";

export const S = {
  h1: { margin: "0 0 7px", font: "600 clamp(25px,3.4vw,32px)/1.1 Archivo,sans-serif", fontVariationSettings: "'wdth' 106", letterSpacing: "-.022em", color: "#1A1F2B" },
  lede: { margin: 0, font: "400 14px/1.55 'Instrument Sans',sans-serif", color: "#5A6373", maxWidth: 620 },
  link: { font: "600 13px/1 'Instrument Sans',sans-serif", color: "#0F23A8", textDecoration: "none" },
  filterBtn: { height: 34, padding: "0 13px", border: "1px solid", borderRadius: 999, font: "600 13px/1 'Instrument Sans',sans-serif", cursor: "pointer" },
  tableWrap: { background: "#FFFFFF", border: "1px solid #E4E7EC", borderRadius: "var(--r-lg)", overflow: "hidden" },
  rowGrid: { display: "grid", gridTemplateColumns: GRID, alignItems: "center", gap: "clamp(12px,1.6vw,20px)", padding: "15px 18px" },
  tableHead: { padding: "10px 18px", borderBottom: "1px solid #E4E7EC" },
  th: { font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#9AA2B0" },
  row: { borderBottom: "1px solid #F1F3F6", cursor: "pointer" },
  sub: { font: "400 13px/1.4 'Instrument Sans',sans-serif", color: "#5A6373", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  badge: { display: "inline-flex", alignItems: "center", padding: "2px 9px", border: "1px solid", borderRadius: 999, font: "600 10px/1.5 'IBM Plex Mono',monospace", letterSpacing: ".05em" },
  empty: { padding: "28px 18px", font: "400 13px/1.5 'Instrument Sans',sans-serif", color: "#838C9B" },
  foot: { padding: "13px 18px", font: "400 12px/1.4 'IBM Plex Mono',monospace", letterSpacing: ".04em", color: "#838C9B" },
} satisfies Record<string, CSSProperties>;
