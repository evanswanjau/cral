import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { P } from "../components/portal/styles.js";
import { PRODUCT_STATUS } from "../components/portal/status.js";
import { CONDITION_SHORT, fmtKes, usePartsOverview, useProductList, type Product, type ProductFilter } from "../lib/parts-products-api.js";
import { useOutletList } from "../lib/outlets-api.js";
import { usePageTitle } from "../lib/use-page-title.js";

/**
 * "Products" (Phase 5 PT4, docs/decisions/parts.md): a parts seller's
 * catalogue with stock at a glance. Counts come from the API over every
 * product, never estimated. Not from a canvas; built from tokens.ts and the
 * portal's list idiom (SaleList).
 */

const FILTERS: { key: string; label: string; f: Partial<ProductFilter> }[] = [
  { key: "all", label: "All", f: { status: "all", stock: "any" } },
  { key: "live", label: "On sale", f: { status: "live", stock: "any" } },
  { key: "needs_action", label: "Needs action", f: { status: "needs_action", stock: "any" } },
  { key: "pending", label: "With CRAL", f: { status: "pending", stock: "any" } },
  { key: "low", label: "Low stock", f: { status: "all", stock: "low" } },
  { key: "out", label: "Out of stock", f: { status: "all", stock: "out" } },
  { key: "draft", label: "Drafts", f: { status: "draft", stock: "any" } },
];

function StockLabel({ p }: { p: Product }): JSX.Element {
  const color = p.stock.state === "out" ? "#A50E22" : p.stock.state === "low" ? "#8A5200" : "#5A6373";
  const word = p.stock.state === "out" ? "Out of stock" : `${p.stock.available} in stock`;
  return <span style={{ ...P.docsLabel, color }}>{word}</span>;
}

function Row({ p, onOpen }: { p: Product; onOpen: () => void }): JSX.Element {
  const meta = PRODUCT_STATUS[p.status];
  return (
    <div
      className="m-trow"
      style={{ ...P.row, gridTemplateColumns: "minmax(0,2fr) 150px 120px 130px 20px" }}
      onClick={onOpen}
      onMouseEnter={(e) => (e.currentTarget.style.background = "#FAFBFC")}
      onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
    >
      <div style={P.rowTitleWrap}>
        <div style={P.rowTitleLine}>
          <span style={P.rowTitle}>{p.title}</span>
        </div>
        <div style={P.rowMeta}>
          {[p.category?.name, CONDITION_SHORT[p.condition], p.sku].filter(Boolean).join(" · ")}
        </div>
      </div>
      <span style={{ ...P.statusTag, background: meta.tint, border: `1px solid ${meta.border}`, color: meta.text }}>
        <span style={{ ...P.statusDot, background: meta.core }} />
        {meta.label}
      </span>
      <StockLabel p={p} />
      <span style={{ ...P.rateLabel, textAlign: "left", color: "#0B0F1A" }}>{fmtKes(p.price)}</span>
      <span style={P.chevron}>›</span>
    </div>
  );
}

export function ProductList(): JSX.Element {
  usePageTitle("Products");
  const navigate = useNavigate();
  const [filterKey, setFilterKey] = useState("all");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const chosen = FILTERS.find((f) => f.key === filterKey) ?? FILTERS[0]!;
  const filter: ProductFilter = { status: chosen.f.status ?? "all", stock: chosen.f.stock ?? "any", q: search };
  const { data, isPending } = useProductList(filter);
  const { data: outlets } = useOutletList();
  const hasShop = (outlets?.data ?? []).some((o) => o.kind === "parts");
  const counts = data?.counts;
  const countFor: Record<string, number | undefined> = {
    all: counts?.all,
    live: counts?.live,
    needs_action: counts?.needs_action,
    pending: counts?.with_cral,
    low: counts?.low_stock,
    out: counts?.out_of_stock,
  };

  return (
    <div>
      <div style={P.listHead}>
        <div>
          <h1 style={P.h1}>Products</h1>
          <p style={P.lede}>
            The parts you sell on CRAL. Customers pay CRAL when they order; you're paid after they confirm the part
            arrived. Your first 20 products are checked by CRAL before they go on sale.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {hasShop && (
            <button type="button" style={{ ...P.actionBtn, minHeight: 44 }} onClick={() => navigate("/products/import")}>
              Import from CSV
            </button>
          )}
          <button type="button" style={P.addButton} onClick={() => navigate(hasShop ? "/products/new" : "/premises/new?kind=parts")}>
            {hasShop ? "Add a product" : "Add your shop first"}
          </button>
        </div>
      </div>

      {hasShop && <OverviewTiles />}

      <div style={{ ...P.filterRow, flexWrap: "wrap" }}>
        {FILTERS.map((f) => {
          const on = f.key === filterKey;
          const n = countFor[f.key];
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => setFilterKey(f.key)}
              style={{
                ...P.filterPill,
                background: on ? "#0F23A8" : "#FFFFFF",
                color: on ? "#FFFFFF" : "#333B4A",
                borderColor: on ? "#0F23A8" : "#E4E7EC",
              }}
            >
              {f.label}
              {n !== undefined && n > 0 ? ` · ${n}` : ""}
            </button>
          );
        })}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSearch(q);
          }}
          style={{ marginLeft: "auto", display: "flex", gap: 8 }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search name, SKU or part number"
            aria-label="Search products"
            style={{ ...P.fieldInputText, height: 40, minWidth: 220 }}
          />
        </form>
      </div>

      <div style={P.table}>
        {isPending || !data ? (
          <div style={{ ...P.emptyWrap, color: "#838C9B" }}>Loading…</div>
        ) : data.data.length === 0 ? (
          <div style={P.emptyWrap}>
            <div style={P.emptyTitle}>{counts?.all ? "Nothing here" : "No products yet"}</div>
            <p style={P.emptyBody}>
              {counts?.all
                ? "No product matches this filter."
                : hasShop
                  ? "Add a part with a photo, its price, how many you have and the cars it fits."
                  : "Products ship from your parts shop. Add the shop under Premises; CRAL visits it before you can sell."}
            </p>
          </div>
        ) : (
          <>
            {data.data.map((p) => (
              <Row key={p.id} p={p} onOpen={() => navigate(`/products/${p.id}`)} />
            ))}
            <div style={P.tableFooter}>
              <span style={P.tableFooterLeft}>
                {counts?.all ?? 0} PRODUCTS · {counts?.live ?? 0} ON SALE
              </span>
              <span style={P.tableFooterRight}>Prices are what customers pay. You keep the amount shown on each product.</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * The seller's numbers (PT9), every one counted from real rows: take-home
 * this month from confirmed orders, orders to send, open problems, stock
 * states, and the best sellers of the last 30 days. Shillings only.
 */
function OverviewTiles(): JSX.Element | null {
  const navigate = useNavigate();
  const { data } = usePartsOverview();
  if (!data) return null;
  const tiles: { k: string; v: string; to?: string }[] = [
    { k: "TAKE-HOME THIS MONTH", v: fmtKes(data.take_home_this_month) },
    { k: "ORDERS TO SEND", v: String(data.orders_to_send), to: "/parts-orders" },
    { k: "OPEN PROBLEMS", v: String(data.open_problems), to: "/parts-orders" },
    { k: "LOW / OUT OF STOCK", v: `${data.low_stock} / ${data.out_of_stock}` },
  ];
  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,180px),1fr))", gap: 12 }}>
        {tiles.map((t) => (
          <button
            key={t.k}
            type="button"
            onClick={() => t.to && navigate(t.to)}
            style={{ ...P.card, padding: 16, textAlign: "left", cursor: t.to ? "pointer" : "default", border: "1px solid #E4E7EC" }}
          >
            <div style={{ font: "500 10.5px/1 'IBM Plex Mono',monospace", letterSpacing: ".08em", color: "#838C9B" }}>{t.k}</div>
            <div style={{ marginTop: 8, font: "700 22px/1.1 Archivo,sans-serif", color: "#0B0F1A" }}>{t.v}</div>
          </button>
        ))}
      </div>
      {data.best_sellers_30d.length > 0 && (
        <p style={{ ...P.lede, margin: "10px 0 0", fontSize: 13 }}>
          Best sellers, last 30 days: {data.best_sellers_30d.map((b) => `${b.title} (${b.units})`).join(", ")}
        </p>
      )}
    </div>
  );
}
