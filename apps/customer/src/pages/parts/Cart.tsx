import { Link } from "react-router-dom";
import { EmptyState, IconButton, Select, formatKes } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { photoSrc } from "../../lib/catalog-api.js";
import { cartByShop, cartCount, setCartQty, useCart } from "../../lib/parts-store-api.js";
import "../../components/account/account.css";
import "../../components/garage/garage.css";
import "../../components/parts/store.css";

/**
 * `/cart`: the parts cart (Phase 5 PT6), kept on this device, on v2 in
 * Phase 7 C7b1. Grouped by shop, because each shop sends its own parts
 * (or you collect them) and each becomes its own order. Prices are what
 * the customer saw when adding; checkout re-reads price and stock and
 * shows any change before the prompt. Behind the launch switch (R2).
 * Not from a canvas file.
 */
export function Cart(): JSX.Element {
  useSeo({ title: "Your cart", description: "Spare parts in your cart.", path: "/cart" });
  const cart = useCart();
  const groups = cartByShop(cart);
  const total = cart.reduce((n, l) => n + l.price.amount * l.qty, 0);
  const n = cartCount(cart);

  if (!cart.length) {
    return (
      <div className="cral-acct">
        <h1 className="cr-title cral-acct__h">Your cart</h1>
        <EmptyState
          title="Your cart is empty"
          action={
            <Link to="/parts" className="cr-btn cr-btn--primary cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Browse spare parts</span>
              </span>
            </Link>
          }
        >
          Find the part by name or part number, and check it fits your car.
        </EmptyState>
      </div>
    );
  }

  return (
    <div className="cral-acct">
      <div>
        <h1 className="cr-title cral-acct__h">Your cart</h1>
        <p className="cral-acct__lede">
          {n} {n === 1 ? "part" : "parts"} from {groups.length} {groups.length === 1 ? "shop" : "shops"}. Each shop sends its own, or you collect them;
          you choose at checkout.
        </p>
      </div>
      {groups.map((g) => (
        <section key={g.shop_id} className="cral-shop" aria-labelledby={`cart-${g.shop_id}`}>
          <h2 id={`cart-${g.shop_id}`} className="cral-shop__head">
            {g.shop_name} <span className="cral-shop__county">· {g.shop_county}</span>
          </h2>
          {g.lines.map((l) => (
            <div key={l.product_id} className="cral-shop__line">
              {l.photo_url ? <img className="cral-shop__thumb" src={photoSrc(l.photo_url)} alt="" /> : <span className="cral-shop__thumb" aria-hidden="true" />}
              <div className="cral-shop__what">
                <Link to={`/parts/p/${l.product_id}`} className="cral-shop__title">
                  {l.title}
                </Link>
                <p className="cral-shop__meta">{formatKes(l.price.amount)} each</p>
              </div>
              <div className="cral-shop__qty">
                <Select
                  label="Qty"
                  aria-label={`Quantity of ${l.title}`}
                  value={String(l.qty)}
                  onChange={(e) => setCartQty(l.product_id, Number(e.target.value))}
                  options={Array.from({ length: Math.max(l.max, l.qty) }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
                />
              </div>
              <span className="cral-shop__sum">{formatKes(l.price.amount * l.qty)}</span>
              <IconButton icon="x" label={`Remove ${l.title}`} onClick={() => setCartQty(l.product_id, 0)} />
            </div>
          ))}
        </section>
      ))}
      <div className="cral-sum">
        <div>
          <p className="cral-quote__kicker">Parts</p>
          <p className="cral-sum__amount">{formatKes(total)}</p>
          <p className="cral-shop__meta">Delivery, if you choose it, is added at checkout.</p>
        </div>
        <Link to="/checkout" className="cr-btn cr-btn--primary cr-btn--lg">
          <span className="cr-btn__face">
            <span className="cr-btn__label">Check out</span>
          </span>
        </Link>
      </div>
    </div>
  );
}
