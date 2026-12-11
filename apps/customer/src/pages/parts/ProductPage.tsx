import { useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Icon, PhotoStrip, Select, formatKes, useOnline } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { ApiClientError } from "../../lib/api.js";
import { photoSrc } from "../../lib/catalog-api.js";
import { detailState } from "../../lib/listing-detail.js";
import { deliveryWords, fitmentWords, qtyRoom, stockLine, visitedLine } from "../../lib/parts-shop.js";
import { CONDITION_LABEL, addToCart, cartCount, getProduct, reportProduct, useCart, type Product } from "../../lib/parts-store-api.js";
import { ProductReviews, RatingLine } from "../../components/parts/Reviews.js";
import { SampleNotice } from "../../components/site/SampleTag.js";
import { PageState } from "../../components/garage/PageState.js";
import { TextArea } from "../../components/garage/TextArea.js";
import "../../components/trip/trip.css";
import "../../components/parts/shop.css";

/**
 * `/parts/p/:id`: one part (Phase 5 PT6), on v2 in Phase 7 C7b2. Photos,
 * price, the seller's condition and fitment shown as the seller's claims,
 * part numbers, stock from the live count, the shop (name, county, and
 * CRAL's recorded visit date only when there is one), its delivery fees
 * and free pickup, add to cart, report, and reviews from real purchases.
 * Not from a canvas file.
 */

const REASONS = [
  { value: "", label: "Pick one" },
  { value: "counterfeit", label: "Looks counterfeit" },
  { value: "misleading", label: "The listing is misleading" },
  { value: "wrong_category", label: "Wrong category" },
  { value: "prohibited", label: "Shouldn't be sold" },
  { value: "other", label: "Something else" },
];

function Report({ p }: { p: Product }): JSX.Element {
  const signedIn = useIsAuthenticated();
  const online = useOnline();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const send = useMutation({ mutationFn: () => reportProduct(p.id, reason, details.trim() || null) });

  // Always mounted, so the thanks is announced when it arrives.
  const status = (
    <p className="cral-pshop__muted" role="status" tabIndex={-1} ref={(el) => (send.isSuccess ? el?.focus() : undefined)}>
      {send.isSuccess ? "Thanks. CRAL will look at this listing." : ""}
    </p>
  );
  if (send.isSuccess) return status;
  if (!open) {
    return (
      <div>
        {status}
        <Button
          variant="ghost"
          size="sm"
          icon="alert"
          onClick={() => (signedIn ? setOpen(true) : navigate(`/sign-in?next=${encodeURIComponent(`/parts/p/${p.id}`)}`))}
        >
          Report this listing
        </Button>
      </div>
    );
  }
  return (
    <div className="cral-pshop__report">
      <Select label="What's wrong?" value={reason} options={REASONS} onChange={(e) => setReason(e.target.value)} disabled={send.isPending} />
      <TextArea
        label="Anything CRAL should know (optional)"
        hint="The seller won't see who reported."
        value={details}
        onChange={(e) => setDetails(e.target.value)}
        rows={3}
        maxLength={1000}
        disabled={send.isPending}
      />
      {send.error && (
        <p className="cral-trip__error" role="alert">
          {send.error instanceof ApiClientError ? send.error.message : "That didn't send. Try again."}
        </p>
      )}
      {!online && <p className="cral-pshop__muted">You're offline. Connect to send it.</p>}
      <div className="cral-pshop__row">
        <Button size="sm" loading={send.isPending} disabled={!reason || send.isPending || !online} onClick={() => send.mutate()}>
          Send report
        </Button>
        <Button variant="ghost" size="sm" disabled={send.isPending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Buy({ p }: { p: Product }): JSX.Element | null {
  const cart = useCart();
  const [qty, setQty] = useState(1);
  const [added, setAdded] = useState(false);
  if (p.sample) return <SampleNotice what="part" />;
  if (p.available <= 0) return null;
  const inCart = cart.find((l) => l.product_id === p.id)?.qty ?? 0;
  const room = qtyRoom(p, inCart);
  const pick = Math.min(qty, Math.max(1, room));
  return (
    <>
      <div className="cral-pshop__buy">
        {room > 0 && (
          <Select
            label="Quantity"
            value={String(pick)}
            options={Array.from({ length: room }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
            onChange={(e) => setQty(Number(e.target.value))}
          />
        )}
        <Button
          size="lg"
          icon="box"
          disabled={room === 0}
          onClick={() => {
            addToCart(p, pick);
            setAdded(true);
            setQty(1);
          }}
        >
          {room === 0 ? "All you can order are in your cart" : "Add to cart"}
        </Button>
      </div>
      <p className="cral-pshop__added" role="status">
        {added && (
          <>
            Added. <Link to="/cart">View cart ({cartCount(cart)})</Link> or <Link to="/parts">keep shopping</Link>.
          </>
        )}
      </p>
    </>
  );
}

export function ProductPage(): JSX.Element {
  const { id } = useParams();
  const online = useOnline();
  const q = useQuery({ queryKey: ["parts", "product", id], queryFn: () => getProduct(id!), enabled: !!id });
  const p = q.data;
  useSeo({
    title: p ? `${p.title}${p.brand ? `, ${p.brand}` : ""}` : "Spare part",
    description: p ? `${p.title} from ${p.shop.name}, ${p.shop.county}. ${CONDITION_LABEL[p.condition]}.` : "A spare part on CRAL.",
    path: `/parts/p/${id ?? ""}`,
  });
  const screen = detailState({ hasData: !!p, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const location = useLocation();
  const navigate = useNavigate();
  // Back to the results as they were (filters, pages) when the shopper came from them.
  const back = (
    <Link
      to="/parts"
      className="cral-trip__back"
      onClick={(e) => {
        if (location.key === "default" || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        navigate(-1);
      }}
    >
      <Icon name="chevron-left" size={18} /> Spare parts
    </Link>
  );
  if (screen !== "ready" || !p) {
    return <PageState state={screen === "ready" ? "loading" : screen} onRetry={() => void q.refetch()} notFound="That part isn't on sale" back={back} />;
  }

  const stock = stockLine(p.available);
  const visited = visitedLine(p.shop.visited_on);
  const photos = p.photos.map((ph) => ({ src: photoSrc(ph.url), alt: p.title }));

  return (
    <div className="cral-pshop">
      {back}
      <div className="cral-pshop__grid">
        <div className="cral-pshop__photo">
          {photos.length > 0 ? <PhotoStrip photos={photos} ratio="1 / 1" size="hero" priority label={`${p.title} photos`} fallbackIcon="box" /> : <div className="cral-pshop__nophoto">NO PHOTO</div>}
        </div>

        <div>
          {p.category && (
            <Link to={`/parts/c/${p.category.slug}`} className="cral-pshop__cat">
              {[p.category.parent_name, p.category.name].filter(Boolean).join(" › ")}
            </Link>
          )}
          <h1 className="cr-title cral-pshop__h1">{p.title}</h1>
          <p className="cral-pshop__by">{[p.brand, `Seller says: ${CONDITION_LABEL[p.condition].toLowerCase()}`].filter(Boolean).join(" · ")}</p>
          {p.rating && p.rating.count > 0 && (
            <div style={{ marginTop: 8 }}>
              <RatingLine rating={p.rating} />
            </div>
          )}
          <p className="cral-pshop__price cr-money">{formatKes(p.price.amount)}</p>
          <p className={`cral-pshop__stock is-${stock.tone}`}>{stock.text}</p>

          <Buy p={p} />

          <section className="cral-pshop__card" aria-labelledby="pp-shop">
            <h2 id="pp-shop" className="cral-pshop__shop">
              {p.shop.name}
            </h2>
            <RatingLine rating={p.shop.rating} label="across its parts" />
            <p className="cral-pshop__muted">{visited ? `${p.shop.county} · ${visited}` : p.shop.county}</p>
            <ul className="cral-pshop__list">
              <li>Free pickup at the shop</li>
              <li>{deliveryWords(p.shop.delivery_in_county, `within ${p.shop.county}`)}</li>
              <li>{deliveryWords(p.shop.delivery_elsewhere, "to the rest of Kenya")}</li>
            </ul>
          </section>

          <dl className="cral-pshop__facts">
            <div>
              <dt>Seller says it fits</dt>
              <dd>{fitmentWords(p)}</dd>
            </div>
            {p.oem_numbers.length > 0 && (
              <div>
                <dt>OEM part numbers</dt>
                <dd>{p.oem_numbers.join(", ")}</dd>
              </div>
            )}
            <div>
              <dt>About the part</dt>
              <dd>{p.description}</dd>
            </div>
          </dl>
          <p className="cral-pshop__muted" style={{ marginTop: 14 }}>
            Condition and fit are the seller's word. Check the part number against yours before you order.
          </p>
          <Report p={p} />
        </div>
      </div>
      <ProductReviews productId={p.id} />
    </div>
  );
}
