import { Link } from "react-router-dom";
import { Trash } from "@phosphor-icons/react/dist/ssr/Trash";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { formatMoney, photoSrc } from "../../lib/catalog-api.js";
import { cartByShop, cartCount, setCartQty, useCart } from "../../lib/parts-store-api.js";

/**
 * `/cart`: the parts cart (Phase 5 PT6), kept on this device. Grouped by
 * shop, because each shop delivers its own parts (or you collect them)
 * and each becomes its own order. Prices are what the customer saw when
 * adding; checkout (PT7, `/checkout`) re-reads price and stock. Not from a
 * canvas; built from tokens.ts.
 */
export function Cart(): JSX.Element {
  useSeo({ title: "Your cart", description: "Spare parts in your cart.", path: "/cart" });
  const cart = useCart();
  const groups = cartByShop(cart);
  const total = cart.reduce((n, l) => n + l.price.amount * l.qty, 0);
  const wrap = { maxWidth: 880, margin: "0 auto", padding: "clamp(20px,3vw,40px) 16px clamp(40px,6vw,72px)" } as const;

  if (!cart.length) {
    return (
      <div style={wrap}>
        <h1 style={{ margin: "0 0 10px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>Your cart is empty</h1>
        <p style={{ font: `400 15px/1.5 ${font.sans}`, color: color.neutral[600] }}>
          Find the part by name or part number, and check it fits your car.
        </p>
        <Link to="/parts" style={{ display: "inline-flex", alignItems: "center", height: 48, padding: "0 20px", borderRadius: 8, background: color.cruzBlue, color: "#FFFFFF", font: `600 15px/1 ${font.sans}`, textDecoration: "none" }}>
          Browse spare parts
        </Link>
      </div>
    );
  }

  return (
    <div style={wrap}>
      <h1 style={{ margin: "0 0 6px", font: `700 clamp(24px,3vw,32px)/1.1 ${font.display}`, color: color.ink }}>Your cart</h1>
      <p style={{ margin: "0 0 20px", font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>
        {cartCount(cart)} {cartCount(cart) === 1 ? "part" : "parts"} from {groups.length} {groups.length === 1 ? "shop" : "shops"}. Each shop
        sends its own parts, or you collect them; you choose at checkout.
      </p>

      <div style={{ display: "grid", gap: 16 }}>
        {groups.map((g) => (
          <section key={g.shop_id} style={{ border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF", overflow: "hidden" }}>
            <div style={{ padding: "12px 16px", borderBottom: `1px solid ${color.neutral[100]}`, font: `600 14px/1.3 ${font.sans}`, color: color.ink }}>
              {g.shop_name} <span style={{ fontWeight: 400, color: color.neutral[600] }}>· {g.shop_county}</span>
            </div>
            {g.lines.map((l) => (
              <div key={l.product_id} style={{ display: "flex", gap: 12, alignItems: "center", padding: "12px 16px", borderBottom: `1px solid ${color.neutral[100]}`, flexWrap: "wrap" }}>
                <div style={{ width: 56, height: 56, flex: "none", borderRadius: 8, background: color.neutral[100], overflow: "hidden" }}>
                  {l.photo_url && <img src={photoSrc(l.photo_url)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                </div>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <Link to={`/parts/p/${l.product_id}`} style={{ font: `600 14px/1.35 ${font.sans}`, color: color.ink, textDecoration: "none" }}>
                    {l.title}
                  </Link>
                  <div style={{ font: `400 13px/1.4 ${font.sans}`, color: color.neutral[600] }}>{formatMoney(l.price)} each</div>
                </div>
                <label style={{ display: "inline-flex", alignItems: "center", gap: 6, font: `600 13px/1 ${font.sans}` }}>
                  <span style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>Quantity of {l.title}</span>
                  <select
                    value={l.qty}
                    onChange={(e) => setCartQty(l.product_id, Number(e.target.value))}
                    style={{ height: 44, padding: "0 8px", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `500 14px/1 ${font.sans}` }}
                  >
                    {Array.from({ length: Math.max(l.max, l.qty) }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </label>
                <span style={{ width: 110, textAlign: "right", font: `600 14px/1 ${font.sans}`, color: color.ink, fontVariantNumeric: "tabular-nums" }}>
                  {formatMoney({ amount: l.price.amount * l.qty, currency: "KES" })}
                </span>
                <button
                  type="button"
                  aria-label={`Remove ${l.title}`}
                  onClick={() => setCartQty(l.product_id, 0)}
                  style={{ width: 44, height: 44, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "#FFFFFF", border: `1px solid ${color.neutral[200]}`, borderRadius: 8, cursor: "pointer" }}
                >
                  <Trash size={18} color="#A50E22" />
                </button>
              </div>
            ))}
          </section>
        ))}
      </div>

      <div style={{ marginTop: 20, padding: 16, border: `1px solid ${color.neutral[200]}`, borderRadius: 12, background: "#FFFFFF", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ font: `500 11px/1 ${font.mono}`, letterSpacing: ".08em", color: color.neutral[500] }}>PARTS</div>
          <div style={{ marginTop: 4, font: `700 24px/1 ${font.display}`, color: color.ink, fontVariantNumeric: "tabular-nums" }}>{formatMoney({ amount: total, currency: "KES" })}</div>
          <div style={{ marginTop: 4, font: `400 12.5px/1.4 ${font.sans}`, color: color.neutral[600] }}>Delivery, if you choose it, is added at checkout.</div>
        </div>
        <Link
          to="/checkout"
          style={{ display: "inline-flex", alignItems: "center", height: 48, padding: "0 22px", borderRadius: 8, background: color.cruzBlue, color: "#FFFFFF", font: `600 15px/1 ${font.sans}`, textDecoration: "none" }}
        >
          Check out
        </Link>
      </div>
    </div>
  );
}
