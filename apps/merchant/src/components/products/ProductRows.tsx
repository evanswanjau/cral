import { Link } from "react-router-dom";
import { formatKes } from "@cral/ui/v2";
import { ListTable, StatusPill, WARN, type ListColumn } from "@/components/list/ListTable";
import { CONDITION_SHORT, type PartsOverview, type Product } from "../../lib/parts-products-api.js";
import { productStatus, stockWords } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

/**
 * A parts seller's products as the list table, props only. The price is
 * what the customer pays; stock words come from the API's `stock.state`.
 */
const pill = (p: Product) => <StatusPill {...productStatus(p.status)} />;

const COLUMNS: ListColumn<Product>[] = [
  { id: "title", header: "Product", width: 25, title: (p) => p.title, cell: (p) => p.title },
  { id: "category", header: "Category", width: 14, quiet: true, title: (p) => p.category?.name ?? "", cell: (p) => p.category?.name },
  { id: "condition", header: "Condition", width: 13, quiet: true, cell: (p) => CONDITION_SHORT[p.condition] },
  { id: "sku", header: "SKU", width: 11, quiet: true, title: (p) => p.sku ?? "", cell: (p) => p.sku },
  { id: "stock", header: "Stock", width: 12, cell: (p) => <span className={p.stock.state === "ok" ? undefined : WARN}>{stockWords(p.stock)}</span> },
  { id: "status", header: "Status", width: 12, cell: pill },
  { id: "price", header: "Price", width: 13, right: true, strong: true, cell: (p) => formatKes(p.price.amount) },
];

export function ProductRows({ rows }: { rows: Product[] }): JSX.Element {
  return (
    <ListTable
      label="Products"
      columns={COLUMNS}
      rows={rows}
      rowKey={(p) => p.id}
      href={(p) => `/products/${p.id}`}
      phone={(p) => ({
        title: p.title,
        sub: [p.category?.name, CONDITION_SHORT[p.condition], p.sku].filter(Boolean).join(" - "),
        extra: p.stock.state === "ok" ? stockWords(p.stock) : null,
        warn: p.stock.state === "ok" ? null : stockWords(p.stock),
        money: formatKes(p.price.amount),
        badge: pill(p),
      })}
    />
  );
}

/**
 * The seller's numbers (PT9), each counted by the API from real rows:
 * what completed orders this month leave the seller, orders paid or in
 * progress, open problems, stock states, best sellers by units in 30 days.
 * Shillings only; never "paid" or "earned" (payout runs pay it later).
 */
export function OverviewTiles({ o }: { o: PartsOverview }): JSX.Element {
  const tiles: { k: string; v: string; to?: string }[] = [
    { k: "From orders done this month", v: formatKes(o.take_home_this_month.amount) },
    // The API counts paid and in-progress orders: some are already sent.
    { k: "To hand over", v: String(o.orders_to_send), to: "/parts-orders" },
    { k: "Open problems", v: String(o.open_problems), to: "/parts-orders" },
    { k: "Low or out of stock", v: `${o.low_stock} low - ${o.out_of_stock} out` },
  ];
  return (
    <section aria-label="Your numbers" className="m-pd-overview">
      <ul className="m-pd-tiles">
        {tiles.map((t) => (
          <li key={t.k}>
            {t.to ? (
              <Link to={t.to} className="m-pd-tile">
                <span className="m-pd-tile__k">{t.k}</span>
                <span className="m-pd-tile__v">{t.v}</span>
              </Link>
            ) : (
              <div className="m-pd-tile">
                <span className="m-pd-tile__k">{t.k}</span>
                <span className="m-pd-tile__v">{t.v}</span>
              </div>
            )}
          </li>
        ))}
      </ul>
      {o.best_sellers_30d.length > 0 && (
        <p className="m-vh__muted">Best sellers, last 30 days: {o.best_sellers_30d.map((b) => `${b.title} (${b.units} sold)`).join(", ")}</p>
      )}
    </section>
  );
}
