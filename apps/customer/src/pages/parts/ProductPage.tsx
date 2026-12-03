import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ShoppingCart } from "@phosphor-icons/react/dist/ssr/ShoppingCart";
import { Flag } from "@phosphor-icons/react/dist/ssr/Flag";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { formatMoney, photoSrc } from "../../lib/catalog-api.js";
import { ProductReviews, RatingLine } from "../../components/parts/Reviews.js";
import { CONDITION_LABEL, addToCart, cartCount, getProduct, reportProduct, useCart, type Product } from "../../lib/parts-store-api.js";
import { SampleNotice } from "../../components/site/SampleTag.js";

/**
 * `/parts/p/:id`: one part (Phase 5 PT6). Photos, price, the seller's
 * condition and fitment shown as the seller's claims, part numbers, stock,
 * the shop (name, county, and CRAL's recorded visit date when there is
 * one), its delivery fees and free pickup, add to cart, and report.
 *
 * Not from a canvas; built from tokens.ts and the car page's layout.
 */

const REASONS: { value: string; label: string }[] = [
  { value: "counterfeit", label: "Looks counterfeit" },
  { value: "misleading", label: "The listing is misleading" },
  { value: "wrong_category", label: "Wrong category" },
  { value: "prohibited", label: "Shouldn't be sold" },
  { value: "other", label: "Something else" },
];

function visitedWords(iso: string): string {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-KE", { day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Nairobi" });
}

function Fact({ k, v }: { k: string; v: string }): JSX.Element {
  return (
    <div>
      <div style={{ font: `500 10.5px/1 ${font.mono}`, letterSpacing: ".08em", color: color.neutral[500], marginBottom: 5 }}>{k}</div>
      <div style={{ font: `400 14px/1.45 ${font.sans}`, color: color.ink }}>{v}</div>
    </div>
  );
}

function Report({ p }: { p: Product }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const send = useMutation({ mutationFn: () => reportProduct(p.id, reason, details.trim() || null) });

  if (send.isSuccess) {
    return <p style={{ margin: 0, font: `400 13px/1.5 ${font.sans}`, color: color.neutral[600] }}>Thanks. CRAL will look at this listing.</p>;
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => (signedIn ? setOpen(true) : navigate(`/sign-in?next=${encodeURIComponent(`/parts/p/${p.id}`)}`))}
        style={{ display: "inline-flex", alignItems: "center", gap: 6, padding: 0, background: "none", border: "none", font: `600 13px/1 ${font.sans}`, color: color.neutral[600], cursor: "pointer" }}
      >
        <Flag size={14} aria-hidden="true" />
        Report this listing
      </button>
    );
  }
  return (
    <div style={{ display: "grid", gap: 10, padding: 14, border: `1px solid ${color.neutral[200]}`, borderRadius: 10 }}>
      <label style={{ display: "grid", gap: 6, font: `600 13px/1.3 ${font.sans}`, color: color.ink }}>
        What's wrong?
        <select value={reason} onChange={(e) => setReason(e.target.value)} style={{ height: 44, padding: "0 10px", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 14px/1 ${font.sans}` }}>
          <option value="">Pick one</option>
          {REASONS.map((r) => (
            <option key={r.value} value={r.value}>
              {r.label}
            </option>
          ))}
        </select>
      </label>
      <textarea
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        rows={3}
        maxLength={1000}
        placeholder="Anything CRAL should know (optional). The seller won't see who reported."
        style={{ padding: 10, border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `400 14px/1.45 ${font.sans}` }}
      />
      {send.error && (
        <p role="alert" style={{ margin: 0, font: `400 13px/1.4 ${font.sans}`, color: "#A50E22" }}>
          {send.error instanceof ApiClientError ? send.error.message : "That didn't send. Try again."}
        </p>
      )}
      <div style={{ display: "flex", gap: 8 }}>
        <button
          type="button"
          disabled={!reason || send.isPending}
          onClick={() => send.mutate()}
          style={{ height: 40, padding: "0 16px", background: color.cruzBlue, color: "#FFFFFF", border: "none", borderRadius: 8, font: `600 14px/1 ${font.sans}`, cursor: "pointer", opacity: reason ? 1 : 0.5 }}
        >
          Send report
        </button>
        <button type="button" onClick={() => setOpen(false)} style={{ height: 40, padding: "0 14px", background: "#FFFFFF", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `600 14px/1 ${font.sans}`, cursor: "pointer" }}>
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ProductPage(): JSX.Element {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: p, isLoading, error } = useQuery({ queryKey: ["parts", "product", id], queryFn: () => getProduct(id!), enabled: !!id });
  const cart = useCart();
  const [photo, setPhoto] = useState(0);
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);

  useSeo({
    title: p ? `${p.title}${p.brand ? `, ${p.brand}` : ""}` : "Spare part",
    description: p ? `${p.title} from ${p.shop.name}, ${p.shop.county}. ${CONDITION_LABEL[p.condition]}.` : "A spare part on CRAL.",
    path: `/parts/p/${id ?? ""}`,
  });

  const wrap = { maxWidth: 1120, margin: "0 auto", padding: "clamp(16px,2.6vw,28px) 16px clamp(40px,6vw,72px)" } as const;
  if (isLoading) return <div style={wrap}>Loading…</div>;
  if (error || !p) {
    return (
      <div style={wrap}>
        <h1 style={{ font: `700 24px/1.2 ${font.display}`, color: color.ink }}>That part isn't on sale.</h1>
        <Link to="/parts" style={{ color: color.cruzBlue, fontWeight: 600 }}>Back to spare parts</Link>
      </div>
    );
  }

  const inCart = cart.find((l) => l.product_id === p.id)?.qty ?? 0;
  const max = Math.max(0, Math.min(p.max_per_order, 20) - inCart);
  const current = p.photos[photo] ?? p.photos[0];
  const fee = (m: { amount: number } | null, where: string) =>
    m === null ? `No delivery ${where}` : m.amount === 0 ? `Free delivery ${where}` : `${formatMoney({ amount: m.amount, currency: "KES" })} delivery ${where}`;

  return (
    <div style={wrap}>
      <button type="button" onClick={() => navigate(-1)} style={{ padding: 0, marginBottom: 14, background: "none", border: "none", font: `600 13px/1 ${font.sans}`, color: color.neutral[600], cursor: "pointer" }}>
        ← Back
      </button>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,420px),1fr))", gap: "clamp(20px,3vw,40px)", alignItems: "start" }}>
        <div>
          <div style={{ position: "relative", aspectRatio: "1 / 1", background: "#FFFFFF", border: `1px solid ${color.neutral[200]}`, borderRadius: 14, overflow: "hidden" }}>
            {current ? (
              <img src={photoSrc(current.url)} alt={p.title} style={{ width: "100%", height: "100%", objectFit: "contain" }} />
            ) : (
              <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", font: `500 11px/1 ${font.mono}`, color: color.neutral[400] }}>NO PHOTO</span>
            )}
          </div>
          {p.photos.length > 1 && (
            <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              {p.photos.map((ph, i) => (
                <button
                  key={ph.id}
                  type="button"
                  aria-label={`Photo ${i + 1}`}
                  onClick={() => setPhoto(i)}
                  style={{ width: 64, height: 64, padding: 0, border: `2px solid ${i === photo ? color.cruzBlue : color.neutral[200]}`, borderRadius: 8, overflow: "hidden", background: "#FFFFFF", cursor: "pointer" }}
                >
                  <img src={photoSrc(ph.url)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                </button>
              ))}
            </div>
          )}
        </div>

        <div>
          {p.category && (
            <Link to={`/parts/c/${p.category.slug}`} style={{ font: `500 11px/1 ${font.mono}`, letterSpacing: ".08em", color: color.neutral[500], textDecoration: "none" }}>
              {[p.category.parent_name, p.category.name].filter(Boolean).join(" › ").toUpperCase()}
            </Link>
          )}
          <h1 style={{ margin: "8px 0 6px", font: `700 clamp(24px,3vw,32px)/1.15 ${font.display}`, fontVariationSettings: "'wdth' 106", letterSpacing: "-.02em", color: color.ink }}>
            {p.title}
          </h1>
          <div style={{ font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>
            {[p.brand, `Seller says: ${CONDITION_LABEL[p.condition].toLowerCase()}`].filter(Boolean).join(" · ")}
          </div>
          {p.rating && (
            <div style={{ marginTop: 8 }}>
              <RatingLine rating={p.rating} />
            </div>
          )}
          <div style={{ margin: "16px 0 6px", font: `700 30px/1 ${font.display}`, fontVariationSettings: "'wdth' 106", color: color.ink, fontVariantNumeric: "tabular-nums" }}>
            {formatMoney(p.price)}
          </div>
          <div style={{ font: `600 13px/1.4 ${font.sans}`, color: p.available <= 0 ? "#A50E22" : p.available <= 3 ? "#8A5200" : "#076945", marginBottom: 16 }}>
            {p.available <= 0 ? "Out of stock" : p.available <= 3 ? `Only ${p.available} left` : "In stock"}
          </div>

          {p.sample && <SampleNotice what="part" />}
          {p.available > 0 && !p.sample && (
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginBottom: 10 }}>
              <label style={{ display: "inline-flex", alignItems: "center", gap: 8, font: `600 13px/1 ${font.sans}`, color: color.ink }}>
                Qty
                <select
                  value={qty}
                  onChange={(e) => setQty(Number(e.target.value))}
                  disabled={max === 0}
                  style={{ height: 48, padding: "0 10px", border: `1px solid ${color.neutral[300]}`, borderRadius: 8, font: `500 15px/1 ${font.sans}` }}
                >
                  {Array.from({ length: Math.max(1, max) }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={max === 0}
                onClick={() => {
                  addToCart(p, qty);
                  setAdded(true);
                  setQty(1);
                }}
                style={{
                  flex: 1,
                  minWidth: 180,
                  height: 48,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  background: max === 0 ? color.neutral[200] : color.cruzBlue,
                  color: max === 0 ? color.neutral[600] : "#FFFFFF",
                  border: "none",
                  borderRadius: 8,
                  font: `600 15px/1 ${font.sans}`,
                  cursor: max === 0 ? "default" : "pointer",
                }}
              >
                <ShoppingCart size={18} aria-hidden="true" />
                {max === 0 ? "All available are in your cart" : "Add to cart"}
              </button>
            </div>
          )}
          {added && (
            <p style={{ margin: "0 0 14px", font: `400 14px/1.5 ${font.sans}`, color: color.ink }}>
              Added. <Link to="/cart" style={{ color: color.cruzBlue, fontWeight: 600 }}>View cart ({cartCount(cart)})</Link> or{" "}
              <Link to="/parts" style={{ color: color.cruzBlue, fontWeight: 600 }}>keep shopping</Link>.
            </p>
          )}

          <div style={{ padding: 16, border: `1px solid ${color.neutral[200]}`, borderRadius: 12, display: "grid", gap: 12, margin: "8px 0 16px" }}>
            <div style={{ font: `600 15px/1.3 ${font.display}`, color: color.ink }}>{p.shop.name}</div>
            <RatingLine rating={p.shop.rating} label="across its parts" />
            <div style={{ font: `400 13px/1.5 ${font.sans}`, color: color.neutral[600] }}>
              {p.shop.county}
              {p.shop.visited_on ? ` · Premises visited by CRAL on ${visitedWords(p.shop.visited_on)}` : ""}
            </div>
            <ul style={{ margin: 0, paddingLeft: 18, font: `400 13.5px/1.6 ${font.sans}`, color: color.ink }}>
              <li>Free pickup at the shop</li>
              <li>{fee(p.shop.delivery_in_county, `within ${p.shop.county}`)}</li>
              <li>{fee(p.shop.delivery_elsewhere, "to the rest of Kenya")}</li>
            </ul>
          </div>

          <div style={{ display: "grid", gap: 14 }}>
            <Fact
              k="SELLER SAYS IT FITS"
              v={
                p.universal_fit
                  ? "Any car"
                  : p.fitments.length
                    ? p.fitments.map((f) => `${f.make} ${f.model} ${f.year_from}-${f.year_to}${f.engine ? ` (${f.engine})` : ""}`).join("; ")
                    : "Not stated"
              }
            />
            {p.oem_numbers.length > 0 && <Fact k="OEM PART NUMBERS" v={p.oem_numbers.join(", ")} />}
            <Fact k="ABOUT THE PART" v={p.description} />
            <p style={{ margin: 0, font: `400 12.5px/1.5 ${font.sans}`, color: color.neutral[600] }}>
              Condition and fit are the seller's word. Check the part number against yours before you order.
            </p>
            <Report p={p} />
          </div>
        </div>
      </div>
      <ProductReviews productId={p.id} />
    </div>
  );
}
