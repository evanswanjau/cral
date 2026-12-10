import { useState, type CSSProperties } from "react";
import { fetchPartsQueue, type PartsQueueFilter } from "../../lib/parts-api.js";
import { NOUNS, PART_FILTERS, partItem } from "../../lib/queue-view.js";
import { usePageTitle } from "../../lib/use-page-title.js";
import { QueueList, useQueuePages } from "../../components/console/review/QueueList.js";

/**
 * The parts product queue (Phase 5 PT5 - docs/decisions/parts.md): a new
 * seller's first 20 products, waiting for a photo and listing check, plus
 * every product by status. On v2 (Phase 7 O2b): the shared Review list
 * frame, same call as v1 plus the cursor for "Show more". Not from a
 * canvas or preview screen.
 *
 * v1 pages still importing from here: `parts-orders/Queue` (`S`) until the
 * Orders PR. The parts case, reports and reviews moved to v2 in O2c2, so
 * `PRODUCT_STATUS` is gone (no importer left).
 */

export function Queue(): JSX.Element {
  usePageTitle("Parts");
  const [filter, setFilter] = useState<PartsQueueFilter>("open");
  const list = useQueuePages(["admin", "parts", "list", filter], (cursor) =>
    fetchPartsQueue(filter, cursor),
  );
  const now = new Date();
  return (
    <QueueList
      {...list.state}
      title="Parts"
      lede="A new seller's first 20 products wait here for a check of the photos and the listing. After that their products go on sale at once, and customers' reports come to the reports screen."
      links={[
        { to: "/parts/reviews", label: "Reviews" },
        { to: "/parts/reports", label: "Reported products" },
      ]}
      filters={PART_FILTERS}
      filter={filter}
      onFilter={setFilter}
      waitingFilter="open"
      noun={NOUNS.part}
      order="oldest first"
      items={list.rows.map((r) => partItem(r, now))}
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
  h1: {
    margin: "0 0 7px",
    font: "600 clamp(25px,3.4vw,32px)/1.1 Archivo,sans-serif",
    fontVariationSettings: "'wdth' 106",
    letterSpacing: "-.022em",
    color: "#1A1F2B",
  },
  lede: {
    margin: 0,
    font: "400 14px/1.55 'Instrument Sans',sans-serif",
    color: "#5A6373",
    maxWidth: 620,
  },
  link: {
    font: "600 13px/1 'Instrument Sans',sans-serif",
    color: "#0F23A8",
    textDecoration: "none",
  },
  filterBtn: {
    height: 34,
    padding: "0 13px",
    border: "1px solid",
    borderRadius: 999,
    font: "600 13px/1 'Instrument Sans',sans-serif",
    cursor: "pointer",
  },
  tableWrap: {
    background: "#FFFFFF",
    border: "1px solid #E4E7EC",
    borderRadius: "var(--r-lg)",
    overflow: "hidden",
  },
  rowGrid: {
    display: "grid",
    gridTemplateColumns: GRID,
    alignItems: "center",
    gap: "clamp(12px,1.6vw,20px)",
    padding: "15px 18px",
  },
  tableHead: { padding: "10px 18px", borderBottom: "1px solid #E4E7EC" },
  th: { font: "500 10px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#9AA2B0" },
  row: { borderBottom: "1px solid #F1F3F6", cursor: "pointer" },
  sub: {
    font: "400 13px/1.4 'Instrument Sans',sans-serif",
    color: "#5A6373",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  badge: {
    display: "inline-flex",
    alignItems: "center",
    padding: "2px 9px",
    border: "1px solid",
    borderRadius: 999,
    font: "600 10px/1.5 'IBM Plex Mono',monospace",
    letterSpacing: ".05em",
  },
  empty: {
    padding: "28px 18px",
    font: "400 13px/1.5 'Instrument Sans',sans-serif",
    color: "#838C9B",
  },
  foot: {
    padding: "13px 18px",
    font: "400 12px/1.4 'IBM Plex Mono',monospace",
    letterSpacing: ".04em",
    color: "#838C9B",
  },
} satisfies Record<string, CSSProperties>;
