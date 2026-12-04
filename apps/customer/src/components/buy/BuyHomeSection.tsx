import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { color, font } from "@cral/ui";
import { formatMoney } from "../../lib/catalog-api.js";
import { getSaleFacets, searchSaleListings } from "../../lib/sales-api.js";
import { SaleCard } from "./SaleCard.js";
import { SellYourCarButton } from "./buy-copy.js";
import { VehicleCardSkeletonGrid } from "../site/Skeleton.js";

/**
 * "Buy and sell cars" on the home page, above the hire search (owner,
 * 2026-11-26, docs/plans/buy-and-sell-cars.md, CS3b). It sits on the same
 * ink as the hire hero so the transparent masthead still reads over it:
 * a kicker, the live count and the lowest asking price, the four newest
 * cars, "See all cars for sale" and "Sell your car".
 *
 * With nothing live it shows no cards and no count, only the two links:
 * never a fake listing. A failed load hides the cards; the links stay.
 * Not from a canvas; built from tokens.ts.
 */
export function BuyHomeSection(): JSX.Element {
  const facets = useQuery({ queryKey: ["sales", "facets"], queryFn: getSaleFacets, staleTime: 60_000 });
  const newest = useQuery({
    queryKey: ["sales", "search", { limit: 4, sort: "newest" }],
    queryFn: () => searchSaleListings({ limit: 4, sort: "newest" }),
    staleTime: 60_000,
  });
  const total = facets.data?.total ?? 0;
  const cars = newest.data?.data ?? [];

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", minWidth: 0, paddingBottom: "clamp(28px,4vw,44px)", borderBottom: "1px solid rgba(255,255,255,.12)" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12 }}>
        <span aria-hidden="true" style={{ display: "block", width: 24, height: 6, background: color.cruzRed, flex: "none" }} />
        <span style={{ font: `500 10px/1.3 ${font.mono}`, letterSpacing: ".13em", color: "#A7B0BE" }}>BUY AND SELL CARS</span>
      </div>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
        <div style={{ minWidth: 0, flex: "1 1 320px" }}>
          <h2
            style={{
              margin: "0 0 8px",
              font: `700 clamp(24px,3.4vw,36px)/1.08 ${font.display}`,
              fontVariationSettings: "'wdth' 110",
              letterSpacing: "-.028em",
              color: "#FFFFFF",
            }}
          >
            Cars for sale, checked against the logbook.
          </h2>
          <p style={{ margin: 0, font: `400 15px/1.55 ${font.sans}`, color: "#C7CEDA", maxWidth: 560 }}>
            {total > 0 && facets.data?.from_price
              ? `${total} cars from owners and dealers, from ${formatMoney(facets.data.from_price)}. See the car, bring a mechanic, pay the seller directly.`
              : "From owners and dealers. See the car, bring a mechanic, pay the seller directly."}
          </p>
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <Link
            to="/buy"
            style={{
              height: 44,
              padding: "0 18px",
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              background: color.cruzBlue,
              color: "#FFFFFF",
              borderRadius: 8,
              font: `600 14px/1 ${font.sans}`,
              textDecoration: "none",
              whiteSpace: "nowrap",
            }}
          >
            See all cars for sale
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
          <SellYourCarButton />
        </div>
      </div>
      {newest.isLoading && (
        <div className="cral-hire-grid">
          <VehicleCardSkeletonGrid count={4} />
        </div>
      )}
      {cars.length > 0 && (
        <div className="cral-hire-grid cral-buy-home-grid">
          {cars.map((car, i) => (
            <SaleCard key={car.id} car={car} index={i} />
          ))}
        </div>
      )}
    </div>
  );
}
