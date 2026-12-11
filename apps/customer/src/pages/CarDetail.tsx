import { useEffect, useState, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  Button,
  EmptyState,
  ErrorState,
  Icon,
  OfflineState,
  PhotoStrip,
  Skeleton,
  SlowBar,
  formatKes,
  prefersReducedMotion,
  useOnline,
  type Photo,
} from "@cral/ui/v2";
import { useSeo } from "../lib/use-seo.js";
import { useSlow } from "../lib/use-slow.js";
import { getCatalogVehicle, photoSrc, formatMoney, type CatalogVehicleDetail } from "../lib/catalog-api.js";
import { slipLines, useHireQuote } from "../lib/hire-quote.js";
import { bookingHref, quoteDates, useBookingParams } from "../lib/booking-params.js";
import { listingBase } from "../lib/vehicle-categories.js";
import { HIRING_UNIT_LABEL, unitRate } from "../lib/hiring-units.js";
import {
  canonicalListingUrl,
  clearedPapers,
  detailFacts,
  detailState,
  detailView,
  listingTitle,
  reviewedByCral,
} from "../lib/listing-detail.js";
import { listingCardProps } from "../components/hire/listing-card-props.js";
import { CheckedPapers, DetailFacts, ListedBy, ShareOnWhatsApp } from "../components/detail/DetailBlocks.js";
import { CarRequestPanel } from "../components/cars/CarRequestPanel.js";
import { TruckRequestPanel } from "../components/subsite/TruckRequestPanel.js";
import { SampleNotice } from "../components/site/SampleTag.js";
import "./detail.css";

/**
 * `/cars/:id`, `/trucks/:id` and `/machinery/:id` (Phase 7 C2), from the
 * approved R5 preview's Car detail screen: big photos (one loads first,
 * the rest on the first swipe), the listing's own facts, a WhatsApp share
 * of its canonical URL, and who listed it. The rules (which facts, which
 * papers, the share URL, the screen state) live in `lib/listing-detail.ts`.
 *
 * Honest by omission: a fact the API doesn't have is left out, papers in
 * review aren't listed, and there is no score until a volume is set (the
 * spec: "No ratings unless real volume exists"). The booking panels and
 * the phone bar's total are C3's: every figure is the API's own quote.
 */
export function CarDetail(): JSX.Element {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const online = useOnline();
  const path = location.pathname;
  const base = path.startsWith("/trucks/") ? "/trucks" : path.startsWith("/machinery/") ? "/machinery" : "/cars";
  // Back to the `/hire` list it was opened from (PR H4), or that type's list.
  const state = location.state as { hireSearch?: string } | null;
  const fromSearch = state?.hireSearch !== undefined;
  const backTo = fromSearch ? `/hire${state?.hireSearch ? `?${state.hireSearch}` : ""}` : `/hire?type=${base.slice(1)}`;
  const backLabel = fromSearch ? "Back to results" : `All ${base.slice(1)}`;

  const q = useQuery({
    queryKey: ["catalog", "vehicle", id],
    queryFn: () => getCatalogVehicle(id!),
    enabled: !!id,
  });
  const car = q.data;
  const screen = detailState({ hasData: !!car, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");
  const retry = () => void q.refetch();

  // The tab title and JSON-LD keep the year for every kind, as the share
  // preview does (API routes/share.ts); the h1 uses the card's title.
  const carName = car ? `${car.make} ${car.model} ${car.year}` : null;
  useSeo({
    title: carName,
    description: car
      ? // Same words as the share preview (API routes/share.ts, R4).
        `${car.county ? `In ${car.county}. ` : ""}${car.quoted ? "Ask for a price." : `From ${formatMoney(unitRate(car))} a ${HIRING_UNIT_LABEL[car.hiring_unit]}.`}`
      : undefined,
    path: id ? `${base}/${id}` : undefined,
    // AggregateRating only when this vehicle has a real rating of its own,
    // never the owner's whole-account count (the id_verified lesson).
    jsonLd: car
      ? {
          "@context": "https://schema.org",
          "@type": "Vehicle",
          name: carName,
          brand: car.make,
          model: car.model,
          vehicleModelDate: car.year,
          offers: {
            "@type": "Offer",
            price: (unitRate(car).amount / 100).toString(),
            priceCurrency: unitRate(car).currency,
            availability: "https://schema.org/InStock",
          },
          ...(car.rating
            ? { aggregateRating: { "@type": "AggregateRating", ratingValue: car.rating.average, reviewCount: car.rating.count } }
            : {}),
        }
      : undefined,
  });

  const back = (
    <Link to={backTo} className="cral-detail__back">
      <Icon name="chevron-left" size={20} />
      {backLabel}
    </Link>
  );

  if (screen !== "ready" || !car) {
    let body: JSX.Element;
    if (screen === "offline") body = <OfflineState onRetry={retry} />;
    else if (screen === "error") body = <ErrorState onRetry={retry} />;
    else if (screen === "not-found")
      body = (
        <EmptyState
          title="That listing isn't available"
          action={
            <Link to={backTo} className="cr-btn cr-btn--primary cr-btn--md">
              <span className="cr-btn__face">
                <span className="cr-btn__label">Back to search</span>
              </span>
            </Link>
          }
        >
          It may have been taken down.
        </EmptyState>
      );
    else return <DetailSkeleton slow={slow} back={back} />;
    return (
      <div className="cral-detail">
        <h1 className="cr-visually-hidden">{screen === "not-found" ? "Listing not available" : "Listing"}</h1>
        <div className="cral-detail__top">{back}</div>
        <div className="cral-detail__state">{body}</div>
      </div>
    );
  }

  // A truck lives at `/trucks/:id`, machinery at `/machinery/:id` (UI2a,
  // UI2b). Kept forever: old links and the sitemap said `/cars/:id`.
  if (listingBase(car.category) !== base) return <Navigate to={`${listingBase(car.category)}/${car.id}${location.search}`} state={location.state} replace />;

  const title = listingTitle(car);
  const view = detailView(car);
  const price = listingCardProps(car);
  const photos: Photo[] = car.photo_urls.map((u, i) => ({ src: photoSrc(u), alt: i === 0 ? title : `${title}, photo ${i + 1}` }));

  return (
    <div className="cral-detail">
      <div className="cral-detail__top">{back}</div>
      {photos.length > 0 && (
        <div className="cral-detail__hero">
          <PhotoStrip photos={photos} label={`${title} photos`} priority ratio="4 / 3" size="hero" fallbackIcon={price.fallbackIcon} />
        </div>
      )}
      <div className="cral-detail__grid">
        <div className="cral-detail__main">
          {car.listing_ref && <p className="cral-detail__ref cr-money">{car.listing_ref}</p>}
          <h1 className="cr-title cral-detail__h">{title}</h1>
          {car.county && (
            <p className="cr-muted cral-detail__place">
              <Icon name="pin" size={16} /> {car.county}
            </p>
          )}
          <DetailFacts facts={detailFacts(car)} reviewed={reviewedByCral(car)} />
          {view.share && <ShareOnWhatsApp title={title} url={canonicalListingUrl(car)} />}
          <CheckedPapers labels={clearedPapers(car)} />
          <ListedBy owner={car.owner} />
        </div>

        <aside id="book" className="cral-detail__book" aria-label={view.panel === "sample" ? "Sample listing" : "Book"}>
          {view.panel === "sample" ? (
            <SampleNotice what="car" />
          ) : view.panel === "truck" ? (
            <TruckRequestPanel car={car} />
          ) : (
            <CarRequestPanel car={car} />
          )}
        </aside>
      </div>

      {view.phoneBar && (
        <PhoneBar label={view.phoneBarLabel} car={view.panel === "dates" ? car : null}>
          {price.priceCents === null ? (
            <>
              <span className="cral-detail__sum">Price by quote</span>
              {price.priceNote && <span className="cr-muted"> {price.priceNote}</span>}
            </>
          ) : (
            <>
              <span className="cr-money cral-detail__sum">{formatKes(price.priceCents)}</span>
              <span className="cr-muted"> / {price.priceUnit}</span>
            </>
          )}
        </PhoneBar>
      )}
    </div>
  );
}

/**
 * The preview's phone sticky bar. Once a car or machine has dates and the
 * API has priced them (C3), it shows that quote's total and "Request to
 * book", the preview's; until then (and always for a truck, whose route
 * lives in the panel) the rate and a button to the panel. It reads the
 * panel's own quote query, so it is never a second request. Hidden while
 * the panel is on screen.
 */
function PhoneBar({ label, car, children }: { label: string; car: CatalogVehicleDetail | null; children: ReactNode }): JSX.Element {
  const navigate = useNavigate();
  const { from, to, driverId } = useBookingParams();
  const asked = car ? quoteDates(car, from, to) : { from: "", to: "", belowMinimum: false };
  const q = useHireQuote(car ?? undefined, asked.from, asked.to, driverId);
  const priced = car && q.data && q.data.total && !q.isPlaceholderData ? q.data : null;

  const [panelInView, setPanelInView] = useState(false);
  useEffect(() => {
    const el = document.getElementById("book");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setPanelInView(!!entry?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const goToPanel = () => {
    const el = document.getElementById("book");
    if (!el) return;
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("input:not([disabled]), select:not([disabled]), textarea:not([disabled]), button:not([disabled])")?.focus({ preventScroll: true });
  };

  return (
    // `visibility: hidden` takes it out of the tab order and the a11y tree.
    <div className={`cral-detail__bar${panelInView ? " is-hidden" : ""}`}>
      {priced && car ? (
        <>
          <span>
            <span className="cr-money cral-detail__sum">{formatKes(priced.total!.amount)}</span>
            <span className="cr-muted"> {slipLines(priced)[0]?.label ?? ""}</span>
          </span>
          <Button onClick={() => navigate(bookingHref(car, from, to, driverId))}>Request to book</Button>
        </>
      ) : (
        <>
          <span>{children}</span>
          <Button onClick={goToPanel}>{label}</Button>
        </>
      )}
    </div>
  );
}

/** Loading: the page's own shape (hero box, title, facts), with the slow bar after 3 s. */
function DetailSkeleton({ slow, back }: { slow: boolean; back: JSX.Element }): JSX.Element {
  return (
    <div className="cral-detail" aria-busy="true">
      {slow && <SlowBar />}
      <div className="cral-detail__top">{back}</div>
      <div className="cral-detail__hero">
        <div className="cral-detail__hero-skel">
          <Skeleton h="100%" r={0} />
        </div>
      </div>
      <div className="cral-detail__grid">
        <div className="cral-detail__main">
          <Skeleton w={120} h={12} />
          <Skeleton w="70%" h={30} style={{ margin: "10px 0 8px" }} />
          <Skeleton w={140} h={14} />
          <div className="cral-detail__skel-facts">
            <Skeleton h={18} />
            <Skeleton h={18} />
            <Skeleton h={18} />
            <Skeleton h={18} />
          </div>
        </div>
      </div>
    </div>
  );
}
