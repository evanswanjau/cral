import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Button, Icon, PhotoStrip, Skeleton, SlowBar, formatKes, prefersReducedMotion, useOnline, type Photo } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { useSlow } from "../../lib/use-slow.js";
import { photoSrc } from "../../lib/catalog-api.js";
import { detailState } from "../../lib/listing-detail.js";
import { cap, getSaleListing, km, type SaleListingDetail } from "../../lib/sales-api.js";
import { SaleDetails, SaleSummary, SaleUnavailable, saleTitle } from "../../components/buy/SaleBlocks.js";
import { ContactSeller } from "../../components/buy/ContactSeller.js";
import { ReportListing } from "../../components/buy/ReportListing.js";
import "../detail.css";
import "../../components/buy/buy.css";

/**
 * `/buy/:id` - one car for sale (CS3b), on v2 in Phase 7 C5 from the
 * approved preview's BuyCar screen: big photos (one loads first), the sale
 * ref as a plate, the price, the car's facts and what the seller declared,
 * and "Contact the seller" - never a checkout.
 *
 * Only what the API sends (no plate, logbook, surname or phone). A sample
 * car is tagged, has no contact, no check line and no "Report". A car that
 * isn't live any more (sold, paused, held, taken down) is the plain "isn't
 * for sale any more" page, never an error.
 */

function carJsonLd(car: SaleListingDetail): object {
  return {
    "@context": "https://schema.org",
    "@type": "Car",
    name: saleTitle(car),
    brand: car.make,
    model: car.model,
    vehicleModelDate: String(car.year),
    mileageFromOdometer: { "@type": "QuantitativeValue", value: car.mileage_km, unitCode: "KMT" },
    vehicleTransmission: cap(car.transmission),
    fuelType: cap(car.fuel),
    // A sample can't be bought: no offer.
    ...(car.is_sample
      ? {}
      : {
          offers: {
            "@type": "Offer",
            price: Math.round(car.asking_price.amount / 100),
            priceCurrency: car.asking_price.currency,
            availability: "https://schema.org/InStock",
            areaServed: car.county,
          },
        }),
  };
}

export function BuyCar(): JSX.Element {
  const { id = "" } = useParams();
  const location = useLocation();
  const online = useOnline();
  const q = useQuery({ queryKey: ["sales", "listing", id], queryFn: () => getSaleListing(id), enabled: !!id, retry: false });
  const car = q.data;
  const screen = detailState({ hasData: !!car, isPending: q.isPending, fetchStatus: q.fetchStatus, error: q.error, online });
  const slow = useSlow(screen === "loading");
  const name = car ? saleTitle(car) : "Car for sale";
  useSeo({
    title: car ? `${name} for sale in ${car.county}` : "Car for sale",
    description: car
      ? `${name}, ${km(car.mileage_km)}, ${cap(car.transmission)}, ${formatKes(car.asking_price.amount)}${car.negotiable ? " negotiable" : ""}. For sale in ${car.county}${car.is_sample ? "." : ", checked against its logbook by CRAL before it went live."}`
      : undefined,
    path: `/buy/${id}`,
    jsonLd: car ? carJsonLd(car) : undefined,
  });

  // Back to the list it was opened from, or the whole list.
  const state = location.state as { buySearch?: string } | null;
  const fromSearch = state?.buySearch !== undefined;
  const backTo = fromSearch ? `/buy${state?.buySearch ? `?${state.buySearch}` : ""}` : "/buy";
  const back = (
    <Link to={backTo} className="cral-detail__back">
      <Icon name="chevron-left" size={20} />
      {fromSearch ? "Back to results" : "Cars for sale"}
    </Link>
  );

  if (screen !== "ready" || !car) {
    if (screen === "loading") {
      return (
        <div className="cral-detail" aria-busy="true">
          <h1 className="cr-visually-hidden">Car for sale</h1>
          {slow && <SlowBar />}
          <div className="cral-detail__top">{back}</div>
          <div className="cral-detail__hero">
            <div className="cral-detail__hero-skel">
              <Skeleton h="100%" r={0} />
            </div>
          </div>
          <div className="cral-sale">
            <div className="cral-sale__sum">
              <Skeleton w={140} h={28} />
              <Skeleton w="70%" h={30} style={{ margin: "12px 0 8px" }} />
              <Skeleton w={160} h={26} />
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="cral-detail">
        <h1 className="cr-visually-hidden">{screen === "not-found" ? "Car not for sale" : "Car for sale"}</h1>
        <div className="cral-detail__top">{back}</div>
        <div className="cral-detail__state">
          <SaleUnavailable screen={screen} backTo={backTo} onRetry={() => void q.refetch()} />
        </div>
      </div>
    );
  }

  const photos: Photo[] = car.photo_urls.map((u, i) => ({ src: photoSrc(u), alt: i === 0 ? name : `${name}, photo ${i + 1}` }));

  return (
    <div className="cral-detail">
      <div className="cral-detail__top">{back}</div>
      {photos.length > 0 && (
        <div className="cral-detail__hero">
          <PhotoStrip photos={photos} label={`${name} photos`} priority ratio="4 / 3" size="hero" />
        </div>
      )}
      <div className="cral-sale">
        <div className="cral-sale__sum">
          <SaleSummary car={car} />
        </div>
        <aside id="book" className="cral-sale__book" aria-label={car.is_sample ? "Sample listing" : "Contact the seller"}>
          {car.is_sample ? (
            <p className="cral-sale__note">
              <Icon name="eye" size={18} />
              <span>This is a sample listing. It shows what CRAL offers and can't be bought.</span>
            </p>
          ) : (
            <ContactSeller key={car.id} car={car} />
          )}
        </aside>
        <div className="cral-sale__details">
          <SaleDetails car={car} report={<ReportListing listingId={car.id} />} />
        </div>
      </div>
      {!car.is_sample && <PhoneBar priceCents={car.asking_price.amount} />}
    </div>
  );
}

/** C2's phone bar: the price and "Contact the seller", which scrolls to that panel; hidden while it is on screen. */
function PhoneBar({ priceCents }: { priceCents: number }): JSX.Element {
  const [panelInView, setPanelInView] = useState(false);
  useEffect(() => {
    const el = document.getElementById("book");
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([entry]) => setPanelInView(!!entry?.isIntersecting));
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const goToContact = () => {
    const el = document.getElementById("book");
    if (!el) return;
    el.scrollIntoView({ behavior: prefersReducedMotion() ? "auto" : "smooth", block: "start" });
    el.querySelector<HTMLElement>("button:not([disabled]), a, select, textarea")?.focus({ preventScroll: true });
  };
  return (
    <div className={`cral-detail__bar${panelInView ? " is-hidden" : ""}`}>
      <span className="cr-money cral-detail__sum">{formatKes(priceCents)}</span>
      <Button onClick={goToContact}>Contact the seller</Button>
    </div>
  );
}
