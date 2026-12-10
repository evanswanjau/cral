import { useRef, type MouseEvent, type ReactNode } from "react";
import { formatKes } from "./money.js";
import type { IconName } from "./icons.js";
import { PhotoStrip, type Photo } from "./PhotoStrip.js";

export interface ListingCardProps {
  href: string;
  photos: Photo[];
  /** Stands in for a missing or failed photo. */
  fallbackIcon?: IconName | undefined;
  title: string;
  /** e.g. "Westlands, Nairobi". */
  place: string;
  /** Checked listing fields only: "Automatic", "5 seats", "Petrol". */
  facts: string[];
  /** null for a listing the owner prices by quote: it reads "Price by quote", never a rate. */
  priceCents: number | null;
  /** e.g. "day", "trip", "km". Left out (a car for sale), the price stands alone. */
  priceUnit?: string | undefined;
  /** A small line under the price, e.g. a quote-first truck's "from KES 150 / km" guide rate. */
  priceNote?: string | undefined;
  /** A small tag on the photo, top right (e.g. "Sample"). Never a trust claim. */
  badge?: ReactNode;
  /** Paid placement: the one skewed element in a results list. */
  boosted?: boolean;
  priority?: boolean;
  onOpen?: (e: MouseEvent<HTMLAnchorElement>) => void;
}

/**
 * Airbnb-grade result card. The title is the only link; its `::after`
 * stretches over the card so the whole card is clickable, while the photo
 * strip's own buttons sit above it - no button nested in a link.
 */
export function ListingCard({
  href,
  photos,
  fallbackIcon,
  title,
  place,
  facts,
  priceCents,
  priceUnit,
  boosted = false,
  priority = false,
  priceNote,
  badge,
  onOpen,
}: ListingCardProps): JSX.Element {
  const link = useRef<HTMLAnchorElement>(null);
  return (
    <article className={boosted ? "cr-card is-boosted" : "cr-card"}>
      <div className="cr-card__media">
        <PhotoStrip photos={photos} label={`${title} photos`} priority={priority} fallbackIcon={fallbackIcon} onOpen={() => link.current?.click()} />
        {badge && <span className="cr-card__badge">{badge}</span>}
        {boosted && (
          <span className="cr-card__boost">
            <span>Boosted</span>
          </span>
        )}
      </div>
      <div className="cr-card__body">
        <h3 className="cr-card__title">
          <a ref={link} href={href} className="cr-card__link" onClick={onOpen}>
            {title}
          </a>
        </h3>
        <p className="cr-card__place">{place}</p>
        <p className="cr-card__facts">{facts.join("  ·  ")}</p>
        <p className="cr-card__price">
          {priceCents === null ? (
            <span className="cr-money">Price by quote</span>
          ) : (
            <>
              <span className="cr-money">{formatKes(priceCents)}</span>
              {priceUnit && <span className="cr-card__unit"> / {priceUnit}</span>}
            </>
          )}
        </p>
        {priceNote && <p className="cr-card__note">{priceNote}</p>}
      </div>
    </article>
  );
}
