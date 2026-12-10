import { useState, type MouseEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Icon, ListingCard, type ListingCardProps } from "@cral/ui/v2";
import { searchCatalog } from "../../lib/catalog-api.js";
import { searchSaleListings } from "../../lib/sales-api.js";
import { mixNewest } from "../../lib/home-search.js";
import { listingBase } from "../../lib/vehicle-categories.js";
import { listingCardProps } from "../hire/listing-card-props.js";
import { saleCardProps } from "../buy/sale-card-props.js";
import { CardSkeleton } from "../site/CardSkeleton.js";
import { SampleTag } from "../site/SampleTag.js";

type Kind = "hire" | "sale";
interface Row {
  id: string;
  kind: Kind;
  at: string;
  sample: boolean;
  card: Omit<ListingCardProps, "badge" | "priority" | "onOpen">;
}

const SHOWN = 4;
const FILTERS: Array<{ id: "all" | Kind; label: string }> = [
  { id: "all", label: "All" },
  { id: "hire", label: "For hire" },
  { id: "sale", label: "For sale" },
];

/**
 * The newest listings, for hire and for sale together (Home v3). One list
 * failing or empty leaves the other. Nothing listed hides the section;
 * nothing loaded says so, rather than taking it away mid-read. Cards
 * wait for both answers, so nothing lands and then moves. No listing
 * number on them (owner, 2026-12-10): a facts line instead.
 */
export function NewOnCral(): JSX.Element | null {
  const navigate = useNavigate();
  const [filter, setFilter] = useState<"all" | Kind>("all");
  const hire = useQuery({
    queryKey: ["catalog", "search", { sort: "newest", limit: SHOWN }],
    queryFn: () => searchCatalog({ sort: "newest", limit: SHOWN }),
    staleTime: 60_000,
  });
  const sale = useQuery({
    queryKey: ["sales", "home-newest"],
    queryFn: () => searchSaleListings({ sort: "newest", limit: SHOWN }),
    staleTime: 60_000,
  });

  const loading = hire.isLoading || sale.isLoading;
  const hireRows: Row[] = (hire.data?.data ?? []).map((v) => {
    const { sample, ...card } = listingCardProps(v);
    return { id: v.id, kind: "hire", at: v.created_at, sample, card: { href: `${listingBase(v.category)}/${v.id}`, ...card } };
  });
  const saleRows: Row[] = (sale.data?.data ?? []).map((c) => {
    const { sample, ...card } = saleCardProps(c);
    // Mileage, gearbox and fuel: the car's own page has the rest.
    return { id: c.id, kind: "sale", at: c.live_at, sample, card: { href: `/buy/${c.id}`, ...card, facts: card.facts.slice(0, 3) } };
  });
  const none = !loading && hireRows.length + saleRows.length === 0;
  const failed = hire.isError || sale.isError;
  if (none && !failed) return null;

  const both = hireRows.length > 0 && saleRows.length > 0;
  const shown = both ? filter : "all";
  const rows = mixNewest(shown === "sale" ? [] : hireRows, shown === "hire" ? [] : saleRows, SHOWN);

  const open = (href: string) => (e: MouseEvent<HTMLAnchorElement>) => {
    // Leave a new-tab or new-window click to the browser.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    navigate(href);
  };

  return (
    <section className="cral-f-sec" aria-labelledby="cral-new-h" aria-busy={loading || undefined}>
      <div className="cral-f-in">
        <div className="cral-f-sec__head">
          <h2 id="cral-new-h" className="cr-title cral-f-sec__h">
            New on CRAL
          </h2>
          <Link to={shown === "sale" || (!loading && hireRows.length === 0) ? "/buy" : "/hire"} className="cral-f-link">
            See all <Icon name="arrow-right" size={18} />
          </Link>
        </div>
        {(loading || both) && (
          <div className="cral-f-filters" role="group" aria-label="Show">
            {FILTERS.map((f) => (
              <button key={f.id} type="button" className="cral-f-fchip" aria-pressed={shown === f.id} disabled={loading} onClick={() => setFilter(f.id)}>
                {f.label}
              </button>
            ))}
          </div>
        )}
        {none && (
          <p role="status" className="cral-f-none">
            Can't load listings right now.
          </p>
        )}
        <div className="cral-f-row">
          {loading
            ? Array.from({ length: SHOWN }, (_, i) => <CardSkeleton key={i} />)
            : rows.map((r) => (
                <ListingCard
                  key={r.id}
                  {...r.card}
                  badge={
                    <span className="cral-f-tags">
                      {r.sample && <SampleTag />}
                      <span className="cral-f-kind">{r.kind === "sale" ? "For sale" : "For hire"}</span>
                    </span>
                  }
                  onOpen={open(r.card.href)}
                />
              ))}
        </div>
      </div>
    </section>
  );
}
