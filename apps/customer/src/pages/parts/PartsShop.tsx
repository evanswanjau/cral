import { useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { ArrowsDownUp } from "@phosphor-icons/react/dist/ssr/ArrowsDownUp";
import { SquaresFour } from "@phosphor-icons/react/dist/ssr/SquaresFour";
import { Car } from "@phosphor-icons/react/dist/ssr/Car";
import { ShoppingCart } from "@phosphor-icons/react/dist/ssr/ShoppingCart";
import { color, font } from "@cral/ui";
import { useSeo } from "../../lib/use-seo.js";
import { useIsAuthenticated } from "../../lib/auth.js";
import { carName, listCars } from "../../lib/garage-api.js";
import { COUNTIES } from "../../lib/kenya.js";
import { VEHICLE_MAKES_KEY, listPartCategories, listVehicleMakes } from "../../lib/parts-catalog-api.js";
import { CONDITION_LABEL, cartCount, searchProducts, useCart, type PartCondition, type StoreSearch, type StoreSort } from "../../lib/parts-store-api.js";
import { Dropdown, PIN_ICON, type DropdownOption } from "../../components/site/Dropdown.js";
import { ChoiceRow } from "../../components/site/Popover.js";
import { FilterSheet, SheetGroup } from "../../components/hire/FilterSheet.js";
import { EmptyFiltered, ListError } from "../../components/hire/ListStates.js";
import { Skeleton, VehicleCardSkeletonGrid } from "../../components/site/Skeleton.js";
import { CARD_TINTS } from "../../components/site/VehicleCard.js";
import { ProductCard } from "../../components/parts/ProductCard.js";
import { PartsAbout } from "./PartsHome.js";

/**
 * `/parts` (and `/parts/c/:slug`): the parts store (Phase 5 PT6,
 * docs/decisions/parts.md, "Search and browse"), results first like
 * `/hire` and `/drivers`. A search box (part name or part number), the
 * category, "fits my car" (a car from My cars, or a make, model and year),
 * then condition, county, price and stock behind Filters, each restated as
 * a removable tag. Every filter is in the querystring; paging is a cursor
 * behind "Show 24 more". The PT2 landing (how it works, FAQ, sell with
 * CRAL, ask dealers) follows below the results.
 *
 * Not from a canvas (none exists for the parts store); built from
 * tokens.ts and the hire search page.
 */

const PAGE = 24;
const thisYear = new Date().getFullYear();

const SORT_OPTIONS: DropdownOption[] = [
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
];
const CONDITION_OPTIONS: DropdownOption[] = [
  { value: "", label: "Any" },
  ...(Object.keys(CONDITION_LABEL) as PartCondition[]).map((c) => ({ value: c, label: CONDITION_LABEL[c] })),
];
const PRICE_OPTIONS: DropdownOption[] = [
  { value: "", label: "Any price" },
  { value: "100000", label: "Up to KES 1,000" },
  { value: "500000", label: "Up to KES 5,000" },
  { value: "1500000", label: "Up to KES 15,000" },
  { value: "5000000", label: "Up to KES 50,000" },
];
const STOCK_OPTIONS: DropdownOption[] = [
  { value: "", label: "In stock" },
  { value: "all", label: "Include out of stock" },
];
const YEAR_OPTIONS: DropdownOption[] = [
  { value: "", label: "Any year" },
  ...Array.from({ length: 40 }, (_, i) => String(thisYear - i)).map((y) => ({ value: y, label: y })),
];

export function PartsShop(): JSX.Element {
  const navigate = useNavigate();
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

  const { data: cats } = useQuery({ queryKey: ["catalog", "part-categories"], queryFn: listPartCategories, staleTime: 3_600_000 });
  const { data: makes } = useQuery({ queryKey: VEHICLE_MAKES_KEY, queryFn: listVehicleMakes, staleTime: 3_600_000 });
  const { data: myCars } = useQuery({ queryKey: ["my-cars"], queryFn: listCars, enabled: signedIn });

  const category = slug ?? get("category");
  const q = get("q");
  const makeId = get("make_id");
  const modelId = get("model_id");
  const year = get("year");
  const carId = get("car");
  const condition = get("condition");
  const county = get("county");
  const maxPrice = get("max_price");
  const stock = get("stock");
  const sort = (SORT_OPTIONS.some((o) => o.value === get("sort")) ? get("sort") : "newest") as StoreSort;
  const [typed, setTyped] = useState(q);

  const allCats = cats?.data ?? [];
  const catOptions: DropdownOption[] = [
    { value: "", label: "All parts" },
    ...allCats.flatMap((c) => [{ value: c.slug, label: c.name }, ...c.children.map((k) => ({ value: k.slug, label: `  ${k.name}` }))]),
  ];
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

  const query = useMemo<StoreSearch>(() => {
    const s: StoreSearch = { sort, limit: PAGE };
    if (q) s.q = q;
    if (category) s.category = category;
    if (modelId) s.model_id = modelId;
    else if (makeId) s.make_id = makeId;
    if (year) s.year = Number(year);
    if (condition) s.condition = condition as PartCondition;
    if (county) s.county = county;
    if (maxPrice) s.max_price = Number(maxPrice);
    if (stock === "all") s.in_stock = false;
    return s;
  }, [q, category, makeId, modelId, year, condition, county, maxPrice, stock, sort]);

  const list = useInfiniteQuery({
    queryKey: ["parts", "search", query],
    queryFn: ({ pageParam }) => searchProducts(pageParam ? { ...query, cursor: pageParam } : query),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.has_more ? (last.next_cursor ?? undefined) : undefined),
  });
  const results = list.data?.pages.flatMap((p) => p.data) ?? [];
  const { isLoading, isError, hasNextPage, isFetchingNextPage } = list;

  const fitsLabel = myCar ? carName(myCar) : model ? `${make?.name} ${model.name}${year ? ` ${year}` : ""}` : make ? make.name : "";
  const tags = [
    ...(q ? [{ key: "q", label: `"${q}"`, remove: () => { setTyped(""); set({ q: undefined }); } }] : []),
    ...(fitsLabel ? [{ key: "fits", label: `Fits ${fitsLabel}`, remove: () => set({ car: undefined, make_id: undefined, model_id: undefined, year: undefined }) }] : []),
    ...(condition ? [{ key: "condition", label: CONDITION_LABEL[condition as PartCondition] ?? condition, remove: () => set({ condition: undefined }) }] : []),
    ...(county ? [{ key: "county", label: county, remove: () => set({ county: undefined }) }] : []),
    ...(maxPrice ? [{ key: "max_price", label: PRICE_OPTIONS.find((o) => o.value === maxPrice)?.label ?? maxPrice, remove: () => set({ max_price: undefined }) }] : []),
    ...(stock === "all" ? [{ key: "stock", label: "Out of stock shown", remove: () => set({ stock: undefined }) }] : []),
  ];
  const anyFilter = tags.length > 0 || !!category;
  const clearAll = () => {
    setTyped("");
    if (slug) navigate("/parts");
    else setParams(new URLSearchParams(), { replace: true });
  };
  const sheetCount = [condition, county, maxPrice, stock === "all" ? "x" : ""].filter(Boolean).length + (makeId && !carId ? 1 : 0);

  const carOptions: DropdownOption[] = [
    { value: "", label: "Any car" },
    ...linkedCars.map((c) => ({ value: c.id, label: carName(c) })),
  ];

  return (
    <div>
      <div className="cral-hire" style={{ padding: "clamp(16px,2.6vw,28px) 16px clamp(32px,5vw,56px)" }}>
        <div style={{ maxWidth: 1240, margin: "0 auto", minWidth: 0 }}>
          <div style={{ margin: "4px 0 16px", display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12, flexWrap: "wrap" }}>
            <div>
              <h1
                style={{
                  margin: "0 0 6px",
                  font: `700 clamp(24px,2.8vw,32px)/1.1 ${font.display}`,
                  fontVariationSettings: "'wdth' 108",
                  letterSpacing: "-.025em",
                  color: color.ink,
                }}
              >
                {catName ?? "Spare parts"}
              </h1>
              <p style={{ margin: 0, font: `400 14px/1.5 ${font.sans}`, color: color.neutral[600] }}>
                From parts shops CRAL has checked and visited. Each listing says which cars it fits.
              </p>
            </div>
            <Link
              to="/cart"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                height: 44,
                padding: "0 16px",
                borderRadius: 8,
                border: `1px solid ${color.neutral[200]}`,
                background: "#FFFFFF",
                color: color.ink,
                font: `600 14px/1 ${font.sans}`,
                textDecoration: "none",
              }}
            >
              <ShoppingCart size={18} aria-hidden="true" />
              Cart{cartCount(cart) ? ` (${cartCount(cart)})` : ""}
            </Link>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              set({ q: typed.trim() || undefined });
            }}
            style={{ display: "flex", gap: 8, marginBottom: 10 }}
            role="search"
          >
            <label style={{ flex: 1, position: "relative", minWidth: 0 }}>
              <span className="sr-only" style={{ position: "absolute", width: 1, height: 1, overflow: "hidden", clip: "rect(0 0 0 0)" }}>
                Search parts
              </span>
              <MagnifyingGlass size={18} aria-hidden="true" style={{ position: "absolute", left: 14, top: 15, color: color.neutral[500] }} />
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder="Part name or part number, like brake pads or 04465-12592"
                style={{
                  width: "100%",
                  boxSizing: "border-box",
                  height: 48,
                  padding: "0 14px 0 42px",
                  border: `1px solid ${color.neutral[200]}`,
                  borderRadius: 12,
                  font: `400 15px/1 ${font.sans}`,
                  color: color.ink,
                  background: "#FFFFFF",
                }}
              />
            </label>
            <button
              type="submit"
              style={{ height: 48, padding: "0 20px", background: color.cruzBlue, color: "#FFFFFF", border: "none", borderRadius: 12, font: `600 15px/1 ${font.sans}`, cursor: "pointer" }}
            >
              Search
            </button>
          </form>

          <div
            className="cral-filterbar cral-hire-bar"
            style={{
              background: "#FFFFFF",
              border: `1px solid ${color.neutral[200]}`,
              borderRadius: 16,
              padding: 8,
              marginBottom: tags.length > 0 ? 10 : 16,
              boxShadow: "0 8px 22px rgba(11,15,26,.05)",
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <Dropdown
              variant="pill"
              label="Category"
              icon={<SquaresFour size={16} aria-hidden="true" />}
              value={category}
              placeholder="All parts"
              options={catOptions}
              onChange={(v) => {
                if (slug) navigate(`${v ? `/parts/c/${v}` : "/parts"}?${params.toString()}`);
                else set({ category: v || undefined });
              }}
            />
            {signedIn && linkedCars.length > 0 && (
              <Dropdown
                variant="pill"
                label="Fits my car"
                icon={<Car size={16} aria-hidden="true" />}
                value={carId}
                placeholder="Any car"
                options={carOptions}
                onChange={(v) => {
                  const c = linkedCars.find((x) => x.id === v);
                  set(c ? { car: c.id, make_id: c.make_id ?? undefined, model_id: c.model_id ?? undefined, year: String(c.year) } : { car: undefined, make_id: undefined, model_id: undefined, year: undefined });
                }}
              />
            )}
            <FilterSheet count={sheetCount} onClear={() => set({ condition: undefined, county: undefined, max_price: undefined, stock: undefined, car: undefined, make_id: undefined, model_id: undefined, year: undefined })}>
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
                options={SORT_OPTIONS}
                onChange={(v) => set({ sort: v === "newest" ? undefined : v })}
              />
            </div>
          </div>

          {tags.length > 0 && (
            <div style={{ display: "flex", flexWrap: "wrap", gap: 7, marginBottom: 16 }}>
              {tags.map((t) => (
                <button key={t.key} type="button" className="cral-tag" onClick={t.remove} aria-label={`Remove ${t.label}`}>
                  {t.label}
                  <X size={13} weight="bold" aria-hidden="true" />
                </button>
              ))}
              <button type="button" onClick={clearAll} className="cral-text-btn" style={{ color: color.cruzBlue }}>
                Clear all
              </button>
            </div>
          )}

          <div style={{ minHeight: 20, marginBottom: 12 }}>
            {isLoading ? (
              <Skeleton height={16} width={140} />
            ) : (
              anyFilter &&
              results.length > 0 && (
                <span style={{ font: `600 14px/1.4 ${font.sans}`, color: color.ink }}>
                  {results.length}
                  {hasNextPage ? "+" : ""} {results.length === 1 && !hasNextPage ? "match" : "matches"}
                </span>
              )
            )}
          </div>

          {isError && results.length === 0 && <ListError onRetry={() => void list.refetch()} />}

          {!isLoading && !isError && results.length === 0 && (
            <EmptyFiltered
              title={anyFilter ? "No parts match." : "No parts listed yet."}
              hint="Can't find it? Ask parts dealers near you for a price instead, or clear a filter."
              onClear={clearAll}
            />
          )}

          {(results.length > 0 || isLoading) && (
            <div className="cral-hire-grid">
              {results.map((p, i) => (
                <ProductCard key={p.id} p={p} tint={CARD_TINTS[i % CARD_TINTS.length] as string} onOpen={() => navigate(`/parts/p/${p.id}`)} />
              ))}
              {isLoading && <VehicleCardSkeletonGrid count={8} />}
              {isFetchingNextPage && <VehicleCardSkeletonGrid count={4} />}
            </div>
          )}

          {list.isFetchNextPageError && !isFetchingNextPage && (
            <div style={{ paddingTop: 24 }}>
              <ListError onRetry={() => void list.fetchNextPage()} />
            </div>
          )}

          {hasNextPage && !isFetchingNextPage && !list.isFetchNextPageError && (
            <div style={{ display: "flex", justifyContent: "center", paddingTop: 24 }}>
              <button
                type="button"
                onClick={() => void list.fetchNextPage()}
                style={{ height: 44, padding: "0 22px", background: "#FFFFFF", color: color.ink, border: `1px solid ${color.neutral[200]}`, borderRadius: 8, font: `600 14px/1 ${font.sans}`, cursor: "pointer" }}
              >
                Show {PAGE} more
              </button>
            </div>
          )}

          <div
            style={{
              marginTop: 28,
              padding: "16px 18px",
              border: `1px dashed ${color.neutral[300]}`,
              borderRadius: 12,
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <span style={{ font: `400 14px/1.5 ${font.sans}`, color: color.neutral[700] }}>
              <strong style={{ color: color.ink }}>Can't find the part?</strong> Ask up to 5 parts dealers in your county to
              quote for your exact car.
            </span>
            <Link to="/my-parts" style={{ font: `600 14px/1 ${font.sans}`, color: color.cruzBlue, textDecoration: "none" }}>
              Ask dealers for a price ›
            </Link>
          </div>
        </div>
      </div>
      <PartsAbout />
    </div>
  );
}
