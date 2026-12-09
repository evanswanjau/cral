import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Field, OfflineState, Skeleton, SlowBar, useOnline } from "@cral/ui/v2";
import { OverviewTiles, ProductRows } from "../components/products/ProductRows.js";
import { useOutletList } from "../lib/outlets-api.js";
import { usePartsOverview, useProductPages } from "../lib/parts-products-api.js";
import { PRODUCT_FILTERS, emptyWords, filterCount, type ProductFilterKey } from "../lib/product-view.js";
import { usePageTitle } from "../lib/use-page-title.js";
import { useSlow } from "../lib/use-slow.js";
import "../components/vehicles/vehicles.css";
import "../components/products/products.css";

function ButtonLink({ to, children, variant }: { to: string; children: string; variant: "primary" | "secondary" }): JSX.Element {
  return (
    <Link to={to} className={`cr-btn cr-btn--${variant} cr-btn--md`}>
      <span className="cr-btn__face">
        <span className="cr-btn__label">{children}</span>
      </span>
    </Link>
  );
}

/**
 * "Products" on v2 (Phase 7 M7a): the seller's numbers, filter chips with
 * the API's whole-set counts, search, and every product through the
 * cursor (v1 stopped at 50). Counts come from the API, never estimated.
 * Not from a canvas file: v2 tokens.
 */
export function ProductList(): JSX.Element {
  usePageTitle("Products");
  const online = useOnline();
  const [key, setKey] = useState<ProductFilterKey>("all");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const chosen = PRODUCT_FILTERS.find((f) => f.key === key) ?? PRODUCT_FILTERS[0]!;
  const q = useProductPages({ status: chosen.status, stock: chosen.stock, q: search });
  const outlets = useOutletList();
  const overview = usePartsOverview();
  const loading = !q.data && q.fetchStatus === "fetching";
  const slow = useSlow(loading);

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  // Unknown until the outlets load: no "add your shop" until we know there's none.
  const hasShop = outlets.data ? outlets.data.data.some((o) => o.kind === "parts") : undefined;

  let body: JSX.Element;
  if (!q.data) {
    if (loading && online) {
      body = (
        <>
          {slow && <SlowBar />}
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} h={88} r={12} />
          ))}
        </>
      );
    } else if (online && !q.isPending) {
      body = <ErrorState onRetry={() => void q.refetch()} />;
    } else {
      body = <OfflineState onRetry={() => void q.refetch()} />;
    }
  } else if (rows.length === 0) {
    const w = emptyWords({ hasShop: hasShop !== false, any: (counts?.all ?? 0) > 0, key, search });
    const action =
      hasShop === false ? (
        <ButtonLink to="/premises/new?kind=parts" variant="primary">
          Add your shop
        </ButtonLink>
      ) : counts?.all === 0 ? (
        <ButtonLink to="/products/new" variant="primary">
          Add a product
        </ButtonLink>
      ) : undefined;
    body = (
      <EmptyState title={w.title} action={action}>
        {w.body}
      </EmptyState>
    );
  } else {
    body = (
      <>
        <ProductRows rows={rows} />
        {q.isFetchNextPageError && (
          <p className="m-vh__error" role="alert">
            Couldn't load more products. Try again.
          </p>
        )}
        {q.hasNextPage && (
          <Button variant="secondary" className="m-vh__more" loading={q.isFetchingNextPage} disabled={!online} onClick={() => void q.fetchNextPage()}>
            Show more
          </Button>
        )}
        {counts && (
          <p className="m-vh__muted">
            {counts.all} {counts.all === 1 ? "product" : "products"} - {counts.live} on sale. Prices are what customers pay.
          </p>
        )}
      </>
    );
  }

  return (
    <div className="m-vh" aria-busy={loading || undefined}>
      <header className="m-vh__head">
        <div>
          <h1 className="cr-title m-vh__h">Products</h1>
          <p className="m-vh__muted">The parts you sell on CRAL. Customers pay CRAL when they order.</p>
        </div>
        {hasShop && (
          <div className="m-vh-mast__acts">
            <ButtonLink to="/products/import" variant="secondary">
              Import from CSV
            </ButtonLink>
            {/* One primary per view: the empty state carries its own when there is nothing yet. */}
            <ButtonLink to="/products/new" variant={counts?.all === 0 ? "secondary" : "primary"}>
              Add a product
            </ButtonLink>
          </div>
        )}
      </header>
      {!online && q.data && (
        <p className="m-vh__offline" role="status">
          You're offline. This is what we last saw.
        </p>
      )}
      {hasShop && overview.data && <OverviewTiles o={overview.data} />}
      {/* Room kept while the numbers load; a failed overview stays silent (the list still works). */}
      {hasShop && !overview.data && overview.fetchStatus === "fetching" && <Skeleton h={76} r={12} />}
      {(counts?.needs_action ?? 0) > 0 && key !== "needs_action" && (
        <div className="m-vh__alert" role="status">
          <span>
            {counts!.needs_action} {counts!.needs_action === 1 ? "product needs" : "products need"} something from you
          </span>
          <Button variant="secondary" size="sm" onClick={() => setKey("needs_action")}>
            Show them
          </Button>
        </div>
      )}
      <form
        className="m-pd-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(typed.trim());
        }}
      >
        <Field label="Search" type="search" icon="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, SKU or part number" />
        <Button type="submit" variant="secondary">
          Search
        </Button>
        {search && (
          <Button
            variant="ghost"
            onClick={() => {
              setTyped("");
              setSearch("");
            }}
          >
            Clear
          </Button>
        )}
      </form>
      <ChipRow label="Filter products">
        {PRODUCT_FILTERS.map((f) => {
          const n = filterCount(f.key, counts);
          return (
            <Chip key={f.key} selected={key === f.key} onClick={() => setKey(f.key)}>
              {f.label}
              {n ? ` (${n})` : ""}
            </Chip>
          );
        })}
      </ChipRow>
      {body}
    </div>
  );
}
