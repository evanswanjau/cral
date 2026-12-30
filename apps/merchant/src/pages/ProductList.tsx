import { useRef, useState } from "react";
import { Search } from "lucide-react";
import { ActionLink, ListPage } from "@/components/list/ListPage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { OverviewTiles, ProductRows } from "../components/products/ProductRows.js";
import { useOutletList } from "../lib/outlets-api.js";
import { usePartsOverview, useProductPages } from "../lib/parts-products-api.js";
import { PRODUCT_FILTERS, emptyWords, filterCount, type ProductFilterKey } from "../lib/product-view.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * "Products" on v2 (Phase 7 M7a): the seller's numbers, filters with
 * the API's whole-set counts, search, and every product through the
 * cursor (v1 stopped at 50). Counts come from the API, never estimated.
 * The look is the admin
 * Portal's (`components/list`).
 */
export function ProductList(): JSX.Element {
  usePageTitle("Products");
  const [key, setKey] = useState<ProductFilterKey>("all");
  const [typed, setTyped] = useState("");
  const [search, setSearch] = useState("");
  const chosen = PRODUCT_FILTERS.find((f) => f.key === key) ?? PRODUCT_FILTERS[0]!;
  const q = useProductPages({ status: chosen.status, stock: chosen.stock, q: search });
  const outlets = useOutletList();
  const overview = usePartsOverview();

  // Keep the last whole-set counts while a new filter's first page loads, so the chips don't blank.
  const lastCounts = useRef(q.data?.pages[0]?.counts);
  if (q.data?.pages[0]) lastCounts.current = q.data.pages[0].counts;
  const counts = lastCounts.current;
  const rows = q.data?.pages.flatMap((p) => p.data) ?? [];
  // Unknown until the outlets load: no "add your shop" until we know there's none.
  const hasShop = outlets.data ? outlets.data.data.some((o) => o.kind === "parts") : undefined;

  const words = emptyWords({ hasShop: hasShop !== false, any: (counts?.all ?? 0) > 0, key, search });
  const needs = counts?.needs_action ?? 0;

  return (
    <ListPage
      title="Products"
      lede="The parts you sell on CRAL. Customers pay CRAL when they order."
      actions={
        hasShop && (
          <>
            <ActionLink to="/products/import">Import from CSV</ActionLink>
            {/* One primary per view: the empty state carries its own when there is nothing yet. */}
            <ActionLink to="/products/new" primary={counts?.all !== 0}>
              Add a product
            </ActionLink>
          </>
        )
      }
      stats={
        // Room kept while the numbers load; a failed overview stays silent (the list still works).
        hasShop && (overview.data ? <OverviewTiles o={overview.data} /> : overview.fetchStatus === "fetching" ? <Skeleton className="h-[92px] rounded-2xl" /> : null)
      }
      alert={
        needs > 0 && key !== "needs_action"
          ? {
              words: `${needs} ${needs === 1 ? "product needs" : "products need"} something from you`,
              action: (
                <Button variant="outline" className="text-foreground max-[899px]:h-11" onClick={() => setKey("needs_action")}>
                  Show them
                </Button>
              ),
            }
          : null
      }
      search={
        <form
          className="flex min-w-0 items-center gap-2 max-[899px]:w-full"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(typed.trim());
          }}
        >
          <span className="relative min-w-0 flex-1 min-[900px]:w-[260px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input
              type="search"
              aria-label="Search products"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Name, SKU or part number"
              className="pl-9 text-[13px] max-[899px]:h-11 max-[899px]:text-base [&::-webkit-search-cancel-button]:hidden"
            />
          </span>
          <Button type="submit" variant="outline" className="h-9 max-[899px]:h-11">
            Search
          </Button>
          {search && (
            <Button
              variant="ghost"
              type="button"
              className="h-9 max-[899px]:h-11"
              onClick={() => {
                setTyped("");
                setSearch("");
              }}
            >
              Clear
            </Button>
          )}
        </form>
      }
      filters={{
        label: "Filter products",
        value: key,
        onChange: setKey,
        options: PRODUCT_FILTERS.map((f) => ({ key: f.key, label: f.label, count: filterCount(f.key, counts) })),
      }}
      q={q}
      count={rows.length}
      noun="products"
      empty={{
        title: words.title,
        body: words.body,
        filtered: (counts?.all ?? 0) > 0,
        action:
          hasShop === false ? (
            <ActionLink to="/premises/new?kind=parts" primary>
              Add your shop
            </ActionLink>
          ) : counts?.all === 0 ? (
            <ActionLink to="/products/new" primary>
              Add a product
            </ActionLink>
          ) : undefined,
      }}
      foot={counts && `${counts.all} ${counts.all === 1 ? "product" : "products"} - ${counts.live} on sale. Prices are what customers pay.`}
    >
      <ProductRows rows={rows} />
    </ListPage>
  );
}
