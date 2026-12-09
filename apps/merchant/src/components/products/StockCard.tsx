import { Button, Skeleton } from "@cral/ui/v2";
import type { Movement, Product } from "../../lib/parts-products-api.js";
import { moveWords, stockWords } from "../../lib/product-view.js";
import "../vehicles/vehicles.css";
import "./products.css";

/**
 * A product's stock on v2 (Phase 7 M7a), props only: the API's numbers
 * and its movement history, every page through the cursor (v1 stopped at
 * 20). Not from a canvas file: v2 tokens.
 */
export function StockCard({
  p,
  moves,
  loading,
  failed,
  hasMore,
  loadingMore,
  moreFailed,
  online,
  onRetry,
  onMore,
}: {
  p: Product;
  /** Every loaded movement, newest first; undefined until the first page lands. */
  moves: Movement[] | undefined;
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  moreFailed: boolean;
  online: boolean;
  onRetry: () => void;
  onMore: () => void;
}): JSX.Element {
  const facts: [string, number][] = [
    ["On hand", p.stock.on_hand],
    ["Held for customers paying", p.stock.reserved],
    ["Available to sell", p.stock.available],
    ["Flag at or below", p.stock.low_stock_threshold],
  ];
  return (
    <section className="m-vh-card">
      <div className="m-vh-card__head">
        <h2 className="m-vh-card__title">Stock</h2>
        <span className={p.stock.state === "ok" ? "m-vh__muted" : "m-vh__muted m-vh__row-line--warn"}>{stockWords(p.stock)}</span>
      </div>
      <dl className="m-vh-spec">
        {facts.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3 className="m-vh-card__title">Stock history</h3>
      {moves === undefined ? (
        loading ? (
          <Skeleton h={44} r={8} />
        ) : failed ? (
          <div className="m-vh__foot">
            <p className="m-vh__muted">Couldn't load the stock history.</p>
            <Button variant="secondary" size="sm" disabled={!online} onClick={onRetry}>
              Try again
            </Button>
          </div>
        ) : (
          <p className="m-vh__muted">You're offline. The stock history loads when you're back.</p>
        )
      ) : moves.length === 0 ? (
        <p className="m-vh__muted">No changes yet.</p>
      ) : (
        <ul className="m-pd-moves">
          {moves.map((m) => {
            const w = moveWords(m);
            return (
              <li key={m.id}>
                <span>
                  <span className="m-pd-moves__what">{w.what}</span>
                  <br />
                  <span className="m-pd-moves__when">{w.when}</span>
                </span>
                <span className={w.down ? "m-pd-moves__change is-down" : "m-pd-moves__change"}>{w.change}</span>
              </li>
            );
          })}
        </ul>
      )}
      {moreFailed && (
        <p className="m-vh__error" role="alert">
          Couldn't load more of the history. Try again.
        </p>
      )}
      {moves !== undefined && hasMore && (
        <Button variant="secondary" size="sm" className="m-vh__more" loading={loadingMore} disabled={!online} onClick={onMore}>
          Show more
        </Button>
      )}
    </section>
  );
}
