import { Link } from "react-router-dom";
import { StatusBadge, formatKes } from "@cral/ui/v2";
import { CONDITION_SHORT, type PartsOverview, type Product } from "../../lib/parts-products-api.js";
import { productStatus, stockWords } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

/**
 * A parts seller's products as rows (Phase 7 M7a), props only. Each row is
 * a link. The price is what the customer pays; stock words come from the
 * API's `stock.state`. Not from a canvas file: v2 tokens.
 */
export function ProductRows({ rows }: { rows: Product[] }): JSX.Element {
  return (
    <ul className="m-vh__rows">
      {rows.map((p) => {
        const s = productStatus(p.status);
        return (
          <li key={p.id}>
            <Link to={`/products/${p.id}`} className="m-vh__row">
              <span className="m-vh__row-title">{p.title}</span>
              <span className="m-vh__row-status">
                <StatusBadge tone={s.tone} label={s.label} />
                <span className="m-pd__price">{formatKes(p.price.amount)}</span>
              </span>
              <span className="m-vh__row-line">{[p.category?.name, CONDITION_SHORT[p.condition], p.sku].filter(Boolean).join(" - ")}</span>
              <span className={p.stock.state === "ok" ? "m-vh__row-line" : "m-vh__row-line m-vh__row-line--warn"}>{stockWords(p.stock)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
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
