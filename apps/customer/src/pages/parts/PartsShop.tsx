import { useState, type MouseEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import { Car } from "@phosphor-icons/react/dist/ssr/Car";
import { Button, Chip, ChipRow, EmptyState, ErrorState, Field, Icon, ListingCard, OfflineState, SlowBar, useOnline } from "@cral/ui/v2";
import { useSeo } from "../../lib/use-seo.js";
import { useSlow } from "../../lib/use-slow.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { carName, listCars } from "../../lib/garage-api.js";
import { COUNTIES } from "../../lib/kenya.js";
import { VEHICLE_MAKES_KEY, listPartCategories, listVehicleMakes } from "../../lib/parts-catalog-api.js";
import { CONDITION_LABEL, cartCount, searchProducts, useCart, type PartCondition } from "../../lib/parts-store-api.js";
import { PRICE_CEILINGS, SHOP_PAGE, SORTS, productCardProps, shopSearch } from "../../lib/parts-shop.js";
import { Dropdown, PIN_ICON, type DropdownOption } from "../../components/site/Dropdown.js";
import { ChoiceRow } from "../../components/site/Popover.js";
import { FilterSheet, SheetGroup } from "../../components/hire/FilterSheet.js";
import { CardSkeleton } from "../../components/site/CardSkeleton.js";
import { SampleTag } from "../../components/site/SampleTag.js";
import { PartsAbout } from "./PartsHome.js";
import "../../components/hire/hire.css";
import "../../components/buy/buy.css";
import "../../components/parts/shop.css";

/**
 * `/parts` (and `/parts/c/:slug`): the parts store (Phase 5 PT6,
 * `parts.md` "Search and browse"), on v2 in Phase 7 C7b2 on the `/hire`
 * and `/buy` search frame: results first, a search box (part name or part
 * number), category chips, "fits my car", then condition, price and stock
 * behind Filters, county and sort as pills, each set filter a removable
 * tag. Every filter is in the address; paging is a cursor behind "Show
 * 24 more". The PT2 explainer (ask dealers, FAQ, sell with CRAL) follows.
 *
 * A card's facts are the seller's claims and real counts only
 * (`lib/parts-shop.ts`). Not from a canvas file.
 */

const thisYear = new Date().getFullYear();
const CONDITION_OPTIONS: DropdownOption[] = [
  { value: "", label: "Any" },
  ...(Object.keys(CONDITION_LABEL) as PartCondition[]).map((c) => ({ value: c, label: CONDITION_LABEL[c] })),
];
const PRICE_OPTIONS: DropdownOption[] = [{ value: "", label: "Any price" }, ...PRICE_CEILINGS];
const STOCK_OPTIONS: DropdownOption[] = [
  { value: "", label: "In stock" },
  { value: "all", label: "Include out of stock" },
];
const YEAR_OPTIONS: DropdownOption[] = [
  { value: "", label: "Any year" },
  ...Array.from({ length: 40 }, (_, i) => String(thisYear - i)).map((y) => ({ value: y, label: y })),
];
const FITS_KEYS = { car: undefined, make_id: undefined, model_id: undefined, year: undefined };

export function PartsShop(): JSX.Element {
  const navigate = useNavigate();
  const online = useOnline();
  const { slug } = useParams();
  const [params, setParams] = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const set = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    setParams(next, { replace: true });
  };
  const signedIn = useIsAuthenticated();
  const cart = useCart();
  const inCart = cartCount(cart);

  const cats = useQuery({ queryKey: ["catalog", "part-categories"], queryFn: listPartCategories, staleTime: 3_600_000 });
  const { data: makes } = useQuery({ queryKey: VEHICLE_MAKES_KEY, queryFn: listVehicleMakes, staleTime: 3_600_000 });
  const { data: myCars } = useQuery({ queryKey: ["my-cars"], queryFn: listCars, enabled: signedIn });

  const query = shopSearch(params, slug);
  const category = query.category ?? "";
  const q = query.q ?? "";
  const makeId = get("make_id");
  const modelId = get("model_id");
  const year = query.year ? String(query.year) : "";
  const carId = get("car");
  const condition = query.condition ?? "";
  const county = query.county ?? "";
  const maxPrice = query.max_price ? String(query.max_price) : "";
  const stock = get("stock");
  const sort = query.sort ?? "newest";
  const [typed, setTyped] = useState(q);

  const allCats = cats.data?.data ?? [];
  const parent = allCats.find((c) => c.slug === category || c.children.some((k) => k.slug === category));
  const catName = allCats.flatMap((c) => [c, ...c.children]).find((c) => c.slug === category)?.name;
  const make = makes?.data.find((m) => m.id === makeId);
  const model = make?.models.find((m) => m.id === modelId);
  const linkedCars = (myCars?.data ?? []).filter((c) => c.model_id);
  const myCar = linkedCars.find((c) => c.id === carId);

  useSeo({
    title: catName ? `${catName} - spare parts in Kenya` : "Spare parts in Kenya",
    description: "Buy spare parts from parts shops CRAL has checked. Search by part name or number, see which cars each part fits, pay CRAL by M-Pesa.",
    path: slug ? `/parts/c/${slug}` : "/parts",
  });

  const list = useInfiniteQuery({
    queryKey: ["parts", "search", query],
    queryFn: ({ pageParam }) => searchProducts(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const results = list.data?.pages.flatMap((p) => p.data) ?? [];
  const { isError, hasNextPage, isFetchingNextPage } = list;
  // Pending, not isLoading: offline, TanStack pauses the first request.
  const isLoading = list.isPending && list.fetchStatus === "fetching";
  const paused = list.isPending && list.fetchStatus === "paused";
  const slow = useSlow(isLoading);
  const retry = () => void list.refetch();

  /** A category is a path; the other filters ride along in the query. */
  const toCategory = (next: string) => {
    const rest = new URLSearchParams(params);
    rest.delete("category");
    const qs = rest.toString();
    navigate(`${next ? `/parts/c/${next}` : "/parts"}${qs ? `?${qs}` : ""}`, { replace: true });
  };

  const fitsLabel = myCar ? carName(myCar) : model ? `${make?.name ?? ""} ${model.name}${year ? ` ${year}` : ""}` : make ? make.name : "";
  const tags: Array<{ key: string; label: string; remove: () => void }> = [];
  if (q)
    tags.push({
      key: "q",
      label: `"${q}"`,
      remove: () => {
        setTyped("");
        set({ q: undefined });
      },
    });
  if (fitsLabel) tags.push({ key: "fits", label: `Fits ${fitsLabel}`, remove: () => set(FITS_KEYS) });
  if (condition) tags.push({ key: "condition", label: CONDITION_LABEL[condition], remove: () => set({ condition: undefined }) });
  if (county) tags.push({ key: "county", label: county, remove: () => set({ county: undefined }) });
  if (maxPrice) tags.push({ key: "max_price", label: PRICE_CEILINGS.find((o) => o.value === maxPrice)?.label ?? maxPrice, remove: () => set({ max_price: undefined }) });
  if (stock === "all") tags.push({ key: "stock", label: "Out of stock shown", remove: () => set({ stock: undefined }) });
  const anyFilter = tags.length > 0 || !!category;
  const clearAll = () => {
    setTyped("");
    if (slug) navigate("/parts", { replace: true });
    else setParams(new URLSearchParams(), { replace: true });
  };
  const sheetCount = [condition, maxPrice, stock === "all" ? "x" : ""].filter(Boolean).length + (makeId && !carId ? 1 : 0);
  const carOptions: DropdownOption[] = [{ value: "", label: "Any car" }, ...linkedCars.map((c) => ({ value: c.id, label: carName(c) }))];

  let body: ReactNode;
  if (results.length === 0 && (paused || (!online && list.isPending))) {
    body = <OfflineState onRetry={retry} />;
  } else if (isError && results.length === 0) {
    body = online ? <ErrorState onRetry={retry} /> : <OfflineState onRetry={retry} />;
  } else if (!list.isPending && results.length === 0) {
    body = anyFilter ? (
      <EmptyState
        title="No parts match"
        action={
          <Button variant="secondary" onClick={clearAll}>
            Clear filters
          </Button>
        }
      >
        Try fewer words, or ask dealers for a price below.
      </EmptyState>
    ) : (
      <EmptyState title="No parts listed yet">Ask dealers for a price below.</EmptyState>
    );
  } else {
    body = (
      <div className="cral-grid cral-pgrid" aria-busy={isLoading || isFetchingNextPage || undefined}>
        {results.map((p, i) => {
          const { sample, ...card } = productCardProps(p);
          return (
            <ListingCard
              key={p.id}
              href={`/parts/p/${p.id}`}
              {...card}
              fallbackIcon="box"
              priority={i < 2}
              badge={sample ? <SampleTag /> : undefined}
              onOpen={(e: MouseEvent<HTMLAnchorElement>) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
                e.preventDefault();
                navigate(`/parts/p/${p.id}`);
              }}
            />
          );
        })}
        {(isLoading || isFetchingNextPage) && Array.from({ length: isLoading ? 8 : 4 }, (_, i) => <CardSkeleton key={`s${i}`} />)}
      </div>
    );
  }

  return (
    <div>
      <div className="cral-hire">
        <div className="cral-hire__head cral-buy-head">
          <div>
            <h1 className="cr-title cral-hire__h">{catName ?? "Spare parts"}</h1>
            <p className="cral-hire__lede">From parts shops CRAL has checked. Each listing says which cars it fits.</p>
          </div>
          <Link to="/cart" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <Icon name="box" size={18} />
              <span className="cr-btn__label">{inCart ? `Cart (${inCart})` : "Cart"}</span>
            </span>
          </Link>
        </div>

        <form
          role="search"
          className="cral-pshop__search"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q: typed.trim() || undefined });
          }}
        >
          <Field label="Search parts" icon="search" type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Part name or number" enterKeyHint="search" />
          <Button type="submit">Search</Button>
        </form>

        {allCats.length > 0 && (
          <div className="cral-hire__chips">
            <ChipRow label="Category">
              <Chip selected={!category} onClick={() => toCategory("")}>
                All parts
              </Chip>
              {allCats.map((c) => (
                <Chip key={c.slug} selected={parent?.slug === c.slug} onClick={() => toCategory(parent?.slug === c.slug && category === c.slug ? "" : c.slug)}>
                  {c.name}
                </Chip>
              ))}
            </ChipRow>
            {parent && parent.children.length > 0 && (
              <ChipRow label={`${parent.name} parts`}>
                {parent.children.map((k) => (
                  <Chip key={k.slug} selected={category === k.slug} onClick={() => toCategory(category === k.slug ? parent.slug : k.slug)}>
                    {k.name}
                  </Chip>
                ))}
              </ChipRow>
            )}
          </div>
        )}

        <div className="cral-hire__bar cral-hire-bar">
          {signedIn && linkedCars.length > 0 && (
            <Dropdown
              variant="pill"
              label="Fits my car"
              icon={<Car size={16} aria-hidden="true" />}
              value={carId}
              neutralValue=""
              placeholder="Any car"
              options={carOptions}
              onChange={(v) => {
                const c = linkedCars.find((x) => x.id === v);
                set(c ? { car: c.id, make_id: c.make_id ?? undefined, model_id: c.model_id ?? undefined, year: String(c.year) } : FITS_KEYS);
              }}
            />
          )}
          <FilterSheet count={sheetCount} onClear={() => set({ condition: undefined, max_price: undefined, stock: undefined, ...FITS_KEYS })}>
            <SheetGroup heading="FITS" {...(signedIn ? {} : { hint: "Signed in? Pick one of My cars instead." })}>
              <div style={{ display: "grid", gap: 8 }}>
                <Dropdown
                  variant="field"
                  label="Make"
                  value={makeId}
                  placeholder="Any make"
                  options={[{ value: "", label: "Any make" }, ...(makes?.data ?? []).map((m) => ({ value: m.id, label: m.name }))]}
                  onChange={(v) => set({ car: undefined, make_id: v || undefined, model_id: undefined })}
                />
                <Dropdown
                  variant="field"
                  label="Model"
                  value={modelId}
                  placeholder={make ? "Any model" : "Pick the make first"}
                  disabled={!make}
                  options={[{ value: "", label: "Any model" }, ...(make?.models ?? []).map((m) => ({ value: m.id, label: m.name }))]}
                  onChange={(v) => set({ car: undefined, model_id: v || undefined })}
                />
                <Dropdown
                  variant="field"
                  label="Year"
                  value={year}
                  placeholder="Any year"
                  disabled={!make}
                  options={YEAR_OPTIONS}
                  onChange={(v) => set({ car: undefined, year: v || undefined })}
                />
              </div>
            </SheetGroup>
            <SheetGroup heading="CONDITION">
              <ChoiceRow name="Condition" value={condition} options={CONDITION_OPTIONS} onChange={(v) => set({ condition: v || undefined })} />
            </SheetGroup>
            <SheetGroup heading="PRICE">
              <ChoiceRow name="Price ceiling" value={maxPrice} options={PRICE_OPTIONS} onChange={(v) => set({ max_price: v || undefined })} />
            </SheetGroup>
            <SheetGroup heading="STOCK">
              <ChoiceRow name="Stock" value={stock} options={STOCK_OPTIONS} onChange={(v) => set({ stock: v || undefined })} />
            </SheetGroup>
          </FilterSheet>
          <Dropdown
            variant="pill"
            label="Shop's county"
            icon={PIN_ICON}
            value={county}
            neutralValue=""
            placeholder="Anywhere"
            options={[{ value: "", label: "Anywhere" }, ...COUNTIES.map((c) => ({ value: c, label: c }))]}
            onChange={(v) => set({ county: v || undefined })}
          />
          <div className="cral-hire-sort">
            <Dropdown
              variant="pill"
              label="Sort"
              icon={<ArrowsDownUp size={16} aria-hidden="true" />}
              value={sort}
              neutralValue="newest"
              placeholder="Newest"
              options={SORTS}
              onChange={(v) => set({ sort: v === "newest" ? undefined : v })}
            />
          </div>
        </div>

        {tags.length > 0 && (
          <div className="cral-hire__tags">
            {tags.map((t) => (
              <button key={t.key} type="button" className="cral-tag" onClick={t.remove} aria-label={`Remove ${t.label}`}>
                {t.label}
                <X size={13} weight="bold" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}

        <div className="cral-hire__count" aria-live="polite">
          {!isLoading && anyFilter && results.length > 0 && (
            <span className="cral-hire__matches">
              {results.length}
              {hasNextPage ? "+" : ""} {results.length === 1 && !hasNextPage ? "match" : "matches"}
            </span>
          )}
          {anyFilter && (
            <button type="button" onClick={clearAll} className="cral-text-btn cral-hire__clear">
              Clear all
            </button>
          )}
        </div>

        {slow && <SlowBar />}
        {body}

        {list.isFetchNextPageError && !isFetchingNextPage && (
          <div className="cral-hire__more">
            {online ? <ErrorState onRetry={() => void list.fetchNextPage()} /> : <OfflineState onRetry={() => void list.fetchNextPage()} />}
          </div>
        )}
        {hasNextPage && !isFetchingNextPage && !list.isFetchNextPageError && (
          <div className="cral-hire__more">
            <Button variant="secondary" onClick={() => void list.fetchNextPage()}>
              Show {SHOP_PAGE} more
            </Button>
          </div>
        )}
        {!isLoading && !hasNextPage && results.length > 0 && <p className="cral-hire__end">{anyFilter ? "That's every one matching." : "That's every one listed."}</p>}

        <div className="cral-pshop__ask">
          <span>
            <strong>Can't find the part?</strong> Ask parts dealers in your county to quote for your exact car.
          </span>
          <Link to="/my-parts" className="cr-btn cr-btn--secondary cr-btn--md">
            <span className="cr-btn__face">
              <span className="cr-btn__label">Ask dealers for a price</span>
            </span>
          </Link>
        </div>
      </div>
      <PartsAbout />
    </div>
  );
}
